/**
 * NLM Enhancer - 来源面板 DOM 启发式探测与交互基础模块
 * 封装对 Google NotebookLM 来源面板、卡片、按钮的启发式选择器与 DOM 操作
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.SourceDOM = (() => {
  const LOG = '[NLM SourceDOM]';

  if (window.self !== window.top) {
    return {};
  }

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

  // === 类名混淆 (Class Obfuscation) 隔离选择器 ===
  const NLM_SELECTORS = {
    panelContainer: '.source-panel, .sources-list-container, .sources-panel, [role="navigation"] .sources-list, aside .sources-list, aside',
    scrollContainer: '.scroll-area-desktop, .sources-list-container, .sources-panel, aside .sources-list, .scrollable-container, aside [role="navigation"]',
    sourceItem: 'single-source-container, .single-source-container, mat-list-item, .mat-mdc-list-item, .source-card, .source-item, [role="listitem"]',
    deleteButton: 'button[aria-label*="Delete"], button[aria-label*="删除"], button[title*="Delete"], button[title*="删除"], .delete-button, .btn-delete, button.delete-btn, button[aria-label*="trash"]',
    confirmButton: 'mat-dialog-container button.confirm, mat-dialog-container button[color="primary"], .confirm-dialog button[aria-label*="Confirm"], .confirm-dialog button[aria-label*="确认"], button[data-testid*="confirm"], mat-dialog-actions button:last-child'
  };

  function findDeleteButton(item) {
    if (!item) return null;
    const selectorBtn = item.querySelector(NLM_SELECTORS.deleteButton);
    if (selectorBtn) return selectorBtn;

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

  function simulateClick(element) {
    if (!element) return;
    const input = element.querySelector('input') || (element.tagName === 'INPUT' ? element : null);
    const target = input || element;
    target.click();
    target.dispatchEvent(new Event('change', { bubbles: true }));
    target.dispatchEvent(new Event('input', { bubbles: true }));
    if (input && element !== input) {
      element.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }

  function uncheckCardCheckbox(card) {
    if (!card) return;
    const cb = card.querySelector('mat-checkbox');
    if (!cb) return;

    const input = cb.querySelector('input') || (cb.tagName === 'INPUT' ? cb : null);
    const isChecked = cb.classList.contains('mat-mdc-checkbox-checked') || 
                      cb.classList.contains('mat-checkbox-checked') || 
                      (input && input.checked);
    if (!isChecked) return;

    const isHidden = card.classList.contains('nlm-source-hidden');
    if (isHidden) card.classList.remove('nlm-source-hidden');

    if (input) {
      input.click();
      input.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      cb.click();
      cb.dispatchEvent(new Event('change', { bubbles: true }));
    }

    if (isHidden) card.classList.add('nlm-source-hidden');
  }

  function checkCardCheckbox(card) {
    if (!card) return;
    const cb = card.querySelector('mat-checkbox');
    if (!cb) return;

    const input = cb.querySelector('input') || (cb.tagName === 'INPUT' ? cb : null);
    const isChecked = cb.classList.contains('mat-mdc-checkbox-checked') || 
                      cb.classList.contains('mat-checkbox-checked') || 
                      (input && input.checked);
    if (isChecked) return;

    const isHidden = card.classList.contains('nlm-source-hidden');
    if (isHidden) card.classList.remove('nlm-source-hidden');

    if (input) {
      input.click();
      input.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      cb.click();
      cb.dispatchEvent(new Event('change', { bubbles: true }));
    }

    if (isHidden) card.classList.add('nlm-source-hidden');
  }

  function simulateClickOnHidden(card, cb) {
    if (!cb) return;
    uncheckCardCheckbox(card);
  }

  function findConfirmButton() {
    const buttons = document.querySelectorAll('button');
    const candidates = [];
    
    for (const btn of buttons) {
      if (btn.offsetWidth === 0 && btn.offsetHeight === 0) continue;
      if (
        btn.classList.contains('nlm-confirm-delete-btn') || 
        btn.closest('.nlm-delete-sources-modal') ||
        btn.closest('.nlm-sidebar-actions-toolbar') ||
        btn.classList.contains('nlm-sidebar-action-btn')
      ) {
        continue;
      }
      
      const text = (btn.textContent || btn.innerText || '').trim();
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
      return candidates[0];
    }
    return null;
  }

  function findAddSourceButton() {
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
        text.includes('追加') ||
        text.includes('추가')
      ) {
        if (btn.offsetWidth > 0 && btn.offsetHeight > 0) {
          return btn;
        }
      }
    }
    return null;
  }

  function findPanelContainer() {
    const el = document.querySelector('.source-panel, .sources-list-container, .sources-panel');
    if (el) return el;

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
      
      const asideFallback = addSourceBtn.closest('aside, [role="complementary"], [role="navigation"]');
      if (asideFallback) return asideFallback;

      if (addSourceBtn.parentElement && addSourceBtn.parentElement.parentElement) {
        return addSourceBtn.parentElement.parentElement;
      }
    }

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

    return document.querySelector(NLM_SELECTORS.panelContainer);
  }

  function findHeaderElement(panel) {
    if (!panel) return null;
    const standardHeader = panel.querySelector('.panel-header-content, h2, h3, .sources-title, .title');
    if (standardHeader) return standardHeader;

    const elements = panel.querySelectorAll('div, span, h1, h2, h3, h4, h5, h6');
    for (const el of elements) {
      const text = (el.textContent || el.innerText || '').trim();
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

  function findScrollContainer(panel) {
    let container = panel;
    if (!container || !document.body.contains(container) || container.offsetWidth === 0) {
      container = document.querySelector('sources-panel, .sources-panel, .sources-list-container, main, body') || document.body;
    }
    
    const el = container.querySelector(NLM_SELECTORS.scrollContainer);
    if (el && el.scrollHeight > el.clientHeight) return el;
    
    const children = container.querySelectorAll('*');
    for (const child of children) {
      if (child.scrollHeight > child.clientHeight && (window.getComputedStyle(child).overflowY === 'auto' || window.getComputedStyle(child).overflowY === 'scroll')) {
        return child;
      }
    }
    return container;
  }

  function findSourceItems(panel) {
    if (!panel) return [];
    let items = Array.from(panel.querySelectorAll(NLM_SELECTORS.sourceItem));
    if (items.length > 0) return items;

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

    const stretchedBtn = item.querySelector('.source-stretched-button[aria-label]');
    if (stretchedBtn) {
      const aria = stretchedBtn.getAttribute('aria-label');
      if (aria && aria.trim() && !isGenericActionText(aria)) {
        item.dataset.nlmRealTitle = aria.trim();
        return aria.trim();
      }
    }

    if (item.dataset && item.dataset.nlmRealTitle) {
      return item.dataset.nlmRealTitle;
    }

    const titleEl = item.querySelector('.source-title, .gemini-chat-group-title, [class*="source-title"], [class*="group-title"]');
    let title = '';
    
    if (titleEl) {
      title = titleEl.getAttribute('aria-label') || titleEl.getAttribute('title') || titleEl.textContent || '';
    }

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

    if (!title.trim() || isGenericActionText(title)) {
      const textNodes = Array.from(item.querySelectorAll('span, div'))
        .map(el => (el.textContent || '').trim())
        .filter(t => t.length > 0 && !isGenericActionText(t));
      textNodes.sort((a, b) => b.length - a.length);
      title = textNodes[0] || '';
    }

    title = title.trim();

    if (title.includes('%')) {
      try {
        title = decodeURIComponent(title);
      } catch (e) {
        console.warn(LOG, '解码文件名失败:', title, e);
      }
    }

    return title || '未命名来源';
  }

  function getVisibleSources(panel) {
    const targetPanel = panel || findPanelContainer();
    const items = findSourceItems(targetPanel);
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

  async function getAllSources(panel) {
    const scrollContainer = findScrollContainer(panel);
    if (!scrollContainer) {
      return getVisibleSources(panel);
    }

    const originalScrollTop = scrollContainer.scrollTop;
    const sourcesMap = new Map();
    let lastScrollTop = -1;
    let isAtBottom = false;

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

    scrollContainer.scrollTop = originalScrollTop;
    scrollContainer.style.scrollBehavior = originalScrollBehavior;

    return Array.from(sourcesMap.entries()).map(([title, icon]) => ({ title, icon }));
  }

  async function pollForCondition(conditionFn, timeout = 2500, interval = 50) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      const res = await conditionFn();
      if (res) return res;
      await new Promise(r => setTimeout(r, interval));
    }
    return null;
  }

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

  function getSourceType(s) {
    if (!s) return 'text';
    const title = (s.title || '').trim().toLowerCase();
    const icon = (s.icon || '').toLowerCase();

    if (title.endsWith('.pdf') || icon.includes('pdf')) {
      return 'pdf';
    }
    if (icon.includes('youtube') || icon === 'youtube') {
      return 'youtube';
    }
    if (
      icon.includes('ssl.gstatic.com/docs/') || 
      icon.includes('doclist') || 
      icon.includes('drive') || 
      icon.includes('google.com')
    ) {
      return 'drive';
    }
    if (
      icon === 'link' || 
      icon.includes('link') || 
      (icon.startsWith('http') && !icon.includes('gstatic.com') && !icon.includes('google.com'))
    ) {
      return 'link';
    }
    const extMatch = title.match(/\.([a-zA-Z0-9]+)$/);
    if (extMatch) {
      return 'ext-' + extMatch[1];
    }
    return 'text';
  }

  async function tryRpcBatchDelete(titles, onProgress) {
    const currentMatch = window.location.pathname.match(/\/notebook\/([a-zA-Z0-9_-]+)/);
    const currentNotebookId = currentMatch ? currentMatch[1] : null;
    if (!currentNotebookId || !NLM.Rpc?.deleteSources) return false;

    try {
      if (onProgress) onProgress(1, titles.length, '正在获取来源数据...');
      const allSources = await NLM.Rpc.getNotebookSources(currentNotebookId);
      if (!allSources || allSources.length === 0) return false;

      const matchedIds = allSources.filter(s => {
        const sTitle = (s.title || '').trim();
        return titles.some(t => {
          const cleanT = t.trim();
          return sTitle === cleanT || 
                 (cleanT.endsWith('...') && sTitle.startsWith(cleanT.slice(0, -3))) ||
                 (sTitle.endsWith('...') && cleanT.startsWith(sTitle.slice(0, -3)));
        });
      }).map(s => s.id);

      if (matchedIds.length === 0) return false;

      if (onProgress) onProgress(matchedIds.length, titles.length, `正在删除 ${matchedIds.length} 个来源...`);
      await NLM.Rpc.deleteSources(matchedIds, currentNotebookId);
      console.log(LOG, `✓ 删除完成，成功删除 ${matchedIds.length} 个来源`);
      if (onProgress) onProgress(titles.length, titles.length, '删除完成');
      await new Promise(r => setTimeout(r, 500));
      return true;
    } catch (rpcErr) {
      console.warn(LOG, 'RPC 批量删除受阻，优雅回退至 DOM 模拟:', rpcErr);
      return false;
    }
  }

  async function executeBatchDeleteSequence(panel, titles, onProgress) {
    const total = titles.length;
    console.log(LOG, '开始执行批量删除序列...');

    // 优先尝试官方私有 RPC 瞬时静默删除通道 (tGMBJ)
    const rpcSuccess = await tryRpcBatchDelete(titles, onProgress);
    if (rpcSuccess) return;

    const scrollContainer = findScrollContainer(panel);
    let current = 0;

    const originalScrollBehavior = scrollContainer ? scrollContainer.style.scrollBehavior : 'auto';
    if (scrollContainer) {
      scrollContainer.style.scrollBehavior = 'auto';
    }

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
        if (onProgress) onProgress(current, total, titleToDelete);

        let targetItem = null;
        if (scrollContainer) {
          let isAtBottom = false;
          let lastTop = -1;
          scrollContainer.scrollTop = 0;
          await new Promise(r => setTimeout(r, 60));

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
            await new Promise(r => setTimeout(r, 80));
          }
        } else {
          targetItem = findItemByTitle(panel, titleToDelete);
        }

        if (!targetItem) {
          console.warn(LOG, `未找到目标卡片: "${titleToDelete}"，跳过`);
          continue;
        }

        targetItem.scrollIntoView({ block: 'nearest', behavior: 'auto' });

        let delBtn = findDeleteButton(targetItem);
        if (!delBtn) {
          const moreBtn = targetItem.querySelector('.source-item-more-button, button[aria-haspopup="menu"], button[jslog*="more_vert"]');
          if (moreBtn) {
            simulateClick(moreBtn);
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
            }, 600);
          }
        }

        if (delBtn) {
          const confirmedPromise = new Promise((resolve) => {
            currentConfirmResolve = resolve;
            setTimeout(() => {
              if (currentConfirmResolve === resolve) {
                currentConfirmResolve = null;
                resolve(false);
              }
            }, 1000);
          });

          simulateClick(delBtn);

          const success = await confirmedPromise;
          if (success) {
            await new Promise(r => setTimeout(r, 60));
          } else {
            console.warn(LOG, '未找到确认按钮，发送 Escape 键恢复');
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
            await new Promise(r => setTimeout(r, 100));
          }
        }
      }
    } finally {
      document.body.classList.remove('nlm-bulk-deleting-in-progress');
      dialogObserver.disconnect();
      if (scrollContainer) {
        scrollContainer.style.scrollBehavior = originalScrollBehavior;
      }
    }
  }

  return {
    SELECTORS: NLM_SELECTORS,
    findPanelContainer,
    findHeaderElement,
    findScrollContainer,
    findSourceItems,
    findAddSourceButton,
    findDeleteButton,
    findConfirmButton,
    findItemByTitle,
    findItemByTitleGlobally,
    extractSourceTitle,
    getSourceType,
    getVisibleSources,
    getAllSources,
    simulateClick,
    checkCardCheckbox,
    uncheckCardCheckbox,
    simulateClickOnHidden,
    showFloatingProgress,
    hideFloatingProgress,
    pollForCondition,
    executeBatchDeleteSequence
  };
})();
