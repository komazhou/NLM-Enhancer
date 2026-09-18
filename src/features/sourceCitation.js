/**
 * NLM Enhancer 来源引用模块 (Source Citation)
 * 在输入框旁提供快捷按钮，点击后弹出来源列表面板，
 * 支持模糊搜索过滤，点击来源名称后将 "来源名称" 插入当前光标位置
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.SourceCitation = (() => {
  const LOG = '[NLM Enhancer SourceCitation]';

  // Iframe 安全门
  if (window.self !== window.top) {
    return { init() {}, destroy() {}, closePanel() {} };
  }

  let triggerBtn = null;
  let panel = null;
  let posTimer = null;
  let cachedSources = []; // 缓存来源列表
  let panelSize = { width: 320, height: 420 };
  let triggerCharConfig = 'both'; // 触发字符设定: 'both' | 'at' | 'slash' | 'none'
  let quoteFormatConfig = 'book'; // 来源引用包裹格式: 'book' | 'double' | 'cn_double' | 'corner' | 'none'
  let storageListener = null;

  /**
   * 根据配置的 quoteFormatConfig 对来源标题进行包裹
   */
  function formatCitationTitle(sourceTitle) {
    if (!sourceTitle) return '';
    switch (quoteFormatConfig) {
      case 'double':
        return `"${sourceTitle}"`;
      case 'cn_double':
        return `“${sourceTitle}”`;
      case 'corner':
        return `「${sourceTitle}」`;
      case 'none':
        return sourceTitle;
      case 'book':
      default:
        return `《${sourceTitle}》`;
    }
  }

  function getQuoteIndicator() {
    switch (quoteFormatConfig) {
      case 'double': return '"…"';
      case 'cn_double': return '“…”';
      case 'corner': return '「…」';
      case 'none': return '…';
      case 'book':
      default: return '《…》';
    }
  }

  // === 联想提示通用组件实例 ===
  let autocompleteInstance = null;

  // === 来源菜单注入复制文件名相关变量 ===
  let lastClickedSourceName = '';
  let menuObserver = null;

  /**
   * 创建触发按钮
   */
  function createTriggerButton() {
    if (triggerBtn) return;
    triggerBtn = document.createElement('button');
    triggerBtn.className = 'nlm-source-cite-trigger';
    triggerBtn.innerHTML = `📎<span class="nlm-trigger-label">${NLM.i18n.get('sourceCitationTitle')}</span>`;
    triggerBtn.title = NLM.i18n.get('sourceCitationTooltip') || '快捷引用来源文档（可在输入框内输入 @ 或 / 快捷唤起）';
    triggerBtn.addEventListener('click', (e) => { e.stopPropagation(); togglePanel(); });
    document.body.appendChild(triggerBtn);
  }

  let lastLeft = -1;
  let lastTop = -1;
  let lastDisplay = '';

  /**
   * 持续跟踪按钮位置，排列在提示词库和历史记录按钮右侧
   */
  function updateBtnPosition() {
    if (triggerBtn) {
      const container = NLM.DOM.findChatInputContainer();
      if (container) {
        const rect = container.getBoundingClientRect();
        if (rect.width > 0 && rect.top > 0) {
          // 计算已有按钮的总宽度，排在最右侧
          let offset = 0;
          const promptBtn = document.querySelector('.nlm-prompt-trigger');
          const historyBtn = document.querySelector('.nlm-history-trigger');
          if (promptBtn && promptBtn.offsetWidth > 0) offset += promptBtn.offsetWidth + 6;
          if (historyBtn && historyBtn.offsetWidth > 0) offset += historyBtn.offsetWidth + 6;

          const exportGroup = document.querySelector('.nlm-export-btn-group');
          let maxAllowedLeft = rect.right - triggerBtn.offsetWidth;
          if (exportGroup && exportGroup.offsetWidth > 0 && exportGroup.getBoundingClientRect().left > rect.left + 100) {
            maxAllowedLeft = exportGroup.getBoundingClientRect().left - triggerBtn.offsetWidth - 6;
          }

          const calculatedLeft = Math.round(rect.left + offset);
          if (calculatedLeft <= maxAllowedLeft + 10) {
            const top = Math.round(rect.top - triggerBtn.offsetHeight);
            if (lastDisplay !== '') { triggerBtn.style.display = ''; lastDisplay = ''; }
            if (lastLeft !== calculatedLeft) { triggerBtn.style.left = `${calculatedLeft}px`; lastLeft = calculatedLeft; }
            if (lastTop !== top) { triggerBtn.style.top = `${top}px`; lastTop = top; }
          } else if (lastDisplay !== 'none') {
            triggerBtn.style.display = 'none';
            lastDisplay = 'none';
          }
        } else if (lastDisplay !== 'none') {
          triggerBtn.style.display = 'none';
          lastDisplay = 'none';
        }
      } else if (lastDisplay !== 'none') {
        triggerBtn.style.display = 'none';
        lastDisplay = 'none';
      }
    }
    posTimer = requestAnimationFrame(updateBtnPosition);
  }

  function togglePanel() { panel ? closePanel() : openPanel(); }

  /**
   * 打开来源引用面板
   */
  async function openPanel() {
    if (panel) return;
    NLM.PanelManager?.activate('sourceCitation');

    panel = document.createElement('div');
    panel.className = 'nlm-source-cite-panel';

    if (triggerBtn) {
      const rect = triggerBtn.getBoundingClientRect();
      const bottomOffset = window.innerHeight - rect.top;
      panel.style.left = `${rect.left}px`;
      panel.style.bottom = `${bottomOffset}px`;
      panel.style.width = `${panelSize.width}px`;
      panel.style.height = `${panelSize.height}px`;
    }

    // 先渲染加载态
    panel.innerHTML = buildPanelHtml(null, true);
    document.body.appendChild(panel);
    setupResizeHandler();
    setTimeout(() => document.addEventListener('click', handleOutsideClick), 100);

    // 异步加载来源列表
    try {
      cachedSources = await fetchSourceList();
    } catch (err) {
      console.warn(LOG, '获取来源列表失败:', err);
      cachedSources = [];
    }

    renderSourceList('');
    setupSearchHandler();

    // 绑定快捷键切换事件
    const triggerSelect = panel.querySelector('.nlm-cite-config-select');
    if (triggerSelect) {
      triggerSelect.addEventListener('change', (e) => {
        triggerCharConfig = e.target.value;
        NLM.Storage.set('sourceCitationTriggerChar', triggerCharConfig);
        console.log(LOG, '更新唤起键设定:', triggerCharConfig);
      });
    }

    // 绑定引用包裹格式切换事件
    const quoteSelect = panel.querySelector('.nlm-cite-quote-select');
    if (quoteSelect) {
      quoteSelect.addEventListener('change', (e) => {
        quoteFormatConfig = e.target.value;
        NLM.Storage.set('sourceCitationQuoteFormat', quoteFormatConfig);
        console.log(LOG, '更新引用包裹格式设定:', quoteFormatConfig);
        renderSourceList(panel.querySelector('.nlm-cite-search-input')?.value || '');
      });
    }
  }

  /**
   * 构建面板 HTML 骨架
   */
  function buildPanelHtml(sourcesHtml, isLoading) {
    const triggerLabel = NLM.i18n.get('sourceCitationTriggerLabel') || '唤起:';
    const triggerBoth = NLM.i18n.get('sourceCitationTriggerBoth') || '@ 或 /';
    const triggerAt = NLM.i18n.get('sourceCitationTriggerAt') || '@';
    const triggerSlash = NLM.i18n.get('sourceCitationTriggerSlash') || '/';
    const triggerNone = NLM.i18n.get('sourceCitationTriggerNone') || '禁用';

    const quoteLabel = NLM.i18n.get('sourceCitationQuoteLabel') || '格式:';
    const quoteBook = NLM.i18n.get('sourceCitationQuoteBook') || '《书名号》';
    const quoteDouble = NLM.i18n.get('sourceCitationQuoteDouble') || '"双引号"';
    const quoteCnDouble = NLM.i18n.get('sourceCitationQuoteCnDouble') || '“中文引号”';
    const quoteCorner = NLM.i18n.get('sourceCitationQuoteCorner') || '「直角引号」';
    const quoteNone = NLM.i18n.get('sourceCitationQuoteNone') || '纯文件名';

    return `
      <div class="nlm-resize-handle-tr" title="拖动右上角调整大小">
        <svg width="12" height="12" viewBox="0 0 12 12">
          <line x1="2" y1="0" x2="12" y2="10" stroke="currentColor" stroke-width="1.5" stroke-opacity="0.3" />
          <line x1="6" y1="0" x2="12" y2="6" stroke="currentColor" stroke-width="1.5" stroke-opacity="0.3" />
          <line x1="10" y1="0" x2="12" y2="2" stroke="currentColor" stroke-width="1.5" stroke-opacity="0.3" />
        </svg>
      </div>
      <div class="nlm-cite-header">
        <h3>${NLM.i18n.get('sourceCitationPanelTitle')}</h3>
        <div class="nlm-cite-config-select-wrapper">
          <span class="nlm-cite-config-label">${triggerLabel}</span>
          <select class="nlm-cite-config-select" title="配置在提问框内输入什么字符来快捷呼出此列表">
            <option value="both" ${triggerCharConfig === 'both' ? 'selected' : ''}>${triggerBoth}</option>
            <option value="at" ${triggerCharConfig === 'at' ? 'selected' : ''}>${triggerAt}</option>
            <option value="slash" ${triggerCharConfig === 'slash' ? 'selected' : ''}>${triggerSlash}</option>
            <option value="none" ${triggerCharConfig === 'none' ? 'selected' : ''}>${triggerNone}</option>
          </select>
          <span class="nlm-cite-config-label" style="margin-left: 6px;">${quoteLabel}</span>
          <select class="nlm-cite-quote-select" title="配置来源名称插入时的包裹格式">
            <option value="book" ${quoteFormatConfig === 'book' ? 'selected' : ''}>${quoteBook}</option>
            <option value="double" ${quoteFormatConfig === 'double' ? 'selected' : ''}>${quoteDouble}</option>
            <option value="cn_double" ${quoteFormatConfig === 'cn_double' ? 'selected' : ''}>${quoteCnDouble}</option>
            <option value="corner" ${quoteFormatConfig === 'corner' ? 'selected' : ''}>${quoteCorner}</option>
            <option value="none" ${quoteFormatConfig === 'none' ? 'selected' : ''}>${quoteNone}</option>
          </select>
        </div>
      </div>
      <div class="nlm-cite-search-wrapper">
        <input type="text" class="nlm-cite-search-input" placeholder="${NLM.i18n.get('sourceCitationSearchPlaceholder')}" />
      </div>
      <div class="nlm-cite-tip" style="margin: 0 12px 8px; padding: 8px 12px; border-radius: 8px; background: rgba(255,255,255,0.03); font-size: 11px; color: #9aa0a6; line-height: 1.4;">
        ${NLM.i18n.get('sourceCitationTip') || '💡 提示：在提问框内输入 @ 或 / 即可快速唤起此引用列表。'}
      </div>
      <div class="nlm-cite-list">
        ${isLoading ? `
          <div class="nlm-cite-loading">
            <div class="nlm-cite-loading-spinner"></div>
            <div>正在加载来源列表...</div>
          </div>
        ` : (sourcesHtml || `<div class="nlm-cite-empty">${NLM.i18n.get('sourceCitationEmpty')}</div>`)}
      </div>
    `;
  }

  /**
   * 获取来源列表（从侧边栏面板提取）
   * 统一复用 NLM.SourceDOM 架构能力
   */
  async function fetchSourceList() {
    if (NLM.SourceDOM && typeof NLM.SourceDOM.getVisibleSources === 'function') {
      return NLM.SourceDOM.getVisibleSources();
    }
    if (NLM.BatchDelete && typeof NLM.BatchDelete.getVisibleSources === 'function') {
      return NLM.BatchDelete.getVisibleSources();
    }
    return [];
  }

  /**
   * 渲染过滤后的来源列表
   */
  function renderSourceList(query) {
    if (!panel) return;
    const listContainer = panel.querySelector('.nlm-cite-list');
    if (!listContainer) return;

    let filtered = cachedSources;
    if (query) {
      const q = query.toLowerCase();
      filtered = cachedSources.filter(s => s.title.toLowerCase().includes(q));
    }

    if (filtered.length === 0) {
      listContainer.innerHTML = `<div class="nlm-cite-empty">${query ? NLM.i18n.get('sourceCitationEmpty') : NLM.i18n.get('sourceCitationEmpty')}</div>`;
      return;
    }

    listContainer.innerHTML = filtered.map(source => {
      const isImgIcon = source.icon && (source.icon.startsWith('http') || source.icon.startsWith('data:'));
      const iconHtml = isImgIcon
        ? `<img class="cite-item-icon" src="${source.icon}" alt="">`
        : `<span class="cite-item-icon-text">${getIconEmoji(source.icon)}</span>`;

      return `
        <div class="nlm-source-cite-item" data-title="${escapeAttr(source.title)}">
          ${iconHtml}
          <span class="cite-item-title">${escapeHtml(source.title)}</span>
          <span class="cite-item-quote">${getQuoteIndicator()}</span>
        </div>
      `;
    }).join('');

    // 绑定点击事件
    listContainer.querySelectorAll('.nlm-source-cite-item').forEach(item => {
      item.addEventListener('click', () => {
        const title = item.dataset.title;
        insertCitation(title);
        closePanel();
      });
    });
  }

  /**
   * 将来源名称以指定格式（默认《书名号》）插入到输入框的当前光标位置
   */
  function insertCitation(sourceTitle) {
    const input = NLM.DOM.findChatInput();
    if (!input) {
      NLM.DOM.showToast(NLM.i18n.get('toastInputNotFound'), window.innerWidth / 2, 100, false);
      return;
    }

    const citationText = formatCitationTitle(sourceTitle);

    if (input instanceof HTMLTextAreaElement) {
      // textarea: 在光标位置插入
      const start = input.selectionStart || 0;
      const end = input.selectionEnd || 0;
      const before = input.value.substring(0, start);
      const after = input.value.substring(end);
      // 如果光标前有非空白字符，加一个空格分隔
      const spaceBefore = before.length > 0 && !/\s$/.test(before) ? ' ' : '';
      const spaceAfter = after.length > 0 && !/^\s/.test(after) ? ' ' : '';
      const newValue = before + spaceBefore + citationText + spaceAfter + after;

      const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
        window.HTMLTextAreaElement.prototype, 'value'
      ).set;
      nativeInputValueSetter.call(input, newValue);
      input.dispatchEvent(new Event('input', { bubbles: true }));

      // 将光标放到插入文本之后
      const newCursorPos = start + spaceBefore.length + citationText.length + spaceAfter.length;
      input.selectionStart = input.selectionEnd = newCursorPos;
    } else {
      // contenteditable: 在光标位置插入
      input.focus();
      const sel = window.getSelection();

      // 确保光标在输入框内
      if (!sel.rangeCount || !input.contains(sel.anchorNode)) {
        // 如果光标不在输入框内，移到末尾
        const range = document.createRange();
        range.selectNodeContents(input);
        range.collapse(false);
        sel.removeAllRanges();
        sel.addRange(range);
      }

      // 在当前光标位置插入文本
      const currentText = NLM.DOM.getInputText(input);
      const spaceBefore = currentText.length > 0 && sel.anchorOffset > 0 ? ' ' : '';
      try {
        document.execCommand('insertText', false, spaceBefore + citationText);
      } catch {
        // execCommand 失败时的兜底
        const textNode = document.createTextNode(spaceBefore + citationText);
        const range = sel.getRangeAt(0);
        range.deleteContents();
        range.insertNode(textNode);
        range.setStartAfter(textNode);
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
      }
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }

    input.focus();
    NLM.DOM.showToast(NLM.i18n.get('sourceCitationInserted'), window.innerWidth / 2, 100, true);
  }

  /**
   * 设置搜索框事件
   */
  function setupSearchHandler() {
    if (!panel) return;
    const searchInput = panel.querySelector('.nlm-cite-search-input');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        renderSourceList(e.target.value.trim());
      });
      // 自动聚焦搜索框
      setTimeout(() => searchInput.focus(), 100);
    }
  }

  /**
   * 设置面板拖拽调整大小（复用 NLM.DOM.makeResizable）
   */
  function setupResizeHandler() {
    NLM.DOM.makeResizable(panel, {
      handleSelector: '.nlm-resize-handle-tr',
      minWidth: 260,
      minHeight: 300,
      onResizeEnd: ({ width, height }) => {
        panelSize = { width, height };
        NLM.Storage.set('sourceCitationPanelSize', panelSize);
      }
    });
  }

  function closePanel() {
    if (panel) panel.remove();
    panel = null;
    document.removeEventListener('click', handleOutsideClick);
    NLM.PanelManager?.deactivate('sourceCitation');
  }

  function handleOutsideClick(e) {
    if (panel && !panel.contains(e.target) && e.target !== triggerBtn) closePanel();
  }

  /**
   * 根据 Material Icon 名称返回对应 Emoji
   */
  function getIconEmoji(iconName) {
    const map = {
      'description': '📄',
      'picture_as_pdf': '📕',
      'link': '🔗',
      'videocam': '🎬',
      'audio_file': '🎵',
      'web': '🌐',
      'code': '💻',
      'article': '📰',
      'insert_drive_file': '📁',
    };
    return map[iconName] || '📄';
  }

  function escapeHtml(str) {
    return NLM.DOM.escapeHtml(str);
  }

  function escapeAttr(str) {
    return str.replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  // ==========================================
  // @ / 输入框自动补全联想模块 (复用 NLM.ChatAutocomplete)
  // ==========================================

  function initAutocomplete() {
    autocompleteInstance = NLM.ChatAutocomplete.createInstance({
      id: 'sourceCitation',
      getTriggers: () => {
        if (triggerCharConfig === 'none') return [];
        if (triggerCharConfig === 'at') return ['@'];
        if (triggerCharConfig === 'slash') return ['/'];
        return ['@', '/'];
      },
      validatePrecedingChar: (prevChar, trigger) => {
        if (trigger === '/') {
          return !/[a-zA-Z0-9]/.test(prevChar);
        }
        return true;
      },
      fetchItems: async (trigger, query) => {
        if (cachedSources.length === 0) {
          try { cachedSources = await fetchSourceList(); } catch (e) {}
        }
        const q = (query || '').toLowerCase();
        return cachedSources.filter(s => s.title.toLowerCase().includes(q));
      },
      renderItem: (source, index, isActive) => {
        const isImgIcon = source.icon && (source.icon.startsWith('http') || source.icon.startsWith('data:'));
        const iconHtml = isImgIcon
          ? `<img class="autocomplete-icon" src="${source.icon}" alt="" style="width:16px;height:16px;object-fit:cover;border-radius:3px;">`
          : `<span class="autocomplete-icon">${getIconEmoji(source.icon)}</span>`;
        const activeClass = isActive ? 'active' : '';

        return `
          <div class="nlm-autocomplete-item ${activeClass}" data-index="${index}">
            ${iconHtml}
            <span class="autocomplete-title">${NLM.DOM.escapeHtml(source.title)}</span>
          </div>
        `;
      },
      emptyHtml: `<div class="nlm-autocomplete-empty">${NLM.i18n.get('sourceCitationEmpty')}</div>`,
      footerHtml: `
        <div class="nlm-autocomplete-footer">
          按 ↑↓ 切换，Enter/Tab 确认，Esc 取消
        </div>
      `,
      onSelect: (input, selected, triggerInfo) => {
        applySelection(input, selected.title, triggerInfo);
      }
    });

    autocompleteInstance.attach();
  }

  function closeAutocompleteDropdown() {
    if (autocompleteInstance) {
      autocompleteInstance.close();
    }
  }

  /**
   * 将选定的来源名称替换到触发字符处
   */
  function applySelection(input, sourceTitle, triggerInfo) {
    const citation = formatCitationTitle(sourceTitle);

    if (input instanceof HTMLTextAreaElement) {
      const val = input.value;
      const cursor = input.selectionStart;
      const before = val.substring(0, triggerInfo.index);
      const after = val.substring(cursor);

      const spaceBefore = before.length > 0 && !/\s$/.test(before) ? ' ' : '';
      const spaceAfter = after.length > 0 && !/^\s/.test(after) ? ' ' : '';
      const newValue = before + spaceBefore + citation + spaceAfter + after;

      const nativeSetter = Object.getOwnPropertyDescriptor(
        window.HTMLTextAreaElement.prototype, 'value'
      ).set;
      nativeSetter.call(input, newValue);
      input.dispatchEvent(new Event('input', { bubbles: true }));

      const newCursor = triggerInfo.index + spaceBefore.length + citation.length + spaceAfter.length;
      input.selectionStart = input.selectionEnd = newCursor;
    } else {
      // contenteditable
      input.focus();
      const sel = window.getSelection();
      if (sel.rangeCount > 0) {
        const range = sel.getRangeAt(0);
        const textNode = range.startContainer;
        if (input.contains(textNode) && textNode.nodeType === Node.TEXT_NODE) {
          const offset = triggerInfo.index;
          range.setStart(textNode, offset);
          range.setEnd(textNode, offset + triggerInfo.query.length + 1);
          range.deleteContents();

          const spaceBefore = offset > 0 && textNode.textContent.charAt(offset - 1) !== ' ' ? ' ' : '';
          
          try {
            document.execCommand('insertText', false, spaceBefore + citation);
          } catch {
            const node = document.createTextNode(spaceBefore + citation);
            range.insertNode(node);
            range.setStartAfter(node);
            range.collapse(true);
            sel.removeAllRanges();
            sel.addRange(range);
          }
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }
      }
    }
    input.focus();
    closeAutocompleteDropdown();
    NLM.DOM.showToast(NLM.i18n.get('sourceCitationInserted'), window.innerWidth / 2, 100, true);
  }

  /**
   * 拦截全局点击，如果是来源文件的三个点菜单按钮，缓存其文件名
   */
  function handleSourceMoreClick(e) {
    const item = e.target.closest('single-source-container, .single-source-container, mat-list-item, .mat-mdc-list-item, .source-card, .source-item');
    if (item) {
      const btn = e.target.closest('button');
      if (btn) {
        let title = '';
        const titleEl = item.querySelector('.source-title, .title, h4, [class*="title"], [class*="name"]');
        if (titleEl) {
          title = titleEl.innerText.trim();
        } else {
          let cloned = item.cloneNode(true);
          cloned.querySelectorAll('mat-icon, button, img, .material-symbols-outlined').forEach(el => el.remove());
          title = cloned.innerText.trim().split('\n')[0].trim();
        }
        
        if (title) {
          lastClickedSourceName = title;
          console.log(LOG, 'Recorded last clicked source name:', lastClickedSourceName);
        }
      }
    }
  }

  /**
   * 动态监测 mat-mdc-menu 插入并注入复制文件名按钮
   */
  function setupMenuMutationObserver() {
    if (menuObserver) return;
    
    menuObserver = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (node.nodeType !== Node.ELEMENT_NODE) continue;
          
          const menuContent = node.querySelector('.mat-mdc-menu-content') || 
                              (node.classList.contains('mat-mdc-menu-content') ? node : null);
                              
          if (menuContent) {
            if (menuContent.querySelector('.nlm-copy-source-name-button')) continue;
            
            const hasDeleteBtn = menuContent.querySelector('.more-menu-delete-source-button');
            const hasEditBtn = menuContent.querySelector('.more-menu-edit-source-button');
            
            if (hasDeleteBtn || hasEditBtn) {
              injectCopyNameButton(menuContent);
            }
          }
        }
      }
    });
    
    menuObserver.observe(document.body, { childList: true, subtree: true });
  }

  /**
   * 注入“复制文件名”按钮
   */
  function injectCopyNameButton(menuContent) {
    const refItem = menuContent.querySelector('.more-menu-edit-source-button, .more-menu-delete-source-button');
    if (!refItem) return;
    
    const parentDiv = refItem.parentElement;
    if (!parentDiv) return;
    
    const newDiv = parentDiv.cloneNode(true);
    newDiv.className = 'ng-star-inserted';
    
    const btn = newDiv.querySelector('button');
    btn.className = 'mat-mdc-menu-item mat-focus-indicator more-menu-button nlm-copy-source-name-button';
    btn.removeAttribute('jslog');
    
    const icon = btn.querySelector('mat-icon');
    if (icon) {
      icon.textContent = 'content_copy';
    }
    
    const textSpan = btn.querySelector('.mat-mdc-menu-item-text');
    if (textSpan) {
      textSpan.textContent = NLM.i18n.get('btnCopySourceName') || '复制文件名';
    }
    
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      
      if (lastClickedSourceName) {
        navigator.clipboard.writeText(lastClickedSourceName).then(() => {
          NLM.DOM.showToast(NLM.i18n.get('toastSourceNameCopied') || '✓ 文件名已复制', window.innerWidth / 2, 100, false);
        }).catch(err => {
          console.error('Failed to copy source name:', err);
        });
      }
      
      const overlayPane = menuContent.closest('.cdk-overlay-pane');
      if (overlayPane) {
        const backdrop = document.querySelector('.cdk-overlay-backdrop');
        if (backdrop) backdrop.click();
        else overlayPane.remove();
      }
    });
    
    menuContent.appendChild(newDiv);
  }

  /**
   * 初始化模块
   */
  async function init() {
    try {
      const sizeData = await NLM.Storage.get('sourceCitationPanelSize');
      if (sizeData) panelSize = sizeData;
    } catch {}
    try {
      const savedTrigger = await NLM.Storage.get('sourceCitationTriggerChar');
      if (savedTrigger) triggerCharConfig = savedTrigger;
    } catch {}
    try {
      const savedQuoteFormat = await NLM.Storage.get('sourceCitationQuoteFormat');
      if (savedQuoteFormat) quoteFormatConfig = savedQuoteFormat;
    } catch {}

    storageListener = (changes, area) => {
      if (changes.sourceCitationTriggerChar) {
        triggerCharConfig = changes.sourceCitationTriggerChar.newValue || 'both';
        if (panel) {
          const select = panel.querySelector('.nlm-cite-config-select');
          if (select) select.value = triggerCharConfig;
        }
      }
      if (changes.sourceCitationQuoteFormat) {
        quoteFormatConfig = changes.sourceCitationQuoteFormat.newValue || 'book';
        if (panel) {
          const select = panel.querySelector('.nlm-cite-quote-select');
          if (select) select.value = quoteFormatConfig;
          renderSourceList(panel.querySelector('.nlm-cite-search-input')?.value || '');
        }
      }
    };
    NLM.Storage.onChange(storageListener);

    createTriggerButton();
    posTimer = requestAnimationFrame(updateBtnPosition);
    NLM.PanelManager?.register('sourceCitation', { close: closePanel });

    // 绑定全局 @ / 联想事件 (复用 NLM.ChatAutocomplete)
    initAutocomplete();

    // 来源菜单复制文件名拦截与监测
    document.addEventListener('click', handleSourceMoreClick, true);
    setupMenuMutationObserver();

    console.log(LOG, '已启动');
  }

  /**
   * 销毁模块
   */
  function destroy() {
    closePanel();
    NLM.PanelManager?.unregister('sourceCitation');
    if (storageListener) {
      NLM.Storage.offChange(storageListener);
      storageListener = null;
    }
    if (autocompleteInstance) {
      autocompleteInstance.detach();
      autocompleteInstance = null;
    }
    if (triggerBtn) triggerBtn.remove();
    if (posTimer) cancelAnimationFrame(posTimer);
    triggerBtn = null;

    // 清理来源菜单复制文件名拦截与监测
    document.removeEventListener('click', handleSourceMoreClick, true);
    if (menuObserver) {
      menuObserver.disconnect();
      menuObserver = null;
    }
  }

  return { init, destroy, closePanel, closeAutocompleteDropdown };
})();
