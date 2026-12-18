/**
 * Gemini Notebook Badge Submodule (Gemini 顶部归属笔记本分段式胶囊子模块)
 * 职责：
 * 1. 左侧主区：在当前标签页打开 Gemini 笔记本主页（优先复用侧边栏 SPA 无刷新切换，支持 Ctrl/中键新标签页）；
 * 2. 右侧图标区：在新标签页打开 NotebookLM 对应笔记本；
 * 3. 管理归属笔记本缓存、异步反查与分段渲染。
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.GeminiNotebookBadge = (() => {
  const notebookCache = new Map();

  function clearCache(convId) {
    if (convId) notebookCache.delete(convId);
  }

  function buildMarkup(icons) {
    return `
      <div class="nlm-gemini-nb-badge" style="display: none;">
        <button type="button" class="nlm-gemini-nb-badge-main" aria-expanded="false" title="点击展开笔记本操作与过往对话">
          <span class="nlm-gemini-nb-badge-icon" aria-hidden="true">${icons.book}</span>
          <span class="nlm-gemini-nb-badge-title"></span>
          <span class="nlm-gemini-nb-badge-caret" aria-hidden="true">${icons.chevron || ''}</span>
        </button>
        <span class="nlm-gemini-nb-badge-divider nlm-nb-div-link" aria-hidden="true"></span>
        <a class="nlm-gemini-nb-badge-link" target="_blank" rel="noopener noreferrer" title="在 NotebookLM 中打开">
          ${icons.jump}
        </a>
      </div>
    `;
  }

  function buildGeminiNotebookUrl(notebookId) {
    const prefix = (location.pathname.match(/^\/u\/\d+/) || [''])[0];
    return `${location.origin}${prefix}/notebook/${notebookId}`;
  }

  function findSidebarNotebookLink(notebookId) {
    if (!notebookId) return null;
    const links = document.querySelectorAll(`a[href*="/notebook/${notebookId}"]`);
    for (const el of links) {
      if (el.closest('.nlm-gemini-title-bar')) continue;
      if (el.offsetWidth > 0 && el.offsetHeight > 0) return el;
    }
    return null;
  }

  function bindEvents(badgeEl, opts = {}) {
    if (!badgeEl) return;
    const mainEl = badgeEl.querySelector('.nlm-gemini-nb-badge-main');

    if (mainEl) {
      mainEl.addEventListener('click', (e) => {
        e.stopPropagation();
        const notebookId = badgeEl.dataset.notebookId;
        if (!notebookId) return;
        const notebookTitle = badgeEl.dataset.notebookTitle || '';
        NLM.GeminiNotebookHistory?.toggle?.({
          anchorEl: badgeEl,
          notebookId,
          notebookTitle,
          convId: opts.getConversationId?.() || null,
          extractPageTokenHints: opts.extractPageTokenHints,
          showToast: opts.showToast,
          geminiNotebookUrl: buildGeminiNotebookUrl(notebookId)
        });
      });
    }
  }

  function render(badgeEl, info) {
    if (!badgeEl) return;
    const mainEl = badgeEl.querySelector('.nlm-gemini-nb-badge-main');
    const titleEl = badgeEl.querySelector('.nlm-gemini-nb-badge-title');
    const caretEl = badgeEl.querySelector('.nlm-gemini-nb-badge-caret');
    const divLink = badgeEl.querySelector('.nlm-nb-div-link');
    const nlmLinkEl = badgeEl.querySelector('.nlm-gemini-nb-badge-link');
    if (!mainEl || !titleEl || !nlmLinkEl) return;

    if (!info || (!info.notebookId && !info.notebookTitle)) {
      badgeEl.style.display = 'none';
      delete badgeEl.dataset.notebookId;
      delete badgeEl.dataset.notebookTitle;
      return;
    }

    const title = info.notebookTitle || '已关联笔记本';
    titleEl.textContent = title;
    badgeEl.dataset.notebookTitle = title;

    if (info.notebookId) {
      badgeEl.dataset.notebookId = info.notebookId;
      mainEl.dataset.notebookId = info.notebookId;
      mainEl.classList.remove('is-disabled');
      mainEl.setAttribute('title', `点击管理「${title}」（打开 / 移至 / 移除 / 查看其他对话）`);
      nlmLinkEl.href = `https://notebooklm.google.com/notebook/${info.notebookId}`;
      nlmLinkEl.style.display = 'inline-flex';
      nlmLinkEl.setAttribute('title', `在 NotebookLM 中打开「${title}」（新标签页）`);
      if (caretEl) caretEl.style.display = 'inline-flex';
      if (divLink) divLink.style.display = 'inline-block';
    } else {
      delete badgeEl.dataset.notebookId;
      delete mainEl.dataset.notebookId;
      mainEl.classList.add('is-disabled');
      mainEl.setAttribute('title', `归属笔记本: ${title}`);
      if (caretEl) caretEl.style.display = 'none';
      if (divLink) divLink.style.display = 'none';
      nlmLinkEl.style.display = 'none';
    }

    badgeEl.style.display = 'inline-flex';
  }

  async function readLocalBinding(convId) {
    if (!convId) return null;
    try {
      const cleanId = String(convId).replace(/^c_/, '');
      const res = await chrome.storage.local.get('nlm_gemini_notebook_bindings');
      const map = res?.nlm_gemini_notebook_bindings || {};
      const entry = map[cleanId] || map[`c_${cleanId}`];
      if (entry && (entry.notebookId || entry.notebookTitle)) {
        return {
          convId: cleanId,
          notebookId: entry.notebookId || null,
          notebookTitle: entry.notebookTitle || '已关联笔记本'
        };
      }
    } catch (_) {}
    return null;
  }

  function getCurrentInfo(badgeEl) {
    if (!badgeEl || badgeEl.style.display === 'none') return null;
    const notebookId = badgeEl.dataset.notebookId || null;
    const notebookTitle = badgeEl.dataset.notebookTitle || null;
    return (notebookId || notebookTitle) ? { notebookId, notebookTitle } : null;
  }

  async function fetchNotebookInfo(convId, extractPageTokenHints) {
    const local = await readLocalBinding(convId);
    if (local?.notebookId) return local;
    if (!NLM.Rpc || typeof NLM.Rpc.getGeminiConversationNotebook !== 'function') return local;
    try {
      const tokenHints = typeof extractPageTokenHints === 'function' ? extractPageTokenHints() : null;
      const remote = await NLM.Rpc.getGeminiConversationNotebook(convId, tokenHints);
      if (remote && (remote.notebookId || remote.notebookTitle)) return remote;
      return remote?.success === false ? { success: false } : (local || remote);
    } catch (err) {
      console.warn('[NLM Gemini] 获取归属笔记本失败:', err);
      return { success: false };
    }
  }

  async function update(badgeEl, convId, opts = {}) {
    if (!badgeEl) return;
    if (!convId) {
      badgeEl.style.display = 'none';
      return;
    }

    const { overrideInfo = null, extractPageTokenHints, getConversationId, onUpdated } = opts;

    if (overrideInfo !== null) {
      if (overrideInfo.notebookId || overrideInfo.notebookTitle) {
        notebookCache.set(convId, overrideInfo);
        render(badgeEl, overrideInfo);
        onUpdated?.();
        if (!overrideInfo.notebookId && overrideInfo.notebookTitle) {
          const resolved = await fetchNotebookInfo(convId, extractPageTokenHints);
          if (getConversationId && getConversationId() !== convId) return;
          if (resolved && resolved.notebookId) {
            notebookCache.set(convId, resolved);
            render(badgeEl, resolved);
            onUpdated?.();
          }
        }
      } else {
        notebookCache.delete(convId);
        render(badgeEl, null);
        onUpdated?.();
      }
      return;
    }

    let info = notebookCache.get(convId);
    if (!info) {
      badgeEl.style.display = 'none';
      const fetched = await fetchNotebookInfo(convId, extractPageTokenHints);
      if (getConversationId && getConversationId() !== convId) return;
      if (fetched?.success === false) {
        render(badgeEl, null);
        onUpdated?.();
        return;
      }
      info = (fetched && (fetched.notebookId || fetched.notebookTitle))
        ? fetched
        : { convId, notebookId: null, notebookTitle: null };
      notebookCache.set(convId, info);
    }

    render(badgeEl, info);
    onUpdated?.();
  }

  const ADD_NB_TEXT_RE = /(添加到笔记本|移至笔记本|移动对话|Add\s+to\s+notebook|Move\s+to\s+notebook|Move\s+chat)/i;

  function findVisibleAddNotebookItem() {
    const items = document.querySelectorAll('[role="menuitem"], [role="option"], .mat-mdc-menu-item, button');
    for (const el of items) {
      if (el.closest('.nlm-gemini-title-bar, .nlm-gemini-modal-overlay')) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      const txt = (el.textContent || el.getAttribute('aria-label') || '').trim();
      if (txt.length > 0 && txt.length < 40 && ADD_NB_TEXT_RE.test(txt)) return el;
    }
    return null;
  }

  function findNativeMenuTrigger(convId) {
    // 1. 优先匹配顶部右侧原生“更多选项 (⋮)”按钮
    const topBtns = Array.from(document.querySelectorAll('button, [role="button"]')).filter((el) => {
      if (el.closest('.nlm-gemini-title-bar, [class*="nlm-"]')) return false;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0 || r.top > 120 || r.right < window.innerWidth - 140) return false;
      const label = `${el.getAttribute('aria-label') || ''} ${el.textContent || ''}`.toLowerCase();
      return el.getAttribute('aria-haspopup') === 'menu'
        || /(more|option|menu|action|更多|选项|菜单)/.test(label)
        || Boolean(el.querySelector('svg, mat-icon'));
    });
    if (topBtns.length > 0) {
      topBtns.sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right);
      return topBtns[0];
    }

    // 2. 兜底匹配侧边栏当前会话行的三点菜单按钮
    if (convId) {
      const link = document.querySelector(`a[href*="/app/${convId}"], a[href*="${convId}"]`);
      const row = link?.closest('[role="listitem"], .conversation-item, div');
      if (row) {
        row.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
        row.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
        const btn = Array.from(row.querySelectorAll('button, [role="button"]'))
          .find((b) => !b.closest('[class*="nlm-"]') && b !== link);
        if (btn) return btn;
      }
    }
    return null;
  }

  function triggerNativeAddToNotebook(convId, showToast) {
    const direct = findVisibleAddNotebookItem();
    if (direct) { direct.click(); return; }

    const trigger = findNativeMenuTrigger(convId);
    if (!trigger) {
      showToast?.('未找到原生菜单入口，请点击右上角 ⋮ 添加到笔记本');
      return;
    }
    trigger.click();

    let attempts = 0;
    const poll = () => {
      const item = findVisibleAddNotebookItem();
      if (item) {
        item.click();
        return;
      }
      attempts += 1;
      if (attempts < 14) {
        setTimeout(poll, 65);
      } else {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        showToast?.('当前对话暂不支持添加到笔记本');
      }
    };
    setTimeout(poll, 80);
  }

  return {
    clearCache,
    getCurrentInfo,
    buildMarkup,
    buildGeminiNotebookUrl,
    findSidebarNotebookLink,
    bindEvents,
    render,
    update,
    triggerNativeAddToNotebook
  };
})();
