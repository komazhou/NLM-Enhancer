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

  /**
   * 创建触发按钮
   */
  function createTriggerButton() {
    if (triggerBtn) return;
    triggerBtn = document.createElement('button');
    triggerBtn.className = 'nlm-source-cite-trigger';
    triggerBtn.innerHTML = `📎<span class="nlm-trigger-label">${NLM.i18n.get('sourceCitationTitle')}</span>`;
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
          // 计算已有按钮的总宽度，排在最右侧
          let offset = 0;
          const promptBtn = document.querySelector('.nlm-prompt-trigger');
          const historyBtn = document.querySelector('.nlm-history-trigger');
          if (promptBtn && promptBtn.offsetWidth > 0) offset += promptBtn.offsetWidth + 8;
          if (historyBtn && historyBtn.offsetWidth > 0) offset += historyBtn.offsetWidth + 8;
          if (offset === 0) offset = 0; // 无其他按钮时紧贴左端
          triggerBtn.style.left = `${rect.left + offset}px`;
          triggerBtn.style.top = `${rect.top - triggerBtn.offsetHeight}px`;
        }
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
  }

  /**
   * 构建面板 HTML 骨架
   */
  function buildPanelHtml(sourcesHtml, isLoading) {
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
      </div>
      <div class="nlm-cite-search-wrapper">
        <input type="text" class="nlm-cite-search-input" placeholder="${NLM.i18n.get('sourceCitationSearchPlaceholder')}" />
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

  /**
   * 初始化模块
   */
  async function init() {
    try {
      const sizeData = await NLM.Storage.get('sourceCitationPanelSize');
      if (sizeData) panelSize = sizeData;
    } catch {}

    createTriggerButton();
    posTimer = requestAnimationFrame(updateBtnPosition);
    console.log(LOG, '已启动');
  }

  /**
   * 销毁模块
   */
  function destroy() {
    closePanel();
    if (triggerBtn) triggerBtn.remove();
    if (posTimer) cancelAnimationFrame(posTimer);
    triggerBtn = null;
  }

  return { init, destroy, closePanel };
})();
