/**
 * Gemini Notebook History Popover (Gemini 归属笔记本过往对话下拉浮层)
 * 职责：
 * 1. 展示当前归属笔记本下的过往对话列表，支持实时搜索过滤、刷新与快捷新建对话；
 * 2. 高亮标记当前对话，点击列表项优先触发侧边栏 SPA 无刷新切换，支持 Ctrl/中键新标签页；
 * 3. 支持点击外部、再点触发按钮或按 Esc 键隐藏，遵守 SRP/DRY 规范。
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.GeminiNotebookHistory = (() => {
  const CACHE_TTL = 60000;
  const ICONS = {
    search: `<svg viewBox="0 0 24 24"><path d="M15.5 14h-.79l-.28-.27A6.471 6.471 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"/></svg>`,
    plus: `<svg viewBox="0 0 24 24"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/></svg>`,
    refresh: `<svg viewBox="0 0 24 24"><path d="M17.65 6.35A7.958 7.958 0 0 0 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08A5.99 5.99 0 0 1 12 18c-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z"/></svg>`,
    chat: `<svg viewBox="0 0 24 24"><path d="M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm0 14H6l-2 2V4h16v12z"/></svg>`,
    close: `<svg viewBox="0 0 24 24"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>`
  };

  let popoverEl = null;
  let isOpen = false;
  let anchorEl = null;
  let activeNotebookId = null;
  let activeNotebookTitle = '';
  let currentConvId = null;
  let extractTokensFn = null;
  let showToastFn = null;
  let geminiNbUrl = '';
  let conversations = [];
  let searchQuery = '';
  const listCache = new Map();

  function escapeHtml(str) {
    if (NLM.DOM && typeof NLM.DOM.escapeHtml === 'function') {
      return NLM.DOM.escapeHtml(str);
    }
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function buildConversationUrl(convId) {
    const prefix = (location.pathname.match(/^\/u\/\d+/) || [''])[0];
    return `${location.origin}${prefix}/app/${convId}`;
  }

  function findSidebarChatLink(convId) {
    if (!convId) return null;
    const links = document.querySelectorAll(`a[href*="/app/${convId}"]`);
    for (const el of links) {
      if (el.closest('.nlm-gemini-title-bar') || el.closest('.nlm-gemini-nb-history-popover')) continue;
      if (el.offsetWidth > 0 && el.offsetHeight > 0) return el;
    }
    return null;
  }

  function formatDateLabel(tsMs) {
    if (!tsMs || Number.isNaN(tsMs)) return '';
    const d = new Date(tsMs);
    const now = new Date();
    const sameYear = d.getFullYear() === now.getFullYear();
    const sameDay = sameYear && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
    if (sameDay) {
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      return `今天 ${hh}:${mm}`;
    }
    if (sameYear) return `${d.getMonth() + 1}月${d.getDate()}日`;
    return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
  }

  function ensurePopover() {
    if (popoverEl && document.body.contains(popoverEl)) return popoverEl;
    popoverEl = document.createElement('div');
    popoverEl.className = 'nlm-gemini-nb-history-popover';
    popoverEl.style.display = 'none';
    popoverEl.innerHTML = `
      <div class="nlm-nb-popover-ops">
        <a class="nlm-nb-op-btn nlm-nb-op-open" title="在 Gemini 中打开该笔记本主页（Ctrl+点击新标签页）">
          <span class="nlm-nb-op-icon" aria-hidden="true">📖</span>
          <span>打开笔记本（Gemini 页面）</span>
        </a>
        <button type="button" class="nlm-nb-op-btn nlm-nb-op-move">
          <span class="nlm-nb-op-icon" aria-hidden="true">🔀</span>
          <span>移至笔记本</span>
        </button>
        <button type="button" class="nlm-nb-op-btn nlm-nb-op-remove is-danger">
          <span class="nlm-nb-op-icon" aria-hidden="true">⏏️</span>
          <span>从笔记本中移除</span>
        </button>
      </div>
      <div class="nlm-nb-popover-divider"></div>
      <div class="nlm-gemini-nb-history-header">
        <div class="nlm-gemini-nb-history-heading">
          <span class="nlm-nb-history-title">本笔记本下的其他对话</span>
          <span class="nlm-nb-history-count">0</span>
        </div>
        <div class="nlm-gemini-nb-history-actions">
          <button type="button" class="nlm-nb-history-refresh" title="刷新对话列表">${ICONS.refresh}</button>
          <a class="nlm-nb-history-new" title="在此笔记本中新建对话">${ICONS.plus}<span>新建对话</span></a>
        </div>
      </div>
      <div class="nlm-gemini-nb-history-search-wrap">
        <span class="nlm-nb-history-search-icon" aria-hidden="true">${ICONS.search}</span>
        <input type="text" class="nlm-nb-history-search" placeholder="搜索过往对话..." />
        <button type="button" class="nlm-nb-history-clear" title="清空" style="display: none;">${ICONS.close}</button>
      </div>
      <div class="nlm-gemini-nb-history-list"></div>
    `;
    document.body.appendChild(popoverEl);
    bindPopoverEvents(popoverEl);
    return popoverEl;
  }

  function bindPopoverEvents(root) {
    const openNbLink = root.querySelector('.nlm-nb-op-open');
    const moveNbBtn = root.querySelector('.nlm-nb-op-move');
    const removeNbBtn = root.querySelector('.nlm-nb-op-remove');
    const searchInput = root.querySelector('.nlm-nb-history-search');
    const clearBtn = root.querySelector('.nlm-nb-history-clear');
    const refreshBtn = root.querySelector('.nlm-nb-history-refresh');
    const newChatLink = root.querySelector('.nlm-nb-history-new');
    const listEl = root.querySelector('.nlm-gemini-nb-history-list');

    openNbLink?.addEventListener('click', (e) => {
      if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) {
        close();
        return;
      }
      const sideLink = NLM.GeminiNotebookBadge?.findSidebarNotebookLink?.(activeNotebookId);
      close();
      if (sideLink) {
        e.preventDefault();
        sideLink.click();
      }
    });

    moveNbBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      const ctx = {
        convId: currentConvId,
        currentNb: { notebookId: activeNotebookId, notebookTitle: activeNotebookTitle },
        extractPageTokenHints: extractTokensFn,
        showToast: showToastFn
      };
      close();
      NLM.GeminiNotebookActions?.openPickerModal?.(ctx, 'move');
    });

    removeNbBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      const ctx = {
        convId: currentConvId,
        extractPageTokenHints: extractTokensFn,
        showToast: showToastFn
      };
      close();
      NLM.GeminiNotebookActions?.handleUnlink?.(ctx);
    });

    searchInput.addEventListener('input', () => {
      searchQuery = searchInput.value;
      clearBtn.style.display = searchQuery ? 'inline-flex' : 'none';
      renderList();
    });

    clearBtn.addEventListener('click', () => {
      searchQuery = '';
      searchInput.value = '';
      clearBtn.style.display = 'none';
      renderList();
      searchInput.focus();
    });

    refreshBtn.addEventListener('click', () => loadConversations(true));

    newChatLink.addEventListener('click', (e) => {
      if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      const sideLink = NLM.GeminiNotebookBadge?.findSidebarNotebookLink?.(activeNotebookId);
      close();
      if (sideLink) {
        e.preventDefault();
        sideLink.click();
      }
    });

    listEl.addEventListener('click', (e) => {
      const item = e.target.closest('a.nlm-gemini-nb-history-item');
      if (!item) return;
      if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      const convId = item.dataset.convId;
      if (convId && convId === currentConvId) {
        e.preventDefault();
        close();
        return;
      }
      const sideLink = findSidebarChatLink(convId);
      close();
      if (sideLink) {
        e.preventDefault();
        sideLink.click();
      }
    });
  }

  function positionPopover() {
    if (!popoverEl || !anchorEl) return;
    const rect = anchorEl.getBoundingClientRect();
    const top = Math.round(rect.bottom + 8);
    const left = Math.max(12, Math.min(Math.round(rect.left), window.innerWidth - 332));
    popoverEl.style.top = `${top}px`;
    popoverEl.style.left = `${left}px`;
  }

  function setStatusView(html) {
    const listEl = popoverEl?.querySelector('.nlm-gemini-nb-history-list');
    if (listEl) listEl.innerHTML = html;
  }

  function renderList() {
    if (!popoverEl) return;
    const listEl = popoverEl.querySelector('.nlm-gemini-nb-history-list');
    const countEl = popoverEl.querySelector('.nlm-nb-history-count');
    const q = searchQuery.trim().toLowerCase();
    const filtered = q
      ? conversations.filter((c) => c.title.toLowerCase().includes(q))
      : conversations;

    if (countEl) countEl.textContent = String(filtered.length);

    if (filtered.length === 0) {
      const msg = q ? '未找到匹配的过往对话' : '该笔记本暂无过往对话';
      listEl.innerHTML = `<div class="nlm-nb-history-empty">${escapeHtml(msg)}</div>`;
      return;
    }

    listEl.innerHTML = filtered.map((item) => {
      const isCurr = item.id === currentConvId;
      const href = buildConversationUrl(item.id);
      const dateStr = formatDateLabel(item.updatedAt);
      return `
        <a class="nlm-gemini-nb-history-item${isCurr ? ' is-current' : ''}" href="${escapeHtml(href)}" data-conv-id="${escapeHtml(item.id)}" title="${escapeHtml(item.title)}">
          <span class="nlm-nb-history-item-icon" aria-hidden="true">${ICONS.chat}</span>
          <span class="nlm-nb-history-item-title">${escapeHtml(item.title)}</span>
          ${isCurr ? '<span class="nlm-nb-history-current-tag">当前</span>' : ''}
          ${dateStr ? `<span class="nlm-nb-history-item-date">${escapeHtml(dateStr)}</span>` : ''}
        </a>
      `;
    }).join('');
  }

  async function loadConversations(force = false) {
    const reqNbId = activeNotebookId;
    if (!reqNbId) return;

    const cached = listCache.get(reqNbId);
    if (!force && cached && (Date.now() - cached.ts < CACHE_TTL)) {
      conversations = cached.items;
      renderList();
      return;
    }

    const refreshBtn = popoverEl?.querySelector('.nlm-nb-history-refresh');
    refreshBtn?.classList.add('is-spinning');
    setStatusView('<div class="nlm-nb-history-empty">正在加载过往对话...</div>');

    try {
      const tokenHints = typeof extractTokensFn === 'function' ? extractTokensFn() : null;
      const items = await NLM.Rpc.listGeminiNotebookConversations(reqNbId, tokenHints);
      if (!isOpen || activeNotebookId !== reqNbId) return;
      conversations = Array.isArray(items) ? items : [];
      listCache.set(reqNbId, { items: conversations, ts: Date.now() });
      renderList();
    } catch (err) {
      if (!isOpen || activeNotebookId !== reqNbId) return;
      setStatusView(`
        <div class="nlm-nb-history-error">
          <div>加载失败：${escapeHtml(err?.message || '网络异常')}</div>
          <button type="button" class="nlm-nb-history-retry">点击重试</button>
        </div>
      `);
      popoverEl.querySelector('.nlm-nb-history-retry')?.addEventListener('click', () => loadConversations(true));
    } finally {
      refreshBtn?.classList.remove('is-spinning');
    }
  }

  function handleDocMouseDown(e) {
    if (!isOpen) return;
    if (popoverEl?.contains(e.target) || anchorEl?.contains(e.target)) return;
    close();
  }

  function handleKeyDown(e) {
    if (isOpen && e.key === 'Escape') close();
  }

  function open(params = {}) {
    if (!params.notebookId || !params.anchorEl) return;
    ensurePopover();

    anchorEl = params.anchorEl;
    activeNotebookId = params.notebookId;
    activeNotebookTitle = params.notebookTitle || '';
    currentConvId = params.convId || null;
    extractTokensFn = params.extractPageTokenHints || null;
    showToastFn = params.showToast || null;
    geminiNbUrl = params.geminiNotebookUrl || '';

    const openNbLink = popoverEl.querySelector('.nlm-nb-op-open');
    if (openNbLink) openNbLink.href = geminiNbUrl || '#';

    const newLink = popoverEl.querySelector('.nlm-nb-history-new');
    if (newLink) {
      newLink.href = geminiNbUrl || '#';
      newLink.title = activeNotebookTitle ? `在「${activeNotebookTitle}」中新建对话` : '新建对话';
    }

    searchQuery = '';
    const searchInput = popoverEl.querySelector('.nlm-nb-history-search');
    const clearBtn = popoverEl.querySelector('.nlm-nb-history-clear');
    if (searchInput) searchInput.value = '';
    if (clearBtn) clearBtn.style.display = 'none';

    isOpen = true;
    popoverEl.style.display = 'flex';
    positionPopover();

    anchorEl.classList.add('is-history-open');
    anchorEl.querySelector('.nlm-gemini-nb-badge-main')?.setAttribute('aria-expanded', 'true');

    document.addEventListener('mousedown', handleDocMouseDown, true);
    document.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('resize', positionPopover);

    loadConversations(false);
    setTimeout(() => { if (isOpen) searchInput?.focus(); }, 40);
  }

  function close() {
    if (!isOpen && (!popoverEl || popoverEl.style.display === 'none')) return;
    isOpen = false;
    if (popoverEl) popoverEl.style.display = 'none';
    if (anchorEl) {
      anchorEl.classList.remove('is-history-open');
      anchorEl.querySelector('.nlm-gemini-nb-badge-main')?.setAttribute('aria-expanded', 'false');
    }
    document.removeEventListener('mousedown', handleDocMouseDown, true);
    document.removeEventListener('keydown', handleKeyDown, true);
    window.removeEventListener('resize', positionPopover);
  }

  function toggle(params = {}) {
    if (isOpen && activeNotebookId === params.notebookId) {
      close();
    } else {
      open(params);
    }
  }

  function invalidateCache(notebookId) {
    if (notebookId) listCache.delete(notebookId);
    else listCache.clear();
  }

  function reposition() {
    if (isOpen) positionPopover();
  }

  function destroy() {
    close();
    if (popoverEl) {
      popoverEl.remove();
      popoverEl = null;
    }
    listCache.clear();
  }

  return {
    open,
    close,
    toggle,
    reposition,
    invalidateCache,
    destroy
  };
})();
