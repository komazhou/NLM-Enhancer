/**
 * NLM Enhancer 来源引用模块 (Source Citation)
 * 在输入框旁提供快捷按钮，点击后弹出来源列表面板，
 * 支持模糊搜索过滤，点击来源名称后将 "来源名称" 插入当前光标位置
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.SourceCitation = (() => {
  const LOG = '[NLM Enhancer SourceCitation]';

  let triggerBtn = null;
  let panel = null;
  let posTimer = null;
  let cachedSources = []; // 缓存来源列表
  let panelSize = { width: 320, height: 420 };
  let triggerCharConfig = 'both'; // 触发字符设定: 'both' | 'at' | 'slash' | 'none'

  // === 联想提示相关私有变量 ===
  let autocompleteDropdown = null;
  let activeAutocompleteIndex = 0;
  let filteredAutocompleteSources = [];
  let currentTriggerInfo = null;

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

  /**
   * 持续跟踪按钮位置，排列在提示词库和历史记录按钮右侧
   */
  function updateBtnPosition() {
    if (triggerBtn) {
      const container = NLM.DOM.findChatInputContainer();
      if (container) {
        const rect = container.getBoundingClientRect();
        if (rect.width > 0 && rect.top > 0) {
          triggerBtn.style.display = '';
          // 计算已有按钮的总宽度，排在最右侧
          let offset = 0;
          const promptBtn = document.querySelector('.nlm-prompt-trigger');
          const historyBtn = document.querySelector('.nlm-history-trigger');
          if (promptBtn && promptBtn.offsetWidth > 0) offset += promptBtn.offsetWidth + 8;
          if (historyBtn && historyBtn.offsetWidth > 0) offset += historyBtn.offsetWidth + 8;
          if (offset === 0) offset = 0; // 无其他按钮时紧贴左端
          triggerBtn.style.left = `${rect.left + offset}px`;
          triggerBtn.style.top = `${rect.top - triggerBtn.offsetHeight}px`;
        } else {
          triggerBtn.style.display = 'none';
        }
      } else {
        triggerBtn.style.display = 'none';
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
    // 互斥逻辑：关闭其他面板
    if (NLM.PromptVault && NLM.PromptVault.closePanel) NLM.PromptVault.closePanel();
    if (NLM.QuestionHistory && NLM.QuestionHistory.closePanel) NLM.QuestionHistory.closePanel();
    if (NLM.StashCart && NLM.StashCart.closeCartPanel) NLM.StashCart.closeCartPanel();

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
  }

  /**
   * 构建面板 HTML 骨架
   */
  function buildPanelHtml(sourcesHtml, isLoading) {
    const triggerLabel = NLM.i18n.get('sourceCitationTriggerLabel') || '唤起键:';
    const triggerBoth = NLM.i18n.get('sourceCitationTriggerBoth') || '@ 或 /';
    const triggerAt = NLM.i18n.get('sourceCitationTriggerAt') || '@';
    const triggerSlash = NLM.i18n.get('sourceCitationTriggerSlash') || '/';
    const triggerNone = NLM.i18n.get('sourceCitationTriggerNone') || '禁用';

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
   * 复用 batchDeleteSources 模块的面板定位和来源扫描能力
   */
  async function fetchSourceList() {
    // 策略1：使用 NLM.BatchDelete 暴露的面板查找功能
    if (NLM.BatchDelete && typeof NLM.BatchDelete.findPanelContainer === 'function') {
      const sourcePanel = NLM.BatchDelete.findPanelContainer();
      if (sourcePanel && typeof NLM.BatchDelete.getVisibleSources === 'function') {
        return NLM.BatchDelete.getVisibleSources(sourcePanel);
      }
    }

    // 策略2：自行从 DOM 中提取来源标题
    return extractSourcesFromDOM();
  }

  /**
   * 从 DOM 中提取所有来源名称（独立实现，不依赖 BatchDelete 模块导出）
   */
  function extractSourcesFromDOM() {
    const sources = [];

    // 策略A: 寻找来源面板
    const panelSelectors = [
      '.source-panel',
      '.sources-list-container',
      '.sources-panel',
      'aside',
      '[role="complementary"]',
      '[role="navigation"]'
    ];

    let sourcePanel = null;
    for (const sel of panelSelectors) {
      const el = document.querySelector(sel);
      if (el && el.offsetWidth > 0) { sourcePanel = el; break; }
    }

    if (!sourcePanel) {
      // 通过 "添加来源" / "Add source" 按钮反向查找
      const buttons = document.querySelectorAll('button');
      for (const btn of buttons) {
        const text = (btn.textContent || btn.innerText || '').trim().toLowerCase();
        if (text.includes('添加来源') || text.includes('add source') || text.includes('add sources')) {
          sourcePanel = btn.closest('aside, [role="complementary"], [role="navigation"], div') || btn.parentElement;
          break;
        }
      }
    }

    if (!sourcePanel) return sources;

    // 策略B: 在面板中查找来源项
    const itemSelectors = [
      'single-source-container',
      '.single-source-container',
      'mat-list-item',
      '.mat-mdc-list-item',
      '.source-card',
      '.source-item',
      '[role="listitem"]'
    ];

    let items = [];
    for (const sel of itemSelectors) {
      items = Array.from(sourcePanel.querySelectorAll(sel));
      if (items.length > 0) break;
    }

    // 策略C: 启发式查找含 more_vert 菜单的卡片
    if (items.length === 0) {
      const buttons = Array.from(sourcePanel.querySelectorAll('button'));
      const foundItems = new Set();
      for (const btn of buttons) {
        const hasMoreVert = Array.from(btn.querySelectorAll('mat-icon, .material-symbols-outlined'))
          .some(i => (i.textContent || '').includes('more_vert'));
        if (hasMoreVert) {
          const item = btn.closest('single-source-container, .single-source-container, mat-list-item, .mat-mdc-list-item, .source-card, [role="listitem"]') || btn.parentElement;
          if (item && item !== sourcePanel) foundItems.add(item);
        }
      }
      items = Array.from(foundItems);
    }

    for (const item of items) {
      const title = extractTitle(item);
      if (!title) continue;

      let icon = 'description';
      const imgEl = item.querySelector('img');
      if (imgEl && imgEl.getAttribute('src')) {
        icon = imgEl.getAttribute('src');
      } else {
        const iconEl = item.querySelector('mat-icon, .google-symbols, .material-symbols-outlined');
        if (iconEl) icon = (iconEl.textContent || 'description').trim();
      }

      sources.push({ title, icon });
    }

    return sources;
  }

  /**
   * 从来源 DOM 元素中提取标题（多级回退策略）
   */
  function extractTitle(item) {
    if (!item) return '';

    // 1. 优先寻找专门的标题类
    const titleEl = item.querySelector('.source-title, .gemini-chat-group-title, [class*="source-title"], [class*="group-title"]');
    let title = '';

    if (titleEl) {
      title = titleEl.getAttribute('aria-label') || titleEl.getAttribute('title') || titleEl.textContent || '';
    }

    // 2. 寻找 tooltip 属性
    if (!title.trim() || isActionText(title)) {
      const tooltipEls = item.querySelectorAll('[matTooltip], [data-tooltip], [title], [aria-label]');
      for (const el of tooltipEls) {
        const val = el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('data-tooltip') || '';
        if (val.trim() && !isActionText(val)) { title = val; break; }
      }
    }

    // 3. 兜底：最长非功能性文本
    if (!title.trim() || isActionText(title)) {
      const texts = Array.from(item.querySelectorAll('span, div'))
        .map(el => (el.textContent || '').trim())
        .filter(t => t.length > 0 && !isActionText(t));
      texts.sort((a, b) => b.length - a.length);
      title = texts[0] || '';
    }

    title = title.trim();

    // 4. URL 解码
    if (title.includes('%')) {
      try { title = decodeURIComponent(title); } catch {}
    }

    return title;
  }

  /**
   * 判断是否为功能性操作文本
   */
  function isActionText(text) {
    if (!text) return false;
    const t = text.trim().toLowerCase();
    return (
      t === '更多' || t === 'more' || t === 'more_vert' ||
      t === 'delete' || t === '删除' || t === 'remove' ||
      t === 'cancel' || t === '取消' || t === 'check' ||
      t === 'checkbox' || t === 'allsources' || t === '全选'
    );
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
          <span class="cite-item-quote">"…"</span>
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
   * 将来源名称以 "来源名称" 格式插入到输入框的当前光标位置
   */
  function insertCitation(sourceTitle) {
    const input = NLM.DOM.findChatInput();
    if (!input) {
      NLM.DOM.showToast(NLM.i18n.get('toastInputNotFound'), window.innerWidth / 2, 100, false);
      return;
    }

    const citationText = `"${sourceTitle}"`;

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
   * 设置面板拖拽调整大小
   */
  function setupResizeHandler() {
    const handle = panel.querySelector('.nlm-resize-handle-tr');
    if (!handle) return;
    let isResizing = false;
    let startX, startY, startWidth, startHeight;

    handle.addEventListener('mousedown', (e) => {
      isResizing = true;
      startX = e.clientX; startY = e.clientY;
      startWidth = panel.offsetWidth; startHeight = panel.offsetHeight;
      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);
      e.preventDefault();
    });

    function onMouseMove(e) {
      if (!isResizing) return;
      const dx = e.clientX - startX;
      const dy = startY - e.clientY;
      const newW = Math.max(260, startWidth + dx);
      const newH = Math.max(300, startHeight + dy);
      panel.style.width = `${newW}px`;
      panel.style.height = `${newH}px`;
      panelSize = { width: newW, height: newH };
    }

    function onMouseUp() {
      if (isResizing) {
        isResizing = false;
        NLM.Storage.set('sourceCitationPanelSize', panelSize);
        document.removeEventListener('mousemove', onMouseMove);
        document.removeEventListener('mouseup', onMouseUp);
      }
    }
  }

  function closePanel() {
    if (panel) panel.remove();
    panel = null;
    document.removeEventListener('click', handleOutsideClick);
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
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  function escapeAttr(str) {
    return str.replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  // ==========================================
  // @ / 输入框自动补全联想模块
  // ==========================================

  /**
   * 分析输入框文本，检测是否命中 @ 或 / 联想触发条件
   */
  function getTriggerInfo(input) {
    let text = '';
    let cursor = 0;

    if (input instanceof HTMLTextAreaElement) {
      cursor = input.selectionStart || 0;
      text = input.value.substring(0, cursor);
    } else {
      // contenteditable
      const sel = window.getSelection();
      if (!sel.rangeCount) return null;
      const range = sel.getRangeAt(0);
      const textNode = range.startContainer;
      
      if (input.contains(textNode) && textNode.nodeType === Node.TEXT_NODE) {
        text = textNode.textContent.substring(0, range.startOffset);
        cursor = range.startOffset;
      } else {
        return null;
      }
    }

    // 寻找最近的触发字符 @ 或 /
    let lastAt = triggerCharConfig !== 'slash' ? text.lastIndexOf('@') : -1;
    let lastSlash = triggerCharConfig !== 'at' ? text.lastIndexOf('/') : -1;
    const index = Math.max(lastAt, lastSlash);

    if (index === -1) return null;

    const trigger = text.charAt(index);
    
    // 触发前置判定优化：为了方便在写完其它文字后无空格直接唤起
    if (index > 0) {
      const prevChar = text.charAt(index - 1);
      if (trigger === '/') {
        // 斜杠触发：如果前面是英文半角字母或数字，则不唤起，避免普通英文字符路径或算术分数误触
        if (/[a-zA-Z0-9]/.test(prevChar)) {
          return null;
        }
      }
      // @ 触发：允许在任何字符后面直接唤起，无需空格隔开
    }

    const query = text.substring(index + 1);

    // 如果查询词中含有空格，说明已退出联想
    if (/\s/.test(query)) return null;

    return { trigger, query, index };
  }

  /**
   * 判断元素是否为聊天输入框
   */
  function isChatInput(el) {
    if (!el) return false;
    const input = NLM.DOM.findChatInput();
    return el === input || (input && input.contains(el));
  }

  /**
   * 监听并处理输入事件 (输入框实时检测 @ 或 /)
   */
  function handleInput(e) {
    const input = e.target;
    if (!isChatInput(input)) {
      closeAutocompleteDropdown();
      return;
    }

    if (triggerCharConfig === 'none') {
      closeAutocompleteDropdown();
      return;
    }

    const triggerInfo = getTriggerInfo(input);
    if (!triggerInfo) {
      closeAutocompleteDropdown();
      return;
    }

    currentTriggerInfo = triggerInfo;
    triggerAutocomplete(input, triggerInfo);
  }

  /**
   * 执行联想与过滤渲染
   */
  async function triggerAutocomplete(input, triggerInfo) {
    // 只有当联想框刚要创建时（此前不存在），才去扫描 DOM 更新来源缓存
    // 这样既能保证每次新打出触发字符时都获取最新来源，又不会在打字过滤时产生高频 DOM 查询开销
    if (!autocompleteDropdown) {
      try {
        cachedSources = await fetchSourceList();
      } catch (err) {
        console.warn(LOG, '获取来源列表失败:', err);
      }
    }

    const q = triggerInfo.query.toLowerCase();
    filteredAutocompleteSources = cachedSources.filter(s => 
      s.title.toLowerCase().includes(q)
    );

    if (filteredAutocompleteSources.length === 0) {
      renderAutocompleteDropdown(input, `<div class="nlm-autocomplete-empty">${NLM.i18n.get('sourceCitationEmpty')}</div>`);
      return;
    }

    activeAutocompleteIndex = 0;
    const listHtml = filteredAutocompleteSources.map((source, index) => {
      const isImgIcon = source.icon && (source.icon.startsWith('http') || source.icon.startsWith('data:'));
      const iconHtml = isImgIcon
        ? `<img class="autocomplete-icon" src="${source.icon}" alt="" style="width:16px;height:16px;object-fit:cover;border-radius:3px;">`
        : `<span class="autocomplete-icon">${getIconEmoji(source.icon)}</span>`;
      const activeClass = index === 0 ? 'active' : '';

      return `
        <div class="nlm-autocomplete-item ${activeClass}" data-index="${index}">
          ${iconHtml}
          <span class="autocomplete-title">${escapeHtml(source.title)}</span>
        </div>
      `;
    }).join('');

    const footerHtml = `
      <div class="nlm-autocomplete-footer">
        按 ↑↓ 切换，Enter/Tab 确认，Esc 取消
      </div>
    `;

    renderAutocompleteDropdown(input, listHtml + footerHtml);
  }

  /**
   * 渲染下拉列表并定位
   */
  function renderAutocompleteDropdown(input, htmlContent) {
    if (!autocompleteDropdown) {
      autocompleteDropdown = document.createElement('div');
      autocompleteDropdown.className = 'nlm-autocomplete-dropdown';
      document.body.appendChild(autocompleteDropdown);

      setTimeout(() => {
        document.addEventListener('click', handleOutsideAutocompleteClick);
      }, 50);
    }

    autocompleteDropdown.innerHTML = htmlContent;

    const container = NLM.DOM.findChatInputContainer();
    if (container) {
      const rect = container.getBoundingClientRect();
      autocompleteDropdown.style.left = `${rect.left}px`;
      autocompleteDropdown.style.bottom = `${window.innerHeight - rect.top + 8}px`;
      autocompleteDropdown.style.width = `${Math.min(360, rect.width)}px`;
    }

    autocompleteDropdown.querySelectorAll('.nlm-autocomplete-item').forEach(item => {
      item.addEventListener('click', (e) => {
        e.stopPropagation();
        const index = parseInt(item.dataset.index);
        const selected = filteredAutocompleteSources[index];
        if (selected && currentTriggerInfo) {
          applySelection(input, selected.title, currentTriggerInfo);
        }
      });
      item.addEventListener('mouseenter', () => {
        const index = parseInt(item.dataset.index);
        activeAutocompleteIndex = index;
        updateActiveAutocompleteItem();
      });
    });
  }

  function updateActiveAutocompleteItem() {
    if (!autocompleteDropdown) return;
    autocompleteDropdown.querySelectorAll('.nlm-autocomplete-item').forEach((item, index) => {
      if (index === activeAutocompleteIndex) {
        item.classList.add('active');
        item.scrollIntoView({ block: 'nearest' });
      } else {
        item.classList.remove('active');
      }
    });
  }

  function closeAutocompleteDropdown() {
    if (autocompleteDropdown) {
      autocompleteDropdown.remove();
      autocompleteDropdown = null;
    }
    document.removeEventListener('click', handleOutsideAutocompleteClick);
    currentTriggerInfo = null;
    filteredAutocompleteSources = [];
  }

  function handleOutsideAutocompleteClick(e) {
    if (autocompleteDropdown && !autocompleteDropdown.contains(e.target)) {
      closeAutocompleteDropdown();
    }
  }

  /**
   * 监听并处理键盘导航事件
   */
  function handleKeydown(e) {
    const input = e.target;
    if (!isChatInput(input) || !autocompleteDropdown) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filteredAutocompleteSources.length > 0) {
        activeAutocompleteIndex = (activeAutocompleteIndex + 1) % filteredAutocompleteSources.length;
        updateActiveAutocompleteItem();
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filteredAutocompleteSources.length > 0) {
        activeAutocompleteIndex = (activeAutocompleteIndex - 1 + filteredAutocompleteSources.length) % filteredAutocompleteSources.length;
        updateActiveAutocompleteItem();
      }
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      if (filteredAutocompleteSources.length > 0 && activeAutocompleteIndex < filteredAutocompleteSources.length) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        const selected = filteredAutocompleteSources[activeAutocompleteIndex];
        if (selected && currentTriggerInfo) {
          applySelection(input, selected.title, currentTriggerInfo);
        }
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeAutocompleteDropdown();
    }
  }

  /**
   * 将选定的来源名称替换到触发字符处
   */
  function applySelection(input, sourceTitle, triggerInfo) {
    const citation = `"${sourceTitle}"`;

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

    createTriggerButton();
    posTimer = requestAnimationFrame(updateBtnPosition);

    // 绑定全局 @ / 联想事件 (事件委派)
    document.body.addEventListener('input', handleInput, true);
    document.body.addEventListener('keydown', handleKeydown, true);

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
    closeAutocompleteDropdown();
    if (triggerBtn) triggerBtn.remove();
    if (posTimer) cancelAnimationFrame(posTimer);
    triggerBtn = null;

    document.body.removeEventListener('input', handleInput, true);
    document.body.removeEventListener('keydown', handleKeydown, true);

    // 清理来源菜单复制文件名拦截与监测
    document.removeEventListener('click', handleSourceMoreClick, true);
    if (menuObserver) {
      menuObserver.disconnect();
      menuObserver = null;
    }
  }

  return { init, destroy, closePanel };
})();
