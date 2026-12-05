/**
 * GN Clipper - Notebook Selector Modal (添加到笔记本选择器)
 * 职责：对标 NotebookClipper Figure 1 原生交互，呈现用户笔记本列表、容量额度、实时搜索与一键直存
 */

var GNNotebookSelectorModal = (() => {
  let modalOverlay = null;
  let currentPayload = null;
  let allNotebooks = [];

  function escapeHtml(str) {
    if (!str) return '';
    return str.replace(/[&<>'"]/g, tag => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
    }[tag] || tag));
  }

  function renderNotebookList(filterText = '') {
    if (!modalOverlay) return;
    const listEl = modalOverlay.querySelector('.gn-nb-list');

    if (allNotebooks.length === 0) {
      listEl.innerHTML = `
        <div class="gn-nb-empty-state">
          <div style="font-size:32px;margin-bottom:8px;">🔒</div>
          <div style="font-weight:600;font-size:14px;color:#374151;margin-bottom:4px;">未检测到已登录的笔记本</div>
          <div style="font-size:12px;color:#6b7280;margin-bottom:14px;line-height:1.5;">请先在浏览器中登录 Google NotebookLM</div>
          <button class="gn-nb-btn-open-nlm">🌐 登录 NotebookLM</button>
        </div>
      `;
      const btnOpen = listEl.querySelector('.gn-nb-btn-open-nlm');
      if (btnOpen) {
        btnOpen.onclick = () => {
          chrome.runtime.sendMessage({ action: 'GN_OPEN_TAB', url: 'https://notebooklm.google.com/' });
        };
      }
      return;
    }

    const q = filterText.trim().toLowerCase();
    const filtered = allNotebooks.filter(nb => nb.title.toLowerCase().includes(q));

    if (filtered.length === 0) {
      listEl.innerHTML = '<div style="text-align:center;padding:24px;color:#9ca3af;font-size:13px;">未找到匹配的笔记本</div>';
      return;
    }

    listEl.innerHTML = filtered.map(nb => {
      const used = nb.sourceCount || 0;
      const max = nb.maxSources || 50;
      const isFull = used >= max;
      return `
        <div class="gn-nb-item" data-id="${nb.id}">
          <span class="gn-nb-item-icon">${nb.icon || '📓'}</span>
          <div class="gn-nb-item-details">
            <div class="gn-nb-item-title" title="${escapeHtml(nb.title)}">${escapeHtml(nb.title)}</div>
            <div class="gn-nb-item-sources">${used}/${max} sources</div>
          </div>
          <span class="gn-nb-item-badge ${isFull ? 'full' : ''}">${isFull ? '已满' : `余 ${max - used}`}</span>
        </div>
      `;
    }).join('');
  }

  async function handleNotebookSelected(notebook) {
    const listEl = modalOverlay.querySelector('.gn-nb-list');
    listEl.innerHTML = `
      <div class="gn-nb-loading-state">
        <div class="gn-nb-spinner"></div>
        <span>正在添加到《${escapeHtml(notebook.title)}》...</span>
      </div>
    `;

    // 检查是单项还是批量导入
    if (currentPayload?.type === 'youtube_batch') {
      const items = currentPayload.items || [];
      const used = notebook.sourceCount || 0;
      const remainingSlots = Math.max(0, 50 - used);

      if (items.length <= remainingSlots) {
        // 容量足够，直接全量导入
        await executeDirectBatchImport(notebook, items);
        finishWithSuccess(`✓ 成功添加 ${items.length} 个视频至《${notebook.title}》！`);
      } else {
        // 超出容量，引导进入批量筛选器（预设上限为剩余空位）
        close();
        if (typeof GNYoutubeBatchModal !== 'undefined') {
          GNYoutubeBatchModal.open(items, currentPayload.contextTitle);
        }
      }
    } else {
      // 单篇剪藏（网页、YouTube 视频/Short、X 推文等）
      await executeSingleItemImport(notebook, currentPayload);
      finishWithSuccess(`✓ 已成功保存到《${notebook.title}》！`);
    }
  }

  async function executeSingleItemImport(notebook, payload) {
    if (typeof GNNotebookCache !== 'undefined') {
      await GNNotebookCache.incrementSourceCount(notebook.id, 1);
    }

    if (typeof NLMBridge !== 'undefined') {
      const tab = NLMBridge.findNotebookLMTab ? await NLMBridge.findNotebookLMTab() : null;
      const tabId = tab ? tab.id : null;
      if (payload.type === 'youtube_video' || payload.isYouTube) {
        await NLMBridge.sendBatchYouTubeToNotebookLM(tabId, [{ title: payload.title, url: payload.url }]);
      } else {
        await NLMBridge.sendToNotebookLM(tabId, payload.title, payload.markdown || payload.content || payload.url);
      }
      return;
    }

    // 降级：未打开 NotebookLM 时复制链接并提示
    if (payload.url) {
      await navigator.clipboard.writeText(payload.url);
    }
  }

  async function executeDirectBatchImport(notebook, items) {
    if (typeof GNNotebookCache !== 'undefined') {
      await GNNotebookCache.incrementSourceCount(notebook.id, items.length);
    }

    if (typeof NLMBridge !== 'undefined' && NLMBridge.sendBatchYouTubeToNotebookLM) {
      const tab = NLMBridge.findNotebookLMTab ? await NLMBridge.findNotebookLMTab() : null;
      await NLMBridge.sendBatchYouTubeToNotebookLM(tab?.id || null, items);
    }
  }

  function finishWithSuccess(msg) {
    if (!modalOverlay) return;
    const dialog = modalOverlay.querySelector('.gn-nb-dialog');
    dialog.innerHTML = `
      <div style="padding: 36px 20px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 12px;">
        <span style="font-size: 38px;">🎉</span>
        <div style="font-size: 15px; font-weight: 700; color: #111827;">${escapeHtml(msg)}</div>
      </div>
    `;
    setTimeout(() => close(), 1400);
  }

  function bindEvents(dialog) {
    const searchInput = dialog.querySelector('.gn-nb-search-input');
    searchInput.addEventListener('input', (e) => {
      renderNotebookList(e.target.value);
    });

    dialog.querySelector('.gn-nb-close').onclick = close;

    const listEl = dialog.querySelector('.gn-nb-list');
    listEl.addEventListener('click', (e) => {
      const itemEl = e.target.closest('.gn-nb-item');
      if (!itemEl) return;
      const nbId = itemEl.dataset.id;
      const targetNb = allNotebooks.find(n => n.id === nbId);
      if (targetNb) handleNotebookSelected(targetNb);
    });

    const btnNew = dialog.querySelector('.gn-nb-btn-new');
    const createBox = dialog.querySelector('.gn-nb-create-box');
    const createInput = dialog.querySelector('.gn-nb-create-input');

    btnNew.onclick = () => {
      btnNew.style.display = 'none';
      createBox.style.display = 'flex';
      createInput.focus();
    };

    dialog.querySelector('.gn-nb-btn-cancel').onclick = () => {
      createBox.style.display = 'none';
      btnNew.style.display = 'block';
    };

    dialog.querySelector('.gn-nb-btn-confirm').onclick = async () => {
      const title = createInput.value.trim();
      if (!title) return;
      const newNb = await GNNotebookCache.addNotebook(title);
      allNotebooks.unshift(newNb);
      createBox.style.display = 'none';
      btnNew.style.display = 'block';
      createInput.value = '';
      renderNotebookList();
    };
  }

  async function open(payload) {
    close();
    currentPayload = payload || {};

    if (typeof GNNotebookCache !== 'undefined') {
      allNotebooks = await GNNotebookCache.getNotebooks();
    } else {
      allNotebooks = [];
    }

    modalOverlay = document.createElement('div');
    modalOverlay.className = 'gn-nb-overlay';
    modalOverlay.innerHTML = `
      <div class="gn-nb-dialog">
        <div class="gn-nb-header">
          <div class="gn-nb-header-title">
            <span class="gn-nb-logo">✨</span>
            <span>Add to Notebook</span>
          </div>
          <button class="gn-nb-close">✕</button>
        </div>

        <div class="gn-nb-search-wrap">
          <span class="gn-nb-search-icon">🔍</span>
          <input type="text" class="gn-nb-search-input" placeholder="Search notebooks..." />
        </div>

        <div class="gn-nb-list">
          <div class="gn-nb-loading-state" style="padding: 36px 16px; text-align: center;">
            <div class="gn-nb-spinner"></div>
            <div style="font-size: 13px; color: #6b7280; margin-top: 10px;">正在获取笔记本列表...</div>
          </div>
        </div>

        <div class="gn-nb-footer">
          <button class="gn-nb-btn-new">+ New notebook</button>
          <div class="gn-nb-create-box">
            <input type="text" class="gn-nb-create-input" placeholder="输入新笔记本名称..." />
            <div class="gn-nb-create-btns">
              <button class="gn-nb-btn-cancel">取消</button>
              <button class="gn-nb-btn-confirm">创建</button>
            </div>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(modalOverlay);
    modalOverlay.onclick = (e) => { if (e.target === modalOverlay) close(); };

    const dialog = modalOverlay.querySelector('.gn-nb-dialog');
    bindEvents(dialog);

    if (allNotebooks && allNotebooks.length > 0) {
      renderNotebookList();
    }

    // 后台原生 RPC 直接拉取，无需等待探测
    if (typeof GNNotebookCache !== 'undefined' && GNNotebookCache.fetchRemoteNotebooks) {
      GNNotebookCache.fetchRemoteNotebooks().then(updated => {
        if (updated && updated.length > 0) {
          allNotebooks = updated;
          renderNotebookList(dialog.querySelector('.gn-nb-search-input').value);
        } else {
          renderNotebookList();
        }
      });
    }
  }

  function close() {
    if (modalOverlay) {
      modalOverlay.remove();
      modalOverlay = null;
    }
  }

  return { open, close };
})();

if (typeof window !== 'undefined') {
  window.GNNotebookSelectorModal = GNNotebookSelectorModal;
}
