/**
 * NLM Enhancer - 网页剪藏笔记本选择器 (picker/picker.js)
 * 职责：右键发送网页/链接/划词时弹出，支持新建笔记本或筛选已有笔记本直存
 */
(() => {
  const CACHE_KEY = 'nlm_notebooks_cache_v1';
  const CACHE_TTL_MS = 2 * 60 * 1000;
  const PENDING_KEY = 'nlm_pending_clip_v1';
  const INITIAL_RENDER_LIMIT = 80;

  let payload = null;
  let notebooks = [];
  let filtered = [];
  let activeIndex = 0;
  let lastNotebookId = '';
  let showAll = false;
  let isBusy = false;
  let autoCloseTimer = null;

  const esc = (str) => (window.NLM?.DOM?.escapeHtml ? window.NLM.DOM.escapeHtml(str) : String(str || ''));
  const el = (id) => document.getElementById(id);

  function setStatus(type, text, actionLabel, onAction) {
    const box = el('nlm-picker-status');
    if (!text) {
      box.hidden = true;
      box.innerHTML = '';
      return;
    }
    box.hidden = false;
    box.className = `picker-status ${type}`;
    box.innerHTML = `<span>${esc(text)}</span>`;
    if (actionLabel && typeof onAction === 'function') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'picker-status-action';
      btn.textContent = actionLabel;
      btn.onclick = onAction;
      box.appendChild(btn);
    }
  }

  function setBusy(busy) {
    isBusy = busy;
    el('nlm-picker-create-btn').disabled = busy;
    el('nlm-picker-refresh-btn').disabled = busy;
    el('nlm-picker-new-title').disabled = busy;
    el('nlm-picker-search').disabled = busy;
  }

  function sendRpc(method, args = []) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ action: 'NLM_EXEC_RPC', method, args }, (res) => {
        if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
        if (!res?.success) return reject(new Error(res?.error || '请求失败'));
        resolve(res.data);
      });
    });
  }

  function suggestNotebookTitle(data) {
    if (data?.title) return data.title.slice(0, 60);
    if (data?.url) {
      try {
        return new URL(data.url).hostname.replace(/^www\./, '');
      } catch (_) {}
    }
    return '网页剪藏笔记本';
  }

  function renderPreview(data) {
    const modeMap = { page: '当前网页', link: '链接', selection: '选中文本' };
    el('nlm-picker-mode-badge').textContent = modeMap[data.mode] || '当前网页';
    if (data.mode === 'selection') {
      el('nlm-picker-preview-title').textContent = (data.selectionText || '').slice(0, 140);
      el('nlm-picker-preview-sub').textContent = data.url || '';
      el('nlm-picker-selection-row').hidden = false;
      el('nlm-picker-source-title').value = (data.title ? `[摘录] ${data.title}` : '网页划词摘录').slice(0, 120);
    } else {
      el('nlm-picker-preview-title').textContent = data.title || data.url || '未知页面';
      el('nlm-picker-preview-sub').textContent = data.url || '';
      if (!data.url || !/^https?:\/\//i.test(data.url)) {
        setStatus('error', '当前页面 URL 不支持直接添加（仅支持 http/https 网页）');
        setBusy(true);
      }
    }
    el('nlm-picker-new-title').value = suggestNotebookTitle(data);
  }

  async function loadPendingPayload() {
    const sessionRes = chrome.storage.session
      ? await chrome.storage.session.get([PENDING_KEY]).catch(() => ({}))
      : {};
    let data = sessionRes[PENDING_KEY];
    if (!data) {
      const localRes = await chrome.storage.local.get([PENDING_KEY]);
      data = localRes[PENDING_KEY];
    }
    if (!data) {
      el('nlm-picker-preview-title').textContent = '未检测到待添加内容，请重新右键页面触发。';
      setBusy(true);
      return;
    }
    payload = data;
    renderPreview(data);
  }

  function sortNotebooks(list) {
    if (!lastNotebookId) return list;
    return [...list].sort((a, b) => (a.id === lastNotebookId ? -1 : b.id === lastNotebookId ? 1 : 0));
  }

  function renderEmptyList() {
    const listEl = el('nlm-picker-list');
    const q = el('nlm-picker-search').value.trim();
    if (q) {
      listEl.innerHTML = '<div class="picker-empty">未找到匹配的笔记本</div>';
      return;
    }
    listEl.innerHTML = `
      <div class="picker-empty">
        <div>暂无可用笔记本，或尚未登录 NotebookLM</div>
        <button type="button" class="picker-empty-btn" id="nlm-picker-login-btn">🌐 打开 NotebookLM 登录</button>
      </div>`;
    el('nlm-picker-login-btn').onclick = () => {
      chrome.runtime.sendMessage({ action: 'GN_OPEN_TAB', url: 'https://notebooklm.google.com/' });
    };
  }

  function renderList(query = '') {
    const q = query.trim().toLowerCase();
    const sorted = sortNotebooks(notebooks);
    filtered = q
      ? sorted.filter(nb => nb.title.toLowerCase().includes(q)
          || (Array.isArray(nb.sourceTitles) && nb.sourceTitles.some(s => s.toLowerCase().includes(q))))
      : sorted;

    el('nlm-picker-count').textContent = q
      ? `匹配 ${filtered.length} / ${notebooks.length} 个`
      : `共 ${notebooks.length} 个笔记本`;

    if (filtered.length === 0) {
      renderEmptyList();
      return;
    }

    if (activeIndex >= filtered.length) activeIndex = 0;
    const limit = q || showAll ? filtered.length : Math.min(filtered.length, INITIAL_RENDER_LIMIT);
    const slice = filtered.slice(0, limit);

    const html = slice.map((nb, idx) => `
      <div class="picker-item${idx === activeIndex ? ' active' : ''}" data-idx="${idx}" data-id="${esc(nb.id)}" role="option">
        <span class="picker-item-icon">${esc(nb.icon || '📓')}</span>
        <div class="picker-item-main">
          <div class="picker-item-title" title="${esc(nb.title)}">${esc(nb.title)}</div>
          <div class="picker-item-meta">${nb.sourceCount || 0} / ${nb.maxSources || 50} 篇来源</div>
        </div>
        ${nb.id === lastNotebookId ? '<span class="picker-badge-recent">最近使用</span>' : ''}
      </div>`).join('');

    const expandHtml = limit < filtered.length
      ? `<button type="button" class="picker-expand-btn" id="nlm-picker-expand-btn">展开剩余 ${filtered.length - limit} 个笔记本</button>`
      : '';
    el('nlm-picker-list').innerHTML = html + expandHtml;
  }

  async function loadNotebooks(forceRefresh = false) {
    const store = await chrome.storage.local.get([CACHE_KEY, 'nlm_last_notebook_id']);
    lastNotebookId = store.nlm_last_notebook_id || '';
    const cached = store[CACHE_KEY];
    if (Array.isArray(cached?.list) && cached.list.length > 0) {
      notebooks = cached.list;
      renderList(el('nlm-picker-search').value);
    }

    const isFresh = cached?.updatedAt && (Date.now() - cached.updatedAt < CACHE_TTL_MS);
    if (!forceRefresh && isFresh && notebooks.length > 0) return;

    el('nlm-picker-count').textContent = notebooks.length > 0 ? `共 ${notebooks.length} 个（同步中...）` : '正在拉取笔记本...';
    el('nlm-picker-refresh-btn').disabled = true;
    try {
      const list = await sendRpc('listNotebooks', []);
      notebooks = Array.isArray(list) ? list : [];
      await chrome.storage.local.set({
        [CACHE_KEY]: { list: notebooks, updatedAt: Date.now() },
        nlm_user_notebooks: notebooks
      });
      renderList(el('nlm-picker-search').value);
    } catch (err) {
      if (notebooks.length === 0) {
        setStatus('error', `拉取笔记本失败：${err.message}`, '去登录', () => {
          chrome.runtime.sendMessage({ action: 'GN_OPEN_TAB', url: 'https://notebooklm.google.com/' });
        });
        renderEmptyList();
      }
    } finally {
      el('nlm-picker-refresh-btn').disabled = isBusy;
    }
  }

  async function submitToNotebook(notebookId, notebookTitle) {
    if (!payload || isBusy) return;
    setBusy(true);
    setStatus('info', `正在添加到《${notebookTitle}》...`);
    try {
      if (payload.mode === 'selection') {
        const title = el('nlm-picker-source-title').value.trim() || '网页划词摘录';
        await sendRpc('addTextSource', [notebookId, title, payload.selectionText]);
      } else {
        await sendRpc('addUrls', [notebookId, [payload.url]]);
      }
      await chrome.storage.local.set({
        nlm_last_notebook_id: notebookId,
        nlm_last_notebook_title: notebookTitle
      });
      const openUrl = `https://notebooklm.google.com/notebook/${notebookId}`;
      setStatus('success', `✓ 已添加到《${notebookTitle}》`, '打开笔记本', () => {
        clearTimeout(autoCloseTimer);
        chrome.runtime.sendMessage({ action: 'GN_OPEN_TAB', url: openUrl });
        window.close();
      });
      autoCloseTimer = setTimeout(() => window.close(), 2000);
    } catch (err) {
      setBusy(false);
      setStatus('error', `添加失败：${err.message}`);
    }
  }

  async function handleCreateAndAdd() {
    if (!payload || isBusy) return;
    const title = el('nlm-picker-new-title').value.trim() || suggestNotebookTitle(payload);
    setBusy(true);
    setStatus('info', `正在创建《${title}》...`);
    try {
      const newId = await sendRpc('createNotebook', [title]);
      const store = await chrome.storage.local.get([CACHE_KEY]);
      if (store[CACHE_KEY]) {
        await chrome.storage.local.set({ [CACHE_KEY]: { ...store[CACHE_KEY], updatedAt: 0 } });
      }
      setBusy(false);
      await submitToNotebook(newId, title);
    } catch (err) {
      setBusy(false);
      setStatus('error', `创建笔记本失败：${err.message}`);
    }
  }

  function bindEvents() {
    const searchInput = el('nlm-picker-search');
    const clearBtn = el('nlm-picker-search-clear');
    const listEl = el('nlm-picker-list');

    el('nlm-picker-close-btn').onclick = () => window.close();
    el('nlm-picker-refresh-btn').onclick = () => loadNotebooks(true);
    el('nlm-picker-create-btn').onclick = handleCreateAndAdd;
    el('nlm-picker-new-title').onkeydown = (e) => {
      if (e.key === 'Enter') { e.preventDefault(); handleCreateAndAdd(); }
    };

    searchInput.oninput = () => {
      clearBtn.hidden = !searchInput.value;
      activeIndex = 0;
      renderList(searchInput.value);
    };
    clearBtn.onclick = () => {
      searchInput.value = '';
      clearBtn.hidden = true;
      activeIndex = 0;
      renderList('');
      searchInput.focus();
    };

    listEl.addEventListener('click', (e) => {
      if (e.target.closest('#nlm-picker-expand-btn')) {
        showAll = true;
        renderList(searchInput.value);
        return;
      }
      const item = e.target.closest('.picker-item');
      if (!item || isBusy) return;
      const nb = filtered[Number(item.dataset.idx)];
      if (nb) submitToNotebook(nb.id, nb.title);
    });

    listEl.addEventListener('mouseover', (e) => {
      const item = e.target.closest('.picker-item');
      if (!item) return;
      const idx = Number(item.dataset.idx);
      if (idx !== activeIndex) {
        listEl.querySelector('.picker-item.active')?.classList.remove('active');
        item.classList.add('active');
        activeIndex = idx;
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { window.close(); return; }
      if (document.activeElement === el('nlm-picker-new-title') || document.activeElement === el('nlm-picker-source-title')) return;
      if (e.key === 'ArrowDown' && filtered.length > 0) {
        e.preventDefault();
        activeIndex = (activeIndex + 1) % filtered.length;
        renderList(searchInput.value);
        listEl.querySelector('.picker-item.active')?.scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'ArrowUp' && filtered.length > 0) {
        e.preventDefault();
        activeIndex = (activeIndex - 1 + filtered.length) % filtered.length;
        renderList(searchInput.value);
        listEl.querySelector('.picker-item.active')?.scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter' && filtered[activeIndex] && !isBusy) {
        e.preventDefault();
        submitToNotebook(filtered[activeIndex].id, filtered[activeIndex].title);
      }
    });
  }

  document.addEventListener('DOMContentLoaded', async () => {
    bindEvents();
    await loadPendingPayload();
    el('nlm-picker-search').focus();
    loadNotebooks(false);
  });
})();
