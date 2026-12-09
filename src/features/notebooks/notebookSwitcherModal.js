/**
 * NLM Enhancer - 笔记本快速切换与管理弹窗 (Notebook Switcher Modal)
 * 职责：负责在笔记本详情页提供即时笔记本搜索、过滤、切换与新建的快捷弹窗
 * 遵循 SRP 与 DRY 原则，与底层 RPC 通道和 Logo 触发器解耦
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.NotebookSwitcherModal = (() => {
  const LOG = '[NLM NotebookSwitcherModal]';
  const CACHE_KEY = 'nlm_notebooks_cache_v1';
  const CACHE_TTL_MS = 2 * 60 * 1000;
  const INITIAL_RENDER_LIMIT = 80;

  let cachedNotebooks = null;
  let cachedUpdatedAt = 0;
  let isRefreshing = false;
  let isExpanded = false;
  let activeOverlay = null;
  let selectedIndex = 0;
  let filteredList = [];

  function readPersistedCache() {
    return new Promise((resolve) => {
      try {
        if (!chrome?.storage?.local) return resolve(null);
        chrome.storage.local.get(CACHE_KEY, (res) => {
          const entry = res?.[CACHE_KEY];
          resolve(entry && Array.isArray(entry.list) ? entry : null);
        });
      } catch (_) { resolve(null); }
    });
  }

  function writePersistedCache(list, updatedAt = Date.now()) {
    try {
      if (!chrome?.storage?.local) return;
      chrome.storage.local.set({ [CACHE_KEY]: { list, updatedAt } });
    } catch (_) {}
  }

  function getCurrentNotebookId() {
    const match = window.location.pathname.match(/\/notebook\/([a-zA-Z0-9_-]+)/);
    return match ? match[1] : null;
  }

  function escapeHtml(str) {
    if (NLM.DOM?.escapeHtml) return NLM.DOM.escapeHtml(str);
    return (str || '').replace(/[&<>"']/g, m => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[m]));
  }

  function buildModalHtml() {
    return `
      <div class="nlm-switcher-modal" role="dialog" aria-modal="true" aria-label="切换笔记本">
        <div class="nlm-switcher-header">
          <div class="nlm-switcher-search-box">
            <span class="nlm-switcher-search-icon">🔍</span>
            <input type="search" class="nlm-switcher-search-input" id="nlm-switcher-search-input" placeholder="搜索笔记本标题、来源名称... (按 ↑↓ 选择，Enter 打开，Esc 退出)" autocomplete="off">
            <button type="button" class="nlm-switcher-clear-btn" id="nlm-switcher-clear-btn" style="display:none" title="清空搜索">✕</button>
          </div>
          <div class="nlm-switcher-header-actions">
            <button type="button" class="nlm-switcher-action-btn" id="nlm-switcher-refresh-btn" title="立即从云端同步最新列表">
              <span>🔄</span>
            </button>
            <button type="button" class="nlm-switcher-action-btn nlm-switcher-create-btn" id="nlm-switcher-create-btn" title="新建空白笔记本">
              <span>➕</span>
              <span>新建</span>
            </button>
            <a href="/" class="nlm-switcher-action-btn" id="nlm-switcher-home-btn" title="返回 NotebookLM 首页">
              <span>🏠</span>
              <span>主页</span>
            </a>
            <button type="button" class="nlm-switcher-close-btn" id="nlm-switcher-close-btn" title="关闭 (Esc)">✕</button>
          </div>
        </div>
        <div class="nlm-switcher-body">
          <div class="nlm-switcher-loading" id="nlm-switcher-loading">
            <div class="nlm-switcher-spinner"></div>
            <span>正在读取笔记本列表...</span>
          </div>
          <div class="nlm-switcher-list" id="nlm-switcher-list" style="display:none"></div>
          <div class="nlm-switcher-empty" id="nlm-switcher-empty" style="display:none">
            <span class="nlm-empty-icon">📭</span>
            <span class="nlm-empty-text">未找到匹配的笔记本</span>
            <button type="button" class="nlm-switcher-empty-create" id="nlm-switcher-empty-create">新建该名称的笔记本</button>
          </div>
        </div>
        <div class="nlm-switcher-footer">
          <div class="nlm-switcher-shortcuts">
            <span class="nlm-kbd">↑</span><span class="nlm-kbd">↓</span> 移动
            <span class="nlm-kbd">Enter</span> 打开
            <span class="nlm-kbd">Esc</span> 关闭
            <span class="nlm-tip">Alt+点击Logo直达主页</span>
          </div>
          <div class="nlm-switcher-count" id="nlm-switcher-count">共 0 个笔记本</div>
        </div>
      </div>
    `;
  }

  function updateSelectedClass() {
    if (!activeOverlay) return;
    const items = activeOverlay.querySelectorAll('.nlm-switcher-item');
    items.forEach((item, idx) => {
      if (idx === selectedIndex) {
        item.classList.add('selected');
        item.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      } else {
        item.classList.remove('selected');
      }
    });
  }

  function renderList(query = '') {
    if (!activeOverlay) return;
    const listEl = activeOverlay.querySelector('#nlm-switcher-list');
    const emptyEl = activeOverlay.querySelector('#nlm-switcher-empty');
    const loadingEl = activeOverlay.querySelector('#nlm-switcher-loading');
    const countEl = activeOverlay.querySelector('#nlm-switcher-count');
    const emptyCreateBtn = activeOverlay.querySelector('#nlm-switcher-empty-create');

    loadingEl.style.display = 'none';

    const currentId = getCurrentNotebookId();
    const q = query.trim().toLowerCase();
    const sourceList = cachedNotebooks || [];

    filteredList = [];
    sourceList.forEach(nb => {
      if (!q) {
        nb._matchedSource = null;
        filteredList.push(nb);
        return;
      }
      const titleMatches = (nb.title || '').toLowerCase().includes(q);
      const matchedSource = (nb.sourceTitles || []).find(st => st.toLowerCase().includes(q));
      if (titleMatches || matchedSource) {
        nb._matchedSource = matchedSource || null;
        filteredList.push(nb);
      }
    });

    countEl.textContent = `共 ${filteredList.length} 个笔记本${isRefreshing ? ' · 同步中...' : ''}`;

    if (filteredList.length === 0) {
      listEl.style.display = 'none';
      emptyEl.style.display = 'flex';
      if (emptyCreateBtn) {
        emptyCreateBtn.textContent = q ? `➕ 新建名为「${query.trim()}」的笔记本` : '➕ 新建笔记本';
      }
      return;
    }

    emptyEl.style.display = 'none';
    listEl.style.display = 'flex';

    if (selectedIndex >= filteredList.length) selectedIndex = 0;
    if (selectedIndex < 0) selectedIndex = 0;

    const visibleList = (!q && !isExpanded && filteredList.length > INITIAL_RENDER_LIMIT)
      ? filteredList.slice(0, INITIAL_RENDER_LIMIT)
      : filteredList;

    const rowsHtml = visibleList.map((nb, idx) => {
      const isCurrent = (nb.id === currentId);
      const isSelected = (idx === selectedIndex);
      const titleEsc = escapeHtml(nb.title || '未命名笔记本');
      const icon = nb.icon || '📓';
      const sourceCount = nb.sourceCount || 0;
      const matchedSource = nb._matchedSource;

      return `
        <div class="nlm-switcher-item ${isCurrent ? 'current' : ''} ${isSelected ? 'selected' : ''}" data-id="${nb.id}" data-index="${idx}">
          <span class="nlm-switcher-item-icon">${icon}</span>
          <div class="nlm-switcher-item-content">
            <div class="nlm-switcher-item-title">${titleEsc}</div>
            ${matchedSource ? `<div class="nlm-switcher-item-match-source">↳ 📄 来源匹配: <mark>${escapeHtml(matchedSource)}</mark></div>` : ''}
            <div class="nlm-switcher-item-meta">
              <span class="nlm-switcher-item-sources">${sourceCount} 篇来源</span>
              ${isCurrent ? '<span class="nlm-switcher-item-badge">当前</span>' : ''}
            </div>
          </div>
          <span class="nlm-switcher-item-arrow">➔</span>
        </div>
      `;
    }).join('');

    const moreHtml = (!q && !isExpanded && filteredList.length > INITIAL_RENDER_LIMIT)
      ? `<button type="button" id="nlm-switcher-expand-btn" style="margin:6px auto;padding:6px 14px;border:1px solid #dadce0;border-radius:14px;background:#f8f9fa;color:#1a73e8;font-size:12px;cursor:pointer;">展开剩余 ${filteredList.length - INITIAL_RENDER_LIMIT} 个笔记本</button>`
      : '';
    listEl.innerHTML = rowsHtml + moreHtml;
  }

  function openNotebook(notebookId, openInNewTab = false) {
    if (!notebookId) return;
    const currentId = getCurrentNotebookId();

    if (notebookId === currentId) {
      if (NLM.DOM?.showToast) {
        NLM.DOM.showToast('已在当前笔记本中', window.innerWidth / 2, 80);
      }
      close();
      return;
    }

    const targetUrl = `/notebook/${notebookId}`;
    if (openInNewTab) {
      window.open(targetUrl, '_blank');
    } else {
      window.location.href = targetUrl;
    }
    close();
  }

  async function createAndOpenNotebook(customTitle) {
    const title = customTitle || prompt('请输入新笔记本名称：', '新笔记本');
    if (!title || !title.trim()) return;

    if (NLM.DOM?.showToast) {
      NLM.DOM.showToast(`⌛ 正在创建「${title.trim()}」...`, window.innerWidth / 2, 80, true);
    }

    try {
      const newId = await NLM.Rpc.createNotebook(title.trim());
      cachedNotebooks = null; // 清空缓存
      window.location.href = `/notebook/${newId}`;
    } catch (err) {
      console.error(LOG, '创建笔记本失败:', err);
      alert(`创建失败: ${err.message || '网络或接口异常'}`);
    }
  }

  function handleKeydown(e) {
    if (!activeOverlay) return;

    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filteredList.length > 0) {
        selectedIndex = (selectedIndex + 1) % filteredList.length;
        updateSelectedClass();
      }
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filteredList.length > 0) {
        selectedIndex = (selectedIndex - 1 + filteredList.length) % filteredList.length;
        updateSelectedClass();
      }
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      if (filteredList.length > 0 && filteredList[selectedIndex]) {
        openNotebook(filteredList[selectedIndex].id, e.ctrlKey || e.metaKey);
      } else {
        const input = activeOverlay.querySelector('#nlm-switcher-search-input');
        const q = input?.value?.trim();
        if (q) createAndOpenNotebook(q);
      }
    }
  }

  async function loadData(forceRefresh = false) {
    const getQuery = () => activeOverlay?.querySelector('#nlm-switcher-search-input')?.value || '';
    if (!cachedNotebooks) {
      const persisted = await readPersistedCache();
      if (persisted?.list?.length) {
        cachedNotebooks = persisted.list;
        cachedUpdatedAt = persisted.updatedAt || 0;
        renderList(getQuery());
      }
    } else {
      renderList(getQuery());
    }

    const isFresh = cachedNotebooks && (Date.now() - cachedUpdatedAt < CACHE_TTL_MS);
    if (!forceRefresh && isFresh) return;
    if (isRefreshing) return;

    isRefreshing = true;
    if (cachedNotebooks && activeOverlay) renderList(getQuery());
    try {
      const list = await NLM.Rpc.listNotebooks();
      cachedNotebooks = list || [];
      cachedUpdatedAt = Date.now();
      writePersistedCache(cachedNotebooks, cachedUpdatedAt);
      isRefreshing = false;
      if (activeOverlay) renderList(getQuery());
    } catch (err) {
      isRefreshing = false;
      console.error(LOG, '获取笔记本列表失败:', err);
      if (cachedNotebooks && activeOverlay) {
        renderList(getQuery());
        return;
      }
      if (activeOverlay) {
        const loadingEl = activeOverlay.querySelector('#nlm-switcher-loading');
        if (loadingEl) {
          const isContextInvalidated = err.message && (
            err.message.includes('Extension context invalidated') ||
            err.message.includes('EXTENSION_CONTEXT_INVALIDATED')
          );
          if (isContextInvalidated) {
            loadingEl.innerHTML = `
              <div style="display:flex;flex-direction:column;align-items:center;gap:10px;padding:16px;text-align:center;">
                <span style="font-size:24px;">⚠️</span>
                <span style="color:#ef4444;font-size:14px;font-weight:500;">插件已在后台重载，当前页面需刷新以建立连接</span>
                <button type="button" class="nlm-switcher-empty-create" id="nlm-switcher-reload-btn" style="margin-top:6px;cursor:pointer;">🔄 立即刷新页面</button>
              </div>
            `;
            const reloadBtn = loadingEl.querySelector('#nlm-switcher-reload-btn');
            if (reloadBtn) reloadBtn.onclick = () => window.location.reload();
          } else {
            loadingEl.innerHTML = `<span style="color:#ef4444;">❌ 加载失败: ${escapeHtml(err.message)}</span>`;
          }
        }
      }
    }
  }

  function bindModalEvents(overlay) {
    const searchInput = overlay.querySelector('#nlm-switcher-search-input');
    const clearBtn = overlay.querySelector('#nlm-switcher-clear-btn');
    const closeBtn = overlay.querySelector('#nlm-switcher-close-btn');
    const refreshBtn = overlay.querySelector('#nlm-switcher-refresh-btn');
    const createBtn = overlay.querySelector('#nlm-switcher-create-btn');
    const emptyCreateBtn = overlay.querySelector('#nlm-switcher-empty-create');
    const listEl = overlay.querySelector('#nlm-switcher-list');

    closeBtn.onclick = () => close();
    overlay.onclick = (e) => { if (e.target === overlay) close(); };
    if (refreshBtn) refreshBtn.onclick = () => loadData(true);

    listEl.addEventListener('mouseover', (e) => {
      const item = e.target.closest('.nlm-switcher-item');
      if (!item) return;
      const idx = parseInt(item.dataset.index, 10);
      if (!Number.isNaN(idx) && idx !== selectedIndex) {
        selectedIndex = idx;
        updateSelectedClass();
      }
    });
    listEl.addEventListener('click', (e) => {
      if (e.target.closest('#nlm-switcher-expand-btn')) {
        isExpanded = true;
        renderList(searchInput.value);
        return;
      }
      const item = e.target.closest('.nlm-switcher-item');
      if (item) openNotebook(item.dataset.id, e.ctrlKey || e.metaKey);
    });

    searchInput.oninput = () => {
      const val = searchInput.value;
      clearBtn.style.display = val ? 'flex' : 'none';
      selectedIndex = 0;
      renderList(val);
    };

    clearBtn.onclick = () => {
      searchInput.value = '';
      clearBtn.style.display = 'none';
      selectedIndex = 0;
      renderList('');
      searchInput.focus();
    };

    createBtn.onclick = () => createAndOpenNotebook();
    emptyCreateBtn.onclick = () => {
      const q = searchInput.value.trim();
      createAndOpenNotebook(q);
    };

    window.addEventListener('keydown', handleKeydown, true);
  }

  function show() {
    if (activeOverlay) {
      const input = activeOverlay.querySelector('#nlm-switcher-search-input');
      input?.focus();
      return;
    }

    const overlay = document.createElement('div');
    overlay.className = 'nlm-switcher-overlay';
    overlay.id = 'nlm-notebook-switcher-overlay';
    overlay.innerHTML = buildModalHtml();

    document.body.appendChild(overlay);
    activeOverlay = overlay;
    selectedIndex = 0;
    isExpanded = false;

    bindModalEvents(overlay);

    const input = overlay.querySelector('#nlm-switcher-search-input');
    setTimeout(() => input?.focus(), 50);

    loadData();
  }

  function close() {
    if (activeOverlay) {
      window.removeEventListener('keydown', handleKeydown, true);
      activeOverlay.remove();
      activeOverlay = null;
    }
  }

  function isOpen() {
    return !!activeOverlay;
  }

  return {
    show,
    close,
    isOpen,
    refresh: () => {
      cachedUpdatedAt = 0;
      if (cachedNotebooks) writePersistedCache(cachedNotebooks, 0);
    }
  };
})();
