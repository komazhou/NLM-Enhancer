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
  let lastSourceFetchTime = 0; // 缓存时间戳
  let lastForceFetchTime = 0; // 强制刷新时间戳，防止穿透风暴
  let pendingFetchPromise = null; // Singleflight 正在进行中的拉取 Promise
  const CACHE_TTL_MS = 4000; // 4 秒轻量缓存保鲜期
  const MIN_FORCE_INTERVAL_MS = 2500; // 强制穿透最小时间间隔
  let sidebarObserver = null;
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
    posTimer = setTimeout(updateBtnPosition, 350);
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
   * 获取来源列表（优先 RPC 静默直读并与 DOM 实时并集去重，支持强制刷新与 TTL 智能保鲜）
   */
  async function fetchSourceList(force = false) {
    const now = Date.now();
    // 1. 命中未过期缓存且非强制刷新
    if (!force && cachedSources.length > 0 && (now - lastSourceFetchTime < CACHE_TTL_MS)) {
      return cachedSources;
    }

    // 2. 强制刷新节流保护：距离上一次强制刷新不足最小间隔且已有缓存时，直接复用缓存，防止按键连击造成 RPC 洪水
    if (force && cachedSources.length > 0 && (now - lastForceFetchTime < MIN_FORCE_INTERVAL_MS)) {
      return cachedSources;
    }

    // 3. Singleflight 机制：若当前已有后台拉取请求正在进行，复用同一个 Promise 避免重复并发
    if (pendingFetchPromise) {
      return pendingFetchPromise;
    }

    pendingFetchPromise = (async () => {
      try {
        if (force) lastForceFetchTime = Date.now();

        const currentMatch = window.location.pathname.match(/\/notebook\/([a-zA-Z0-9_-]+)/);
        const currentNotebookId = currentMatch ? currentMatch[1] : null;

        let rpcList = [];
        if (currentNotebookId && NLM.Rpc?.getNotebookSources) {
          try {
            const rpcSources = await NLM.Rpc.getNotebookSources(currentNotebookId);
            if (Array.isArray(rpcSources) && rpcSources.length > 0) {
              rpcList = rpcSources.map(s => {
                let icon = 'description';
                if (s.typeCode === 2 || s.typeCode === 4) icon = 'insert_drive_file';
                else if (s.typeCode === 3) icon = 'picture_as_pdf';
                else if (s.typeCode === 8) icon = 'videocam';
                else if (s.typeCode === 9) icon = 'link';
                return { id: s.id, title: s.title, icon };
              });
            }
          } catch (e) {
            console.warn(LOG, 'RPC 获取来源列表异常，回退至 DOM 探测:', e);
          }
        }

        // 兜底并补充实时 DOM 中已渲染的新鲜来源卡片（防止极早期 RPC 网络延迟）
        let domList = [];
        if (NLM.SourceDOM && typeof NLM.SourceDOM.getVisibleSources === 'function') {
          domList = NLM.SourceDOM.getVisibleSources();
        } else if (NLM.BatchDelete && typeof NLM.BatchDelete.getVisibleSources === 'function') {
          domList = NLM.BatchDelete.getVisibleSources();
        }

        // 双轨并集去重（以标题去除前后空白后比对）
        const merged = [...rpcList];
        const seenTitles = new Set(rpcList.map(s => (s.title || '').trim().toLowerCase()));

        domList.forEach(ds => {
          const clean = (ds.title || '').trim().toLowerCase();
          if (clean && !seenTitles.has(clean)) {
            seenTitles.add(clean);
            merged.push(ds);
          }
        });

        // 缓存防毒化核心守卫：只有当拉取到非空有效结果时才更新缓存；如果拉取到空但本地已有缓存，绝不把已有缓存覆写为 []！
        if (merged.length > 0) {
          cachedSources = merged;
          lastSourceFetchTime = Date.now();
        } else if (cachedSources.length === 0) {
          cachedSources = [];
          lastSourceFetchTime = Date.now();
        }

        return cachedSources;
      } finally {
        pendingFetchPromise = null;
      }
    })();

    return pendingFetchPromise;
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
        let items = await fetchSourceList(false);
        const q = (query || '').toLowerCase().trim();
        let matched = items.filter(s => (s.title || '').toLowerCase().includes(q));

        // 核心突破：如果用户键入的搜索词在当前缓存中未命中任何来源，立即强制穿透 RPC 实时重拉，确保刚添加的来源零刷新即刻命中！
        if (matched.length === 0 && q) {
          const fresh = await fetchSourceList(true);
          matched = fresh.filter(s => (s.title || '').toLowerCase().includes(q));
        }

        return matched;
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
   * 监听来源侧边栏卡片变动，自动清空缓存触发新鲜拉取
   */
  function setupSidebarMutationObserver() {
    if (sidebarObserver) {
      sidebarObserver.disconnect();
      sidebarObserver = null;
    }
    const target = NLM.SourceDOM?.findPanelContainer ? NLM.SourceDOM.findPanelContainer() : null;
    // 关键守卫：严禁全屏监听 document.body，避免补全浮层自身 DOM 变动引发自激震荡与死循环清空缓存
    if (!target || target === document.body) {
      return;
    }
    sidebarObserver = new MutationObserver(() => {
      clearTimeout(sidebarObserver._timer);
      sidebarObserver._timer = setTimeout(() => {
        lastSourceFetchTime = 0;
      }, 600);
    });
    sidebarObserver.observe(target, { childList: true, subtree: true });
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
    updateBtnPosition();
    window.addEventListener('resize', updateBtnPosition);
    NLM.PanelManager?.register('sourceCitation', { close: closePanel });

    // 绑定全局 @ / 联想事件 (复用 NLM.ChatAutocomplete)
    initAutocomplete();

    // 来源卡片动态监测（实时保鲜缓存）
    setupSidebarMutationObserver();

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
    if (posTimer) clearTimeout(posTimer);
    window.removeEventListener('resize', updateBtnPosition);
    triggerBtn = null;

    if (sidebarObserver) {
      sidebarObserver.disconnect();
      sidebarObserver = null;
    }
  }

  return { init, destroy, closePanel, closeAutocompleteDropdown };
})();
