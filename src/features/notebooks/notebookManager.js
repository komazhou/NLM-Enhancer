/**
 * NLM Enhancer - 首页笔记本深度管理 (Notebook Manager)
 * 职责：负责 NotebookLM 首页全局检索、分类标签栏筛选、笔记本秒级云端复制与合并功能入口挂载
 * 严格遵循 SRP 与 DRY 原则，与底层 RPC 解耦
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.NotebookManager = (() => {
  const LOG = '[NLM NotebookManager]';
  let observer = null;
  let isInitialized = false;
  let currentActiveTag = 'all';

  function isHomepage() {
    return !window.location.pathname.startsWith('/notebook/');
  }

  function getNotebookCards() {
    const links = Array.from(document.querySelectorAll('a[href*="/notebook/"]'));
    const cards = [];
    const seen = new Set();

    links.forEach(link => {
      const match = link.getAttribute('href')?.match(/\/notebook\/([a-zA-Z0-9_-]+)/);
      if (!match) return;
      const id = match[1];
      if (seen.has(id)) return;
      seen.add(id);

      // 核心修复：必须获取最外层网格宿主（project-button / project-mgmt-row），确保隐藏时 CSS Grid 自动紧凑回流，绝不留下空白占位格！
      const gridItem = link.closest('project-button, .project-button, project-card, .project-card, project-mgmt-row, .project-mgmt-row, [role="listitem"], [role="row"]') ||
                       link.closest('mat-card, .mat-mdc-card')?.parentElement ||
                       link.closest('mat-card, .mat-mdc-card') ||
                       link.parentElement;
      if (gridItem) cards.push(gridItem);
    });
    return cards;
  }

  function extractNotebookInfo(card) {
    const link = card.querySelector('a[href*="/notebook/"]') || (card.tagName === 'A' ? card : null);
    const href = link ? link.getAttribute('href') : '';
    const match = href.match(/\/notebook\/([a-zA-Z0-9_-]+)/);
    const id = match ? match[1] : null;

    const titleEl = card.querySelector('.gds-title-l.title, .title, [class*="title"], h3, h4');
    const title = (titleEl ? titleEl.textContent : card.textContent || '').trim().split('\n')[0].trim();
    return { id, title, link };
  }

  function findHomepageHeaderOrContainer() {
    const row = document.querySelector('.projects-header-row');
    if (row && row.offsetWidth > 0) {
      return { 
        target: row, 
        position: 'inside', 
        actionsContainer: row.querySelector('.projects-header-actions') 
      };
    }

    const headerSelectors = [
      '.list-header',
      '.projects-list-header',
      '.recent-projects-header',
      '.projects-heading',
      '.projects-view-toggle'
    ];
    for (const sel of headerSelectors) {
      const el = document.querySelector(sel);
      if (el && el.offsetWidth > 0) return { target: el, position: 'afterend', actionsContainer: null };
    }

    const cards = getNotebookCards();
    if (cards.length > 0) {
      const first = cards[0];
      const parentContainer = first.closest('.projects-grid, .projects-list, [role="grid"], [role="list"]') || first.parentElement;
      if (parentContainer) {
        return { target: parentContainer, position: 'beforebegin', actionsContainer: null };
      }
    }
    return null;
  }

  let cachedNotebookMap = new Map();

  async function ensureNotebookSourcesCache() {
    if (cachedNotebookMap.size > 0) return;
    try {
      const list = await NLM.Rpc.listNotebooks();
      if (Array.isArray(list)) {
        list.forEach(nb => cachedNotebookMap.set(nb.id, nb));
        try {
          chrome?.storage?.local?.set({ nlm_notebooks_cache_v1: { list, updatedAt: Date.now() } });
        } catch (_) {}
      }
    } catch (e) {}
  }

  function applyHomepageFilters() {
    const searchInput = document.getElementById('nlm-homepage-search-input');
    const q = (searchInput?.value || '').trim().toLowerCase();
    const cards = getNotebookCards();

    cards.forEach(card => {
      const { id, title } = extractNotebookInfo(card);
      const titleLower = title.toLowerCase();
      const nbInfo = id ? cachedNotebookMap.get(id) : null;
      const matchedSource = q && nbInfo?.sourceTitles ? nbInfo.sourceTitles.find(st => st.toLowerCase().includes(q)) : null;
      const matchesSearch = !q || titleLower.includes(q) || !!matchedSource;

      let matchesTag = true;
      if (NLM.NotebookCollections?.matches) {
        matchesTag = NLM.NotebookCollections.matches(id, currentActiveTag, card);
      } else if (currentActiveTag === 'all') {
        matchesTag = true;
      } else if (currentActiveTag === 'untagged') {
        matchesTag = !card.dataset.nlmTag;
      } else {
        matchesTag = (card.dataset.nlmTag === currentActiveTag);
      }

      // 清除子级 mat-card 可能残留的 inline display: none，改由最外层网格宿主统管显隐
      const innerCard = card.querySelector('mat-card, .mat-mdc-card');
      if (innerCard && innerCard.style.display === 'none') {
        innerCard.style.display = '';
      }

      // 隐藏或展示最外层网格宿主，触发 CSS Grid 立即紧密流动重排
      card.style.display = (matchesSearch && matchesTag) ? '' : 'none';

      let matchBadge = card.querySelector('.nlm-card-source-match');
      if (q && matchedSource) {
        if (!matchBadge) {
          matchBadge = document.createElement('div');
          matchBadge.className = 'nlm-card-source-match';
          const targetCard = innerCard || card;
          targetCard.appendChild(matchBadge);
        }
        const esc = NLM.DOM?.escapeHtml ? NLM.DOM.escapeHtml(matchedSource) : matchedSource;
        matchBadge.innerHTML = `↳ 📄 来源匹配：${esc}`;
      } else if (matchBadge) {
        matchBadge.remove();
      }
    });
  }

  function injectTopControls() {
    const loc = findHomepageHeaderOrContainer();
    if (!loc || !loc.target) return;

    ensureNotebookSourcesCache();

    // 1. 在头部操作区注入“合并笔记本”按钮，与原生新建按钮并列对齐
    let mergeBtn = document.getElementById('nlm-homepage-merge-btn');
    if (mergeBtn && loc.actionsContainer && !loc.actionsContainer.contains(mergeBtn)) {
      mergeBtn.remove();
      mergeBtn = null;
    }
    if (!mergeBtn) {
      mergeBtn = document.createElement('button');
      mergeBtn.type = 'button';
      mergeBtn.id = 'nlm-homepage-merge-btn';
      mergeBtn.className = 'nlm-homepage-merge-btn';
      mergeBtn.title = '合并笔记本';
      mergeBtn.innerHTML = '<span>🔀</span><span>合并笔记本</span>';
      mergeBtn.onclick = () => {
        if (NLM.NotebookMergeModal?.show) {
          NLM.NotebookMergeModal.show(() => applyHomepageFilters());
        }
      };

      if (loc.actionsContainer) {
        loc.actionsContainer.insertBefore(mergeBtn, loc.actionsContainer.firstChild);
      }
    }

    // 2. 搜索框与分类标签集成至标题栏中央（与标题与操作按钮同一行）
    const existingControls = document.getElementById('nlm-homepage-controls');
    if (existingControls) {
      if (loc.target.contains(existingControls)) {
        return;
      }
      existingControls.remove();
    }

    const container = document.createElement('div');
    container.id = 'nlm-homepage-controls';
    container.className = 'nlm-homepage-controls-container';
    container.innerHTML = `
      <div class="nlm-homepage-search-wrapper">
        <span class="nlm-homepage-search-icon">🔍</span>
        <input type="search" id="nlm-homepage-search-input" class="nlm-homepage-search-input" placeholder="搜索笔记本标题、来源名称...">
      </div>
      <div class="nlm-homepage-tag-bar">
        <button type="button" class="nlm-homepage-tag-chip active" data-tag="all">全部</button>
        <button type="button" class="nlm-homepage-tag-chip" data-tag="工作">💼 工作</button>
        <button type="button" class="nlm-homepage-tag-chip" data-tag="学习">📚 学习</button>
        <button type="button" class="nlm-homepage-tag-chip" data-tag="项目">🎯 项目</button>
        <button type="button" class="nlm-homepage-tag-chip" data-tag="归档">📦 归档</button>
      </div>
    `;

    if (loc.position === 'inside' && loc.actionsContainer && loc.actionsContainer.parentElement === loc.target) {
      loc.target.insertBefore(container, loc.actionsContainer);
    } else if (loc.position === 'inside') {
      loc.target.appendChild(container);
    } else {
      loc.target.insertAdjacentElement(loc.position, container);
    }

    if (!loc.actionsContainer && mergeBtn) {
      container.appendChild(mergeBtn);
    }

    const searchInput = container.querySelector('#nlm-homepage-search-input');
    if (searchInput) {
      searchInput.addEventListener('input', applyHomepageFilters);
      searchInput.addEventListener('search', applyHomepageFilters);
    }

    const chips = container.querySelectorAll('.nlm-homepage-tag-chip');
    chips.forEach(chip => {
      if (chip.dataset.tag === currentActiveTag) {
        chip.classList.add('active');
      } else {
        chip.classList.remove('active');
      }
      chip.onclick = () => {
        const tagBar = container.querySelector('.nlm-homepage-tag-bar');
        tagBar?.querySelectorAll('.nlm-homepage-tag-chip').forEach(c => c.classList.remove('active'));
        chip.classList.add('active');
        currentActiveTag = chip.dataset.tag;
        applyHomepageFilters();
      };
    });

    const tagBar = container.querySelector('.nlm-homepage-tag-bar');
    if (tagBar && NLM.NotebookCollections?.attachBar) {
      NLM.NotebookCollections.attachBar(tagBar, () => currentActiveTag, (tag) => {
        currentActiveTag = tag;
        applyHomepageFilters();
      });
    }
  }

  function createCardActionBtn(extraClass, title, emoji, onClick) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = extraClass ? `nlm-card-clone-btn ${extraClass}` : 'nlm-card-clone-btn';
    btn.title = title;
    btn.innerHTML = `<span>${emoji}</span>`;
    const stop = (e) => e.stopPropagation();
    btn.addEventListener('mousedown', stop);
    btn.addEventListener('pointerdown', stop);
    btn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      onClick(btn);
    };
    return btn;
  }

  function createCardRenameBtn(id, currentTitle, card) {
    return createCardActionBtn('nlm-card-rename-btn', '重命名笔记本', '✏️', async (btn) => {
      const latestTitle = extractNotebookInfo(card).title || currentTitle;
      const newTitle = prompt('请输入新的笔记本名称：', latestTitle);
      if (!newTitle || !newTitle.trim() || newTitle.trim() === latestTitle) return;
      const trimmed = newTitle.trim();
      btn.disabled = true;
      try {
        await NLM.Rpc.renameNotebook(id, trimmed);
        const titleEl = card.querySelector('.gds-title-l.title, .title, [class*="title"], h3, h4');
        if (titleEl) titleEl.textContent = trimmed;
        NLM.DOM?.showToast?.(`✓ 已重命名为「${trimmed}」`, window.innerWidth / 2, 100, true);
      } catch (err) {
        console.error(LOG, '重命名笔记本失败:', err);
        alert(`重命名失败: ${err.message || '网络或鉴权异常'}`);
      } finally {
        btn.disabled = false;
      }
    });
  }

  function createCardCloneBtn(id, title, card) {
    return createCardActionBtn('', '复制笔记本（含全部来源与配置）', '📋', () => {
      const latestTitle = extractNotebookInfo(card).title || title;
      NLM.NotebookCloneModal.show(id, latestTitle, {
        openAfterClone: false,
        onCloned: () => setTimeout(() => window.location.reload(), 600)
      });
    });
  }

  function createCardDeleteBtn(id, currentTitle, card) {
    return createCardActionBtn('nlm-card-delete-btn', '删除笔记本', '🗑️', async (btn) => {
      const latestTitle = extractNotebookInfo(card).title || currentTitle;
      if (!confirm(`确定永久删除笔记本「${latestTitle}」吗？此操作不可撤销。`)) return;
      btn.disabled = true;
      try {
        await NLM.Rpc.deleteNotebook(id);
        cachedNotebookMap.delete(id);
        NLM.NotebookSwitcherModal?.refresh?.();
        card.remove();
        NLM.DOM?.showToast?.(`✓ 已删除笔记本「${latestTitle}」`, window.innerWidth / 2, 100, true);
      } catch (err) {
        console.error(LOG, '删除笔记本失败:', err);
        alert(`删除失败: ${err.message || '网络或鉴权异常'}`);
        btn.disabled = false;
      }
    });
  }

  function decorateCardWithActions(card) {
    const misplaced = card.querySelector('.primary-action-button .nlm-card-clone-btn');
    if (misplaced) misplaced.remove();
    if (card.querySelector('.nlm-card-actions-rail')) return;

    const { id, title } = extractNotebookInfo(card);
    if (!id) return;

    const matchTag = title.match(/^[【\[](工作|学习|项目|归档)[】\]]/);
    if (matchTag) card.dataset.nlmTag = matchTag[1];

    const rail = document.createElement('div');
    rail.className = 'nlm-card-actions-rail';
    const stopBubble = (e) => e.stopPropagation();
    rail.addEventListener('click', stopBubble);
    rail.addEventListener('mousedown', stopBubble);
    rail.addEventListener('pointerdown', stopBubble);

    const colBtn = NLM.NotebookCollections?.createCardCollectionBtn
      ? NLM.NotebookCollections.createCardCollectionBtn(id, () => applyHomepageFilters())
      : null;
    const renameBtn = createCardRenameBtn(id, title, card);
    const cloneBtn = createCardCloneBtn(id, title, card);
    const deleteBtn = createCardDeleteBtn(id, title, card);

    if (colBtn) rail.appendChild(colBtn);
    rail.appendChild(renameBtn);
    rail.appendChild(cloneBtn);
    rail.appendChild(deleteBtn);

    const host = card.querySelector('mat-card, .mat-mdc-card, .project-button-box') || card;
    host.classList.add('nlm-card-has-rail');
    host.appendChild(rail);
  }

  function findNotebookLogoElement() {
    const primarySelectors = [
      'page-header a[href="/"]',
      'page-header a[href*="notebooklm.google.com"]',
      'page-header a',
      'header a[href="/"]',
      'header a[href*="notebooklm.google.com"]',
      'header a',
      'a[aria-label*="NotebookLM" i]',
      'a[aria-label*="Google NotebookLM" i]',
      'a[aria-label*="Home" i]',
      'a[aria-label*="主页" i]',
      'a[href="/"]'
    ];

    for (const sel of primarySelectors) {
      try {
        const el = document.querySelector(sel);
        if (el && el.offsetParent !== null) {
          const rect = el.getBoundingClientRect();
          if (rect.top >= 0 && rect.top < 120 && rect.left < 260) {
            return el;
          }
        }
      } catch (e) {}
    }

    const titleEl = document.querySelector('input.title-input, h1.notebook-title, .title-container, [class*="notebook-title"]');
    if (titleEl) {
      const header = titleEl.closest('page-header, header, [role="banner"]') || titleEl.parentElement?.parentElement;
      if (header) {
        const elements = header.querySelectorAll('a, button, img, svg');
        for (const el of elements) {
          if (el.contains(titleEl)) continue;
          const rect = el.getBoundingClientRect();
          if (rect.top >= 0 && rect.top < 120 && rect.left < 260) {
            return el.closest('a, button') || el;
          }
        }
      }
    }
    return null;
  }

  function bindNotebookLogo() {
    if (isHomepage()) return;
    const logo = findNotebookLogoElement();
    if (!logo || logo.dataset.nlmSwitcherBound === 'true') return;

    logo.dataset.nlmSwitcherBound = 'true';
    logo.style.cursor = 'pointer';
    logo.setAttribute('title', '📓 点击打开笔记本快速切换/管理 (Alt+点击返回主页)');

    logo.addEventListener('click', (e) => {
      if (e.altKey) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();

      if (NLM.NotebookSwitcherModal?.show) {
        NLM.NotebookSwitcherModal.show();
      }
    }, true);
  }

  function handleGlobalKeyDown(e) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      const activeTag = document.activeElement?.tagName;
      if (NLM.NotebookSwitcherModal?.isOpen()) {
        e.preventDefault();
        NLM.NotebookSwitcherModal.close();
      } else if (activeTag !== 'INPUT' && activeTag !== 'TEXTAREA') {
        e.preventDefault();
        NLM.NotebookSwitcherModal?.show();
      }
    }
  }

  function scanAndDecorate() {
    if (!isHomepage()) return;
    injectTopControls();
    const cards = getNotebookCards();
    cards.forEach(decorateCardWithActions);
  }

  function tick() {
    if (isHomepage()) {
      NLM.NotebookCloneModal?.removeHeaderButton?.();
      scanAndDecorate();
    } else {
      bindNotebookLogo();
      NLM.NotebookCloneModal?.syncHeaderButton?.();
    }
  }

  function init() {
    if (isInitialized) return;

    tick();

    let debounceTimer = null;
    observer = new MutationObserver(() => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        if (isInitialized) tick();
      }, 300);
    });

    observer.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('keydown', handleGlobalKeyDown);
    isInitialized = true;
    console.log(LOG, '✅ 笔记本管理与快速切换模块已启动');
  }

  function destroy() {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    window.removeEventListener('keydown', handleGlobalKeyDown);

    const controls = document.getElementById('nlm-homepage-controls');
    if (controls) controls.remove();

    const mergeBtn = document.getElementById('nlm-homepage-merge-btn');
    if (mergeBtn) mergeBtn.remove();

    document.querySelectorAll('.nlm-card-actions-rail').forEach(r => r.remove());
    document.querySelectorAll('.nlm-card-has-rail').forEach(el => el.classList.remove('nlm-card-has-rail'));
    document.querySelectorAll('.nlm-card-clone-btn').forEach(b => b.remove());
    NLM.NotebookCloneModal?.removeHeaderButton?.();
    NLM.NotebookCloneModal?.close?.();
    document.querySelectorAll('.nlm-card-source-match').forEach(b => b.remove());
    document.querySelectorAll('[data-nlm-tag]').forEach(r => delete r.dataset.nlmTag);
    document.querySelectorAll('[data-nlm-switcher-bound]').forEach(el => delete el.dataset.nlmSwitcherBound);

    if (NLM.NotebookSwitcherModal?.close) {
      NLM.NotebookSwitcherModal.close();
    }

    isInitialized = false;
    console.log(LOG, '❌ 笔记本管理与快速切换模块已注销');
  }

  return { init, destroy, scanAndDecorate, bindNotebookLogo };
})();

