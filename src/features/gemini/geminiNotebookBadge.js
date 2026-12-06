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
        <a class="nlm-gemini-nb-badge-main" title="在 Gemini 中打开笔记本">
          <span class="nlm-gemini-nb-badge-icon" aria-hidden="true">${icons.book}</span>
          <span class="nlm-gemini-nb-badge-title"></span>
        </a>
        <span class="nlm-gemini-nb-badge-divider nlm-nb-div-history" aria-hidden="true"></span>
        <button type="button" class="nlm-gemini-nb-badge-history-btn" aria-expanded="false" title="展开/收起该笔记本的过往对话">
          ${icons.chevron || ''}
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
    const historyBtn = badgeEl.querySelector('.nlm-gemini-nb-badge-history-btn');

    if (mainEl) {
      mainEl.addEventListener('click', (e) => {
        const notebookId = mainEl.dataset.notebookId;
        if (!notebookId) {
          e.preventDefault();
          return;
        }
        if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) {
          return;
        }
        const sideLink = findSidebarNotebookLink(notebookId);
        if (sideLink) {
          e.preventDefault();
          sideLink.click();
        }
      });
    }

    if (historyBtn) {
      historyBtn.addEventListener('click', (e) => {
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
          geminiNotebookUrl: buildGeminiNotebookUrl(notebookId)
        });
      });
    }
  }

  function render(badgeEl, info) {
    if (!badgeEl) return;
    const mainEl = badgeEl.querySelector('.nlm-gemini-nb-badge-main');
    const titleEl = badgeEl.querySelector('.nlm-gemini-nb-badge-title');
    const divHistory = badgeEl.querySelector('.nlm-nb-div-history');
    const historyBtn = badgeEl.querySelector('.nlm-gemini-nb-badge-history-btn');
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
      mainEl.href = buildGeminiNotebookUrl(info.notebookId);
      mainEl.dataset.notebookId = info.notebookId;
      mainEl.classList.remove('is-disabled');
      mainEl.setAttribute('title', `在 Gemini 中打开「${title}」（查看过往对话 / 新建对话）\nCtrl+点击或中键可在新标签页打开`);
      nlmLinkEl.href = `https://notebooklm.google.com/notebook/${info.notebookId}`;
      nlmLinkEl.style.display = 'inline-flex';
      nlmLinkEl.setAttribute('title', `在 NotebookLM 中打开「${title}」（新标签页）`);
      if (divHistory) divHistory.style.display = 'inline-block';
      if (historyBtn) historyBtn.style.display = 'inline-flex';
      if (divLink) divLink.style.display = 'inline-block';
    } else {
      delete badgeEl.dataset.notebookId;
      mainEl.removeAttribute('href');
      delete mainEl.dataset.notebookId;
      mainEl.classList.add('is-disabled');
      mainEl.setAttribute('title', `归属笔记本: ${title}`);
      if (divHistory) divHistory.style.display = 'none';
      if (historyBtn) historyBtn.style.display = 'none';
      if (divLink) divLink.style.display = 'none';
      nlmLinkEl.style.display = 'none';
    }

    badgeEl.style.display = 'inline-flex';
  }

  async function fetchNotebookInfo(convId, extractPageTokenHints) {
    if (!NLM.Rpc || typeof NLM.Rpc.getGeminiConversationNotebook !== 'function') return null;
    try {
      const tokenHints = typeof extractPageTokenHints === 'function' ? extractPageTokenHints() : null;
      return await NLM.Rpc.getGeminiConversationNotebook(convId, tokenHints);
    } catch (err) {
      console.warn('[NLM Gemini] 获取归属笔记本失败:', err);
      return null;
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
      info = (fetched && (fetched.notebookId || fetched.notebookTitle))
        ? fetched
        : { convId, notebookId: null, notebookTitle: null };
      notebookCache.set(convId, info);
    }

    render(badgeEl, info);
    onUpdated?.();
  }

  return {
    clearCache,
    buildMarkup,
    buildGeminiNotebookUrl,
    findSidebarNotebookLink,
    bindEvents,
    render,
    update
  };
})();
