/**
 * NLM Enhancer - 笔记本多向合并模态窗 (Notebook Merge Modal)
 * 职责：负责渲染笔记本聚合合并对话框、多选笔记本列表、输入合并后标题，并协调 RPC 流水线执行
 * 遵循 SRP 原则，独立于页面注入与列表管理
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.NotebookMergeModal = (() => {
  const LOG = '[NLM NotebookMergeModal]';

  function buildModalHtml(notebooks) {
    const itemsHtml = notebooks.map((nb, idx) => {
      const title = (nb.title || nb.name || '未命名笔记本').replace(/"/g, '&quot;');
      const sourceCount = nb.sourceCount || 0;
      return `
        <div class="nlm-merge-item" data-id="${nb.id}" data-title="${title.toLowerCase()}">
          <input type="checkbox" id="nlm-merge-cb-${idx}" class="nlm-merge-cb" data-id="${nb.id}">
          <label for="nlm-merge-cb-${idx}" class="nlm-merge-label">
            <span class="nlm-merge-icon">📓</span>
            <div class="nlm-merge-info">
              <span class="nlm-merge-title">${title}</span>
              <span class="nlm-merge-meta">${sourceCount} 篇来源</span>
            </div>
          </label>
        </div>
      `;
    }).join('');

    return `
      <div class="nlm-merge-modal">
        <div class="nlm-merge-header">
          <div class="nlm-merge-title-group">
            <span class="nlm-merge-title-icon">🔀</span>
            <span class="nlm-merge-modal-title">合并笔记本 (Merge Notebooks)</span>
          </div>
          <button class="nlm-merge-close-btn" type="button">✕</button>
        </div>
        <div class="nlm-merge-body">
          <div class="nlm-merge-intro">选择 2 个或以上笔记本，将它们的全部来源无损汇聚为一个全新的知识库：</div>
          <div class="nlm-merge-search-box">
            <input type="search" class="nlm-merge-search-input" placeholder="快速筛选待合并笔记本...">
          </div>
          <div class="nlm-merge-list">${itemsHtml}</div>
          <div class="nlm-merge-target-field">
            <label class="nlm-merge-target-label">合并后的新笔记本名称：</label>
            <input type="text" class="nlm-merge-target-input" value="合并知识库_${new Date().toISOString().slice(0, 10)}">
          </div>
          <div class="nlm-merge-status-msg" style="display:none;"></div>
        </div>
        <div class="nlm-merge-footer">
          <div class="nlm-merge-counter">已选 <strong id="nlm-merge-count">0</strong> 个笔记本</div>
          <div class="nlm-merge-actions">
            <button class="nlm-merge-cancel-btn" type="button">取消</button>
            <button class="nlm-merge-submit-btn" type="button" disabled>开始合并</button>
          </div>
        </div>
      </div>
    `;
  }

  function bindEvents(overlay, notebooks, onComplete) {
    const closeBtn = overlay.querySelector('.nlm-merge-close-btn');
    const cancelBtn = overlay.querySelector('.nlm-merge-cancel-btn');
    const submitBtn = overlay.querySelector('.nlm-merge-submit-btn');
    const searchInput = overlay.querySelector('.nlm-merge-search-input');
    const targetInput = overlay.querySelector('.nlm-merge-target-input');
    const countEl = overlay.querySelector('#nlm-merge-count');
    const statusEl = overlay.querySelector('.nlm-merge-status-msg');
    const listItems = Array.from(overlay.querySelectorAll('.nlm-merge-item'));

    const selectedIds = new Set();

    const closeModal = () => overlay.remove();
    closeBtn.onclick = closeModal;
    cancelBtn.onclick = closeModal;
    overlay.onclick = (e) => { if (e.target === overlay) closeModal(); };

    // 搜索过滤
    searchInput.oninput = () => {
      const q = searchInput.value.trim().toLowerCase();
      listItems.forEach(it => {
        const title = it.dataset.title;
        it.style.display = (!q || title.includes(q)) ? '' : 'none';
      });
    };

    // 勾选变动
    listItems.forEach(it => {
      const cb = it.querySelector('.nlm-merge-cb');
      cb.onchange = () => {
        const id = cb.dataset.id;
        if (cb.checked) selectedIds.add(id);
        else selectedIds.delete(id);

        countEl.textContent = selectedIds.size.toString();
        submitBtn.disabled = selectedIds.size < 2;
      };
    });

    // 提交合并执行
    submitBtn.onclick = async () => {
      if (selectedIds.size < 2) return;
      const targetTitle = targetInput.value.trim() || '合并知识库';

      submitBtn.disabled = true;
      cancelBtn.disabled = true;
      submitBtn.innerText = '⌛ 正在合并中...';
      statusEl.style.display = 'block';
      statusEl.textContent = '正在创建新笔记本并合并来源...';

      try {
        const res = await NLM.Rpc.mergeNotebooks(Array.from(selectedIds), targetTitle);
        statusEl.textContent = `✓ 合并完成！已导入 ${res.totalMoved} 篇来源文档。`;
        statusEl.style.color = '#059669';

        if (NLM.DOM?.showToast) {
          NLM.DOM.showToast(`✓ 已成功合并为「${targetTitle}」(${res.totalMoved} 篇来源)`, window.innerWidth / 2, 100, true);
        }

        setTimeout(() => {
          closeModal();
          if (res.targetNotebookId) {
            window.location.href = `/notebook/${res.targetNotebookId}`;
          } else if (onComplete) {
            onComplete();
          }
        }, 1200);
      } catch (err) {
        console.error(LOG, '合并笔记本失败:', err);
        statusEl.textContent = `❌ 合并失败: ${err.message || '网络或接口异常'}`;
        statusEl.style.color = '#dc2626';
        submitBtn.disabled = false;
        cancelBtn.disabled = false;
        submitBtn.innerText = '重试合并';
      }
    };
  }

  async function show(onComplete) {
    const existing = document.querySelector('.nlm-merge-modal-overlay');
    if (existing) existing.remove();

    if (NLM.DOM?.showToast) {
      NLM.DOM.showToast('⌛ 正在读取笔记本列表...', window.innerWidth / 2, 100, true);
    }

    let notebooks = [];
    try {
      notebooks = await NLM.Rpc.listNotebooks();
    } catch (err) {
      console.warn(LOG, '获取笔记本列表失败:', err);
    }

    if (!notebooks || notebooks.length < 2) {
      alert('未检测到足够的笔记本（需至少 2 个笔记本才能进行合并）。');
      return;
    }

    const overlay = document.createElement('div');
    overlay.className = 'nlm-merge-modal-overlay';
    overlay.innerHTML = buildModalHtml(notebooks);
    document.body.appendChild(overlay);

    bindEvents(overlay, notebooks, onComplete);
  }

  return { show };
})();
