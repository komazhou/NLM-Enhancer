/**
 * NLM Enhancer Popup - 预设提示词库勾选管理模块
 * 职责：在设置页「预设词库」标签下提供分类筛选、搜索、预览与勾选，勾选结果实时同步至 PromptVault。
 */

(function () {
  function initPresetPicker(initialSettings) {
    const catalog = window.NLM?.PromptPresets;
    const listEl = document.getElementById('presetPromptList');
    const tabsEl = document.getElementById('presetCategoryTabs');
    const searchEl = document.getElementById('presetSearchInput');
    const countEl = document.getElementById('presetSelectedCount');
    const btnSelectAll = document.getElementById('btnPresetSelectAll');
    const btnClearCat = document.getElementById('btnPresetClearCat');
    const btnResetDef = document.getElementById('btnPresetResetDefault');

    if (!catalog || !listEl || !tabsEl) return;

    const initialIds = Array.isArray(initialSettings.enabledPresetPromptIds)
      ? initialSettings.enabledPresetPromptIds
      : catalog.DEFAULT_ENABLED_IDS;
    const selectedSet = new Set(initialIds);
    let activeCat = 'all';
    let keyword = '';

    const catMap = Object.fromEntries(catalog.CATEGORIES.map((c) => [c.id, c]));

    function persistSelection() {
      const nextIds = Array.from(selectedSet);
      chrome.storage.sync.set({ enabledPresetPromptIds: nextIds });
      updateCounter();
    }

    function updateCounter() {
      if (countEl) {
        countEl.textContent = `已勾选 ${selectedSet.size} / ${catalog.ITEMS.length} 条进入「提示词」按钮`;
      }
    }

    function getFilteredItems() {
      const q = keyword.trim().toLowerCase();
      return catalog.ITEMS.filter((item) => {
        if (activeCat !== 'all' && item.category !== activeCat) return false;
        if (!q) return true;
        return (
          item.title.toLowerCase().includes(q) ||
          item.desc.toLowerCase().includes(q) ||
          item.text.toLowerCase().includes(q) ||
          (item.tags && item.tags.some((t) => t.toLowerCase().includes(q)))
        );
      });
    }

    function renderCategories() {
      tabsEl.innerHTML = catalog.CATEGORIES.map((cat) => `
        <button type="button" class="preset-cat-chip ${cat.id === activeCat ? 'active' : ''}" data-cat="${cat.id}">
          ${cat.icon} ${cat.label}
        </button>
      `).join('');
      tabsEl.querySelectorAll('.preset-cat-chip').forEach((btn) => {
        btn.addEventListener('click', () => {
          activeCat = btn.dataset.cat;
          renderCategories();
          renderList();
        });
      });
    }

    function escapeHtml(str) {
      return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    function renderList() {
      const items = getFilteredItems();
      if (items.length === 0) {
        listEl.innerHTML = '<div class="preset-empty">未匹配到预设提示词</div>';
        return;
      }

      listEl.innerHTML = items.map((item) => {
        const checked = selectedSet.has(item.id);
        const cat = catMap[item.category];
        return `
          <div class="preset-card ${checked ? 'is-checked' : ''}" data-id="${item.id}">
            <label class="preset-card-head">
              <input type="checkbox" class="preset-checkbox" ${checked ? 'checked' : ''}>
              <div class="preset-card-meta">
                <div class="preset-card-title-row">
                  <span class="preset-card-title">${escapeHtml(item.title)}</span>
                  <span class="preset-card-cat">${cat ? `${cat.icon} ${cat.label}` : ''}</span>
                </div>
                <div class="preset-card-desc">${escapeHtml(item.desc)}</div>
              </div>
              <button type="button" class="preset-preview-btn" title="展开/收起完整提示词">预览</button>
            </label>
            <div class="preset-card-body">${escapeHtml(item.text)}</div>
          </div>
        `;
      }).join('');

      listEl.querySelectorAll('.preset-card').forEach((card) => {
        const id = card.dataset.id;
        const cb = card.querySelector('.preset-checkbox');
        const previewBtn = card.querySelector('.preset-preview-btn');

        cb.addEventListener('change', () => {
          if (cb.checked) selectedSet.add(id);
          else selectedSet.delete(id);
          card.classList.toggle('is-checked', cb.checked);
          persistSelection();
        });

        previewBtn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const expanded = card.classList.toggle('is-expanded');
          previewBtn.textContent = expanded ? '收起' : '预览';
        });
      });
    }

    if (searchEl) {
      searchEl.addEventListener('input', () => {
        keyword = searchEl.value;
        renderList();
      });
    }

    if (btnSelectAll) {
      btnSelectAll.addEventListener('click', () => {
        getFilteredItems().forEach((item) => selectedSet.add(item.id));
        persistSelection();
        renderList();
      });
    }

    if (btnClearCat) {
      btnClearCat.addEventListener('click', () => {
        getFilteredItems().forEach((item) => selectedSet.delete(item.id));
        persistSelection();
        renderList();
      });
    }

    if (btnResetDef) {
      btnResetDef.addEventListener('click', () => {
        selectedSet.clear();
        catalog.DEFAULT_ENABLED_IDS.forEach((id) => selectedSet.add(id));
        persistSelection();
        renderList();
      });
    }

    updateCounter();
    renderCategories();
    renderList();
  }

  window.NLM_InitPresetPicker = initPresetPicker;
})();
