/**
 * NLM Enhancer 源资料一键批量删除模块
 * 提供在 Google NotebookLM “源资料（Sources）”面板中的独立多选批量删除弹窗。
 * 纯靠前端 UI 模拟 + 异步步进引擎，天然防御 Google 后端接口变动，且免敏感受权。
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.BatchDelete = (() => {
  const LOG = '[NLM Enhancer BatchDelete]';
  let observer = null;
  let isInitialized = false;
  let floatingProgressEl = null;

  function showFloatingProgress(current, total, title, customKey) {
    if (!floatingProgressEl) {
      floatingProgressEl = document.createElement('div');
      floatingProgressEl.className = 'nlm-floating-progress';
      document.body.appendChild(floatingProgressEl);
    }
    let text = '';
    if (customKey === 'direct') {
      text = title;
    } else {
      const templateKey = customKey || 'batchDeleteProgressText';
      text = NLM.i18n.get(templateKey, [current.toString(), total.toString(), title]);
    }
    floatingProgressEl.innerHTML = `
      <div class="nlm-floating-progress-spinner"></div>
      <span>${text}</span>
    `;
  }

  function hideFloatingProgress() {
    if (floatingProgressEl) {
      const el = floatingProgressEl;
      floatingProgressEl = null;
      el.style.opacity = '0';
      el.style.transform = 'translateY(12px) scale(0.95)';
      el.style.transition = 'all 0.3s ease';
      setTimeout(() => {
        if (el) el.remove();
      }, 300);
    }
  }

  // === 1. 类名混淆 (Class Obfuscation) 隔离保护 ===
  const NLM_SELECTORS = {
    // 整个源资料面板容器选择器
    panelContainer: '.source-panel, .sources-list-container, .sources-panel, [role="navigation"] .sources-list, aside .sources-list, aside',
    
    // 面板内部实际发生滚动、容纳文件列表的滚动容器选择器
    scrollContainer: '.scroll-area-desktop, .sources-list-container, .sources-panel, aside .sources-list, .scrollable-container, aside [role="navigation"]',
    
    // 单个源资料文件条目/卡片的选择器
    sourceItem: 'single-source-container, .single-source-container, mat-list-item, .mat-mdc-list-item, .source-card, .source-item, [role="listitem"]',
    
    // 源资料条目中的原生删除按钮（垃圾桶图标）标准选择器
    deleteButton: 'button[aria-label*="Delete"], button[aria-label*="删除"], button[title*="Delete"], button[title*="删除"], .delete-button, .btn-delete, button.delete-btn, button[aria-label*="trash"]',
    
    // Google 原生确认删除弹窗中的“确认”按钮选择器
    confirmButton: 'mat-dialog-container button.confirm, mat-dialog-container button[color="primary"], .confirm-dialog button[aria-label*="Confirm"], .confirm-dialog button[aria-label*="确认"], button[data-testid*="confirm"], mat-dialog-actions button:last-child'
  };

  /**
   * 智能定位单项原生删除按钮（垃圾桶图标）
   */
  function findDeleteButton(item) {
    if (!item) return null;

    // 1. 尝试直接使用 CSS 标准选择器获取
    const selectorBtn = item.querySelector(NLM_SELECTORS.deleteButton);
    if (selectorBtn) return selectorBtn;

    // 2. 遍历所有按钮，根据属性与文本特征进行匹配
    const buttons = item.querySelectorAll('button, [role="menuitem"]');
    for (const btn of buttons) {
      const aria = (btn.getAttribute('aria-label') || '').toLowerCase();
      const title = (btn.getAttribute('title') || '').toLowerCase();
      const text = (btn.textContent || btn.innerText || '').trim().toLowerCase();

      if (
        aria.includes('delete') || aria.includes('删除') || aria.includes('remove') || aria.includes('trash') ||
        title.includes('delete') || title.includes('删除') || title.includes('remove') || title.includes('trash') ||
        text === 'delete' || text === '删除' || text === 'remove'
      ) {
        return btn;
      }

      // 检查按钮内是否包含垃圾桶图标或 SVG / mat-icon
      const icon = btn.querySelector('mat-icon, .material-icons, .material-symbols-outlined, svg');
      if (icon) {
        const iconText = icon.textContent.trim().toLowerCase();
        if (iconText.includes('delete') || iconText.includes('trash') || iconText.includes('remove')) {
          return btn;
        }
      }
    }

    return null;
  }

  /**
   * 强力模拟点击：分发完整的 mousedown/mouseup/click 事件，确保 100% 触发 Angular/React 的事件处理器
   */
  function simulateClick(element) {
    if (!element) return;
    
    // 优先定位内部的 input 元素，如果存在，则仅对 input 元素分发点击，避免双击抵消
    const input = element.querySelector('input') || (element.tagName === 'INPUT' ? element : null);
    const target = input || element;
    
    target.click();
    
    const events = ['mousedown', 'mouseup', 'click'];
    events.forEach(eventType => {
      const ev = new MouseEvent(eventType, {
        bubbles: true,
        cancelable: true,
        view: window
      });
      target.dispatchEvent(ev);
    });

    // 强行分发 change 和 input 事件，确保 Angular 变化检测触发状态修改！
    target.dispatchEvent(new Event('change', { bubbles: true }));
    target.dispatchEvent(new Event('input', { bubbles: true }));
    
    // 如果 target 是 input，且 element 是它的容器，也给容器分发一下 change
    if (input && element !== input) {
      element.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }

  /**
   * 临时让隐藏的卡片脱离零高度和 pointer-events:none 限制，
   * 触发点击以让 Angular 能够响应全选状态更新，随后立即还原。
   */
  function simulateClickOnHidden(card, cb) {
    if (!cb) return;
    const isHidden = card && card.classList.contains('nlm-source-hidden');
    if (isHidden) {
      card.classList.remove('nlm-source-hidden');
    }

    simulateClick(cb);

    if (isHidden) {
      card.classList.add('nlm-source-hidden');
    }
  }

  /**
   * 智能多级回退匹配算法：寻找 Google 原生确认删除弹窗中的“确认/删除”按钮（增强的宽松匹配版）
   */
  function findConfirmButton() {
    // 1. 全局扫描所有可见的 button 元素
    const buttons = document.querySelectorAll('button');
    const candidates = [];
    
    for (const btn of buttons) {
      // 必须是物理可见的按钮
      if (btn.offsetWidth === 0 && btn.offsetHeight === 0) continue;

      // 绝对不能是我们插件自身的按钮，防止误匹配引起无限循环弹出 confirm() 弹窗
      if (
        btn.classList.contains('nlm-confirm-delete-btn') || 
        btn.closest('.nlm-delete-sources-modal') ||
        btn.closest('.nlm-sidebar-actions-toolbar') ||
        btn.classList.contains('nlm-sidebar-action-btn')
      ) {
        continue;
      }
      
      const text = (btn.textContent || btn.innerText || '').trim();
      
      // 精准提取删除和确认的相关文本特征，同时屏蔽取消、关闭等按钮
      const isConfirmText = 
        text === '删除' || text === '确定' || text === 'Delete' || text === 'Confirm' || text === 'Remove' || text === 'OK' || text === 'Yes' ||
        (text.includes('删除') && !text.includes('取消')) ||
        (text.includes('Delete') && !text.includes('Cancel')) ||
        (text.includes('Confirm') && !text.includes('Cancel'));
        
      if (isConfirmText) {
        candidates.push(btn);
      }
    }
    
    if (candidates.length > 0) {
      // 优先选择在各类弹窗容器（Dialog/Overlay）内部的按钮，防止误伤页面其它普通按钮
      const dialogBtn = candidates.find(btn => {
        let parent = btn.parentElement;
        while (parent) {
          if (
            parent.tagName === 'MAT-DIALOG-CONTAINER' ||
            parent.classList.contains('mat-mdc-dialog-container') ||
            parent.classList.contains('cdk-overlay-pane') ||
            parent.classList.contains('confirm-dialog') ||
            parent.getAttribute('role') === 'dialog' ||
            parent.classList.contains('mat-dialog-surface')
          ) {
            return true;
          }
          parent = parent.parentElement;
        }
        return false;
      });
      
      if (dialogBtn) return dialogBtn;
      
      // 兜底：直接返回第一个文字匹配成功的候选按钮
      return candidates[0];
    }
    
    return null;
  }

  /**
   * 寻找“添加来源”按钮（支持多国语言文本模糊匹配）
   */
  function findAddSourceButton() {
    // 1. 优先使用特异性极高的精确类名或属性定位
    const specBtn = document.querySelector('button.add-source-button, button[aria-label="添加来源"], button[mattooltip="添加来源"]');
    if (specBtn && specBtn.offsetWidth > 0) return specBtn;

    const buttons = document.querySelectorAll('button');
    for (const btn of buttons) {
      const text = (btn.textContent || btn.innerText || '').trim().toLowerCase();
      if (
        text.includes('添加来源') || 
        text.includes('添加源') || 
        text.includes('新增来源') || 
        text.includes('來源') ||
        (text.includes('add') && text.includes('source')) ||
        (text.includes('add') && text.includes('fuente')) ||
        text.includes('añadir fuente') ||
        text.includes('agregar fuente') ||
        text.includes('追加') || // 日文
        text.includes('추가')    // 韩文
      ) {
        if (btn.offsetWidth > 0 && btn.offsetHeight > 0) {
          return btn;
        }
      }
    }
    return null;
  }

  /**
   * 启发式定位：寻找源资料面板容器
   */
  function findPanelContainer() {
    // 1. 优先使用特异性极高的标准类名匹配
    const el = document.querySelector('.source-panel, .sources-list-container, .sources-panel');
    if (el) return el;

    // 2. 特征反向定位法：寻找“添加来源”按钮，并向上回溯找到包容标题的容器
    const addSourceBtn = findAddSourceButton();
    if (addSourceBtn) {
      let current = addSourceBtn.parentElement;
      while (current && current !== document.body) {
        const header = current.querySelector('h2, h3, .sources-title, .title, .panel-header-content, [class*="title"], [class*="header"]');
        if (header) {
          const text = (header.textContent || header.innerText || '').trim();
          if (
            text === '来源' || text === 'Sources' || text === '來源' || 
            text.includes('Source') || text.includes('源') || text.includes('来源') ||
            text.includes('來源') || text.includes('ソース') || text.includes('소스') ||
            text.includes('Fuente')
          ) {
            return current;
          }
        }
        current = current.parentElement;
      }
      
      // 兜底：如果没找到包含特定标题的容器，寻找最近的 aside 等侧栏元素
      const asideFallback = addSourceBtn.closest('aside, [role="complementary"], [role="navigation"]');
      if (asideFallback) return asideFallback;

      // 若连 aside 都没有，直接返回它的二级父节点
      if (addSourceBtn.parentElement && addSourceBtn.parentElement.parentElement) {
        return addSourceBtn.parentElement.parentElement;
      }
    }

    // 3. 备选：寻找 aside 等侧边栏元素，并通过其内部是否包含典型标题来验证
    const aside = document.querySelector('aside, [role="navigation"] .sources-list, aside .sources-list, [role="complementary"]');
    if (aside) {
      const header = aside.querySelector('h2, h3, .sources-title, .title, .panel-header-content, [class*="title"], [class*="header"]');
      if (header) {
        const text = (header.textContent || header.innerText || '').trim();
        if (
          text.includes('Source') || text.includes('源') || text.includes('来源') || 
          text.includes('來源') || text.includes('ソース') || text.includes('소스') || 
          text.includes('Fuente')
        ) {
          return aside;
        }
      }
      return aside;
    }

    // 4. 终极兜底
    return document.querySelector(NLM_SELECTORS.panelContainer);
  }

  /**
   * 智能定位侧栏内的“来源”标题元素，用于挂载操作按钮
   */
  function findHeaderElement(panel) {
    if (!panel) return null;

    // 1. 优先尝试标准的 CSS 选择器
    const standardHeader = panel.querySelector('.panel-header-content, h2, h3, .sources-title, .title');
    if (standardHeader) return standardHeader;

    // 2. 文本特征模糊匹配：在 panel 内部寻找短文本中包含“来源/Sources”的元素
    const elements = panel.querySelectorAll('div, span, h1, h2, h3, h4, h5, h6');
    for (const el of elements) {
      const text = (el.textContent || el.innerText || '').trim();
      // 标题一般字数很少（小于 10 个字）且是物理可见的
      if (text.length > 0 && text.length < 10) {
        if (
          text === '来源' || text === 'Sources' || text === '來源' || 
          text === 'ソース' || text === '소스' || text === 'Fuentes' || text === 'Fuente'
        ) {
          if (el.offsetWidth > 0 && el.offsetHeight > 0) {
            return el;
          }
        }
      }
    }
    return null;
  }

  /**
   * 启发式定位：寻找滚动容器
   */
  function findScrollContainer(panel) {
    let container = panel;
    if (!container || !document.body.contains(container) || container.offsetWidth === 0) {
      container = document.querySelector('sources-panel, .sources-panel, .sources-list-container, main, body') || document.body;
    }
    
    // 1. 匹配选择器
    const el = container.querySelector(NLM_SELECTORS.scrollContainer);
    if (el && el.scrollHeight > el.clientHeight) return el;
    
    // 2. 遍历子元素寻找含有滚动条的容器
    const children = container.querySelectorAll('*');
    for (const child of children) {
      if (child.scrollHeight > child.clientHeight && (window.getComputedStyle(child).overflowY === 'auto' || window.getComputedStyle(child).overflowY === 'scroll')) {
        return child;
      }
    }

    return container;
  }

  /**
   * 寻找当前面板内渲染出来的所有源资料项
   */
  function findSourceItems(panel) {
    if (!panel) return [];

    // 1. 尝试使用选择器
    let items = Array.from(panel.querySelectorAll(NLM_SELECTORS.sourceItem));
    if (items.length > 0) return items;

    // 2. 启发式：寻找含有垃圾桶按钮或 more_vert 菜单的卡片行
    const buttons = Array.from(panel.querySelectorAll('button'));
    const foundItems = new Set();
    buttons.forEach(btn => {
      const hasMoreVert = Array.from(btn.querySelectorAll('mat-icon, .material-symbols-outlined')).some(i => (i.textContent || '').includes('more_vert'));
      const isDel = findDeleteButton(btn.parentElement) || hasMoreVert;
      if (isDel) {
        const item = btn.closest('single-source-container, .single-source-container, mat-list-item, .mat-mdc-list-item, .source-card, .source-item, [role="listitem"]') || btn.parentElement;
        if (item && item !== panel) {
          foundItems.add(item);
        }
      }
    });

    if (foundItems.size > 0) {
      return Array.from(foundItems);
    }

    return Array.from(panel.querySelectorAll('single-source-container, .single-source-container, mat-list-item, .mat-mdc-list-item, .source-card, .source-item'));
  }

  function isGenericActionText(text) {
    if (!text) return false;
    const t = text.trim().toLowerCase();
    return (
      t === '更多' || t === 'more' || t === 'more_vert' || 
      t === 'delete' || t === '删除' || t === 'remove' || 
      t === 'cancel' || t === '取消' || t === 'check' || 
      t === 'checkbox' || t === 'allsources' || t === '全选'
    );
  }

  function extractSourceTitle(item) {
    if (!item) return '';

    // 1. 优先寻找 .source-title 或 .gemini-chat-group-title 等直接标题类
    const titleEl = item.querySelector('.source-title, .gemini-chat-group-title, [class*="source-title"], [class*="group-title"]');
    let title = '';
    
    if (titleEl) {
      title = titleEl.getAttribute('aria-label') || titleEl.getAttribute('title') || titleEl.textContent || '';
    }

    // 2. 备选：寻找包含 tooltip 的其它可疑标题容器，但必须排除“更多”/“More”/“删除”等功能性按钮
    if (!title.trim() || isGenericActionText(title)) {
      const tooltipEls = item.querySelectorAll('[matTooltip], [data-tooltip], [title], [aria-label]');
      for (const el of tooltipEls) {
        const val = el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('data-tooltip') || el.getAttribute('matTooltip') || '';
        if (val.trim() && !isGenericActionText(val)) {
          title = val;
          break;
        }
      }
    }

    // 3. 最终兜底：使用去除了控制项的最长文本
    if (!title.trim() || isGenericActionText(title)) {
      const textNodes = Array.from(item.querySelectorAll('span, div'))
        .map(el => (el.textContent || '').trim())
        .filter(t => t.length > 0 && !isGenericActionText(t));
      textNodes.sort((a, b) => b.length - a.length);
      title = textNodes[0] || '';
    }

    title = title.trim();

    // 4. 对 URL 编码的文件名进行解码以显示美观的中文
    if (title.includes('%')) {
      try {
        title = decodeURIComponent(title);
      } catch (e) {
        console.warn(LOG, '解码文件名失败:', title, e);
      }
    }

    return title || '未命名来源';
  }

  /**
   * 获取当前可见范围内的源资料信息 (含标题和图标)
   */
  function getVisibleSources(panel) {
    const items = findSourceItems(panel);
    return items.map(item => {
      const title = extractSourceTitle(item);

      let icon = 'description';
      const imgEl = item.querySelector('img');
      if (imgEl && imgEl.getAttribute('src')) {
        icon = imgEl.getAttribute('src');
      } else {
        const iconEl = item.querySelector('mat-icon, .google-symbols, .material-symbols-outlined');
        if (iconEl) {
          icon = (iconEl.textContent || 'description').trim();
        }
      }

      return {
        element: item,
        title: title,
        icon: icon
      };
    });
  }

  /**
   * 核心后台扫描算法：利用快速滚动搜集所有虚拟滚动的源资料，搜集完毕后回弹复位
   */
  async function getAllSources(panel) {
    const scrollContainer = findScrollContainer(panel);
    if (!scrollContainer) {
      return getVisibleSources(panel);
    }

    const originalScrollTop = scrollContainer.scrollTop;
    const sourcesMap = new Map();

    let lastScrollTop = -1;
    let isAtBottom = false;

    // 禁用平滑滚动以加快搜集速度
    const originalScrollBehavior = scrollContainer.style.scrollBehavior;
    scrollContainer.style.scrollBehavior = 'auto';

    while (!isAtBottom) {
      const currentTop = scrollContainer.scrollTop;
      const visible = getVisibleSources(panel);
      visible.forEach(item => {
        if (item.title) {
          sourcesMap.set(item.title, item.icon);
        }
      });

      if (currentTop + scrollContainer.clientHeight >= scrollContainer.scrollHeight || currentTop === lastScrollTop) {
        await new Promise(r => setTimeout(r, 60));
        if (scrollContainer.scrollTop === currentTop) {
          isAtBottom = true;
          break;
        }
      }

      lastScrollTop = currentTop;
      scrollContainer.scrollTop += scrollContainer.clientHeight / 2;
      await new Promise(r => setTimeout(r, 50));
    }

    // 恢复滚动状态
    scrollContainer.scrollTop = originalScrollTop;
    scrollContainer.style.scrollBehavior = originalScrollBehavior;

    return Array.from(sourcesMap.entries()).map(([title, icon]) => ({ title, icon }));
  }

  /**
   * 根据标题在当前可见 DOM 中匹配源资料卡片
   */
  /**
   * 异步轮询等待直到条件满足或超时
   */
  async function pollForCondition(conditionFn, timeout = 2500, interval = 50) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      const res = await conditionFn();
      if (res) return res;
      await new Promise(r => setTimeout(r, interval));
    }
    return null;
  }

  /**
   * 寻找 Google 原生批量删除触发按钮
   */
  function findNativeBatchDeleteTrigger(panel) {
    if (!panel) return null;
    
    // 1. 特异性很强的 aria-label 或 title
    const specificSelectors = [
      'button[aria-label*="Delete sources"]',
      'button[aria-label*="删除来源"]',
      'button[aria-label*="批量删除"]',
      'button[title*="Delete sources"]',
      'button[title*="删除来源"]',
      'button[title*="批量删除"]',
      'button[jslog*="delete_sources"]'
    ];
    for (const sel of specificSelectors) {
      const btn = panel.querySelector(sel);
      if (btn) return btn;
    }

    // 2. 寻找 Sources 面板控制栏内的删除按钮（通常在头部，且排除插件注入的按钮）
    const header = panel.querySelector('.panel-header-content, [class*="header"], [class*="title"]');
    if (header) {
      const headerArea = header.parentElement || header;
      const buttons = headerArea.querySelectorAll('button');
      for (const btn of buttons) {
        if (btn.classList.contains('nlm-delete-sources-btn')) continue;
        
        const aria = (btn.getAttribute('aria-label') || '').toLowerCase();
        const title = (btn.getAttribute('title') || '').toLowerCase();
        const text = (btn.textContent || btn.innerText || '').trim().toLowerCase();
        
        if (
          aria.includes('delete') || aria.includes('trash') || aria.includes('remove') || aria.includes('删除') ||
          title.includes('delete') || title.includes('trash') || title.includes('remove') || title.includes('删除') ||
          text.includes('delete') || text.includes('删除')
        ) {
          return btn;
        }
      }
    }
    
    // 3. 广度搜索：Sources 面板内所有不属于单项卡片（sourceItem）的删除/垃圾桶按钮
    const allButtons = panel.querySelectorAll('button');
    for (const btn of allButtons) {
      if (btn.classList.contains('nlm-delete-sources-btn')) continue;
      
      let insideItem = false;
      let parent = btn.parentElement;
      while (parent && parent !== panel) {
        if (
          parent.tagName === 'MAT-LIST-ITEM' || 
          parent.classList.contains('single-source-container') || 
          parent.classList.contains('mat-mdc-list-item') ||
          parent.classList.contains('source-card') ||
          parent.classList.contains('source-item') ||
          parent.getAttribute('role') === 'listitem'
        ) {
          insideItem = true;
          break;
        }
        parent = parent.parentElement;
      }
      
      if (!insideItem) {
        const aria = (btn.getAttribute('aria-label') || '').toLowerCase();
        const title = (btn.getAttribute('title') || '').toLowerCase();
        if (
          aria.includes('delete') || aria.includes('trash') || aria.includes('删除') ||
          title.includes('delete') || title.includes('trash') || title.includes('删除')
        ) {
          return btn;
        }
      }
    }

    return null;
  }

  /**
   * 寻找 Google 原生批量删除弹窗
   */
  function findNativeBatchDeleteDialog() {
    const dialogs = document.querySelectorAll('mat-dialog-container, [role="dialog"], .mat-mdc-dialog-container, .cdk-overlay-pane');
    for (const d of dialogs) {
      const titleEl = d.querySelector('h3');
      if (titleEl) {
        const text = titleEl.textContent.trim();
        if (text === 'Delete Sources' || text === '删除来源' || text === '删除源' || text.includes('Delete Sources')) {
          return d;
        }
      }
    }
    return null;
  }

  /**
   * 寻找弹窗内的来源条目
   */
  function findDialogSourceItems(dialog) {
    const buttons = dialog.querySelectorAll('button.flex.w-full.items-center, button[type="button"].flex.items-center');
    const items = [];
    for (const btn of buttons) {
      const checkbox = btn.querySelector('[role="checkbox"], input[type="checkbox"]');
      const titleEl = btn.querySelector('.truncate, [class*="title"], [class*="name"]');
      if (checkbox && titleEl) {
        items.push({
          element: btn,
          checkbox,
          title: titleEl.textContent.trim()
        });
      }
    }
    return items;
  }

  /**
   * 寻找弹窗底部的批量删除确认按钮
   */
  function findDialogDeleteButton(dialog) {
    const btn = dialog.querySelector('button.bg-destructive, button[class*="bg-destructive"]');
    if (btn) return btn;
    
    const buttons = dialog.querySelectorAll('button');
    for (const b of buttons) {
      const text = b.textContent.trim();
      if ((text.includes('Delete') && text.includes('source')) || (text.includes('删除') && text.includes('源')) || (text.includes('Delete') && text.includes('s)'))) {
        return b;
      }
    }
    return null;
  }

  /**
   * 根据标题在当前可见 DOM 中匹配源资料卡片 (精确匹配)
   */
  function findItemByTitle(panel, title) {
    if (!title) return null;
    const cleanTitle = title.trim();
    const items = findSourceItems(panel);
    for (const item of items) {
      const itemTitle = extractSourceTitle(item);
      if (itemTitle && itemTitle.trim() === cleanTitle) {
        return item;
      }
    }
    return null;
  }

  /**
   * 在全局页面（侧边栏等）定位来源卡片，避免只在已关闭的来源面板中寻找，同时过滤掉合并弹窗和向导
   */
  function findItemByTitleGlobally(title) {
    if (!title) return null;
    const cleanTitle = title.trim();
    
    const candidates = document.querySelectorAll([
      'single-source-container',
      '.single-source-container',
      'mat-list-item',
      '.mat-mdc-list-item',
      '.source-card',
      '.source-item',
      '[role="listitem"]',
      'div[class*="source-item"]',
      'div[class*="source-card"]'
    ].join(', '));
    
    for (const item of candidates) {
      if (
        item.closest('.nlm-merge-wizard-overlay') || 
        item.closest('.nlm-delete-sources-modal-overlay') ||
        item.closest('.nlm-delete-sources-modal') ||
        item.closest('[role="dialog"]') ||
        item.closest('mat-dialog-container') ||
        item.closest('.mat-mdc-dialog-container') ||
        item.closest('.cdk-overlay-pane')
      ) {
        continue;
      }
      
      const itemTitle = extractSourceTitle(item);
      if (itemTitle && itemTitle.trim() === cleanTitle) {
        return item;
      }
    }
    
    // 模糊匹配兜底
    for (const item of candidates) {
      if (
        item.closest('.nlm-merge-wizard-overlay') || 
        item.closest('.nlm-delete-sources-modal-overlay') ||
        item.closest('.nlm-delete-sources-modal') ||
        item.closest('[role="dialog"]') ||
        item.closest('mat-dialog-container') ||
        item.closest('.mat-mdc-dialog-container') ||
        item.closest('.cdk-overlay-pane')
      ) {
        continue;
      }
      
      const itemTitle = extractSourceTitle(item);
      if (itemTitle && (itemTitle.trim().includes(cleanTitle) || cleanTitle.includes(itemTitle.trim()))) {
        return item;
      }
    }
    
    return null;
  }

  /**
   * 顺序自动步进删除序列：针对勾选的文件标题列表执行滚动定位、菜单触发、Google确认
   */
  async function executeBatchDeleteSequence(panel, titles, onProgress) {
    const total = titles.length;
    console.log(LOG, '开始执行闪电批量删除，使用 MutationObserver 微任务级监听全自动确认通道...');

    const scrollContainer = findScrollContainer(panel);
    let current = 0;

    const originalScrollBehavior = scrollContainer ? scrollContainer.style.scrollBehavior : 'auto';
    if (scrollContainer) {
      scrollContainer.style.scrollBehavior = 'auto';
    }

    // 1. 建立微任务级的全局 DOM 监听器，一旦 Dialog 弹出便立即实现零延迟自动确认
    let currentConfirmResolve = null;
    const dialogObserver = new MutationObserver(() => {
      const confirmBtn = findConfirmButton();
      if (confirmBtn) {
        simulateClick(confirmBtn);
        if (currentConfirmResolve) {
          const resolve = currentConfirmResolve;
          currentConfirmResolve = null;
          resolve(true);
        }
      }
    });

    dialogObserver.observe(document.body, { childList: true, subtree: true });

    try {
      document.body.classList.add('nlm-bulk-deleting-in-progress');
      for (const titleToDelete of titles) {
        current++;
        onProgress(current, total, titleToDelete);
        console.log(LOG, `正在定位并删除: "${titleToDelete}"`);

        let targetItem = null;
        
        // 2. 如果当前可见区域没有该项，则滚动向下查找
        if (scrollContainer) {
          let isAtBottom = false;
          let lastTop = -1;
          scrollContainer.scrollTop = 0; // 从头部开始往下滚动搜索
          await new Promise(r => setTimeout(r, 60)); // 缩短初始等待

          while (!targetItem && !isAtBottom) {
            const currentTop = scrollContainer.scrollTop;
            targetItem = findItemByTitle(panel, titleToDelete);
            if (targetItem) break;

            if (currentTop + scrollContainer.clientHeight >= scrollContainer.scrollHeight || currentTop === lastTop) {
              await new Promise(r => setTimeout(r, 50));
              if (scrollContainer.scrollTop === currentTop) {
                isAtBottom = true;
                break;
              }
            }

            lastTop = currentTop;
            scrollContainer.scrollTop += scrollContainer.clientHeight / 2;
            await new Promise(r => setTimeout(r, 80)); // 缩短滚动间隔
          }
        } else {
          targetItem = findItemByTitle(panel, titleToDelete);
        }

        if (!targetItem) {
          console.warn(LOG, `未找到目标卡片: "${titleToDelete}"，可能已被删除，跳过`);
          continue;
        }

        // 3. 定位到目标卡片后，执行删除
        targetItem.scrollIntoView({ block: 'nearest', behavior: 'auto' });

        let delBtn = findDeleteButton(targetItem);
        if (!delBtn) {
          const moreBtn = targetItem.querySelector('.source-item-more-button, button[aria-haspopup="menu"], button[jslog*="more_vert"]');
          if (moreBtn) {
            simulateClick(moreBtn);
            
            // 轮询等待弹出菜单出现，获取删除按钮
            delBtn = await pollForCondition(() => {
              const activeMenu = document.querySelector('.mat-mdc-menu-panel, .cdk-overlay-pane .mat-mdc-menu-panel, .mat-menu-panel');
              if (activeMenu) {
                return findDeleteButton(activeMenu);
              }
              const overlays = document.querySelectorAll('.cdk-overlay-container .mat-mdc-menu-panel, .cdk-overlay-pane');
              if (overlays.length > 0) {
                return findDeleteButton(overlays[overlays.length - 1]);
              }
              return null;
            }, 600); // 缩短等待上限到 600ms
          }
        }

        if (delBtn) {
          // 创建微任务级等待二次确认被点击的 Promise
          const confirmedPromise = new Promise((resolve) => {
            currentConfirmResolve = resolve;
            // 设置 1 秒安全超时防死锁
            setTimeout(() => {
              if (currentConfirmResolve === resolve) {
                currentConfirmResolve = null;
                resolve(false);
              }
            }, 1000);
          });

          simulateClick(delBtn);

          // 等待 MutationObserver 的快速触发完成
          const success = await confirmedPromise;
          if (success) {
            // 给网络请求和 DOM 开始销毁动作留一小段极短的冷却时间
            await new Promise(r => setTimeout(r, 60));
          } else {
            console.warn(LOG, '未找到 Google 二次确认按钮，尝试按 Escape 取消以恢复状态');
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
            await new Promise(r => setTimeout(r, 100));
          }
        }
      }
    } finally {
      // 4. 无论如何都必须销毁监听器，防止内存泄漏和页面事件被劫持
      document.body.classList.remove('nlm-bulk-deleting-in-progress');
      dialogObserver.disconnect();
      if (scrollContainer) {
        scrollContainer.style.scrollBehavior = originalScrollBehavior;
      }
    }
  }

  /**
   * 去重辅助函数：去除后缀与末尾数字副本标记，使同名对比更智能
   */
  function normalizeTitleForDeduplication(title) {
    if (!title) return '';
    let t = title.trim().toLowerCase();
    t = t.replace(/\.(pdf|docx|doc|txt|epub|m4a|mp3|wav|mp4|md|xls|xlsx|csv)$/i, '');
    t = t.replace(/\s*[\(\（]\d+[\)\）]$/, '');
    t = t.replace(/\s*-\s*(副本|copy)$/i, '');
    t = t.replace(/\s*[\(\（](副本|copy)[\)\）]$/i, '');
    return t.trim();
  }

  /**
   * 原生模拟重命名单个来源
   */
  async function renameSource(panel, originalTitle, newTitle) {
    if (originalTitle === newTitle) return true;

    // 0. 极重要前置防线：确保前一个对话框已彻底从 DOM 中销毁，避免幽灵 DOM 竞争
    await pollForCondition(() => !document.querySelector('mat-dialog-container, .dialog-container:not(.nlm-merge-wizard-overlay *), [role="dialog"], .mat-mdc-dialog-container'), 2000);

    const scrollContainer = findScrollContainer(panel);
    let targetItem = null;

    if (scrollContainer) {
      let isAtBottom = false;
      let lastTop = -1;
      scrollContainer.scrollTop = 0;
      await new Promise(r => setTimeout(r, 100));

      while (!targetItem && !isAtBottom) {
        const currentTop = scrollContainer.scrollTop;
        targetItem = findItemByTitle(panel, originalTitle);
        if (targetItem) break;

        if (currentTop + scrollContainer.clientHeight >= scrollContainer.scrollHeight || currentTop === lastTop) {
          await new Promise(r => setTimeout(r, 80));
          if (scrollContainer.scrollTop === currentTop) {
            isAtBottom = true;
            break;
          }
        }

        lastTop = currentTop;
        scrollContainer.scrollTop += scrollContainer.clientHeight / 2;
        await new Promise(r => setTimeout(r, 120));
      }
    } else {
      targetItem = findItemByTitle(panel, originalTitle);
    }

    if (!targetItem) {
      console.warn(LOG, `重命名定位失败: "${originalTitle}"`);
      return false;
    }

    targetItem.scrollIntoView({ block: 'nearest', behavior: 'auto' });
    targetItem.classList.add('nlm-item-deleting');
    await new Promise(r => setTimeout(r, 100));

    // 点击“更多”按钮打开菜单
    const moreBtn = targetItem.querySelector('.source-item-more-button, button[aria-haspopup="menu"], button[jslog*="more_vert"], button[aria-label*="更多"], button[aria-label*="More"]');
    if (!moreBtn) {
      console.warn(LOG, '未找到更多按钮');
      targetItem.classList.remove('nlm-item-deleting');
      return false;
    }

    moreBtn.click();

    // 轮询等待“重命名”菜单项载入
    const renameMenuStartTime = Date.now();
    const renameBtn = await pollForCondition(() => {
      const activeMenu = document.querySelector('.mat-mdc-menu-panel, .cdk-overlay-pane .mat-mdc-menu-panel, .mat-menu-panel');
      if (activeMenu) {
        // 1. 优先通过特定的类名定位
        const classBtn = activeMenu.querySelector('.more-menu-edit-source-button') || 
                         activeMenu.querySelector('[jslog*="edit_source"]') || 
                         activeMenu.querySelector('[aria-label*="编辑"]');
        if (classBtn) return classBtn;

        // 2. 备用：遍历所有选项
        const buttons = activeMenu.querySelectorAll('button, [role="menuitem"]');
        for (const btn of buttons) {
          const text = (btn.textContent || btn.innerText || '').trim().toLowerCase();
          
          // 检查是否有画笔图标或 edit/create 文字以进行匹配
          const hasEditIcon = !!btn.querySelector('mat-icon[svgIcon*="edit"]') || 
                              !!btn.querySelector('.google-symbols') ||
                              btn.innerHTML.includes('edit') || 
                              btn.innerHTML.includes('create');

          if (text.includes('重命名') || text.includes('rename') || 
              text.includes('edit name') || text.includes('edit source') || 
              text.includes('编辑') || text.includes('修改') || 
              text.includes('edit') || text.includes('name') ||
              hasEditIcon) {
            return btn;
          }
        }

        // 3. 终极位置兜底：如果展开菜单已渲染但 1.2 秒内文本仍为空（Angular 延迟），默认点击第一个选项
        if (buttons.length > 0 && (Date.now() - renameMenuStartTime > 1200)) {
          console.log(LOG, '轮询检测超时，直接将菜单第一个选项作为重命名按钮:', buttons[0]);
          return buttons[0];
        }
      }
      return null;
    }, 2500);

    if (!renameBtn) {
      console.warn(LOG, '未找到菜单中的重命名选项');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
      targetItem.classList.remove('nlm-item-deleting');
      await new Promise(r => setTimeout(r, 150));
      return false;
    }

    simulateClick(renameBtn);

    // 轮询等待重命名对话框和输入框渲染出来
    const dialogElements = await pollForCondition(() => {
      const dialog = document.querySelector('mat-dialog-container, .dialog-container, [role="dialog"], .mat-mdc-dialog-container');
      if (dialog) {
        // 优先根据类名 title-input 精准锁定输入框
        const input = dialog.querySelector('input.title-input') || dialog.querySelector('input');
        if (input) {
          return { dialog, input };
        }
      }
      return null;
    }, 2500);

    if (!dialogElements) {
      console.warn(LOG, '重命名对话框或输入框未在指定时间内加载');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
      targetItem.classList.remove('nlm-item-deleting');
      return false;
    }

    const { dialog, input } = dialogElements;
    
    // 采用“原生强写 + 物理微调”终极三板斧，强行击穿 Angular 脏检测并激活保存按钮
    const nativeInputValueSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    input.focus();
    // 1. 直接注入完美新标题，规避 Invalid 状态
    nativeInputValueSetter.call(input, newTitle);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise(r => setTimeout(r, 50));

    // 2. 聚焦并移至末尾，物理插入并删除一个空格，强制把 Angular FormControl 状态唤醒为 Dirty
    try {
      input.selectionStart = input.selectionEnd = input.value.length;
      document.execCommand('insertText', false, ' ');
      document.execCommand('delete', false);
    } catch (e) {
      console.warn(LOG, '物理微调模拟失败:', e);
    }

    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    input.dispatchEvent(new Event('blur', { bubbles: true }));
    await new Promise(r => setTimeout(r, 250));

    // 寻找保存确认按钮 (优先使用 class="submit-button" 或 type="submit" 精准匹配)
    let saveBtn = dialog.querySelector('button.submit-button') || 
                  dialog.querySelector('.submit-button') ||
                  dialog.querySelector('button[type="submit"]');
    if (!saveBtn) {
      const dialogButtons = dialog.querySelectorAll('button');
      for (const btn of dialogButtons) {
        const text = (btn.textContent || btn.innerText || '').trim();
        if (text.includes('保存') || text.includes('確定') || text.includes('确定') || 
            text.includes('Save') || text.includes('Submit') || text.includes('OK') || 
            text.includes('保存する') || text.includes('저장') || text.includes('Guardar')) {
          saveBtn = btn;
          break;
        }
      }
      
      // 终极位置兜底：如果没通过文本找到，但对话框内有按钮，直接用最后一个
      if (!saveBtn && dialogButtons.length > 0) {
        saveBtn = dialogButtons[dialogButtons.length - 1];
        console.log(LOG, '采用最后一个 button 作为重命名保存按钮兜底:', saveBtn);
      }
    }

    if (saveBtn) {
      console.log(LOG, '找到重命名"保存"按钮并点击...', saveBtn);
      if (saveBtn.hasAttribute('disabled')) {
        saveBtn.removeAttribute('disabled');
      }
      simulateClick(saveBtn);
    } else {
      console.warn(LOG, '未找到保存按钮，尝试使用回车提交...');
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
      input.dispatchEvent(new KeyboardEvent('keypress', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
    }

    // 轮询等待对话框从 DOM 中彻底移除 (加长到 5000ms 允许网络延迟)
    await pollForCondition(() => !document.querySelector('mat-dialog-container, .dialog-container:not(.nlm-merge-wizard-overlay *), [role="dialog"], .mat-mdc-dialog-container'), 5000);
    
    // 轮询等待该项在 DOM 中的名称更新完毕，代表重命名生效 (加长到 3000ms 允许网络延迟)
    await pollForCondition(() => {
      const updatedTitle = extractSourceTitle(targetItem);
      return updatedTitle && updatedTitle.trim() === newTitle.trim();
    }, 3000);

    // 最后的安全兜底：如果对话框因极端延迟等依旧赖着不走，强行分发 Escape 键关闭它，防止其残留遮挡或误导用户
    const finalDialog = document.querySelector('mat-dialog-container, .dialog-container:not(.nlm-merge-wizard-overlay *), [role="dialog"], .mat-mdc-dialog-container');
    if (finalDialog) {
      console.warn(LOG, '重命名对话框在点击保存后未自动关闭，分发 Escape 强行关闭');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
      await new Promise(r => setTimeout(r, 200));
    }

    targetItem.classList.remove('nlm-item-deleting');
    return true;
  }

  function showBatchRenameModal(selectedTitles, onConfirm) {
    const modal = document.createElement('div');
    modal.className = 'nlm-merge-wizard-overlay';
    modal.style.zIndex = '100005';
    
    const firstTitle = selectedTitles[0] || '';
    const lastDotIdx = firstTitle.lastIndexOf('.');
    const defaultBaseName = lastDotIdx > 0 ? firstTitle.substring(0, lastDotIdx) : firstTitle;
    
    modal.innerHTML = `
      <div class="nlm-merge-wizard-panel" style="width: 420px; background: rgba(32, 33, 36, 0.94); border: 1px solid rgba(255, 255, 255, 0.08); box-shadow: 0 24px 80px rgba(0, 0, 0, 0.45);">
        <div class="nlm-merge-wizard-header" style="border-bottom: 1px solid rgba(255, 255, 255, 0.06); padding: 16px 20px;">
          <div class="nlm-merge-wizard-title" style="display: flex; align-items: center; gap: 10px; font-size: 16px; font-weight: 600; color: #e8eaed;">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="title-icon" style="color:#a78bfa; width: 18px; height: 18px;">
              <path d="M12 20h9M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>
            </svg>
            <span>${NLM.i18n.get('sourceOrganizerRename') || '批量重命名'}</span>
          </div>
          <button class="nlm-merge-wizard-close" style="width: 28px; height: 28px; border-radius: 8px; border: none; background: rgba(255, 255, 255, 0.06); color: #9aa0a6; cursor: pointer; display: flex; align-items: center; justify-content: center; font-size: 16px;">&times;</button>
        </div>
        <div class="nlm-merge-wizard-body" style="padding: 20px; color:#e8eaed; display: flex; flex-direction: column; gap: 16px; overflow-y: auto;">
          <!-- 模式选择 -->
          <div class="nlm-merge-config-section">
            <label class="nlm-merge-config-label" style="display: block; font-size: 12px; color: #9aa0a6; margin-bottom: 6px;">${NLM.i18n.get('sourceOrganizerRenameMode') || '重命名模式'}</label>
            <select id="renameModeSelect" class="nlm-merge-title-input" style="background:#2d2d30; cursor:pointer; width: 100%; box-sizing: border-box;">
              <option value="prefix_suffix" selected>${NLM.i18n.get('sourceOrganizerRenameModeAdd') || '添加前缀与后缀'}</option>
              <option value="replace">${NLM.i18n.get('sourceOrganizerRenameModeReplace') || '查找并替换文本'}</option>
              <option value="numeric">${NLM.i18n.get('sourceOrganizerRenameModeNumeric') || '统一命名 + 自动编号'}</option>
            </select>
          </div>
          
          <!-- 前后缀模式区域 -->
          <div id="sectionPrefixSuffix" class="nlm-merge-config-section" style="display: flex; flex-direction: column; gap: 12px;">
            <div>
              <label class="nlm-merge-config-label" style="display: block; font-size: 12px; color: #9aa0a6; margin-bottom: 6px;">${NLM.i18n.get('sourceOrganizerRenamePrefix') || '置首文字 (前缀)'}</label>
              <input type="text" id="renamePrefixInput" class="nlm-merge-title-input" placeholder="例如：【参考】" style="width: 100%; box-sizing: border-box;">
            </div>
            <div>
              <label class="nlm-merge-config-label" style="display: block; font-size: 12px; color: #9aa0a6; margin-bottom: 6px;">${NLM.i18n.get('sourceOrganizerRenameSuffix') || '置尾文字 (后缀)'}</label>
              <input type="text" id="renameSuffixInput" class="nlm-merge-title-input" placeholder="例如：_v1" style="width: 100%; box-sizing: border-box;">
            </div>
          </div>
          
          <!-- 替换模式区域 -->
          <div id="sectionReplace" class="nlm-merge-config-section" style="display:none; flex-direction: column; gap: 12px;">
            <div>
              <label class="nlm-merge-config-label" style="display: block; font-size: 12px; color: #9aa0a6; margin-bottom: 6px;">${NLM.i18n.get('sourceOrganizerRenameFind') || '查找内容'}</label>
              <input type="text" id="renameFindInput" class="nlm-merge-title-input" placeholder="请输入被替换的原文字" style="width: 100%; box-sizing: border-box;">
            </div>
            <div>
              <label class="nlm-merge-config-label" style="display: block; font-size: 12px; color: #9aa0a6; margin-bottom: 6px;">${NLM.i18n.get('sourceOrganizerRenameReplace') || '替换为'}</label>
              <input type="text" id="renameReplaceInput" class="nlm-merge-title-input" placeholder="请输入替换后的文字" style="width: 100%; box-sizing: border-box;">
            </div>
          </div>
          
          <!-- 自增编号模式区域 -->
          <div id="sectionNumeric" class="nlm-merge-config-section" style="display:none; flex-direction: column; gap: 12px;">
            <div>
              <label class="nlm-merge-config-label" style="display: block; font-size: 12px; color: #9aa0a6; margin-bottom: 6px;">${NLM.i18n.get('sourceOrganizerRenameBase') || '新文件名基准'}</label>
              <input type="text" id="renameBaseInput" class="nlm-merge-title-input" value="${defaultBaseName}" placeholder="例如：煤层瓦斯研究" style="width: 100%; box-sizing: border-box;">
            </div>
            <div style="display:flex; gap:12px;">
              <div style="flex:1;">
                <label class="nlm-merge-config-label" style="display: block; font-size: 12px; color: #9aa0a6; margin-bottom: 6px;">${NLM.i18n.get('sourceOrganizerRenameStartNum') || '起始编号'}</label>
                <input type="number" id="renameStartNumInput" class="nlm-merge-title-input" value="1" min="0" style="width: 100%; box-sizing: border-box;">
              </div>
              <div style="flex:1;">
                <label class="nlm-merge-config-label" style="display: block; font-size: 12px; color: #9aa0a6; margin-bottom: 6px;">${NLM.i18n.get('sourceOrganizerRenameDigits') || '编号位数'}</label>
                <select id="renameDigitsSelect" class="nlm-merge-title-input" style="width: 100%; box-sizing: border-box; cursor: pointer;">
                  <option value="1">1 (1, 2...)</option>
                  <option value="2" selected>2 (01, 02...)</option>
                  <option value="3">3 (001, 002...)</option>
                </select>
              </div>
            </div>
          </div>
        </div>
        <div class="nlm-merge-wizard-footer" style="border-top: 1px solid rgba(255, 255, 255, 0.06); display: flex; justify-content: flex-end; gap: 10px; padding: 12px 20px;">
          <button class="nlm-merge-btn-secondary" id="renameCancelBtn" style="padding: 8px 16px; border-radius: 8px; font-size: 13px;">${NLM.i18n.get('sourceOrganizerRenameCancel') || '取消'}</button>
          <button class="nlm-merge-btn-primary" id="renameConfirmBtn" style="padding: 8px 20px; border-radius: 8px; border: none; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: #fff; font-size: 13px; font-weight: 600; cursor: pointer; box-shadow: 0 2px 12px rgba(102, 126, 234, 0.3);">${NLM.i18n.get('sourceOrganizerRenameConfirm') || '确定'}</button>
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    const modeSelect = modal.querySelector('#renameModeSelect');
    const secPrefixSuffix = modal.querySelector('#sectionPrefixSuffix');
    const secReplace = modal.querySelector('#sectionReplace');
    const secNumeric = modal.querySelector('#sectionNumeric');

    modeSelect.onchange = () => {
      const mode = modeSelect.value;
      secPrefixSuffix.style.display = mode === 'prefix_suffix' ? 'flex' : 'none';
      secReplace.style.display = mode === 'replace' ? 'flex' : 'none';
      secNumeric.style.display = mode === 'numeric' ? 'flex' : 'none';
    };

    const closeModal = () => modal.remove();
    modal.querySelector('.nlm-merge-wizard-close').onclick = closeModal;
    modal.querySelector('#renameCancelBtn').onclick = closeModal;
    
    modal.querySelector('#renameConfirmBtn').onclick = () => {
      const mode = modeSelect.value;
      const results = [];
      
      selectedTitles.forEach((oldTitle, index) => {
        let newTitle = oldTitle;
        if (mode === 'prefix_suffix') {
          const prefix = modal.querySelector('#renamePrefixInput').value;
          const suffix = modal.querySelector('#renameSuffixInput').value;
          newTitle = prefix + oldTitle + suffix;
        } else if (mode === 'replace') {
          const findText = modal.querySelector('#renameFindInput').value;
          const replaceText = modal.querySelector('#renameReplaceInput').value;
          if (findText) {
            newTitle = oldTitle.replaceAll(findText, replaceText);
          }
        } else if (mode === 'numeric') {
          const baseName = modal.querySelector('#renameBaseInput').value || '未命名来源';
          const startNum = parseInt(modal.querySelector('#renameStartNumInput').value, 10) || 1;
          const digits = parseInt(modal.querySelector('#renameDigitsSelect').value, 10) || 2;
          const numStr = String(startNum + index).padStart(digits, '0');
          newTitle = `${baseName}_${numStr}`;
        }
          results.push({ oldTitle, newTitle });
        });

        closeModal();
        onConfirm(results);
      };
    }

  /**
   * 触发 Google Drive 原生同步刷新
   */
  async function batchSyncDriveSources(panel) {
    const syncButtons = Array.from(panel.querySelectorAll('button')).filter(btn => {
      const tooltip = (btn.getAttribute('mattooltip') || btn.getAttribute('data-tooltip') || btn.getAttribute('aria-label') || '').toLowerCase();
      const icon = btn.querySelector('mat-icon, .google-symbols, .material-symbols-outlined, svg');
      const iconText = icon ? (icon.textContent || '').trim().toLowerCase() : '';
      return (
        tooltip.includes('sync') || tooltip.includes('同步') || tooltip.includes('refresh') || 
        iconText.includes('sync') || iconText.includes('refresh') || 
        btn.classList.contains('webclipper-auto-sync-status__sync-btn')
      );
    });

    if (syncButtons.length === 0) {
      alert(NLM.i18n.get('sourceOrganizerSyncNoDrive'));
      return;
    }

    syncButtons.forEach(btn => simulateClick(btn));
    alert(NLM.i18n.get('sourceOrganizerSyncStarted'));
  }

  /**
   * 智能识别源资料的文件类型
   */
  function getSourceType(s) {
    if (!s) return 'text';
    const title = (s.title || '').trim().toLowerCase();
    const icon = (s.icon || '').toLowerCase();

    // 1. PDF
    if (title.endsWith('.pdf') || icon.includes('pdf')) {
      return 'pdf';
    }
    
    // 2. YouTube 视频
    if (icon.includes('youtube') || icon === 'youtube') {
      return 'youtube';
    }

    // 3. Google 云端硬盘 (doc, spreadsheet, slide 等)
    if (
      icon.includes('ssl.gstatic.com/docs/') || 
      icon.includes('doclist') || 
      icon.includes('drive') || 
      icon.includes('google.com')
    ) {
      return 'drive';
    }

    // 4. 网页链接
    if (
      icon === 'link' || 
      icon.includes('link') || 
      (icon.startsWith('http') && !icon.includes('gstatic.com') && !icon.includes('google.com'))
    ) {
      return 'link';
    }

    // 5. 其他带特定文件后缀的类型（PDF 已经在步骤 1 处理了）
    const extMatch = title.match(/\.([a-zA-Z0-9]+)$/);
    if (extMatch) {
      return 'ext-' + extMatch[1];
    }

    // 6. 文本及其他 (无后缀)
    return 'text';
  }

  /**
   * 计算两个标题的 Levenshtein 距离相似度
   */
  function getTitleSimilarity(s1, s2) {
    if (!s1 || !s2) return 0;
    s1 = s1.trim().toLowerCase();
    s2 = s2.trim().toLowerCase();
    if (s1 === s2) return 1.0;

    const len1 = s1.length;
    const len2 = s2.length;
    const maxLen = Math.max(len1, len2);
    if (maxLen === 0) return 1.0;

    const dp = Array.from({ length: len1 + 1 }, () => new Array(len2 + 1).fill(0));
    for (let i = 0; i <= len1; i++) dp[i][0] = i;
    for (let j = 0; j <= len2; j++) dp[0][j] = j;

    for (let i = 1; i <= len1; i++) {
      for (let j = 1; j <= len2; j++) {
        const cost = s1[i - 1] === s2[j - 1] ? 0 : 1;
        dp[i][j] = Math.min(
          dp[i - 1][j] + 1,
          dp[i][j - 1] + 1,
          dp[i - 1][j - 1] + cost
        );
      }
    }
    
    const distance = dp[len1][len2];
    return 1.0 - distance / maxLen;
  }

  /**
   * 智能聚类重复文件组
   * @param {Array} sources - 原始 sources 列表
   * @param {number} threshold - 相似度阈值 (0 - 1.0)
   */
  function computeDuplicateGroups(sources, threshold) {
    // 拷贝一份，包含它们的原始索引位置（原始索引位置前面的代表 newest，后面的代表 oldest）
    const remaining = sources.map((s, idx) => ({ ...s, originalIndex: idx }));
    const groups = [];

    while (remaining.length > 0) {
      const primary = remaining.shift();
      const groupItems = [primary];

      for (let i = remaining.length - 1; i >= 0; i--) {
        const candidate = remaining[i];
        const similarity = getTitleSimilarity(primary.title, candidate.title);
        if (similarity >= threshold) {
          remaining.splice(i, 1);
          groupItems.push(candidate);
        }
      }

      if (groupItems.length > 1) {
        // 在该组中，计算每个 item 相对 primary 的相似度
        // 并按原始索引升序排列 (最上面的 newest 在前，最老 oldest 在后)
        groupItems.sort((a, b) => a.originalIndex - b.originalIndex);

        const items = groupItems.map((item, idx) => {
          const sim = getTitleSimilarity(primary.title, item.title);
          return {
            source: item,
            similarity: sim,
            isNewest: idx === 0,
            isOldest: idx === groupItems.length - 1,
            originalIndex: item.originalIndex,
            action: 'keep' // 默认占位
          };
        });

        // 组标题使用 primary.title
        // 组的最大相似度（取非 primary 成员的最大相似度，如果是完全相同则是 1.0）
        const secondarySimilarities = items
          .filter(it => it.originalIndex !== primary.originalIndex)
          .map(it => it.similarity);
        const maxSim = secondarySimilarities.length > 0 ? Math.max(...secondarySimilarities) : 1.0;

        groups.push({
          id: `nlm-group-${groups.length}`,
          title: primary.title,
          maxSimilarity: maxSim,
          items: items
        });
      }
    }

    return groups;
  }

  /**
   * 动态渲染多选批量删除/二次整理弹窗 (高级玻璃感质感)
   */
  function showDeleteSourcesModal(panel, sources) {
    const existing = document.querySelector('.nlm-delete-sources-modal-overlay');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.className = 'nlm-delete-sources-modal-overlay';
    
    let selectedSet = new Set(sources.map(s => s.title));

    // 动态提取当前所有来源文件的后缀名（排除 pdf）
    const dynamicExts = new Set();
    sources.forEach(s => {
      const title = (s.title || '').trim().toLowerCase();
      const extMatch = title.match(/\.([a-zA-Z0-9]+)$/);
      if (extMatch) {
        const ext = extMatch[1];
        if (ext !== 'pdf') {
          dynamicExts.add(ext);
        }
      }
    });

    let filterOptionsHtml = `
      <div class="nlm-filter-option active" data-type="all">${NLM.i18n.get('batchDeleteFilterAll')}</div>
      <div class="nlm-filter-option" data-type="pdf">${NLM.i18n.get('batchDeleteFilterPDF')}</div>
      <div class="nlm-filter-option" data-type="drive">${NLM.i18n.get('batchDeleteFilterDrive')}</div>
      <div class="nlm-filter-option" data-type="link">${NLM.i18n.get('batchDeleteFilterLink')}</div>
      <div class="nlm-filter-option" data-type="youtube">${NLM.i18n.get('batchDeleteFilterYoutube')}</div>
    `;

    dynamicExts.forEach(ext => {
      filterOptionsHtml += `
        <div class="nlm-filter-option" data-type="ext-${ext}">${ext.toUpperCase()}</div>
      `;
    });

    overlay.innerHTML = `
      <div class="nlm-delete-sources-modal">
        <div class="nlm-delete-sources-modal-header">
          <div class="nlm-delete-sources-modal-title">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" class="title-icon">
              <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
              <path d="M12 11v6"></path>
              <path d="M9 14h6"></path>
            </svg>
            <span>${NLM.i18n.get('featureBatchDelete')}</span>
          </div>
          <button class="nlm-delete-sources-modal-close" type="button">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
          </button>
        </div>
        <div class="nlm-delete-sources-modal-body">
          <div class="nlm-search-container">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="search-icon"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
            <input type="search" class="nlm-search-input" placeholder="${NLM.i18n.get('batchDeleteSearchPlaceholder')}">
            <button class="nlm-filter-btn" type="button" title="${NLM.i18n.get('batchDeleteFilterTitle')}">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="filter-icon">
                <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"></polygon>
              </svg>
            </button>
            <div class="nlm-filter-dropdown nlm-hidden">
              ${filterOptionsHtml}
            </div>
          </div>
          
          <!-- 二次整理快捷动作栏 -->
          <div class="nlm-organizer-actions-bar">
            <button class="nlm-org-btn nlm-org-btn-dedup" type="button">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="btn-icon">
                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path>
                <circle cx="9" cy="7" r="4"></circle>
                <path d="M23 21v-2a4 4 0 0 0-3-3.87"></path>
                <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
              </svg>
              <span>${NLM.i18n.get('sourceOrganizerDeduplicate')}</span>
            </button>
            <button class="nlm-org-btn nlm-org-btn-sync" type="button" style="display: none;">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="btn-icon">
                <path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67"/>
              </svg>
              <span>${NLM.i18n.get('sourceOrganizerSync')}</span>
            </button>
            <button class="nlm-org-btn nlm-org-btn-rename" type="button" style="display: none;">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="btn-icon">
                <path d="M12 20h9M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>
              </svg>
              <span>${NLM.i18n.get('sourceOrganizerRename')}</span>
            </button>
            <button class="nlm-org-btn nlm-org-btn-export" type="button">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="btn-icon">
                <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M16 6l-4-4-4 4M12 2v13"/>
              </svg>
              <span>${NLM.i18n.get('sourceOrganizerExport')}</span>
            </button>
            <button class="nlm-org-btn nlm-org-btn-merge" type="button" style="display: none;">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="btn-icon">
                <path d="M8 6L12 2L16 6"/>
                <path d="M12 2V8"/>
                <path d="M4 14C4 14 4 10 8 10"/>
                <path d="M20 14C20 14 20 10 16 10"/>
                <path d="M8 10H16"/>
                <path d="M4 14V20C4 21 5 22 6 22H18C19 22 20 21 20 20V14"/>
              </svg>
              <span>${NLM.i18n.get('sourceOrganizerMerge')}</span>
            </button>
          </div>

          <div class="nlm-select-all-container">
            <input type="checkbox" id="nlm-select-all-sources" class="nlm-modal-checkbox nlm-select-all-cb" checked>
            <label for="nlm-select-all-sources" class="nlm-select-all-label">${NLM.i18n.get('batchDeleteSelectedCount', [sources.length.toString(), sources.length.toString()])}</label>
          </div>
          <div class="nlm-sources-list">
            ${sources.map((s, idx) => {
              const isImg = s.icon.startsWith('http');
              const iconHtml = isImg 
                ? `<img class="source-item-img-icon" src="${s.icon}" alt="">`
                : `<span class="google-symbols source-item-icon">${s.icon}</span>`;
              return `
                <div class="nlm-source-list-item" data-title="${s.title.replace(/"/g, '&quot;')}">
                  <input type="checkbox" id="nlm-src-cb-${idx}" class="nlm-modal-checkbox nlm-item-cb" checked>
                  <label for="nlm-src-cb-${idx}" class="nlm-source-item-label">
                    ${iconHtml}
                    <div class="source-item-info">
                      <span class="source-item-title" title="${s.title.replace(/"/g, '&quot;')}">${s.title}</span>
                    </div>
                  </label>
                </div>
              `;
            }).join('')}
          </div>
        </div>
        <div class="nlm-delete-sources-modal-footer">
          <button class="nlm-btn-destructive nlm-confirm-delete-btn" type="button">
            ${NLM.i18n.get('batchDeleteConfirmBtn', [sources.length.toString()])}
          </button>
        </div>
        
        <!-- 进度指示遮罩 -->
        <div class="nlm-progress-overlay" style="display: none;">
          <div class="nlm-progress-content">
            <div class="nlm-spinner"></div>
            <div class="nlm-progress-text"></div>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);

    // 获取相关 DOM
    const closeBtn = overlay.querySelector('.nlm-delete-sources-modal-close');
    const searchInput = overlay.querySelector('.nlm-search-input');
    const selectAllCb = overlay.querySelector('.nlm-select-all-cb');
    const selectAllLabel = overlay.querySelector('.nlm-select-all-label');
    const listItems = Array.from(overlay.querySelectorAll('.nlm-source-list-item'));
    const confirmDeleteBtn = overlay.querySelector('.nlm-confirm-delete-btn');
    const progressOverlay = overlay.querySelector('.nlm-progress-overlay');
    const progressText = overlay.querySelector('.nlm-progress-text');

    // 过滤按钮与下拉菜单
    const filterBtn = overlay.querySelector('.nlm-filter-btn');
    const filterDropdown = overlay.querySelector('.nlm-filter-dropdown');
    const filterOptions = Array.from(overlay.querySelectorAll('.nlm-filter-option'));
    let activeFilterType = 'all';

    // 绑定二次整理动作按钮
    const dedupBtn = overlay.querySelector('.nlm-org-btn-dedup');
    const syncBtn = overlay.querySelector('.nlm-org-btn-sync');
    const renameBtn = overlay.querySelector('.nlm-org-btn-rename');
    const exportBtn = overlay.querySelector('.nlm-org-btn-export');
    const mergeBtn = overlay.querySelector('.nlm-org-btn-merge');

    const closeModal = () => overlay.remove();
    closeBtn.onclick = closeModal;
    overlay.onclick = (e) => { if (e.target === overlay) closeModal(); };

    // 1. 智能去重
    let dupScanContainer = null;



    function renderDupResultsView(groups, threshold, mainBody, mainFooter) {
      let currentStrategy = 'oldest';

      function applyStrategyToGroups(strat) {
        groups.forEach(g => {
          g.items.forEach(it => {
            if (strat === 'oldest') {
              it.action = it.isOldest ? 'keep' : 'remove';
            } else {
              it.action = it.isNewest ? 'keep' : 'remove';
            }
          });
        });
      }

      applyStrategyToGroups(currentStrategy);

      function getRemovableCount() {
        let count = 0;
        groups.forEach(g => {
          g.items.forEach(it => {
            if (it.action === 'remove') count++;
          });
        });
        return count;
      }

      function updateResultsHTML() {
        const removableCount = getRemovableCount();
        
        dupScanContainer.innerHTML = `
          <div class="nlm-dup-results-view">
            <div class="nlm-dup-results-summary">
              <div class="nlm-dup-summary-pill">${NLM.i18n.get('dupScanFastMode')}</div>
              <div class="nlm-dup-summary-text">
                ${NLM.i18n.get('dupScanResultsSummary').replace('{0}', groups.length.toString()).replace('{1}', removableCount.toString())}
              </div>
            </div>

            <div class="nlm-dup-strategy-selector">
              <div class="strategy-label">${NLM.i18n.get('dupScanStrategyLabel')}</div>
              <div class="strategy-buttons">
                <button class="nlm-strat-btn ${currentStrategy === 'oldest' ? 'active' : ''}" data-strategy="oldest">
                  ${NLM.i18n.get('dupScanStratOldest')}
                </button>
                <button class="nlm-strat-btn ${currentStrategy === 'newest' ? 'active' : ''}" data-strategy="newest">
                  ${NLM.i18n.get('dupScanStratNewest')}
                </button>
              </div>
            </div>

            <div class="nlm-dup-groups-list">
              ${groups.map(g => {
                const percentage = Math.round(g.maxSimilarity * 100);
                return `
                  <div class="nlm-dup-group-item expanded" id="${g.id}">
                    <div class="nlm-dup-group-header">
                      <svg class="nlm-dup-group-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                        <polyline points="9 18 15 12 9 6"></polyline>
                      </svg>
                      <span class="nlm-dup-group-title-text" title="${g.title.replace(/"/g, '&quot;')}">${g.title}</span>
                      <span class="nlm-dup-group-badge similarity-badge">${percentage}% ${NLM.i18n.get('dupSimilarity')}</span>
                      <span class="nlm-dup-group-badge">${g.items.length} ${NLM.i18n.get('dupSourcesCount')}</span>
                    </div>
                    <div class="nlm-dup-group-details">
                      ${g.items.map(it => {
                        const isKeep = it.action === 'keep';
                        const tagHtml = it.isNewest 
                          ? `<span class="nlm-dup-sub-tag tag-newest">${NLM.i18n.get('dupTagNewest')}</span>`
                          : (it.isOldest ? `<span class="nlm-dup-sub-tag tag-oldest">${NLM.i18n.get('dupTagOldest')}</span>` : '');
                        const simPercentage = Math.round(it.similarity * 100);
                        const simHtml = it.similarity < 1.0 
                          ? `<span class="nlm-dup-sub-similarity">(${simPercentage}% ${NLM.i18n.get('dupSimilarity')})</span>` 
                          : '';
                        
                        return `
                          <div class="nlm-dup-sub-item ${isKeep ? 'action-keep' : 'action-remove'}" data-index="${it.originalIndex}">
                            <div class="nlm-dup-sub-radio">
                              <div class="nlm-dup-sub-dot"></div>
                            </div>
                            <span class="nlm-dup-sub-title" title="${it.source.title.replace(/"/g, '&quot;')}">${it.source.title}</span>
                            ${tagHtml}
                            ${simHtml}
                          </div>
                        `;
                      }).join('')}
                    </div>
                  </div>
                `;
              }).join('')}
            </div>

            <div class="nlm-delete-sources-modal-footer" style="padding: 12px 0 0 0; border-top: 1px solid rgba(0,0,0,0.06); display: flex; justify-content: space-between; gap: 12px; flex-shrink: 0; box-sizing: border-box;">
              <button class="nlm-btn-secondary nlm-dup-rescan-btn" type="button" style="display: none;">${NLM.i18n.get('dupScanBtnRescan')}</button>
              <div style="flex: 1;"></div>
              <button class="nlm-btn-secondary nlm-dup-back-to-main-btn" type="button">${NLM.i18n.get('dupScanBtnBackToMain')}</button>
              <button class="nlm-btn-destructive nlm-dup-clean-selected-btn" type="button">
                ${NLM.i18n.get('dupScanBtnClean').replace('{0}', removableCount.toString())}
              </button>
            </div>
          </div>
        `;

        bindResultsEvents();
      }

      function bindResultsEvents() {
        const headers = dupScanContainer.querySelectorAll('.nlm-dup-group-header');
        headers.forEach(h => {
          h.onclick = () => {
            const item = h.closest('.nlm-dup-group-item');
            item.classList.toggle('expanded');
          };
        });

        const stratBtns = dupScanContainer.querySelectorAll('.nlm-strat-btn');
        stratBtns.forEach(btn => {
          btn.onclick = () => {
            currentStrategy = btn.dataset.strategy;
            applyStrategyToGroups(currentStrategy);
            updateResultsHTML();
          };
        });

        const subItems = dupScanContainer.querySelectorAll('.nlm-dup-sub-item');
        subItems.forEach(sub => {
          sub.onclick = () => {
            const originalIndex = parseInt(sub.dataset.index, 10);
            const groupItem = sub.closest('.nlm-dup-group-item');
            const groupObj = groups.find(g => g.id === groupItem.id);
            if (!groupObj) return;

            groupObj.items.forEach(it => {
              if (it.originalIndex === originalIndex) {
                it.action = 'keep';
              } else {
                it.action = 'remove';
              }
            });

            updateResultsHTML();
          };
        });

        const rescanBtn = dupScanContainer.querySelector('.nlm-dup-rescan-btn');
        rescanBtn.onclick = () => {
          const threshold = 0.90;
          const groups = computeDuplicateGroups(sources, threshold);
          renderDupResultsView(groups, threshold, mainBody, mainFooter);
        };

        const backToMainBtn = dupScanContainer.querySelector('.nlm-dup-back-to-main-btn');
        backToMainBtn.onclick = () => {
          // 1. 先清空所有的选中集合与页面 checkbox 状态
          selectedSet.clear();
          listItems.forEach(item => {
            const cb = item.querySelector('.nlm-item-cb');
            if (cb) cb.checked = false;
          });

          // 2. 仅仅勾选查重后被标记为 remove (需清理) 的项
          groups.forEach(g => {
            g.items.forEach(it => {
              if (it.action === 'remove') {
                const title = it.source.title;
                const cb = overlay.querySelector(`#nlm-src-cb-${it.originalIndex}`);
                selectedSet.add(title);
                if (cb) cb.checked = true;
              }
            });
          });

          dupScanContainer.remove();
          mainBody.style.display = '';
          mainFooter.style.display = '';
          updateSelectAllState();
        };

        const cleanSelectedBtn = dupScanContainer.querySelector('.nlm-dup-clean-selected-btn');
        cleanSelectedBtn.onclick = async () => {
          const titlesToDelete = [];
          groups.forEach(g => {
            g.items.forEach(it => {
              if (it.action === 'remove') {
                titlesToDelete.push(it.source.title);
              }
            });
          });

          if (titlesToDelete.length === 0) {
            alert(NLM.i18n.get('dupNoDuplicatesFound'));
            return;
          }

          if (!confirm(NLM.i18n.get('dupCleanConfirm').replace('{0}', titlesToDelete.length.toString()))) {
            return;
          }

          closeModal();

          try {
            await executeBatchDeleteSequence(panel, titlesToDelete, (current, total, title) => {
              showFloatingProgress(current, total, title);
            });
          } catch (err) {
            console.error(LOG, '直接清理重复文件出错:', err);
            alert('部分删除失败，请刷新网页重试。');
          }
        };
      }

      updateResultsHTML();
    }

    dedupBtn.onclick = () => {
      const mainBody = overlay.querySelector('.nlm-delete-sources-modal-body');
      const mainFooter = overlay.querySelector('.nlm-delete-sources-modal-footer');
      mainBody.style.display = 'none';
      mainFooter.style.display = 'none';

      if (dupScanContainer) dupScanContainer.remove();
      dupScanContainer = document.createElement('div');
      dupScanContainer.className = 'nlm-dup-scan-container';
      
      dupScanContainer.style.cssText = `
        display: flex;
        flex-direction: column;
        flex: 1;
        min-height: 0;
        padding: 20px 24px;
        box-sizing: border-box;
      `;

      overlay.querySelector('.nlm-delete-sources-modal').appendChild(dupScanContainer);

      // 直接以 90% 相似度阈值执行快速查重并渲染结果视图
      const threshold = 0.90;
      const groups = computeDuplicateGroups(sources, threshold);
      renderDupResultsView(groups, threshold, mainBody, mainFooter);
    };

    // 2. 同步 Drive
    syncBtn.onclick = async () => {
      await batchSyncDriveSources(panel);
    };

    // 3. 批量命名
    renameBtn.onclick = async () => {
      const selectedTitles = Array.from(selectedSet);
      if (selectedTitles.length === 0) {
        alert('请先勾选需要重命名的来源。');
        return;
      }

      showBatchRenameModal(selectedTitles, async (renameTasks) => {
        const validTasks = renameTasks.filter(t => t.oldTitle !== t.newTitle);
        if (validTasks.length === 0) return;

        progressOverlay.style.display = 'flex';
        searchInput.disabled = true;
        selectAllCb.disabled = true;
        listItems.forEach(item => item.querySelector('.nlm-item-cb').disabled = true);
        confirmDeleteBtn.disabled = true;
        closeBtn.disabled = true;

        try {
          let successCount = 0;
          for (let i = 0; i < validTasks.length; i++) {
            const { oldTitle, newTitle } = validTasks[i];
            progressText.textContent = `Renaming (${i + 1}/${validTasks.length}): ${oldTitle} -> ${newTitle}`;

            const ok = await renameSource(panel, oldTitle, newTitle);
            if (ok) successCount++;
          }
          alert(NLM.i18n.get('sourceOrganizerRenameSuccess', [successCount.toString()]) || `成功重命名了 ${successCount} 个来源。`);
          closeModal();
        } catch (err) {
          console.error(LOG, '重命名出错:', err);
          alert('部分重命名失败，请刷新网页重试。');
          closeModal();
        }
      });
    };

    // 4. 导出清单 (只针对可见且勾选的项目)
    exportBtn.onclick = () => {
      const visibleSelectedTitles = listItems
        .filter(item => item.style.display !== 'none')
        .filter(item => item.querySelector('.nlm-item-cb').checked)
        .map(item => item.dataset.title);

      if (visibleSelectedTitles.length === 0) {
        alert('请先勾选需要导出的可见来源。');
        return;
      }

      const visibleSelectedSet = new Set(visibleSelectedTitles);
      const selectedSources = sources.filter(s => visibleSelectedSet.has(s.title));
      
      let md = `# NotebookLM Sources Export\n\n`;
      selectedSources.forEach((s, idx) => {
        md += `${idx + 1}. [${s.title}] (${s.icon})\n`;
      });

      navigator.clipboard.writeText(md).then(() => {
        alert(NLM.i18n.get('sourceOrganizerExportSuccess', [selectedSources.length.toString()]));
      }).catch(err => {
        console.error(LOG, '复制到剪贴板失败:', err);
        alert('复制失败，请在控制台查看输出。');
        console.log(md);
      });
    };

    // 5. 合并来源
    mergeBtn.onclick = () => {
      // 获取当前勾选且可见的来源标题
      const visibleSelectedTitles = listItems
        .filter(item => item.style.display !== 'none')
        .filter(item => item.querySelector('.nlm-item-cb').checked)
        .map(item => item.dataset.title);

      if (visibleSelectedTitles.length < 2) {
        alert('请至少勾选 2 个来源进行合并。');
        return;
      }

      const selectedSources = sources.filter(s => visibleSelectedTitles.includes(s.title));
      // 关闭来源管理弹窗，打开合并向导
      closeModal();
      showMergeWizard(panel, selectedSources);
    };

    // 组合搜索和文件类型过滤
    function applyFilters() {
      const q = searchInput.value.trim().toLowerCase();
      listItems.forEach((item, idx) => {
        const title = item.dataset.title.toLowerCase();
        const source = sources[idx];
        const type = getSourceType(source);

        const matchesQuery = title.includes(q);
        const matchesType = activeFilterType === 'all' || type === activeFilterType;

        if (matchesQuery && matchesType) {
          item.style.display = '';
        } else {
          item.style.display = 'none';
        }
      });
      updateSelectAllState();
    }

    // 搜索匹配
    searchInput.oninput = () => {
      applyFilters();
    };

    // 过滤按钮点击事件 (切换下拉菜单显隐)
    filterBtn.onclick = (e) => {
      e.stopPropagation();
      filterDropdown.classList.toggle('nlm-hidden');
    };

    // 点击弹窗其他区域时隐藏过滤菜单
    overlay.addEventListener('click', (e) => {
      if (!filterBtn.contains(e.target) && !filterDropdown.contains(e.target)) {
        filterDropdown.classList.add('nlm-hidden');
      }
    });

    // 过滤选项选择事件
    filterOptions.forEach(opt => {
      opt.onclick = (e) => {
        e.stopPropagation();
        
        // 切换激活状态样式
        filterOptions.forEach(o => o.classList.remove('active'));
        opt.classList.add('active');
        
        activeFilterType = opt.dataset.type;
        
        // 如果选中了非“全部”的过滤类型，给过滤按钮添加高亮状态
        if (activeFilterType !== 'all') {
          filterBtn.classList.add('active');
        } else {
          filterBtn.classList.remove('active');
        }
        
        // 应用过滤器并隐藏下拉框
        applyFilters();
        filterDropdown.classList.add('nlm-hidden');
      };
    });

    // 多选框绑定
    listItems.forEach(item => {
      const cb = item.querySelector('.nlm-item-cb');
      const title = item.dataset.title;
      cb.onchange = () => {
        if (cb.checked) {
          selectedSet.add(title);
        } else {
          selectedSet.delete(title);
        }
        updateSelectAllState();
      };
    });

    // 全选/反选
    selectAllCb.onchange = async () => {
      const visibleSelectedTitles = listItems
        .filter(item => item.style.display !== 'none')
        .filter(item => item.querySelector('.nlm-item-cb').checked)
        .map(item => item.dataset.title);
      const checked = selectAllCb.checked;
      listItems.forEach(item => {
        if (item.style.display !== 'none') {
          const cb = item.querySelector('.nlm-item-cb');
          cb.checked = checked;
          const title = item.dataset.title;
          if (checked) {
            selectedSet.add(title);
          } else {
            selectedSet.delete(title);
          }
        }
      });
      updateSelectAllState();
    };

    function updateSelectAllState() {
      const visibleItems = listItems.filter(item => item.style.display !== 'none');
      const visibleCbs = visibleItems.map(item => item.querySelector('.nlm-item-cb'));
      const visibleCheckedCount = visibleCbs.filter(cb => cb.checked).length;
      const visibleTotalCount = visibleItems.length;

      if (visibleTotalCount === 0) {
        selectAllCb.checked = false;
        selectAllCb.indeterminate = false;
      } else if (visibleCheckedCount === 0) {
        selectAllCb.checked = false;
        selectAllCb.indeterminate = false;
      } else if (visibleCheckedCount === visibleTotalCount) {
        selectAllCb.checked = true;
        selectAllCb.indeterminate = false;
      } else {
        selectAllCb.checked = false;
        selectAllCb.indeterminate = true;
      }

      selectAllLabel.textContent = NLM.i18n.get('batchDeleteSelectedCount', [visibleCheckedCount.toString(), visibleTotalCount.toString()]);
      confirmDeleteBtn.textContent = NLM.i18n.get('batchDeleteConfirmBtn', [visibleCheckedCount.toString()]);
      
      if (visibleCheckedCount > 0) {
        confirmDeleteBtn.removeAttribute('disabled');
      } else {
        confirmDeleteBtn.setAttribute('disabled', 'true');
      }

      // 动态显示/隐藏批量命名和批量合并按钮
      if (renameBtn) {
        renameBtn.style.display = 'none';
      }
      if (mergeBtn) {
        mergeBtn.style.display = visibleCheckedCount >= 2 ? 'inline-flex' : 'none';
      }
    }

    // 确认物理删除 (只针对可见且勾选的项目)
    confirmDeleteBtn.onclick = async () => {
      const visibleSelectedTitles = listItems
        .filter(item => item.style.display !== 'none')
        .filter(item => item.querySelector('.nlm-item-cb').checked)
        .map(item => item.dataset.title);

      if (visibleSelectedTitles.length === 0) return;

      if (!confirm(NLM.i18n.get('batchDeleteConfirm'))) return;

      // 立即关闭二次整理控制台弹窗，返回 NotebookLM 主页面
      closeModal();

      try {
        await executeBatchDeleteSequence(panel, visibleSelectedTitles, (current, total, title) => {
          // 在左下角渲染转圈进度条
          showFloatingProgress(current, total, title);
        });
      } catch (err) {
        console.error(LOG, '删除时遇到错误:', err);
        alert('部分删除失败，请刷新网页重试。');
      } finally {
        // 优雅销毁左下角进度条
        hideFloatingProgress();
      }
    };
  }

  // ==========================================
  //   来源合并向导核心引擎 (Merge Wizard)
  // ==========================================

  /**
   * DOM 模拟提取：点击来源卡片并抓取正文阅读区域的文本
  /**
   * 定位原生文档正文查看器，排除聊天框回复中的 labs-tailwind-doc-viewer
   */
  function findViewerElement() {
    const candidates = document.querySelectorAll([
      'labs-tailwind-doc-viewer',
      'report-viewer',
      'div[class*="source-viewer"]',
      'div[class*="reader"]',
      'main'
    ].join(', '));

    for (const el of candidates) {
      // 过滤我们插件的遮罩层
      if (el.closest('.nlm-delete-sources-modal-overlay') || el.closest('.nlm-merge-wizard-overlay')) continue;
      // 过滤聊天会话区域，防止其匹配到聊天历史回复中的 doc viewer 标签
      if (el.closest('chat-panel') || el.closest('.chat-panel') || el.closest('chat-message') || el.closest('.chat-message-pair')) continue;
      
      // 必须是物理可见的
      if (el.offsetWidth > 0 && el.offsetHeight > 0) {
        return el;
      }
    }
    return null;
  }

  /**
   * 从正文查看器提取纯文本内容，特别支持段落块（paragraph-element-view）的文本深度扫描拼接，
   * 彻底避免因为 Shadow DOM 或复杂嵌套导致的外层 innerText 为空的问题。
   */
  function extractTextFromViewer(viewer) {
    if (!viewer) return '';

    // 1. 尝试精细化提取段落块内容（这是最抗干扰且成功率最高的方案）
    const allNodes = Array.from(viewer.querySelectorAll('paragraph-element-view, .paragraph, [class*="paragraph"], span[data-start-index]'));
    if (allNodes.length > 0) {
      // 过滤嵌套重叠的节点：如果节点 A 包含了节点 B（A 是 B 的祖先），则排除 B，只保留最外层的大节点
      const topLevelNodes = allNodes.filter(node => {
        return !allNodes.some(other => other !== node && other.contains(node));
      });

      const textList = [];
      topLevelNodes.forEach(p => {
        const txt = (p.textContent || p.innerText || '').trim();
        if (txt) {
          textList.push(txt);
        }
      });
      if (textList.length > 0) {
        return textList.join('\n\n');
      }
    }

    // 2. 兜底提取方式
    return (viewer.innerText || viewer.textContent || '').trim();
  }

  /**
   * 从来源详情视图导航回来源列表视图。
   * 当用户点击来源卡片后，NotebookLM 会把侧边栏切换成来源详情（显示正文查看器），
   * 来源列表消失，导致无法定位下一个来源。此函数通过点击面板内的"返回"按钮
   * 关闭详情视图，将侧边栏恢复为来源列表视图。
   * @returns {Promise<boolean>} 是否成功返回
   */
  async function navigateBackToSourceList() {
    // 关键前置检查：如果当前没有打开任何来源详情查看器，说明本来就处于列表视图
    const viewer = findViewerElement();
    if (!viewer) {
      console.log(LOG, '未检测到来源详情查看器，无需返回操作');
      return true;
    }

    console.log(LOG, '检测到来源详情查看器正在打开，正在寻找返回/关闭详情按钮以退回列表...');
    const panelNow = findPanelContainer();
    const panelArea = panelNow || document.body;
    const allButtons = panelArea.querySelectorAll('button');
    let backBtn = null;

    for (const btn of allButtons) {
      // 跳过我们自己注入的元素
      if (btn.closest('.nlm-sidebar-actions-toolbar') ||
          btn.closest('.nlm-sidebar-search-container') ||
          btn.closest('.nlm-merge-wizard-overlay') ||
          btn.closest('.nlm-delete-sources-modal-overlay') ||
          btn.closest('chat-panel') ||
          btn.closest('.chat-panel')) {
        continue;
      }

      // 1. 优先精准匹配 collapse_content 按钮
      const icon = btn.querySelector('mat-icon');
      if (icon) {
        const iconText = (icon.textContent || '').trim();
        if (iconText === 'collapse_content' || iconText === 'arrow_back' || iconText === 'close') {
          backBtn = btn;
          break;
        }
      }

      // 2. 备用：匹配带有 aria-label 等特征的关闭或返回按钮
      const aria = (btn.getAttribute('aria-label') || '').toLowerCase();
      if (aria.includes('close') || aria.includes('back') || aria.includes('返回')) {
        backBtn = btn;
        break;
      }
    }

    if (backBtn) {
      console.log(LOG, '找到返回/关闭详情按钮，点击返回...', backBtn);
      simulateClick(backBtn);
      await new Promise(r => setTimeout(r, 600));
      
      // 验证查看器是否已被关闭
      const checkViewerClosed = await pollForCondition(() => {
        return !findViewerElement() ? true : null;
      }, 3000, 100);
      
      if (checkViewerClosed) {
        console.log(LOG, '已成功返回来源列表视图（详情查看器已关闭）');
        return true;
      }
    }

    // 兜底：如果没找到按钮，但我们可以尝试按 Esc 键关闭详情
    console.warn(LOG, '未找到明确的返回按钮，尝试发送 Escape 键关闭详情...');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
    await new Promise(r => setTimeout(r, 500));
    if (!findViewerElement()) {
      return true;
    }

    console.warn(LOG, '未能关闭详情查看器');
    return false;
  }

  /**
   * 自动定位单个来源、触发加载并在文档查看器中提取其文字内容，
   * 提取完成后自动返回来源列表视图以便定位下一个来源。
   * @param {HTMLElement} panel - 来源面板容器
   * @param {string} title - 目标来源的标题
   * @returns {Promise<string>} 来源的正文文本
   */
  async function fetchSingleSourceContent(panel, title) {
    // 确保从干净的列表视图开始定位
    await navigateBackToSourceList();
    await new Promise(r => setTimeout(r, 300));

    // 1. 优先尝试在当前可是区域全局定位（例如主页面左侧侧边栏），避免无谓的滚动重置
    let targetItem = findItemByTitleGlobally(title);
    const scrollContainer = findScrollContainer(panel);
    let originalScrollTop = scrollContainer ? scrollContainer.scrollTop : 0;
    let hasScrolled = false;

    if (!targetItem && scrollContainer) {
      scrollContainer.style.scrollBehavior = 'auto';
      hasScrolled = true;

      // 1.1 尝试从当前滚动条位置继续向下寻找，避免每次都生硬地弹回顶部
      let lastTop = -1;
      let isAtBottom = false;
      let scrollAttempts = 0;

      while (!targetItem && !isAtBottom && scrollAttempts < 25) {
        scrollAttempts++;
        const currentTop = scrollContainer.scrollTop;
        targetItem = findItemByTitleGlobally(title);
        if (targetItem) break;

        // 如果本次的 scrollTop 相比上次的变化极小，表示已经触底或发生了死锁
        if (lastTop !== -1 && Math.abs(currentTop - lastTop) < 2) {
          isAtBottom = true;
          break;
        }

        // 已经非常接近滚动总高度
        if (currentTop + scrollContainer.clientHeight >= scrollContainer.scrollHeight - 5) {
          isAtBottom = true;
          break;
        }

        lastTop = currentTop;
        scrollContainer.scrollTop += (scrollContainer.clientHeight - 20); // 每次滚动近一整屏，留有微量重叠，大幅度缩短轮询次数
        await new Promise(r => setTimeout(r, 80)); // 缩短等待响应时间
      }

      // 1.2 如果当前位置向下搜不到，说明卡片可能在当前位置上方，此时才将滚动条归零，并重新自顶向下寻找
      if (!targetItem) {
        scrollContainer.scrollTop = 0;
        await new Promise(r => setTimeout(r, 80));

        lastTop = -1;
        isAtBottom = false;
        scrollAttempts = 0;

        while (!targetItem && !isAtBottom && scrollAttempts < 25) {
          scrollAttempts++;
          const currentTop = scrollContainer.scrollTop;
          targetItem = findItemByTitleGlobally(title);
          if (targetItem) break;

          if (lastTop !== -1 && Math.abs(currentTop - lastTop) < 2) {
            isAtBottom = true;
            break;
          }
          if (currentTop + scrollContainer.clientHeight >= scrollContainer.scrollHeight - 5) {
            isAtBottom = true;
            break;
          }

          lastTop = currentTop;
          scrollContainer.scrollTop += (scrollContainer.clientHeight - 20);
          await new Promise(r => setTimeout(r, 80));
        }
      }
    }

    if (!targetItem) {
      if (hasScrolled && scrollContainer) {
        scrollContainer.scrollTop = originalScrollTop;
        scrollContainer.style.scrollBehavior = '';
      }
      console.warn(LOG, `合并提取 - 无法定位来源: "${title}"`);
      return '';
    }

    // 2. 记录点击切换前的正文，用于防重复与切换时序检测
    let previousText = '';
    const initialViewer = findViewerElement();
    if (initialViewer) {
      previousText = extractTextFromViewer(initialViewer);
    }

    // 模拟点击来源卡片，定位真正的切换主按钮，屏蔽垃圾桶和“更多”菜单按钮
    targetItem.scrollIntoView({ block: 'nearest', behavior: 'auto' });
    await new Promise(r => setTimeout(r, 200));
    
    let clickTarget = targetItem.querySelector('button.source-stretched-button, button[jslog*="source"], button.stretched-link');
    if (!clickTarget) {
      // 若没有直接的主按钮类名，寻找除去“删除”、“更多”或“垃圾桶”标识的非功能性按钮
      const allButtons = targetItem.querySelectorAll('button');
      for (const btn of allButtons) {
        const aria = (btn.getAttribute('aria-label') || '').toLowerCase();
        const titleText = (btn.getAttribute('title') || '').toLowerCase();
        const innerText = (btn.textContent || '').trim().toLowerCase();
        
        if (
          !aria.includes('delete') && !aria.includes('删除') && !aria.includes('remove') && !aria.includes('trash') &&
          !aria.includes('more') && !aria.includes('更多') &&
          !titleText.includes('delete') && !titleText.includes('删除') && !titleText.includes('remove') && !titleText.includes('trash') &&
          !titleText.includes('more') && !titleText.includes('更多') &&
          innerText !== 'delete' && innerText !== '删除' && innerText !== 'more' && innerText !== 'more_vert' && innerText !== '更多'
        ) {
          clickTarget = btn;
          break;
        }
      }
    }
    if (!clickTarget) {
      clickTarget = targetItem;
    }

    console.log(LOG, `正在点击来源卡片: "${title}"`, clickTarget);
    simulateClick(clickTarget);

    // 带重试的内容等待：如果点击后内容没变，重新点击最多3次
    let content = '';
    const MAX_CLICK_RETRIES = 3;
    
    for (let attempt = 0; attempt < MAX_CLICK_RETRIES; attempt++) {
      if (attempt > 0) {
        console.log(LOG, `合并提取 - 第 ${attempt + 1} 次重试点击 "${title}"`);
        await new Promise(r => setTimeout(r, 400));
        simulateClick(clickTarget);
      }
      await new Promise(r => setTimeout(r, 300));

      let lastLength = -1;
      let stableCount = 0;
      const maxPolls = 80;
      const pollInterval = 100;
      let foundNewContent = false;

      for (let poll = 0; poll < maxPolls; poll++) {
        const viewer = findViewerElement();
        if (viewer) {
          // 额外检测：查看器里的文档标题或特定文本是否包含目标文件名，以此确认真正切换到了目标文档
          const viewerHeader = viewer.querySelector('[class*="title"], [class*="header"], h1, h2, h3, [role="heading"]');
          const viewerHeaderText = viewerHeader ? (viewerHeader.textContent || '').trim() : '';
          
          const text = extractTextFromViewer(viewer);
          const textLen = text.length;

          // 核心切换判定：
          // 情况 A: 之前没有内容，现在读取到了内容；
          // 情况 B: 之前有内容，且当前正文文本确实与上一个不同；
          // 情况 C: 详情视图头部的标题文字匹配上了目标 title（最可靠）
          const titleMatched = viewerHeaderText && (title.includes(viewerHeaderText) || viewerHeaderText.includes(title));
          const contentChanged = textLen > 10 && text !== previousText;

          if (contentChanged || titleMatched) {
            // 检测到新的不同内容！
            if (textLen === lastLength) {
              stableCount++;
              if (stableCount >= 2) {
                content = text;
                foundNewContent = true;
                break;
              }
            } else {
              stableCount = 0;
            }
            lastLength = textLen;
            content = text;
          }
        }
        await new Promise(r => setTimeout(r, pollInterval));
      }
      
      if (foundNewContent) {
        console.log(LOG, `合并提取 - 成功获取 "${title}" (${content.length} 字)`);
        break;
      }
    }
    
    // 兜底：如果3次点击都未切换内容，使用当前查看器中的文本（可能两个文件内容确实相同）
    if (!content) {
      const viewer = findViewerElement();
      if (viewer) {
        const fallbackText = extractTextFromViewer(viewer);
        if (fallbackText && fallbackText.length > 10) {
          content = fallbackText;
          console.warn(LOG, `合并提取 - "${title}" 使用兜底内容 (${content.length} 字)`);
        }
      }
    }

    // 3. 提取完毕后，返回来源列表视图以便定位下一个来源
    await navigateBackToSourceList();

    // 恢复滚动位置（需要重新定位 scrollContainer，因为返回列表后 DOM 可能已重建）
    const scrollContainerAfter = findScrollContainer(panel);
    if (scrollContainerAfter) {
      scrollContainerAfter.scrollTop = originalScrollTop;
      scrollContainerAfter.style.scrollBehavior = '';
    }

    return content;
  }

  /**
   * DOM 模拟上传：自动点击 "添加来源" → "粘贴文本" → 填入标题和正文 → 点击 "插入"
   * @param {string} sourceTitle - 合并后的来源标题
   * @param {string} content - 合并后的文本内容
   * @returns {Promise<boolean>} 是否上传成功
   */
  async function autoUploadMergedText(panel, sourceTitle, content) {
    if (!panel) {
      panel = findPanelContainer();
    }
    // Step 0: 确保回到来源列表视图，使"添加来源"按钮可见
    await navigateBackToSourceList();
    await new Promise(r => setTimeout(r, 400));

    // Step 1: 点击 "添加来源" 按钮（含重试机制）
    let addBtn = findAddSourceButton();
    if (!addBtn) {
      // 如果仍找不到，再次尝试返回列表
      console.log(LOG, '合并上传 - 首次未找到"添加来源"按钮，尝试再次返回列表...');
      await navigateBackToSourceList();
      await new Promise(r => setTimeout(r, 600));
      addBtn = findAddSourceButton();
    }
    if (!addBtn) {
      console.warn(LOG, '合并上传 - 多次尝试后仍未找到"添加来源"按钮');
      return false;
    }

    console.log(LOG, '正在点击"添加来源"按钮...', addBtn);
    simulateClick(addBtn);
    await new Promise(r => setTimeout(r, 1000));

    // Step 2: 在弹出的对话框中寻找 "复制的文字" 选项
    const pasteOption = await pollForCondition(() => {
      const dialogs = document.querySelectorAll(
        '.dialog-container, mat-dialog-container, [role="dialog"], .mat-mdc-dialog-container, .cdk-overlay-pane'
      );
      for (const dlg of dialogs) {
        if (dlg.closest('.nlm-merge-wizard-overlay')) continue;

        // 优先根据类名 `drop-zone-icon-button` 且文本包含 "复制的文字" 定位
        const buttons = dlg.querySelectorAll('button');
        for (const btn of buttons) {
          const text = (btn.textContent || btn.innerText || '').trim();
          const icon = btn.querySelector('mat-icon');
          const iconText = icon ? (icon.textContent || '').trim() : '';
          
          if (
            text.includes('复制的文字') || 
            iconText === 'content_paste' || 
            btn.classList.contains('drop-zone-icon-button') && text.includes('复制')
          ) {
            if (btn.offsetWidth > 0 && btn.offsetHeight > 0) {
              return btn;
            }
          }
        }
      }
      return null;
    }, 5000);

    if (!pasteOption) {
      console.warn(LOG, '合并上传 - 未找到"粘贴文本/复制的文字"按钮');
      // 关闭已打开的对话框
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
      return false;
    }

    console.log(LOG, '找到"复制的文字"按钮，点击打开粘贴弹窗...', pasteOption);
    simulateClick(pasteOption);
    await new Promise(r => setTimeout(r, 800));

    // Step 3: 填写正文（二级弹窗只有一个正文输入框，我们将标题前置拼入文本第一行以使 NotebookLM 自动将其用作文档名）
    const inputElements = await pollForCondition(() => {
      const dialogs = document.querySelectorAll(
        '.dialog-container, mat-dialog-container, [role="dialog"], .mat-mdc-dialog-container'
      );
      for (const dlg of dialogs) {
        if (dlg.closest('.nlm-merge-wizard-overlay')) continue;

        const textarea = dlg.querySelector('textarea.copied-text-input-textarea, textarea[formcontrolname="copiedText"], textarea');
        if (textarea) {
          return { dialog: dlg, textarea };
        }
      }
      return null;
    }, 5000);

    if (!inputElements) {
      console.warn(LOG, '合并上传 - 未找到正文内容输入框 (textarea)');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
      return false;
    }

    const { dialog, textarea } = inputElements;

    // 格式化正文：在最开始追加标题与换行，NotebookLM 会读取第一行作为文档名
    const formattedContent = `${sourceTitle}\n\n${content}`;
    console.log(LOG, '正在填充正文内容...');
    const nativeTextareaValueSetter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
    nativeTextareaValueSetter.call(textarea, formattedContent);
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    textarea.dispatchEvent(new Event('change', { bubbles: true }));

    // 强力激活输入检测，触发 Angular 校验使插入按钮生效
    textarea.focus();
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    textarea.dispatchEvent(new KeyboardEvent('keypress', { key: 'a', bubbles: true }));
    textarea.dispatchEvent(new KeyboardEvent('keyup', { key: 'a', bubbles: true }));

    await new Promise(r => setTimeout(r, 800));

    // Step 4: 点击 "插入" / "Insert" 按钮
    let insertBtn = null;
    const dlgButtons = dialog.querySelectorAll('button');
    for (const btn of dlgButtons) {
      const text = (btn.textContent || btn.innerText || '').trim();
      if (
        text === '插入' || text === 'Insert' || 
        (btn.getAttribute('color') === 'primary' && text.includes('插入')) ||
        btn.classList.contains('mat-primary')
      ) {
        // 强制解锁置灰属性
        btn.removeAttribute('disabled');
        btn.disabled = false;
        if (btn.offsetWidth > 0) {
          insertBtn = btn;
          break;
        }
      }
    }

    if (!insertBtn) {
      // 尝试选择最后一个可见按钮并强制解除 disabled
      const visibleBtns = Array.from(dlgButtons).filter(b => b.offsetWidth > 0);
      if (visibleBtns.length > 0) {
        insertBtn = visibleBtns[visibleBtns.length - 1];
        insertBtn.removeAttribute('disabled');
        insertBtn.disabled = false;
      }
    }

    if (insertBtn) {
      console.log(LOG, '找到"插入"按钮，触发点击...', insertBtn);
      simulateClick(insertBtn);
    } else {
      console.warn(LOG, '合并上传 - 未找到"插入"按钮');
      return false;
    }

    try {
      console.log(LOG, '【已修改】不执行等待新卡片和重命名，直接复制目标文件名到剪贴板并提示用户手动重命名');
      await navigator.clipboard.writeText(sourceTitle);
      showToast(`✓ 已复制文件名 "${sourceTitle}"，上传成功后请手动重命名`);
    } catch (e) {
      console.error(LOG, '复制标题到剪贴板失败:', e);
    }

    // 强行关闭可能依然残留在页面上的上传文本对话框，防止其物理遮挡
    setTimeout(() => {
      const activeDialog = document.querySelector('mat-dialog-container, .dialog-container:not(.nlm-merge-wizard-overlay *), [role="dialog"]:not(.nlm-merge-wizard-overlay *)');
      if (activeDialog) {
        console.log(LOG, '关闭残留的上传弹窗...');
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
      }
    }, 1000);

    // 只有所有的上传及重命名尝试全部同步执行完毕，才允许返回 true 以调起主面板的成功弹窗
    return true;
  }

  /**
   * 合并确认与设置对话框 (高级毛玻璃质感)
   */
  function showMergeConfirmDialog(panel, selectedSources, mergedContents) {
    const existing = document.querySelector('.nlm-merge-wizard-overlay');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.className = 'nlm-merge-wizard-overlay';

    const defaultTitle = `合并来源_${selectedSources[0]?.title || '未命名'}`;
    const MAX_CHARS = 500000;

    // 渲染主框架
    function renderDialog(bodyHtml, footerHtml) {
      overlay.innerHTML = `
        <div class="nlm-merge-wizard-panel" style="width: 500px;">
          <div class="nlm-merge-wizard-header">
            <div class="nlm-merge-wizard-title">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" class="title-icon">
                <path d="M8 6L12 2L16 6"/>
                <path d="M12 2V8"/>
                <path d="M4 14C4 14 4 10 8 10"/>
                <path d="M20 14C20 14 20 10 16 10"/>
                <path d="M8 10H16"/>
                <path d="M4 14V20C4 21 5 22 6 22H18C19 22 20 21 20 20V14"/>
              </svg>
              <span>合并来源确认</span>
            </div>
            <button class="nlm-merge-wizard-close" type="button">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
            </button>
          </div>
          <div class="nlm-merge-wizard-body">
            ${bodyHtml}
          </div>
          <div class="nlm-merge-wizard-footer">
            ${footerHtml}
          </div>
        </div>
      `;
      document.body.appendChild(overlay);

      overlay.querySelector('.nlm-merge-wizard-close').onclick = closeDialog;
      overlay.onclick = (e) => { if (e.target === overlay) closeDialog(); };
    }

    function closeDialog() {
      overlay.style.opacity = '0';
      overlay.style.transition = 'opacity 0.2s ease';
      setTimeout(() => overlay.remove(), 200);
    }

    // 动态生成合并后的文本
    function generateMergedText(addSeparator) {
      let mergedText = '';
      mergedContents.forEach((item, idx) => {
        if (addSeparator && idx > 0) {
          mergedText += `\n\n--- 来源: ${item.title} ---\n\n`;
        } else if (idx > 0) {
          mergedText += '\n\n';
        }
        mergedText += item.content;
      });
      return mergedText;
    }

    // 渲染主设置页面
    function showMainSettings() {
      const initialText = generateMergedText(true);
      const totalChars = initialText.length;
      const percentage = ((totalChars / MAX_CHARS) * 100).toFixed(1);
      const previewText = initialText.length > 1000
        ? initialText.substring(0, 1000) + '\n\n... (仅预览前 1000 字)'
        : initialText;

      const bodyHtml = `
        <div class="nlm-merge-config-section">
          <div class="nlm-merge-sources-summary">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
              <polyline points="14 2 14 8 20 8"/>
            </svg>
            <span>已成功提取 ${selectedSources.length} 个来源，共 ${totalChars.toLocaleString()} 字符 (额度占比 ${percentage}%)</span>
          </div>
        </div>

        <div class="nlm-merge-config-section">
          <label class="nlm-merge-config-label">合并后的来源文档标题</label>
          <input type="text" class="nlm-merge-title-input" id="nlm-merge-title" value="${defaultTitle.replace(/"/g, '&quot;')}">
        </div>

        <div class="nlm-merge-config-section" style="display: flex; flex-direction: column; gap: 8px;">
          <div class="nlm-merge-separator-row" onclick="this.querySelector('input').click()">
            <input type="checkbox" class="nlm-modal-checkbox" id="nlm-merge-add-separator" checked>
            <label class="nlm-merge-checkbox-label" for="nlm-merge-add-separator">在来源内容之间插入分隔线与标题标注</label>
          </div>
          <div class="nlm-merge-checkbox-row" onclick="this.querySelector('input').click()">
            <input type="checkbox" class="nlm-modal-checkbox" id="nlm-merge-delete-originals" checked>
            <label class="nlm-merge-checkbox-label" for="nlm-merge-delete-originals">上传成功后自动删除这 ${selectedSources.length} 个原始文件</label>
          </div>
        </div>

        <div class="nlm-merge-config-section">
          <label class="nlm-merge-config-label">合并后内容预览</label>
          <div class="nlm-merge-preview-text" style="max-height: 120px; font-size: 12px;">${previewText.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</div>
        </div>
      `;

      const footerHtml = `
        <button class="nlm-merge-btn-secondary" id="nlm-merge-download-btn" type="button">下载 TXT</button>
        <button class="nlm-merge-btn-secondary" id="nlm-merge-cancel-btn" type="button">取消</button>
        <button class="nlm-merge-btn-primary" id="nlm-merge-upload-btn" type="button">自动上传</button>
      `;

      renderDialog(bodyHtml, footerHtml);

      const titleInput = overlay.querySelector('#nlm-merge-title');
      const addSeparatorCb = overlay.querySelector('#nlm-merge-add-separator');
      const deleteOriginalsCb = overlay.querySelector('#nlm-merge-delete-originals');
      const uploadBtn = overlay.querySelector('#nlm-merge-upload-btn');
      const downloadBtn = overlay.querySelector('#nlm-merge-download-btn');
      const cancelBtn = overlay.querySelector('#nlm-merge-cancel-btn');

      cancelBtn.onclick = closeDialog;

      // 在分隔线选项被勾选/取消勾选时动态刷新字数
      addSeparatorCb.onchange = () => {
        const currentText = generateMergedText(addSeparatorCb.checked);
        const curChars = currentText.length;
        const curPct = ((curChars / MAX_CHARS) * 100).toFixed(1);
        overlay.querySelector('.nlm-merge-sources-summary span').textContent = 
          `已成功提取 ${selectedSources.length} 个来源，共 ${curChars.toLocaleString()} 字符 (额度占比 ${curPct}%)`;
      };

      // 下载 TXT 按钮
      downloadBtn.onclick = () => {
        const mergedText = generateMergedText(addSeparatorCb.checked);
        const blob = new Blob([mergedText], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${titleInput.value.trim() || '合并来源'}.txt`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      };

      // 自动上传并清理
      uploadBtn.onclick = async () => {
        const targetTitle = titleInput.value.trim();
        if (!targetTitle) {
          titleInput.focus();
          titleInput.style.borderColor = '#ef4444';
          return;
        }

        const mergedText = generateMergedText(addSeparatorCb.checked);
        const shouldDeleteOriginals = deleteOriginalsCb.checked;

        // 立即隐藏对话框，完全避免毛玻璃遮罩层对页面背景“添加来源”等 Google 弹窗按钮的物理遮挡
        overlay.style.display = 'none';

        // 在左下角挂载高灵敏进度指示器
        showFloatingProgress(0, 100, '正在粘贴上传合并文档至 NotebookLM...', 'direct');

        try {
          // 这里的 success 返回代表了：文件已经点击插入，并且重命名（或者改名超时）流程已同步彻底跑完
          const success = await autoUploadMergedText(panel, targetTitle, mergedText);
          if (success) {
            if (shouldDeleteOriginals) {
              showFloatingProgress(0, selectedSources.length, '已触发上传！正在物理删除原始来源...', 'direct');

              const titlesToDelete = selectedSources.map(s => s.title);
              try {
                await executeBatchDeleteSequence(panel, titlesToDelete, (current, total, title) => {
                  showFloatingProgress(current, total, title);
                });
                showToast(`✓ 已成功复制合并文件名，已触发上传并清理了原始文件`);
              } catch (err) {
                console.error(LOG, '合并清理旧来源出错:', err);
                alert('已触发上传，但部分旧来源删除失败。请手动清理。');
              }
            }

            hideFloatingProgress();
            closeDialog();
          } else {
            hideFloatingProgress();
            // 失败了：重新展示弹窗并切入降级下载界面，保证不丢失内容
            overlay.style.display = 'flex';
            showFallbackUI(mergedText, targetTitle);
          }
        } catch (err) {
          console.error(LOG, '合并上传异常:', err);
          hideFloatingProgress();
          overlay.style.display = 'flex';
          showFallbackUI(mergedText, targetTitle);
        }
      };
    }

    function showFallbackUI(mergedText, targetTitle) {
      const wizardBody = overlay.querySelector('.nlm-merge-wizard-body');
      wizardBody.innerHTML = `
        <div class="nlm-merge-upload-status">
          <div class="nlm-merge-fallback-tip">
            自动上传遇到了障碍（可能是系统响应超时或弹窗被阻挡）。为防止数据丢失，已为您生成 TXT 下载。
          </div>
        </div>
      `;
      overlay.querySelector('.nlm-merge-wizard-footer').innerHTML = `
        <button class="nlm-merge-btn-secondary" id="nlm-merge-fallback-download-btn" type="button">下载 TXT 文件</button>
        <button class="nlm-merge-btn-primary" id="nlm-merge-fallback-close-btn" type="button">关闭</button>
      `;

      overlay.querySelector('#nlm-merge-fallback-download-btn').onclick = () => {
        const blob = new Blob([mergedText], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${targetTitle || '合并来源'}.txt`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      };
      overlay.querySelector('#nlm-merge-fallback-close-btn').onclick = closeDialog;
    }

    showMainSettings();
  }

    /**
   * 将来源管理大弹窗按钮注入到侧边栏头部区域
   */
  function injectDeleteButton(panel) {
    if (document.querySelector('.nlm-delete-sources-btn')) return;

    const headerContent = panel.querySelector('.panel-header-content, h2, h3, .sources-title, .title') ||
                          document.querySelector('.sources-panel h2, .sources-panel h3, [class*="source"] h2, [class*="source"] h3');
    if (!headerContent) return;

    let actionsContainer = headerContent.querySelector('.nlm-header-actions');
    if (!actionsContainer) {
      actionsContainer = document.createElement('span');
      actionsContainer.className = 'nlm-header-actions';
      headerContent.appendChild(actionsContainer);
    }

    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'nlm-delete-sources-btn';
    deleteBtn.type = 'button';
    deleteBtn.title = NLM.i18n.get('featureBatchDelete') || '来源管理';
    deleteBtn.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
        <path d="M12 11v6"></path>
        <path d="M9 14h6"></path>
      </svg>
    `;

    deleteBtn.onclick = async (e) => {
      e.stopPropagation();
      
      const loadingOverlay = document.createElement('div');
      loadingOverlay.className = 'nlm-delete-sources-modal-overlay';
      loadingOverlay.innerHTML = `
        <div class="nlm-delete-sources-modal nlm-loading-modal">
          <div class="nlm-progress-content">
            <div class="nlm-spinner"></div>
            <div class="nlm-progress-text">${NLM.i18n.get('batchDeletePreloading') || '正在扫描源资料...'}</div>
          </div>
        </div>
      `;
      document.body.appendChild(loadingOverlay);

      try {
        const sources = await getAllSources(panel);
        loadingOverlay.remove();

        if (sources.length === 0) {
          alert('未扫描到任何源资料，请先添加源资料。');
          return;
        }

        showDeleteSourcesModal(panel, sources);
      } catch (err) {
        console.error(LOG, '扫描列表出错:', err);
        loadingOverlay.remove();
        alert('扫描源资料列表失败，请刷新重试。');
      }
    };

    actionsContainer.appendChild(deleteBtn);
  }

  function injectSidebarEnhancements(panel) {
    // 1. 寻找原生的“收起来源面板”按钮作为注入锚点 (必须在当前 panel 内部或其直接父级查找，绝不能全局乱定位！)
    const collapseBtn = panel.querySelector('.toggle-source-panel-button, button[aria-label*="收起"], button[aria-label*="Collapse"], button[mattooltip*="收起"], button[mattooltip*="Collapse"]') ||
                        panel.parentElement?.querySelector('.toggle-source-panel-button, button[aria-label*="收起"], button[aria-label*="Collapse"], button[mattooltip*="收起"], button[mattooltip*="Collapse"]');
    
    // 2. 独立注入平铺动作小按钮的工具栏 (全局唯一检测)
    let toolbar = document.querySelector('.nlm-sidebar-actions-toolbar');
    if (!toolbar) {
      toolbar = document.createElement('div');
      toolbar.className = 'nlm-sidebar-actions-toolbar';
      toolbar.style.display = 'inline-flex';
      toolbar.style.width = 'auto';
      toolbar.style.gap = '4px';
      toolbar.style.alignItems = 'center';
      toolbar.style.margin = '0';
      toolbar.style.boxSizing = 'border-box';
      toolbar.innerHTML = `
        <button class="nlm-sidebar-action-btn nlm-sidebar-btn-delete-small" type="button" title="删除当前勾选且可见的来源" style="height: 24px; padding: 0 6px; font-size: 11px; font-weight: 500; border: 1px solid rgba(239, 68, 68, 0.4); border-radius: 6px; background: rgba(239, 68, 68, 0.08); color: #ef4444; cursor: pointer; display: flex; align-items: center; gap: 3px; box-shadow: none; line-height: 1; font-family: inherit; white-space: nowrap;">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="width: 11px; height: 11px; flex-shrink: 0;">
            <polyline points="3 6 5 6 21 6"></polyline>
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
          </svg>
          <span>删除</span>
        </button>

        <button class="nlm-sidebar-action-btn nlm-sidebar-btn-export-small" type="button" title="导出当前勾选且可见的来源清单" style="height: 24px; padding: 0 6px; font-size: 11px; font-weight: 500; border: 1px solid rgba(16, 185, 129, 0.4); border-radius: 6px; background: rgba(16, 185, 129, 0.08); color: #10b981; cursor: pointer; display: flex; align-items: center; gap: 3px; box-shadow: none; line-height: 1; font-family: inherit; white-space: nowrap;">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="width: 11px; height: 11px; flex-shrink: 0;">
            <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M16 6l-4-4-4 4M12 2v13"/>
          </svg>
          <span>导出</span>
        </button>
        <button class="nlm-sidebar-action-btn nlm-sidebar-btn-merge-small" type="button" title="合并当前勾选且可见的来源" style="height: 24px; padding: 0 6px; font-size: 11px; font-weight: 500; border: 1px solid rgba(139, 92, 246, 0.4); border-radius: 6px; background: rgba(139, 92, 246, 0.08); color: #8b5cf6; cursor: pointer; display: flex; align-items: center; gap: 3px; box-shadow: none; line-height: 1; font-family: inherit; white-space: nowrap;">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="width: 11px; height: 11px; flex-shrink: 0;">
            <path d="M8 6L12 2L16 6"/>
            <path d="M12 2V8"/>
            <path d="M4 14C4 14 4 10 8 10"/>
            <path d="M20 14C20 14 20 10 16 10"/>
            <path d="M8 10H16"/>
            <path d="M4 14V20C4 21 5 22 6 22H18C19 22 20 21 20 20V14"/>
          </svg>
          <span>合并</span>
        </button>
      `;

      // 每次扫描挂载时均清除折叠隐藏类，保证正常显现
      toolbar.classList.remove('nlm-hidden-collapsed');

      let injected = false;
      if (collapseBtn && collapseBtn.parentElement) {
        const collapseContainer = collapseBtn.parentElement;
        collapseContainer.style.display = 'inline-flex';
        collapseContainer.style.alignItems = 'center';
        collapseContainer.style.gap = '4px';
        if (toolbar.parentElement !== collapseContainer) {
          collapseContainer.insertBefore(toolbar, collapseBtn);
        }
        injected = true;
      }

      // 2.2 安全兜底：如果完全找不到“收起”按钮，则自动插在“添加来源”下方
      if (!injected) {
        const addSourceBtn = findAddSourceButton();
        if (addSourceBtn) {
          const buttonRow = addSourceBtn.closest('.button-row') || addSourceBtn.parentElement;
          if (buttonRow) {
            toolbar.style.margin = '10px 0';
            toolbar.style.width = '100%';
            toolbar.style.justifyContent = 'space-around';
            if (toolbar.parentElement !== buttonRow.parentNode) {
              if (buttonRow.nextSibling) {
                buttonRow.parentNode.insertBefore(toolbar, buttonRow.nextSibling);
              } else {
                buttonRow.parentNode.appendChild(toolbar);
              }
            }
            injected = true;
          }
        }
      }

      // 如果连安全兜底都找不到挂载位置，从 DOM 中物理清除以绝后患
      if (!injected) {
        toolbar.remove();
        return;
      }

      // 3. 绑定 Hover 渐变效果与单一 onclick 事件
      const deleteBtn = toolbar.querySelector('.nlm-sidebar-btn-delete-small');
      const exportBtn = toolbar.querySelector('.nlm-sidebar-btn-export-small');
      const mergeBtn = toolbar.querySelector('.nlm-sidebar-btn-merge-small');

      if (deleteBtn) {
        deleteBtn.onmouseenter = () => { deleteBtn.style.background = '#ef4444'; deleteBtn.style.color = '#fff'; };
        deleteBtn.onmouseleave = () => { deleteBtn.style.background = 'rgba(239, 68, 68, 0.08)'; deleteBtn.style.color = '#ef4444'; };
        
        deleteBtn.onclick = async () => {
          const visibleSelected = getVisibleSelectedSources(panel);
          if (visibleSelected.length === 0) {
            alert('请先勾选需要删除的可见来源。');
            return;
          }

          if (!confirm(`确定要批量物理删除当前已勾选的 ${visibleSelected.length} 个来源吗？此操作不可撤销。`)) {
            return;
          }

          const titlesToDelete = visibleSelected.map(s => s.title);
          try {
            await executeBatchDeleteSequence(panel, titlesToDelete, (current, total, title) => {
              showFloatingProgress(current, total, title);
            });
          } catch (err) {
            console.error(LOG, '删除时遇到错误:', err);
            alert('部分删除失败，请刷新网页重试。');
          } finally {
            hideFloatingProgress();
          }
        };
      }

      if (exportBtn) {
        exportBtn.onmouseenter = () => { exportBtn.style.background = '#10b981'; exportBtn.style.color = '#fff'; };
        exportBtn.onmouseleave = () => { exportBtn.style.background = 'rgba(16, 185, 129, 0.08)'; exportBtn.style.color = '#10b981'; };

        exportBtn.onclick = () => {
          const visibleSelected = getVisibleSelectedSources(panel);
          if (visibleSelected.length === 0) {
            alert('请先勾选需要导出的可见来源。');
            return;
          }

          let md = `# NotebookLM Sources Export\n\n`;
          visibleSelected.forEach((s, idx) => {
            md += `${idx + 1}. [${s.title}] (${s.icon})\n`;
          });

          navigator.clipboard.writeText(md).then(() => {
            showToast(`✓ 已成功导出 ${visibleSelected.length} 个来源并复制到剪贴板`);
          }).catch(err => {
            console.error(LOG, '复制到剪贴板失败:', err);
            alert('复制失败，请在控制台查看输出。');
            console.log(md);
          });
        };
      }

      if (mergeBtn) {
        mergeBtn.onmouseenter = () => { mergeBtn.style.background = '#8b5cf6'; mergeBtn.style.color = '#fff'; };
        mergeBtn.onmouseleave = () => { mergeBtn.style.background = 'rgba(139, 92, 246, 0.08)'; mergeBtn.style.color = '#8b5cf6'; };

        mergeBtn.onclick = async () => {
          const visibleSelected = getVisibleSelectedSources(panel);
          if (visibleSelected.length < 2) {
            alert('请至少勾选 2 个可见来源进行合并。');
            return;
          }

          showFloatingProgress(0, visibleSelected.length, '准备提取来源内容...', 'direct');
          const mergedContents = [];

          try {
            for (let i = 0; i < visibleSelected.length; i++) {
              const src = visibleSelected[i];
              showFloatingProgress(i + 1, visibleSelected.length, `正在提取 (${i + 1}/${visibleSelected.length}): ${src.title}`, 'direct');
              const content = await fetchSingleSourceContent(panel, src.title);
              mergedContents.push({ 
                title: src.title, 
                content: content || `[无法提取内容: ${src.title}]` 
              });
            }
          } catch (err) {
            console.error(LOG, '合并提取内容出错:', err);
            alert('提取内容失败，请刷新重试。');
            hideFloatingProgress();
            await navigateBackToSourceList();
            return;
          }

          hideFloatingProgress();
          await navigateBackToSourceList();
          showMergeConfirmDialog(panel, visibleSelected, mergedContents);
        };
      }
    }

    // 2.3 独立且按需注入本地侧边栏搜索框（插在“添加来源”按钮行的上方，用于本地过滤文件）
    if (!panel.querySelector('.nlm-sidebar-search-container')) {
      const addSourceBtnForSearch = findAddSourceButton();
      if (addSourceBtnForSearch) {
        const buttonRow = addSourceBtnForSearch.closest('.button-row') || addSourceBtnForSearch.parentElement;
        if (buttonRow) {
          const searchContainer = document.createElement('div');
          searchContainer.className = 'nlm-sidebar-search-container';
          searchContainer.innerHTML = `
            <input type="search" class="nlm-sidebar-search-input" placeholder="来源筛选...">
            <button class="nlm-sidebar-search-clear" type="button" style="display: none;">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                <line x1="18" y1="6" x2="6" y2="18"></line>
                <line x1="6" y1="6" x2="18" y2="18"></line>
              </svg>
            </button>
          `;
          buttonRow.parentNode.insertBefore(searchContainer, buttonRow);

          const searchInput = searchContainer.querySelector('.nlm-sidebar-search-input');
          const searchClear = searchContainer.querySelector('.nlm-sidebar-search-clear');

          searchInput.addEventListener('input', () => {
            const q = searchInput.value.trim().toLowerCase();
            searchClear.style.display = q ? 'flex' : 'none';
            applySidebarFilters(panel, q);
          });

          searchClear.addEventListener('click', () => {
            searchInput.value = '';
            searchClear.style.display = 'none';
            applySidebarFilters(panel, '');
            searchInput.focus();
          });
        }
      }
    }

    // 5. 联动原生全选
    bindNativeSelectAllListener(panel);

    // 6. 监听侧边栏宽度，折叠状态下自动隐去工具栏和筛选搜索框，防止重叠和遮挡原生折叠/展开按钮
    if (typeof ResizeObserver !== 'undefined' && panel) {
      if (!panel._nlmResizeObserved) {
        panel._nlmResizeObserved = true;
        const observer = new ResizeObserver(entries => {
          for (const entry of entries) {
            const width = entry.contentRect.width;
            const currentToolbar = document.querySelector('.nlm-sidebar-actions-toolbar');
            const searchContainer = panel.querySelector('.nlm-sidebar-search-container');
            
            if (width > 0 && width < 150) {
              if (currentToolbar) currentToolbar.classList.add('nlm-hidden-collapsed');
              if (searchContainer) searchContainer.classList.add('nlm-hidden-collapsed');
            } else if (width >= 150) {
              if (currentToolbar) currentToolbar.classList.remove('nlm-hidden-collapsed');
              if (searchContainer) searchContainer.classList.remove('nlm-hidden-collapsed');
            }
          }
        });
        observer.observe(panel);
      }
    }
  }

  function applySidebarFilters(panel, q) {
    const cards = findSourceItems(panel);
    cards.forEach(card => {
      const title = extractSourceTitle(card).toLowerCase();
      if (title.includes(q)) {
        card.classList.remove('nlm-source-hidden');
      } else {
        card.classList.add('nlm-source-hidden');
        // 关键逻辑：取消被过滤卡片的勾选状态，以同步 NotebookLM 对话引用状态
        const cb = card.querySelector('mat-checkbox');
        if (cb && (cb.classList.contains('mat-mdc-checkbox-checked') || cb.querySelector('input')?.checked)) {
          simulateClickOnHidden(card, cb);
        }
      }
    });
  }

  /**
   * 获取当前可见且已勾选的来源列表
   */
  function getVisibleSelectedSources(panel) {
    const selected = [];
    const cards = findSourceItems(panel);
    cards.forEach(card => {
      // 必须是未隐藏的
      if (card.classList.contains('nlm-source-hidden') || card.style.display === 'none') {
        return;
      }

      const cb = card.querySelector('mat-checkbox');
      const isChecked = cb && (cb.classList.contains('mat-mdc-checkbox-checked') || cb.querySelector('input')?.checked);
      if (isChecked) {
        const title = extractSourceTitle(card);
        let icon = 'description';
        const imgEl = card.querySelector('img');
        if (imgEl && imgEl.getAttribute('src')) {
          icon = imgEl.getAttribute('src');
        } else {
          const iconEl = card.querySelector('mat-icon, .google-symbols, .material-symbols-outlined');
          if (iconEl) {
            icon = (iconEl.textContent || 'description').trim();
          }
        }
        if (title) {
          selected.push({ title, icon });
        }
      }
    });
    return selected;
  }

  /**
   * 绑定原生“全选”复选框的监听器，确保仅勾选可见项
   */
  function bindNativeSelectAllListener(panel) {
    const allSourcesCb = panel.querySelector('.select-checkbox-all-sources');
    if (!allSourcesCb) return;

    if (allSourcesCb.dataset.nlmBound) return;
    allSourcesCb.dataset.nlmBound = 'true';

    allSourcesCb.addEventListener('click', () => {
      // 连续 8 次在接下来的 400ms 内每 50ms 进行校正，100% 击败 Angular 异步竞态
      let times = 0;
      const interval = setInterval(() => {
        times++;
        if (times > 8) {
          clearInterval(interval);
          return;
        }

        const isChecked = allSourcesCb.classList.contains('mat-mdc-checkbox-checked') || 
                          allSourcesCb.querySelector('input')?.checked;
        if (isChecked) {
          const cards = findSourceItems(panel);
          cards.forEach(card => {
            if (card.classList.contains('nlm-source-hidden') || card.style.display === 'none') {
              const cb = card.querySelector('mat-checkbox');
              const cbChecked = cb && (cb.classList.contains('mat-mdc-checkbox-checked') || cb.querySelector('input')?.checked);
              if (cbChecked) {
                simulateClickOnHidden(card, cb);
              }
            }
          });
        }
      }, 50);
    });
  }

  /**
   * 优雅弹出 Toast 提示
   */
  function showToast(message) {
    let toast = document.querySelector('.nlm-sidebar-toast');
    if (toast) toast.remove();

    toast = document.createElement('div');
    toast.className = 'nlm-sidebar-toast';
    toast.style.cssText = `
      position: fixed;
      bottom: 24px;
      left: 50%;
      transform: translateX(-50%) translateY(20px);
      background: rgba(32, 33, 36, 0.9);
      color: #ffffff;
      padding: 10px 20px;
      border-radius: 20px;
      font-size: 13px;
      z-index: 100002;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.25);
      border: 1px solid rgba(255, 255, 255, 0.1);
      backdrop-filter: blur(8px);
      pointer-events: none;
      transition: all 0.25s cubic-bezier(0.16, 1, 0.3, 1);
      opacity: 0;
    `;
    toast.textContent = message;
    document.body.appendChild(toast);

    setTimeout(() => {
      toast.style.transform = 'translateX(-50%) translateY(0)';
      toast.style.opacity = '1';
    }, 10);

    setTimeout(() => {
      toast.style.transform = 'translateX(-50%) translateY(-10px)';
      toast.style.opacity = '0';
      setTimeout(() => toast.remove(), 250);
    }, 3000);
  }

  /**
   * 扫描并执行挂载注入
   */
  function scanAndInject() {
    const panel = findPanelContainer();
    
    // 关键点：若 panel 不存在，或者其处于折叠收起状态(offsetWidth === 0)
    if (!panel || panel.offsetWidth === 0) {
      // 必须立刻从页面上移除所有的快捷工具栏和弹窗入口按钮，杜绝漂移和污染 Studio 面板
      const oldToolbar = document.querySelector('.nlm-sidebar-actions-toolbar');
      if (oldToolbar) oldToolbar.remove();
      
      const oldDeleteBtn = document.querySelector('.nlm-delete-sources-btn');
      if (oldDeleteBtn) oldDeleteBtn.remove();
      
      const oldSearchContainer = document.querySelector('.nlm-sidebar-search-container');
      if (oldSearchContainer) oldSearchContainer.remove();
      return;
    }

    injectSidebarEnhancements(panel);
    
    // 用户要求此大弹窗图标按钮无需展现，故不执行注入，且执行物理清除以绝后患
    const oldDeleteBtn = document.querySelector('.nlm-delete-sources-btn');
    if (oldDeleteBtn) oldDeleteBtn.remove();
  }

  /**
   * 初始化入口
   */
  function init() {
    if (isInitialized) return;

    scanAndInject();

    let debounceTimer;
    observer = new MutationObserver(() => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        if (isInitialized) {
          scanAndInject();
        }
      }, 300);
    });

    const targetNode = document.body || document.documentElement;
    observer.observe(targetNode, { childList: true, subtree: true });
    
    isInitialized = true;
    console.log(LOG, '✅ 模块已成功启动');
  }

  /**
   * 销毁与注销支持
   */
  function destroy() {
    if (observer) {
      observer.disconnect();
      observer = null;
    }

    document.querySelectorAll('.nlm-header-actions').forEach(el => el.remove());
    document.querySelectorAll('.nlm-delete-sources-modal-overlay').forEach(el => el.remove());
    document.querySelectorAll('.nlm-sidebar-search-container').forEach(el => el.remove());
    document.querySelectorAll('.nlm-sidebar-actions-toolbar').forEach(el => el.remove());
    document.querySelectorAll('.nlm-sidebar-toast').forEach(el => el.remove());

    // 还原所有隐藏的卡片样式
    document.querySelectorAll('.single-source-container.nlm-source-hidden').forEach(el => {
      el.classList.remove('nlm-source-hidden');
    });

    isInitialized = false;
    console.log(LOG, '❌ 模块已成功注销');
  }

  return { init, destroy, autoUploadMergedText };
})();

