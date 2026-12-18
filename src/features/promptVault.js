/**
 * NLM Enhancer 提示词库模块 (支持先导符号 # / $ ! 快捷模糊联想输入)
 * 采用统一的左下固定、右上拉伸交互规范，精准对齐 UI
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.PromptVault = (() => {
  const LOG = '[NLM Enhancer PromptVault]';

  // Iframe 安全门
  if (window.self !== window.top) {
    return { init() {}, destroy() {}, closePanel() {}, closeAutocompleteDropdown() {} };
  }

  function getBuiltinPrompts() {
    const legacyBuiltins = [
      { id: 'b1', title: NLM.i18n.get('builtinPrompt1Title'), text: NLM.i18n.get('builtinPrompt1Text'), tags: ['📊'], isBuiltin: true },
      { id: 'b2', title: NLM.i18n.get('builtinPrompt2Title'), text: NLM.i18n.get('builtinPrompt2Text'), tags: ['🧠'], isBuiltin: true },
      { id: 'b3', title: NLM.i18n.get('builtinPrompt3Title'), text: NLM.i18n.get('builtinPrompt3Text'), tags: ['❓'], isBuiltin: true },
      { id: 'b4', title: NLM.i18n.get('builtinPrompt4Title'), text: NLM.i18n.get('builtinPrompt4Text'), tags: ['📝'], isBuiltin: true },
      { id: 'b5', title: NLM.i18n.get('builtinPrompt5Title'), text: NLM.i18n.get('builtinPrompt5Text'), tags: ['🔍'], isBuiltin: true },
      { id: 'b6', title: NLM.i18n.get('builtinPrompt6Title'), text: NLM.i18n.get('builtinPrompt6Text'), tags: ['🎯'], isBuiltin: true },
    ];
    const enabledPresets = NLM.PromptPresets
      ? NLM.PromptPresets.getEnabledPresets(enabledPresetIds)
      : [];
    return [...enabledPresets, ...legacyBuiltins];
  }

  let triggerBtn = null;
  let panel = null;
  let userPrompts = [];
  let enabledPresetIds = null;
  let pinnedIds = [];
  let posTimer = null;
  let searchQuery = '';
  let viewMode = 'detail'; // detail, compact, grid
  let panelSize = { width: 380, height: 500 };
  let triggerCharConfig = 'hash'; // 'hash' | 'slash' | 'dollar' | 'exclam' | 'none'

  // === 提示词快捷先导联想下拉通用实例 ===
  let autocompleteInstance = null;

  async function loadData() {
    try {
      const data = await NLM.Storage.get('promptVaultData');
      const rawPrompts = data ? JSON.parse(data) : [];

      userPrompts = rawPrompts.map(p => {
        if (typeof p === 'object' && p.title && p.text) {
          return {
            id: p.id || Date.now().toString() + Math.random().toString(36).substr(2, 5),
            title: p.title,
            text: p.text,
            tags: Array.isArray(p.tags) ? p.tags : (p.tags ? p.tags.split(/[,，]/).map(t => t.trim()) : []),
            updatedAt: p.updatedAt || Date.now()
          };
        }
        return null;
      }).filter(Boolean);

      const presetIdsData = await NLM.Storage.get('enabledPresetPromptIds');
      enabledPresetIds = Array.isArray(presetIdsData) ? presetIdsData : null;

      const pinnedData = await NLM.Storage.get('promptVaultPinnedIds');
      pinnedIds = Array.isArray(pinnedData) ? pinnedData : (pinnedData ? JSON.parse(pinnedData) : []);

      const modeData = await NLM.Storage.get('promptVaultViewMode');
      if (modeData && ['detail', 'compact', 'grid'].includes(modeData)) viewMode = modeData;

      const sizeData = await NLM.Storage.get('promptVaultPanelSize');
      if (sizeData && typeof sizeData === 'object') panelSize = sizeData;

      const charData = await NLM.Storage.get('promptVaultTriggerChar');
      if (charData && ['hash', 'slash', 'dollar', 'exclam', 'none'].includes(charData)) {
        triggerCharConfig = charData;
      }
    } catch (e) {
      console.warn(LOG, '加载数据失败:', e);
    }
  }

  async function saveData() {
    await NLM.Storage.set('promptVaultData', JSON.stringify(userPrompts));
    await NLM.Storage.set('promptVaultPinnedIds', pinnedIds);
    await NLM.Storage.set('promptVaultViewMode', viewMode);
    await NLM.Storage.set('promptVaultPanelSize', panelSize);
    await NLM.Storage.set('promptVaultTriggerChar', triggerCharConfig);
  }

  function createTriggerButton() {
    if (triggerBtn) return;
    triggerBtn = document.createElement('button');
    triggerBtn.className = 'nlm-prompt-trigger';
    triggerBtn.innerHTML = `⚡<span class="nlm-trigger-label">${NLM.i18n.get('promptVaultTitle')}</span>`;
    triggerBtn.title = NLM.i18n.get('promptVaultTooltip') || '快捷提示词（可在输入框内输入 # 快捷唤起并模糊匹配）';
    triggerBtn.addEventListener('click', (e) => { e.stopPropagation(); togglePanel(); });
    document.body.appendChild(triggerBtn);
  }

  let lastLeft = -1;
  let lastTop = -1;
  let lastDisplay = '';

  function updateBtnPosition() {
    if (triggerBtn) {
      const container = NLM.DOM.findChatInputContainer();
      if (container) {
        const rect = container.getBoundingClientRect();
        if (rect.width > 0 && rect.top > 0) {
          const isGemini = window.location.hostname.includes('gemini.google.com');
          let left;
          if (isGemini) {
            const mermaidBtn = document.querySelector('.nlm-mermaid-trigger');
            const mermaidW = (mermaidBtn && mermaidBtn.offsetWidth > 0 && mermaidBtn.style.display !== 'none')
              ? mermaidBtn.offsetWidth + 6
              : 0;
            left = Math.max(8, Math.round(rect.right - 8 - mermaidW - triggerBtn.offsetWidth));
          } else {
            left = Math.round(rect.left);
          }
          const top = Math.round(rect.top - triggerBtn.offsetHeight);
          if (lastDisplay !== '') { triggerBtn.style.display = ''; lastDisplay = ''; }
          if (lastLeft !== left) { triggerBtn.style.left = `${left}px`; lastLeft = left; }
          if (lastTop !== top) { triggerBtn.style.top = `${top}px`; lastTop = top; }
        } else if (lastDisplay !== 'none') {
          triggerBtn.style.display = 'none';
          lastDisplay = 'none';
        }
      } else if (lastDisplay !== 'none') {
        triggerBtn.style.display = 'none';
        lastDisplay = 'none';
      }
    }
    posTimer = setTimeout(updateBtnPosition, 350);
  }

  function togglePanel() { panel ? closePanel() : openPanel(); }

  function openPanel() {
    if (panel) return;
    NLM.PanelManager?.activate('promptVault');

    panel = document.createElement('div');
    panel.className = `nlm-prompt-panel nlm-view-${viewMode}`;

    if (triggerBtn) {
      const rect = triggerBtn.getBoundingClientRect();
      const bottomOffset = window.innerHeight - rect.top;
      const isGemini = window.location.hostname.includes('gemini.google.com');
      const preferredLeft = isGemini ? (rect.right - panelSize.width) : rect.left;
      const clampedLeft = Math.max(12, Math.min(preferredLeft, window.innerWidth - panelSize.width - 12));
      panel.style.left = `${Math.round(clampedLeft)}px`;
      panel.style.bottom = `${bottomOffset}px`;
      panel.style.width = `${panelSize.width}px`;
      panel.style.height = `${panelSize.height}px`;
    }

    setupPanelStructure();
    document.body.appendChild(panel);
    setupResizeHandler();
    refreshList();
    setTimeout(() => document.addEventListener('click', handleOutsideClick), 100);
  }

  function setupPanelStructure() {
    const triggerLabel = NLM.i18n.get('promptVaultTriggerLabel') || '唤起键:';
    const triggerHash = NLM.i18n.get('promptVaultTriggerHash') || '# (推荐)';
    const triggerSlash = NLM.i18n.get('promptVaultTriggerSlash') || '/ (斜杠)';
    const triggerDollar = NLM.i18n.get('promptVaultTriggerDollar') || '$ (美元符)';
    const triggerExclam = NLM.i18n.get('promptVaultTriggerExclam') || '! (感叹号)';
    const triggerNone = NLM.i18n.get('promptVaultTriggerNone') || '禁用';

    panel.innerHTML = `
      <div class="nlm-resize-handle-tr" title="拖动右上角调整大小">
        <svg width="12" height="12" viewBox="0 0 12 12">
          <line x1="2" y1="0" x2="12" y2="10" stroke="currentColor" stroke-width="1.5" stroke-opacity="0.3" />
          <line x1="6" y1="0" x2="12" y2="6" stroke="currentColor" stroke-width="1.5" stroke-opacity="0.3" />
          <line x1="10" y1="0" x2="12" y2="2" stroke="currentColor" stroke-width="1.5" stroke-opacity="0.3" />
        </svg>
      </div>
      <div class="nlm-prompt-header">
        <div class="nlm-header-left">
          <h3>${NLM.i18n.get('promptVaultPanelTitle')}</h3>
          <div class="nlm-prompt-config-select-wrapper">
            <span class="nlm-prompt-config-label">${triggerLabel}</span>
            <select class="nlm-prompt-config-select" title="配置在输入框内输入什么字符来快捷模糊搜索提示词">
              <option value="hash" ${triggerCharConfig === 'hash' ? 'selected' : ''}>${triggerHash}</option>
              <option value="slash" ${triggerCharConfig === 'slash' ? 'selected' : ''}>${triggerSlash}</option>
              <option value="dollar" ${triggerCharConfig === 'dollar' ? 'selected' : ''}>${triggerDollar}</option>
              <option value="exclam" ${triggerCharConfig === 'exclam' ? 'selected' : ''}>${triggerExclam}</option>
              <option value="none" ${triggerCharConfig === 'none' ? 'selected' : ''}>${triggerNone}</option>
            </select>
          </div>
          <div class="nlm-view-toggles">
            <button class="nlm-view-btn ${viewMode === 'detail' ? 'active' : ''}" data-mode="detail" title="${NLM.i18n.get('viewModeDetail')}">☰</button>
            <button class="nlm-view-btn ${viewMode === 'compact' ? 'active' : ''}" data-mode="compact" title="${NLM.i18n.get('viewModeCompact')}">☲</button>
            <button class="nlm-view-btn ${viewMode === 'grid' ? 'active' : ''}" data-mode="grid" title="${NLM.i18n.get('viewModeGrid')}">▦</button>
          </div>
        </div>
        <button class="nlm-prompt-add-btn" title="${NLM.i18n.get('btnAddPrompt')}">+</button>
      </div>
      <div class="nlm-prompt-search-wrapper">
        <input type="text" class="nlm-prompt-search-input" placeholder="${NLM.i18n.get('searchPromptPlaceholder')}" />
      </div>
      <div class="nlm-prompt-list"></div>
      <div class="nlm-prompt-footer">
        <button class="nlm-footer-btn nlm-btn-export">${NLM.i18n.get('btnExportJson')}</button>
        <button class="nlm-footer-btn nlm-btn-import">${NLM.i18n.get('btnImportJson')}</button>
      </div>
    `;

    panel.querySelectorAll('.nlm-view-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        viewMode = btn.dataset.mode;
        panel.className = `nlm-prompt-panel nlm-view-${viewMode}`;
        panel.querySelectorAll('.nlm-view-btn').forEach(b => b.classList.toggle('active', b === btn));
        await saveData();
        refreshList();
      });
    });

    const triggerSelect = panel.querySelector('.nlm-prompt-config-select');
    if (triggerSelect) {
      triggerSelect.addEventListener('change', async (e) => {
        triggerCharConfig = e.target.value;
        await saveData();
        console.log(LOG, '提示词唤起键设定更新为:', triggerCharConfig);
      });
    }

    const searchInput = panel.querySelector('.nlm-prompt-search-input');
    searchInput.addEventListener('input', (e) => { searchQuery = e.target.value; refreshList(); });
    panel.querySelector('.nlm-prompt-add-btn').addEventListener('click', () => showAddDialog());
    panel.querySelector('.nlm-btn-export').addEventListener('click', exportPrompts);
    panel.querySelector('.nlm-btn-import').addEventListener('click', importPrompts);
  }

  function setupResizeHandler() {
    NLM.DOM.makeResizable(panel, {
      handleSelector: '.nlm-resize-handle-tr',
      minWidth: 300,
      minHeight: 360,
      onResizeEnd: ({ width, height }) => {
        panelSize = { width, height };
        saveData();
      }
    });
  }

  function closePanel() {
    if (panel) panel.remove();
    panel = null;
    document.removeEventListener('click', handleOutsideClick);
    NLM.PanelManager?.deactivate('promptVault');
  }

  function handleOutsideClick(e) {
    if (panel && !panel.contains(e.target) && e.target !== triggerBtn) closePanel();
  }

  function renderInlineTags(tags, title) {
    if (!tags || !tags.length) return '';
    const validTags = tags.filter(t => {
      if (!t) return false;
      const trimmed = t.trim();
      if (!trimmed) return false;
      if (trimmed.length <= 2 && title.includes(trimmed)) return false;
      return true;
    });
    if (!validTags.length) return '';
    return `<div class="nlm-prompt-item-tags">${validTags.map(t => `<span class="nlm-tag">${t}</span>`).join('')}</div>`;
  }

  function refreshList() {
    const listContainer = panel.querySelector('.nlm-prompt-list');
    if (!listContainer) return;

    const builtinPrompts = getBuiltinPrompts();
    const allPrompts = [...builtinPrompts, ...userPrompts].map(p => ({ ...p, isPinned: pinnedIds.includes(p.id) }));

    let filtered = allPrompts;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      filtered = allPrompts.filter(p => p.title.toLowerCase().includes(q) || p.text.toLowerCase().includes(q) || (p.tags && p.tags.some(t => t.toLowerCase().includes(q))));
    }

    filtered.sort((a, b) => {
      if (a.isPinned !== b.isPinned) return b.isPinned ? 1 : -1;
      return (b.updatedAt || 0) - (a.updatedAt || 0);
    });

    listContainer.innerHTML = `
      ${filtered.length === 0 ? `<div class="nlm-prompt-empty">${NLM.i18n.get('searchNoResults')}</div>` : ''}
      ${filtered.map(p => `
        <div class="nlm-prompt-item" data-id="${p.id}">
          <div class="nlm-prompt-item-main">
            <div class="nlm-prompt-item-title-row">
              <div class="nlm-prompt-item-title">
                ${p.isPinned ? '<span class="nlm-pin-icon" title="已置顶">📌</span>' : ''}
                <span class="nlm-title-text">${p.title}</span>
              </div>
              ${viewMode !== 'compact' ? renderInlineTags(p.tags, p.title) : ''}
            </div>
            ${viewMode !== 'compact' ? `<div class="nlm-prompt-item-preview">${p.text.substring(0, viewMode === 'grid' ? 100 : 70)}${p.text.length > 70 ? '...' : ''}</div>` : ''}
          </div>
          <div class="nlm-prompt-item-actions">
            <button class="nlm-action-pin" title="${p.isPinned ? NLM.i18n.get('btnUnpin') : NLM.i18n.get('btnPin')}">${p.isPinned ? '📍' : '📌'}</button>
            <button class="nlm-action-edit" title="${NLM.i18n.get('btnEdit')}">✏️</button>
            ${!p.isBuiltin ? `<button class="nlm-action-delete" title="${NLM.i18n.get('btnDelete')}">×</button>` : ''}
          </div>
        </div>
      `).join('')}
    `;

    listContainer.querySelectorAll('.nlm-prompt-item-main').forEach(main => {
      main.addEventListener('click', () => {
        const id = main.closest('.nlm-prompt-item').dataset.id;
        const prompt = allPrompts.find(p => p.id === id);
        if (prompt) { insertPrompt(prompt.text); closePanel(); }
      });
    });

    listContainer.querySelectorAll('.nlm-action-pin').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const id = btn.closest('.nlm-prompt-item').dataset.id;
        const index = pinnedIds.indexOf(id);
        if (index > -1) pinnedIds.splice(index, 1); else pinnedIds.push(id);
        await saveData(); refreshList();
      });
    });

    listContainer.querySelectorAll('.nlm-action-edit').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = btn.closest('.nlm-prompt-item').dataset.id;
        const prompt = allPrompts.find(p => p.id === id);
        if (prompt) showAddDialog(prompt);
      });
    });

    listContainer.querySelectorAll('.nlm-action-delete').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const id = btn.closest('.nlm-prompt-item').dataset.id;
        userPrompts = userPrompts.filter(p => p.id !== id);
        pinnedIds = pinnedIds.filter(pid => pid !== id);
        await saveData(); refreshList();
      });
    });
  }

  function insertPrompt(text) {
    const input = NLM.DOM.findChatInput();
    if (!input) return;
    NLM.DOM.insertTextToInput(input, text);
  }

  function showAddDialog(prompt = null) {
    const isEditingBuiltin = prompt && prompt.isBuiltin;
    const dialog = document.createElement('div');
    dialog.className = 'nlm-prompt-dialog-overlay';
    dialog.innerHTML = `
      <div class="nlm-prompt-dialog-content">
        <h3>${prompt ? (isEditingBuiltin ? NLM.i18n.get('btnCopy') : NLM.i18n.get('btnEdit')) : NLM.i18n.get('btnAddPrompt')}</h3>
        <div class="nlm-dialog-form">
          <input type="text" class="nlm-prompt-dialog-title" placeholder="${NLM.i18n.get('dialogTitlePlaceholder')}" value="${prompt ? prompt.title : ''}" />
          <input type="text" class="nlm-prompt-dialog-tags" placeholder="${NLM.i18n.get('dialogTagsPlaceholder')}" value="${prompt && prompt.tags ? prompt.tags.join(', ') : ''}" />
          <div class="nlm-tag-suggestions">
            <span class="nlm-tag-suggest" data-tag="📊 统计">📊 统计</span>
            <span class="nlm-tag-suggest" data-tag="🧠 思维">🧠 思维</span>
            <span class="nlm-tag-suggest" data-tag="📝 写作">📝 写作</span>
            <span class="nlm-tag-suggest" data-tag="🔍 搜索">🔍 搜索</span>
            <span class="nlm-tag-suggest" data-tag="🎯 目标">🎯 目标</span>
          </div>
          <textarea class="nlm-prompt-dialog-text" placeholder="${NLM.i18n.get('dialogTextPlaceholder')}">${prompt ? prompt.text : ''}</textarea>
        </div>
        <div class="nlm-prompt-dialog-actions">
          <button class="nlm-btn-cancel">${NLM.i18n.get('btnCancel')}</button>
          <button class="nlm-btn-save">${NLM.i18n.get('btnSave')}</button>
        </div>
      </div>
    `;

    document.body.appendChild(dialog);

    dialog.querySelectorAll('.nlm-tag-suggest').forEach(tagBtn => {
      tagBtn.addEventListener('click', () => {
        const input = dialog.querySelector('.nlm-prompt-dialog-tags');
        const current = input.value.split(/[,，]/).map(t => t.trim()).filter(Boolean);
        const newTag = tagBtn.dataset.tag;
        if (!current.includes(newTag)) { current.push(newTag); input.value = current.join(', '); }
      });
    });

    dialog.querySelector('.nlm-btn-cancel').addEventListener('click', () => dialog.remove());
    dialog.querySelector('.nlm-btn-save').addEventListener('click', async () => {
      const title = dialog.querySelector('.nlm-prompt-dialog-title').value.trim();
      const tagsRaw = dialog.querySelector('.nlm-prompt-dialog-tags').value.trim();
      const text = dialog.querySelector('.nlm-prompt-dialog-text').value.trim();
      if (title && text) {
        const tags = tagsRaw ? tagsRaw.split(/[,，]/).map(t => t.trim()).filter(Boolean) : [];
        if (prompt && !isEditingBuiltin) {
          prompt.title = title; prompt.tags = tags; prompt.text = text; prompt.updatedAt = Date.now();
        } else {
          userPrompts.push({ id: Date.now().toString() + Math.random().toString(36).substr(2, 5), title, text, tags, updatedAt: Date.now() });
        }
        await saveData(); if (panel) refreshList(); dialog.remove();
        NLM.DOM.showToast(NLM.i18n.get('toastSaved'), window.innerWidth / 2, 100, true);
      }
    });
  }

  function exportPrompts() {
    const blob = new Blob([JSON.stringify(userPrompts, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `NLM-Prompts-${new Date().toISOString().split('T')[0]}.json`; a.click();
    URL.revokeObjectURL(url);
  }

  function importPrompts() {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = '.json';
    input.onchange = (e) => {
      const file = e.target.files[0]; if (!file) return;
      const reader = new FileReader();
      reader.onload = async (event) => {
        try {
          const imported = JSON.parse(event.target.result);
          if (Array.isArray(imported)) {
            if (confirm(NLM.i18n.get('toastImportSuccess') + '？')) {
              userPrompts = [...userPrompts, ...imported.filter(p => p.title && p.text).map(p => ({ ...p, id: p.id || Date.now().toString() + Math.random().toString(36).substr(2, 5) }))];
              const seen = new Set();
              userPrompts = userPrompts.filter(p => { const key = p.title + p.text; if (seen.has(key)) return false; seen.add(key); return true; });
              await saveData(); if (panel) refreshList();
            }
          }
        } catch { NLM.DOM.showToast(NLM.i18n.get('toastImportError'), window.innerWidth / 2, 100, false); }
      };
      reader.readAsText(file);
    };
    input.click();
  }

  // ==========================================
  // # / $ ! 提示词快速先导联想输入模块
  // ==========================================

  // ==========================================
  // # / $ ! 提示词快速先导联想输入模块 (复用 NLM.ChatAutocomplete)
  // ==========================================

  function getExpectedTriggerChar() {
    const map = {
      hash: '#',
      slash: '/',
      dollar: '$',
      exclam: '!'
    };
    return map[triggerCharConfig] || null;
  }

  function initAutocomplete() {
    autocompleteInstance = NLM.ChatAutocomplete.createInstance({
      id: 'promptVault',
      getTriggers: () => {
        if (triggerCharConfig === 'none') return [];
        const ch = getExpectedTriggerChar();
        return ch ? [ch] : [];
      },
      validatePrecedingChar: (prevChar, trigger) => {
        if (trigger === '/') {
          return !/[a-zA-Z0-9]/.test(prevChar);
        }
        return true;
      },
      fetchItems: async (trigger, query) => {
        const q = (query || '').toLowerCase();
        const builtinPrompts = getBuiltinPrompts();
        const allPrompts = [...builtinPrompts, ...userPrompts].map(p => ({ ...p, isPinned: pinnedIds.includes(p.id) }));

        const filtered = allPrompts.filter(p => 
          p.title.toLowerCase().includes(q) || 
          p.text.toLowerCase().includes(q) || 
          (p.tags && p.tags.some(t => t.toLowerCase().includes(q)))
        );

        filtered.sort((a, b) => {
          if (a.isPinned !== b.isPinned) return b.isPinned ? 1 : -1;
          return (b.updatedAt || 0) - (a.updatedAt || 0);
        });
        return filtered;
      },
      renderItem: (p, index, isActive) => {
        const activeClass = isActive ? 'active' : '';
        const previewText = p.text.substring(0, 50) + (p.text.length > 50 ? '...' : '');

        return `
          <div class="nlm-autocomplete-item ${activeClass}" data-index="${index}">
            <span class="autocomplete-icon">⚡</span>
            <div class="autocomplete-item-content">
              <div class="autocomplete-title">${NLM.DOM.escapeHtml(p.title)}</div>
              <div class="autocomplete-preview">${NLM.DOM.escapeHtml(previewText)}</div>
            </div>
          </div>
        `;
      },
      emptyHtml: `<div class="nlm-autocomplete-empty">${NLM.i18n.get('promptVaultEmpty') || '未匹配到提示词'}</div>`,
      footerHtml: `
        <div class="nlm-autocomplete-footer">
          ${NLM.i18n.get('promptVaultAutocompleteFooter') || '按 ↑↓ 切换，Enter/Tab 确认，Esc 取消'}
        </div>
      `,
      onSelect: (input, selected, triggerInfo) => {
        applySelection(input, selected.text, triggerInfo);
      }
    });

    autocompleteInstance.attach();
  }

  function closeAutocompleteDropdown() {
    if (autocompleteInstance) {
      autocompleteInstance.close();
    }
  }

  function applySelection(input, promptText, triggerInfo) {
    if (input instanceof HTMLTextAreaElement || input instanceof HTMLInputElement) {
      const fullText = input.value;
      const beforeTrigger = fullText.substring(0, triggerInfo.index);
      const afterCursor = fullText.substring(input.selectionStart || (triggerInfo.index + 1 + triggerInfo.query.length));

      input.value = beforeTrigger + promptText + afterCursor;
      const newCursor = beforeTrigger.length + promptText.length;
      input.selectionStart = newCursor;
      input.selectionEnd = newCursor;
      input.focus();

      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      // contenteditable
      input.focus();
      const sel = window.getSelection();
      if (sel.rangeCount) {
        const range = sel.getRangeAt(0);
        const textNode = range.startContainer;
        if (input.contains(textNode) && textNode.nodeType === Node.TEXT_NODE) {
          const fullNodeText = textNode.textContent;
          const beforeTrigger = fullNodeText.substring(0, triggerInfo.index);
          const afterCursor = fullNodeText.substring(range.startOffset);

          textNode.textContent = beforeTrigger + promptText + afterCursor;

          const newRange = document.createRange();
          const targetOffset = beforeTrigger.length + promptText.length;
          newRange.setStart(textNode, Math.min(targetOffset, textNode.textContent.length));
          newRange.collapse(true);
          sel.removeAllRanges();
          sel.addRange(newRange);
        } else {
          NLM.DOM.appendToInput(input, promptText);
        }
      } else {
        NLM.DOM.appendToInput(input, promptText);
      }
      input.focus();
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }

    closeAutocompleteDropdown();
  }

  async function init() {
    await loadData();
    createTriggerButton();
    initAutocomplete();
    updateBtnPosition();
    window.addEventListener('resize', updateBtnPosition);
    NLM.PanelManager?.register('promptVault', { close: closePanel });
    NLM.Storage.onChange(async (changes, area) => {
      if (area === 'sync' && (changes.promptVaultData || changes.enabledPresetPromptIds || changes.promptVaultPinnedIds || changes.promptVaultViewMode || changes.promptVaultPanelSize || changes.promptVaultTriggerChar)) {
        await loadData(); if (panel) refreshList();
      }
    });
    console.log(LOG, '已启动 (支持先导符号快捷模糊输入)');
  }

  function destroy() {
    closePanel();
    NLM.PanelManager?.unregister('promptVault');
    if (triggerBtn) triggerBtn.remove();
    if (panel) panel.remove();
    if (autocompleteInstance) {
      autocompleteInstance.detach();
      autocompleteInstance = null;
    }
    if (posTimer) clearTimeout(posTimer);
    window.removeEventListener('resize', updateBtnPosition);
    triggerBtn = null;
    panel = null;
    isInitialized = false;
  }

  return { init, destroy, closePanel, closeAutocompleteDropdown };
})();
