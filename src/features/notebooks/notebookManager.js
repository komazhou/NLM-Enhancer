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

  function createCardRenameBtn(id, currentTitle, card) {
    const renameBtn = document.createElement('button');
    renameBtn.type = 'button';
    renameBtn.className = 'nlm-card-clone-btn nlm-card-rename-btn';
    renameBtn.title = '重命名笔记本';
    renameBtn.innerHTML = '<span>✏️</span>';

    const stopBubble = (e) => e.stopPropagation();
    renameBtn.addEventListener('mousedown', stopBubble);
    renameBtn.addEventListener('pointerdown', stopBubble);

    renameBtn.onclick = async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const latestTitle = extractNotebookInfo(card).title || currentTitle;
      const newTitle = prompt('请输入新的笔记本名称：', latestTitle);
      if (!newTitle || !newTitle.trim() || newTitle.trim() === latestTitle) return;

      const trimmed = newTitle.trim();
      renameBtn.disabled = true;
      try {
        await NLM.Rpc.renameNotebook(id, trimmed);
        const titleEl = card.querySelector('.gds-title-l.title, .title, [class*="title"], h3, h4');
        if (titleEl) titleEl.textContent = trimmed;
        if (NLM.DOM?.showToast) NLM.DOM.showToast(`✓ 已重命名为「${trimmed}」`, window.innerWidth / 2, 100, true);
      } catch (err) {
        console.error(LOG, '重命名笔记本失败:', err);
        alert(`重命名失败: ${err.message || '网络或鉴权异常'}`);
      } finally {
        renameBtn.disabled = false;
      }
    };
    return renameBtn;
  }

  function createCardCloneBtn(id, title) {
    const cloneBtn = document.createElement('button');
    cloneBtn.type = 'button';
    cloneBtn.className = 'nlm-card-clone-btn';
    cloneBtn.title = '复制笔记本（含全部来源）';
    cloneBtn.innerHTML = '<span>📋</span><span>复制</span>';

    const stopBubble = (e) => e.stopPropagation();
    cloneBtn.addEventListener('mousedown', stopBubble);
    cloneBtn.addEventListener('pointerdown', stopBubble);

    cloneBtn.onclick = async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const newTitle = prompt('请输入新笔记本名称：', `${title} (副本)`);
      if (!newTitle) return;

      cloneBtn.disabled = true;
      cloneBtn.innerText = '正在复制...';
      if (NLM.DOM?.showToast) NLM.DOM.showToast(`正在复制「${title}」...`, window.innerWidth / 2, 100, true);

      try {
        const res = await NLM.Rpc.cloneNotebook(id, newTitle.trim());
        if (NLM.DOM?.showToast) NLM.DOM.showToast(`已复制为「${res.newNotebookTitle}」`, window.innerWidth / 2, 100, true);
        else alert(`已复制为「${res.newNotebookTitle}」`);
        setTimeout(() => window.location.reload(), 800);
      } catch (err) {
        console.error(LOG, '复制笔记本失败:', err);
        alert(`复制失败: ${err.message || '网络或鉴权异常'}`);
        cloneBtn.disabled = false;
        cloneBtn.innerHTML = '<span>📋</span><span>复制</span>';
      }
    };
    return cloneBtn;
  }

  function decorateCardWithActions(card) {
    const misplaced = card.querySelector('.primary-action-button .nlm-card-clone-btn');
    if (misplaced) misplaced.remove();
    if (card.querySelector('.nlm-card-clone-btn')) return;

    const { id, title } = extractNotebookInfo(card);
    if (!id) return;

    const matchTag = title.match(/^[【\[](工作|学习|项目|归档)[】\]]/);
    if (matchTag) card.dataset.nlmTag = matchTag[1];

    const actionContainer = card.querySelector('project-action-button') ||
                            card.querySelector('.project-button-box') ||
                            card.querySelector('.project-card-actions, .actions, .action-buttons') ||
                            card;

    const colBtn = NLM.NotebookCollections?.createCardCollectionBtn
      ? NLM.NotebookCollections.createCardCollectionBtn(id, () => applyHomepageFilters())
      : null;
    const renameBtn = createCardRenameBtn(id, title, card);
    const cloneBtn = createCardCloneBtn(id, title);

    if (actionContainer.tagName && actionContainer.tagName.toLowerCase() === 'project-action-button') {
      actionContainer.insertBefore(cloneBtn, actionContainer.firstChild);
      actionContainer.insertBefore(renameBtn, cloneBtn);
      if (colBtn) actionContainer.insertBefore(colBtn, renameBtn);
    } else {
      if (colBtn) actionContainer.appendChild(colBtn);
      actionContainer.appendChild(renameBtn);
      actionContainer.appendChild(cloneBtn);
    }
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
      scanAndDecorate();
    } else {
      bindNotebookLogo();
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

    document.querySelectorAll('.nlm-card-clone-btn').forEach(b => b.remove());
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

