/**
 * GN Clipper - YouTube Batch Modal
 * 职责：负责 YouTube 批量嗅探筛选模态框的 UI 渲染、搜索过滤、排序与数量限定选择
 */

var GNYoutubeBatchModal = (() => {
  let modalOverlay = null;
  let allVideos = [];
  let existingTitles = new Set();
  let currentSort = 'default';
  let searchQuery = '';
  const selectedIds = new Set();

  function escapeHtml(str) {
    if (!str) return '';
    return str.replace(/[&<>'"]/g, tag => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
    }[tag] || tag));
  }

  function showToast(text, duration = 2200) {
    if (!modalOverlay) return;
    const old = modalOverlay.querySelector('.gn-toast');
    if (old) old.remove();

    const toast = document.createElement('div');
    toast.className = 'gn-toast';
    toast.innerText = text;
    modalOverlay.querySelector('.gn-batch-dialog').appendChild(toast);
    setTimeout(() => { if (toast.isConnected) toast.remove(); }, duration);
  }

  function getSortedAndFilteredVideos() {
    let list = [...allVideos];
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter(v => v.title.toLowerCase().includes(q));
    }

    if (currentSort === 'newest') {
      list.sort((a, b) => b.timestamp - a.timestamp);
    } else if (currentSort === 'oldest') {
      list.sort((a, b) => a.timestamp - b.timestamp);
    } else if (currentSort === 'title') {
      list.sort((a, b) => a.title.localeCompare(b.title));
    }
    return list;
  }

  function updateStatusBanner() {
    if (!modalOverlay) return;
    const countEl = modalOverlay.querySelector('.gn-select-counter b');
    const quotaWarnEl = modalOverlay.querySelector('.gn-quota-warning');
    const dupCountEl = modalOverlay.querySelector('.gn-duplicate-counter');
    const btnCopy = modalOverlay.querySelector('#gnBtnCopySelected');
    const btnPush = modalOverlay.querySelector('#gnBtnPushNLM');

    const selCount = selectedIds.size;
    if (countEl) countEl.innerText = selCount;

    if (quotaWarnEl) {
      quotaWarnEl.style.display = selCount > 50 ? 'inline-block' : 'none';
    }

    let dupCount = 0;
    allVideos.forEach(v => {
      if (existingTitles.has(v.title) || existingTitles.has(v.url)) dupCount++;
    });
    if (dupCountEl) {
      dupCountEl.innerText = dupCount > 0 ? `(已有 ${dupCount} 个在当前笔记本)` : '';
    }

    const disabled = selCount === 0;
    if (btnCopy) {
      btnCopy.disabled = disabled;
      btnCopy.innerText = `📋 复制选中链接 (${selCount})`;
    }
    if (btnPush) {
      btnPush.disabled = disabled;
      btnPush.innerText = `🚀 导入到 NotebookLM (${selCount})`;
    }
  }

  function renderVideoItem(v, displayIndex) {
    const isChecked = selectedIds.has(v.id);
    const isDup = existingTitles.has(v.title) || existingTitles.has(v.url);

    return `
      <div class="gn-video-item ${isChecked ? 'selected' : ''} ${isDup ? 'duplicate' : ''}" data-id="${v.id}">
        <input type="checkbox" class="gn-item-cb" ${isChecked ? 'checked' : ''} />
        <span class="gn-item-index">#${displayIndex}</span>
        <div class="gn-item-thumb-wrap">
          <img src="${v.thumbnail}" class="gn-item-thumb" loading="lazy" alt="" />
          ${v.duration ? `<span class="gn-item-duration">${v.duration}</span>` : ''}
        </div>
        <div class="gn-item-info">
          <div class="gn-item-title" title="${escapeHtml(v.title)}">
            <a href="${v.url}" target="_blank" onclick="event.stopPropagation()">${escapeHtml(v.title)}</a>
          </div>
          <div class="gn-item-meta">
            ${v.relativeTime ? `<span>📅 ${v.relativeTime}</span>` : ''}
            ${v.views ? `<span>👁️ ${v.views}</span>` : ''}
            ${isDup ? `<span class="gn-badge-dup">已在笔记本中</span>` : ''}
          </div>
        </div>
      </div>
    `;
  }

  function renderList() {
    if (!modalOverlay) return;
    const container = modalOverlay.querySelector('.gn-video-list');
    const displayList = getSortedAndFilteredVideos();

    if (displayList.length === 0) {
      container.innerHTML = '<div style="text-align:center;padding:40px;color:#9ca3af;">没有匹配的视频</div>';
      updateStatusBanner();
      return;
    }

    container.innerHTML = displayList.map((v, i) => renderVideoItem(v, i + 1)).join('');
    updateStatusBanner();
  }

  function selectFirstN(n) {
    selectedIds.clear();
    const currentList = getSortedAndFilteredVideos();
    const target = Math.min(n, currentList.length);
    for (let i = 0; i < target; i++) {
      selectedIds.add(currentList[i].id);
    }
    renderList();
    showToast(`已选中前 ${target} 个视频`);
  }

  function bindListEvents(container) {
    container.addEventListener('click', (e) => {
      const itemEl = e.target.closest('.gn-video-item');
      if (!itemEl) return;
      const id = itemEl.dataset.id;
      const cb = itemEl.querySelector('.gn-item-cb');

      if (e.target !== cb) {
        cb.checked = !cb.checked;
      }
      if (cb.checked) {
        selectedIds.add(id);
        itemEl.classList.add('selected');
      } else {
        selectedIds.delete(id);
        itemEl.classList.remove('selected');
      }
      updateStatusBanner();
    });
  }

  function bindToolbarEvents(dialog) {
    const searchInput = dialog.querySelector('.gn-search-input');
    const sortSelect = dialog.querySelector('.gn-sort-select');

    searchInput.addEventListener('input', (e) => {
      searchQuery = e.target.value;
      renderList();
    });

    sortSelect.addEventListener('change', (e) => {
      currentSort = e.target.value;
      renderList();
    });

    dialog.querySelector('#gnBtnSelect10').onclick = () => selectFirstN(10);
    dialog.querySelector('#gnBtnSelect20').onclick = () => selectFirstN(20);
    dialog.querySelector('#gnBtnSelect50').onclick = async () => {
      if (allVideos.length < 50 && typeof GNYoutubeSniffer !== 'undefined') {
        showToast('正在向下滚动嗅探至 50 个视频...');
        allVideos = await GNYoutubeSniffer.autoScrollToLoad(50);
      }
      selectFirstN(50);
    };

    dialog.querySelector('#gnBtnSelectAll').onclick = () => {
      const currentList = getSortedAndFilteredVideos();
      currentList.forEach(v => selectedIds.add(v.id));
      renderList();
      showToast(`已全选 ${currentList.length} 个视频`);
    };

    dialog.querySelector('#gnBtnSelectClear').onclick = () => {
      selectedIds.clear();
      renderList();
      showToast('已清空选择');
    };

    const customInput = dialog.querySelector('.gn-custom-limit-input');
    dialog.querySelector('#gnBtnCustomApply').onclick = () => {
      const n = parseInt(customInput.value, 10) || 50;
      selectFirstN(n);
    };
  }

  function copySelectedUrls() {
    const urls = [];
    allVideos.forEach(v => {
      if (selectedIds.has(v.id)) urls.push(v.url);
    });
    if (urls.length === 0) return;

    navigator.clipboard.writeText(urls.join('\n')).then(() => {
      showToast(`✓ 已复制 ${urls.length} 个视频链接到剪贴板！`);
    });
  }

  function downloadSelectedAsMarkdown() {
    const lines = [`# YouTube 视频批量导出 (${selectedIds.size} 项)`, ''];
    allVideos.forEach((v, idx) => {
      if (selectedIds.has(v.id)) {
        lines.push(`${idx + 1}. [${v.title}](${v.url}) ${v.duration ? `(${v.duration})` : ''}`);
      }
    });
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `YouTube_Batch_${Date.now()}.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('✓ 已导出 Markdown 文档');
  }

  async function pushSelectedToNotebookLM() {
    const urls = [];
    allVideos.forEach(v => {
      if (selectedIds.has(v.id)) urls.push({ title: v.title, url: v.url });
    });
    if (urls.length === 0) return;

    showToast(`正在向 NotebookLM 传输 ${urls.length} 个视频...`);
    chrome.runtime.sendMessage({
      action: 'GN_PUSH_BATCH_YOUTUBE',
      items: urls
    }, (res) => {
      if (res && res.success) {
        showToast(`✓ 已成功加入 NotebookLM 导入队列！`);
      } else {
        copySelectedUrls();
        showToast(`已复制链接，请在 NotebookLM 标签页中粘贴`);
      }
    });
  }

  function open(videos = [], contextTitle = '') {
    close();
    allVideos = [...videos];
    selectedIds.clear();
    existingTitles.clear();

    // 默认智能选择前 50 个（用户最迫切的高频场景）
    const initialLimit = Math.min(50, allVideos.length);
    for (let i = 0; i < initialLimit; i++) {
      selectedIds.add(allVideos[i].id);
    }

    // 协同模式：探测已打开的笔记本并自动查重
    if (typeof NLMBridge !== 'undefined' && NLMBridge.findNotebookLMTab) {
      NLMBridge.findNotebookLMTab().then(tab => {
        if (!tab) return;
        NLMBridge.getExistingSources(tab.id).then(sources => {
          if (sources && sources.length > 0) {
            sources.forEach(t => existingTitles.add(t));
            allVideos.forEach(v => {
              if (existingTitles.has(v.title) || existingTitles.has(v.url)) {
                selectedIds.delete(v.id);
              }
            });
            renderList();
          }
        });
      });
    }

    modalOverlay = document.createElement('div');
    modalOverlay.className = 'gn-modal-overlay';
    modalOverlay.innerHTML = `
      <div class="gn-batch-dialog">
        <div class="gn-modal-header">
          <div class="gn-modal-title-wrap">
            <span class="gn-modal-title-icon">📺</span>
            <div>
              <h3 class="gn-modal-title">YouTube 批量嗅探与筛选</h3>
              <div class="gn-modal-subtitle">${escapeHtml(contextTitle || '播放列表 / 频道视频')}</div>
            </div>
          </div>
          <button class="gn-btn-close" id="gnModalClose">✕</button>
        </div>

        <div class="gn-toolbar">
          <div class="gn-search-sort-row">
            <div class="gn-search-box">
              <span class="gn-search-icon">🔍</span>
              <input type="text" class="gn-search-input" placeholder="搜索过滤视频标题..." />
            </div>
            <select class="gn-sort-select">
              <option value="default">默认页面顺序</option>
              <option value="newest">最新发布优先</option>
              <option value="oldest">最早发布优先</option>
              <option value="title">按标题 (A-Z)</option>
            </select>
          </div>

          <div class="gn-quick-select-row">
            <div class="gn-btn-group">
              <span class="gn-quick-label">数量限定:</span>
              <button class="gn-btn-chip" id="gnBtnSelect10">前 10 个</button>
              <button class="gn-btn-chip" id="gnBtnSelect20">前 20 个</button>
              <button class="gn-btn-chip primary" id="gnBtnSelect50">前 50 个 (单本上限)</button>
              <input type="number" class="gn-custom-limit-input" value="50" min="1" max="500" />
              <button class="gn-btn-chip" id="gnBtnCustomApply">确定</button>
            </div>
            <div class="gn-btn-group">
              <button class="gn-btn-chip" id="gnBtnSelectAll">全选</button>
              <button class="gn-btn-chip" id="gnBtnSelectClear">清空</button>
            </div>
          </div>
        </div>

        <div class="gn-status-banner">
          <span class="gn-select-counter">已选: <b>0</b> / ${allVideos.length} 个视频</span>
          <span class="gn-duplicate-counter"></span>
          <span class="gn-quota-warning">⚠️ 超过 50 个，NotebookLM 单本上限为 50 个来源</span>
        </div>

        <div class="gn-video-list"></div>

        <div class="gn-modal-footer">
          <div class="gn-footer-left">
            <button class="gn-btn gn-btn-secondary" id="gnBtnScrollMore">⚡ 嗅探更多 (向下滚动)</button>
            <button class="gn-btn gn-btn-secondary" id="gnBtnDownloadMd">📥 导出 Markdown</button>
          </div>
          <div class="gn-footer-right">
            <button class="gn-btn gn-btn-secondary" id="gnBtnCopySelected">📋 复制选中链接</button>
            <button class="gn-btn gn-btn-primary" id="gnBtnPushNLM">🚀 导入到 NotebookLM</button>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(modalOverlay);

    modalOverlay.querySelector('#gnModalClose').onclick = close;
    modalOverlay.onclick = (e) => { if (e.target === modalOverlay) close(); };

    modalOverlay.querySelector('#gnBtnScrollMore').onclick = async () => {
      showToast('正在向下滚动嗅探更多视频...');
      allVideos = await GNYoutubeSniffer.autoScrollToLoad(allVideos.length + 30);
      renderList();
    };

    modalOverlay.querySelector('#gnBtnDownloadMd').onclick = downloadSelectedAsMarkdown;
    modalOverlay.querySelector('#gnBtnCopySelected').onclick = copySelectedUrls;
    modalOverlay.querySelector('#gnBtnPushNLM').onclick = pushSelectedToNotebookLM;

    const dialog = modalOverlay.querySelector('.gn-batch-dialog');
    bindToolbarEvents(dialog);
    bindListEvents(modalOverlay.querySelector('.gn-video-list'));

    renderList();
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
  window.GNYoutubeBatchModal = GNYoutubeBatchModal;
}
