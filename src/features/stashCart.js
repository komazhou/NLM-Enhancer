/**
 * NLM Enhancer 知识购物车模块（暂存与合并导出）
 * 允许用户暂存完整的对话区块（Q+A）到本地存储，支持合并预览导出
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.StashCart = (() => {
  const LOG = '[NLM Enhancer StashCart]';

  // Iframe 安全门
  if (window.self !== window.top) {
    return { init() {}, destroy() {}, closeCartPanel() {}, stashText() {} };
  }

  let isInitialized = false;
  let observer = null;
  let cartBadge = null;
  let cartPanel = null;
  let posTimer = null;

  // --- 存储 Key 管理 ---

  function getStorageKey() {
    const path = location.pathname.replace(/\/$/, '');
    const safeKey = path.replace(/[^a-zA-Z0-9]/g, '_');
    return `stash${safeKey}`;
  }

  async function loadStashData() {
    const key = getStorageKey();
    const data = await NLM.Storage.getLocal(key);
    return Array.isArray(data) ? data : [];
  }

  async function saveStashData(items) {
    const key = getStorageKey();
    await NLM.Storage.setLocal(key, items);
  }

  // --- 模块二核心：提取完整的 Q+A 对话块 ---

  /**
   * 从按钮所在的消息节点向上查找，抓取完整的"用户提问 + AI 回答"对话块
   * @param {HTMLElement} pair - 按钮所在的消息容器
   * @returns {{userMarkdown: string, modelMarkdown: string, summary: string}}
   */
  function extractFullBlock(pair) {
    let userMarkdown = '';
    let modelMarkdown = '';
    let userHtml = '';
    let modelHtml = '';

    // 策略1: pair 本身是 chat-message-pair，内部包含 user + model
    const userCard = pair.querySelector('.from-user-message-card-content');
    const modelCard = pair.querySelector('.to-user-message-card-content');

    if (userCard && modelCard) {
      const userData = extractNodeData(userCard);
      const modelData = extractNodeData(modelCard);
      userMarkdown = userData.md;
      userHtml = userData.html;
      modelMarkdown = modelData.md;
      modelHtml = modelData.html;
    } else {
      // 策略2: pair 是 individual-message 或单独的 card
      const isUser = pair.classList.contains('from-user-message-card-content') ||
                     pair.querySelector('.from-user-message-card-content, .from-user-container') !== null;

      const currentData = extractNodeData(pair);

      if (isUser) {
        userMarkdown = currentData.md;
        userHtml = currentData.html;
        // 向下查找紧邻的 AI 回复兄弟节点
        let next = pair.nextElementSibling;
        while (next && !isUserNode(next)) {
          if (isModelNode(next)) {
            const nextData = extractNodeData(next);
            modelMarkdown = nextData.md;
            modelHtml = nextData.html;
            break;
          }
          next = next.nextElementSibling;
        }
      } else {
        modelMarkdown = currentData.md;
        modelHtml = currentData.html;
        // 向上查找紧邻的用户提问兄弟节点
        let prev = pair.previousElementSibling;
        while (prev && !isModelNode(prev)) {
          if (isUserNode(prev)) {
            const prevData = extractNodeData(prev);
            userMarkdown = prevData.md;
            userHtml = prevData.html;
            break;
          }
          prev = prev.previousElementSibling;
        }
      }
    }

    // 合并生成摘要（优先用 model 回答的前60字）
    const primaryText = modelMarkdown || userMarkdown;
    let summary = primaryText.substring(0, 60).replace(/\n/g, ' ').trim();
    if (primaryText.length > 60) summary += '…';

    return { userMarkdown, modelMarkdown, userHtml, modelHtml, summary };
  }

  function isUserNode(el) {
    return el.classList.contains('from-user-message-card-content') ||
           el.querySelector('.from-user-message-card-content, .from-user-container') !== null;
  }

  function isModelNode(el) {
    return el.classList.contains('to-user-message-card-content') ||
           el.querySelector('.to-user-message-card-content') !== null ||
           (!isUserNode(el) && el.querySelector('.message-text-content, .message-content'));
  }

  function extractNodeData(node) {
    const contentEl = node.querySelector('.message-text-content, .message-content, .mat-mdc-card-content') || node;
    let cleanHtml = '';
    let markdown = '';
    
    if (NLM.Export && NLM.Export.extractCleanHtml && NLM.Export.htmlToMarkdown) {
      cleanHtml = NLM.Export.extractCleanHtml(contentEl);
      const tempDiv = document.createElement('div');
      tempDiv.innerHTML = cleanHtml;
      markdown = NLM.Export.htmlToMarkdown(tempDiv);
    } else {
      // 降级
      const clone = contentEl.cloneNode(true);
      clone.querySelectorAll('button, mat-icon, .mat-mdc-card-actions, .suggestions-container').forEach(el => el.remove());
      markdown = clone.innerText?.trim() || clone.textContent?.trim() || '';
      cleanHtml = clone.innerHTML;
    }
    return { html: cleanHtml, md: markdown };
  }

  // --- 暂存按钮注入（药丸状） ---

  // --- 有用回答按钮注入（右侧智能粘性浮动药丸） ---

  function injectStashButtons() {
    const pairs = document.querySelectorAll('.chat-message-pair, .individual-message');

    pairs.forEach(pair => {
      if (pair.dataset.hasNlmStash || pair.style.display === 'none' || pair.classList.contains('nlm-hidden-msg')) return;
      if (pair.classList.contains('individual-message') && pair.closest('.chat-message-pair')) return;

      pair.dataset.hasNlmStash = 'true';

      // 1. 优先定位回答节点 (AI 回答卡片)
      const modelCard = pair.querySelector('.to-user-message-card-content') || (isModelNode(pair) ? pair : pair);
      modelCard.style.position = 'relative';

      // 2. 创建或获取右侧智能粘性浮动包裹层
      let floatWrapper = modelCard.querySelector('.nlm-useful-float-wrapper');
      if (!floatWrapper) {
        floatWrapper = document.createElement('div');
        floatWrapper.className = 'nlm-useful-float-wrapper';
        modelCard.appendChild(floatWrapper);
      }

      // 3. 创建有用回答悬浮按钮
      const btn = document.createElement('button');
      btn.className = 'nlm-stash-btn';
      btn.title = NLM.i18n.get('stashTooltip') || '标记为有用回答，支持集中导出';
      // 图标 + 标记为有用
      btn.innerHTML = `${getSvgBookmarkAdd()}<span class="nlm-stash-label">${NLM.i18n.get('stashBtnLabel') || '标记为有用'}</span>`;

      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        e.preventDefault();
        if (btn.classList.contains('nlm-stashed')) {
          await unstashMessage(pair, btn);
        } else {
          await stashMessage(pair, btn);
        }
      });

      floatWrapper.appendChild(btn);

      // 4. 注入全量复制按钮（保留在底部操作栏）
      const copyBtn = document.createElement('button');
      copyBtn.className = 'nlm-copy-msg-btn';
      const copyTitle = NLM.i18n.get('copyMsgTooltip');
      copyBtn.title = (copyTitle && copyTitle !== 'copyMsgTooltip') ? copyTitle : '复制回答 (含公式适配)';
      const copyLabel = NLM.i18n.get('copyMsgLabel');
      const copyLabelText = (copyLabel && copyLabel !== 'copyMsgLabel') ? copyLabel : '复制';
      copyBtn.innerHTML = `${getSvgCopy()}<span class="nlm-stash-label">${copyLabelText}</span>`;
      copyBtn.addEventListener('click', (e) => copyFullMessage(pair, copyBtn, e));

      const actionBar = pair.querySelector('.mat-mdc-card-actions, .message-actions, [class*="actions"]');
      if (actionBar) {
        actionBar.insertBefore(copyBtn, actionBar.firstChild);
      }
    });
  }

  // --- 记录有用回答 / 取消记录 ---

  async function stashMessage(pair, btn) {
    try {
      const { userMarkdown, modelMarkdown, userHtml, modelHtml, summary } = extractFullBlock(pair);
      if (!userMarkdown && !modelMarkdown) {
        NLM.DOM.showToast(NLM.i18n.get('toastNoConversation'), window.innerWidth / 2, 100, false);
        return;
      }

      // 合并为完整 Markdown
      let fullMarkdown = '';
      if (userMarkdown) fullMarkdown += `## ${NLM.i18n.get('mdRoleUser')}\n\n${userMarkdown}\n\n`;
      if (modelMarkdown) fullMarkdown += `## ${NLM.i18n.get('mdRoleModel')}\n\n${modelMarkdown}`;
      fullMarkdown = fullMarkdown.trim();

      const stashItem = {
        id: `stash_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        type: 'block',
        summary,
        markdown: fullMarkdown,
        userMarkdown,
        modelMarkdown,
        userHtml,
        modelHtml,
        timestamp: Date.now()
      };

      const items = await loadStashData();
      items.push(stashItem);
      await saveStashData(items);

      btn.dataset.stashId = stashItem.id;
      btn.classList.add('nlm-stashed');
      btn.innerHTML = `${getSvgBookmarkCheck()}<span class="nlm-stash-label">${NLM.i18n.get('stashBtnStashed') || '已标记为有用'}</span>`;

      // 联动高亮整个回答卡片
      pair.classList.add('nlm-useful-recorded');
      const modelCard = pair.querySelector('.to-user-message-card-content');
      if (modelCard) modelCard.classList.add('nlm-useful-recorded');

      updateCartCount(items.length);
      
      // 触发酷炫且具指引性的飞入购物车抛物线动画
      playFlyToCartAnimation(btn);

      const rect = btn.getBoundingClientRect();
      NLM.DOM.showToast(NLM.i18n.get('toastStashed') || '✓ 已标记为有用', rect.left, rect.top);
    } catch (err) {
      console.error(LOG, '记录有用回答失败:', err);
    }
  }

  // --- 飞入购物车抛物线动画与受击吸收 ---

  function playFlyToCartAnimation(startElement) {
    if (!cartBadge || !startElement) return;

    const startRect = startElement.getBoundingClientRect();
    const endRect = cartBadge.getBoundingClientRect();

    if (cartBadge.style.display === 'none' || endRect.width === 0) return;

    const startX = startRect.left + startRect.width / 2 - 13;
    const startY = startRect.top + startRect.height / 2 - 13;
    const endX = endRect.left + endRect.width / 2 - 13;
    const endY = endRect.top + endRect.height / 2 - 13;

    const flyBall = document.createElement('div');
    flyBall.className = 'nlm-fly-ball';
    flyBall.innerHTML = `
      <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
        <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>
      </svg>
    `;
    flyBall.style.left = `${startX}px`;
    flyBall.style.top = `${startY}px`;
    flyBall.style.transform = 'scale(1)';
    flyBall.style.opacity = '1';
    document.body.appendChild(flyBall);

    // 触发重绘
    void flyBall.offsetWidth;

    // 飞向购物车
    const deltaX = endX - startX;
    const deltaY = endY - startY;

    flyBall.style.transform = `translate(${deltaX}px, ${deltaY}px) scale(0.35)`;
    flyBall.style.opacity = '0.35';

    setTimeout(() => {
      if (flyBall.parentNode) flyBall.remove();
      // 触发购物车徽标受击震颤吸收动效
      cartBadge.classList.remove('nlm-cart-impact');
      void cartBadge.offsetWidth;
      cartBadge.classList.add('nlm-cart-impact');
      setTimeout(() => cartBadge.classList.remove('nlm-cart-impact'), 500);
    }, 620);
  }

  async function unstashMessage(pair, btn) {
    try {
      const stashId = btn.dataset.stashId;
      if (!stashId) return;

      const items = await loadStashData();
      const filtered = items.filter(item => item.id !== stashId);
      await saveStashData(filtered);

      btn.classList.remove('nlm-stashed');
      btn.innerHTML = `${getSvgBookmarkAdd()}<span class="nlm-stash-label">${NLM.i18n.get('stashBtnLabel') || '标记为有用'}</span>`;
      btn.title = NLM.i18n.get('stashTooltip') || '标记为有用回答，支持集中导出';
      delete btn.dataset.stashId;

      // 取消高亮
      pair.classList.remove('nlm-useful-recorded');
      const modelCard = pair.querySelector('.to-user-message-card-content');
      if (modelCard) modelCard.classList.remove('nlm-useful-recorded');

      updateCartCount(filtered.length);
      const rect = btn.getBoundingClientRect();
      NLM.DOM.showToast(NLM.i18n.get('toastUnstashed') || '✓ 已取消记录', rect.left, rect.top);
    } catch (err) {
      console.error(LOG, '取消记录失败:', err);
    }
  }

  // --- 全量复制消息 ---
  async function copyFullMessage(pair, btn, event) {
    try {
      // 这里的逻辑复用了 formulaCopy.js 中的 Selection Copy 核心思路
      // 优先定位回答部分 (to-user-message-card-content)，如果没找到再定位通用内容
      const modelNode = pair.querySelector('.to-user-message-card-content');
      const contentEl = (modelNode ? modelNode.querySelector('.message-text-content, .message-content, .mat-mdc-card-content') : null) 
                       || pair.querySelector('.message-text-content, .message-content, .mat-mdc-card-content') 
                       || pair;
      
      if (!contentEl) return;

      // 借用全局提供的公式处理函数
      if (window.NLM && window.NLM.FormulaCopy && window.NLM.FormulaCopy.handleCopyFromElement) {
        const success = await window.NLM.FormulaCopy.handleCopyFromElement(contentEl);
        if (success) {
          btn.classList.add('nlm-copied');
          const oldHtml = btn.innerHTML;
          btn.innerHTML = `${getSvgCheck()}<span class="nlm-stash-label">${NLM.i18n.get('copiedLabel')}</span>`;
          setTimeout(() => {
            btn.classList.remove('nlm-copied');
            btn.innerHTML = oldHtml;
          }, 2000);
          
          const rect = btn.getBoundingClientRect();
          NLM.DOM.showToast(NLM.i18n.get('toastCopied'), rect.left, rect.top, true);
        }
      } else {
        // 退而求其次，普通复制
        const text = contentEl.innerText;
        await navigator.clipboard.writeText(text);
        NLM.DOM.showToast('普通复制成功', event.clientX, event.clientY, true);
      }
    } catch (err) {
      console.error(LOG, '复制消息失败:', err);
    }
  }

  // --- 全局购物车徽标（锚定主对话栏） ---

  function createCartBadge() {
    if (cartBadge) return;

    cartBadge = document.createElement('button');
    cartBadge.className = 'nlm-cart-badge';
    cartBadge.innerHTML = `
      ${getSvgCart()}
      <span class="nlm-cart-count" style="display:none;">0</span>
    `;
    cartBadge.title = NLM.i18n.get('cartPanelTitle');

    cartBadge.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleCartPanel();
    });

    // 挂载到 body，配合 fixed 定位
    document.body.appendChild(cartBadge);
    updatePosition();
  }

  let lastCartLeft = -1;
  let lastCartTop = -1;
  let lastCartDisplay = '';

  function updatePosition() {
    if (cartBadge) {
      const container = NLM.DOM.findChatInputContainer();
      if (container) {
        const rect = container.getBoundingClientRect();
        if (rect && rect.width > 0 && rect.top > 0) {
          const exportBtn = document.querySelector('.nlm-export-btn, .nlm-export-btn-group');
          const exportHeight = exportBtn ? exportBtn.offsetHeight : 0;
          const exportMargin = exportBtn ? 6 : 0;
          const left = Math.round(rect.right - 48 - 2);
          const top = Math.round(rect.top - exportHeight - exportMargin - 48 - 12);
          if (lastCartDisplay !== '') {
            cartBadge.style.display = '';
            lastCartDisplay = '';
          }
          if (lastCartLeft !== left) {
            cartBadge.style.left = `${left}px`;
            lastCartLeft = left;
          }
          if (lastCartTop !== top) {
            cartBadge.style.top = `${top}px`;
            lastCartTop = top;
          }
        } else if (lastCartDisplay !== 'none') {
          cartBadge.style.display = 'none';
          lastCartDisplay = 'none';
        }
      } else if (lastCartDisplay !== 'none') {
        cartBadge.style.display = 'none';
        lastCartDisplay = 'none';
      }
    }
    posTimer = setTimeout(updatePosition, 350);
  }

  function updateCartCount(count) {
    if (!cartBadge) return;
    const countEl = cartBadge.querySelector('.nlm-cart-count');
    if (countEl) {
      countEl.textContent = count;
      countEl.style.display = count > 0 ? 'flex' : 'none';
    }
    if (count > 0) {
      cartBadge.classList.add('nlm-cart-bounce');
      setTimeout(() => cartBadge.classList.remove('nlm-cart-bounce'), 400);
    }
  }

  // --- 购物车列表面板（含复选框 + 预览合并） ---

  let cartPanelSize = { width: 360, height: 520 };

  async function loadData() {
    const sizeData = await NLM.Storage.get('stashCartPanelSize');
    if (sizeData) cartPanelSize = sizeData;
  }

  async function saveData() {
    await NLM.Storage.set('stashCartPanelSize', cartPanelSize);
  }

  function toggleCartPanel() {
    if (cartPanel) { closeCartPanel(); return; }
    openCartPanel();
  }

  async function openCartPanel() {
    if (cartPanel) return;
    NLM.PanelManager?.activate('stashCart');

    const items = await loadStashData();
    await loadData();

    cartPanel = document.createElement('div');
    cartPanel.className = 'nlm-cart-panel';
    if (cartBadge) {
      const rect = cartBadge.getBoundingClientRect();
      const bottomOffset = window.innerHeight - rect.top;
      // 购物车徽标在右侧，面板向左展开，左下角对齐徽标左侧
      cartPanel.style.left = `${rect.left}px`;
      cartPanel.style.bottom = `${bottomOffset}px`;
      cartPanel.style.width = `${cartPanelSize.width}px`;
      cartPanel.style.height = `${cartPanelSize.height}px`;
    }

    renderCartContent(items);
    document.body.appendChild(cartPanel);
    setupResizeHandler();
    setTimeout(() => document.addEventListener('click', handleOutsideClick), 100);
  }

  function setupResizeHandler() {
    NLM.DOM.makeResizable(cartPanel, {
      handleSelector: '.nlm-resize-handle-tr',
      minWidth: 300,
      minHeight: 300,
      onResizeEnd: ({ width, height }) => {
        cartPanelSize = { width, height };
        saveData();
      }
    });
  }

  function renderCartContent(items) {
    if (!cartPanel) return;
    cartPanel.innerHTML = `
      <div class="nlm-resize-handle-tr">
        <svg width="12" height="12" viewBox="0 0 12 12">
          <line x1="2" y1="0" x2="12" y2="10" stroke="currentColor" stroke-width="1.5" stroke-opacity="0.3" />
          <line x1="6" y1="0" x2="12" y2="6" stroke="currentColor" stroke-width="1.5" stroke-opacity="0.3" />
          <line x1="10" y1="0" x2="12" y2="2" stroke="currentColor" stroke-width="1.5" stroke-opacity="0.3" />
        </svg>
      </div>
      <div class="nlm-cart-panel-header">
        <h3>${NLM.i18n.get('cartPanelTitle')}</h3>
        <div class="nlm-cart-header-actions">
          <button class="nlm-cart-action-btn nlm-cart-selectall-btn" title="${NLM.i18n.get('cartSelectAll')}">☑</button>
          <button class="nlm-cart-action-btn nlm-cart-clear-btn" title="${NLM.i18n.get('cartClearAll')}">${getSvgTrash()}</button>
        </div>
      </div>
      <div class="nlm-cart-list">
        ${items.length === 0 ? `<div class="nlm-cart-empty">${NLM.i18n.get('cartEmpty')}</div>` : ''}
      </div>
      <div class="nlm-cart-panel-footer">
        <span class="nlm-cart-selected-count"></span>
        <button class="nlm-cart-preview-btn">${NLM.i18n.get('cartPreviewMerged')}</button>
      </div>
    `;

    const listEl = cartPanel.querySelector('.nlm-cart-list');
    items.forEach(item => listEl.appendChild(createCartItemElement(item)));

    cartPanel.querySelector('.nlm-cart-selectall-btn').addEventListener('click', toggleSelectAll);
    cartPanel.querySelector('.nlm-cart-clear-btn').addEventListener('click', clearAllStashed);
    cartPanel.querySelector('.nlm-cart-preview-btn').addEventListener('click', previewMergedContent);
    updateSelectedCount();
  }

  function closeCartPanel() {
    if (cartPanel) {
      cartPanel.classList.add('nlm-cart-panel-closing');
      setTimeout(() => { if (cartPanel) cartPanel.remove(); cartPanel = null; }, 200);
    }
    document.removeEventListener('click', handleOutsideClick);
    NLM.PanelManager?.deactivate('stashCart');
  }

  function handleOutsideClick(e) {
    if (cartPanel && !cartPanel.contains(e.target) && !cartBadge.contains(e.target)) {
      closeCartPanel();
    }
  }

  function createCartItemElement(item) {
    const el = document.createElement('div');
    el.className = 'nlm-cart-item';
    el.dataset.stashId = item.id;

    const timeStr = new Date(item.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    el.innerHTML = `
      <label class="nlm-cart-item-check">
        <input type="checkbox" checked data-id="${item.id}">
        <span class="nlm-cart-checkmark"></span>
      </label>
      <div class="nlm-cart-item-body">
        <div class="nlm-cart-item-header">
          <span class="nlm-cart-item-role">💬</span>
          <span class="nlm-cart-item-time">${timeStr}</span>
          <button class="nlm-cart-item-delete" title="${NLM.i18n.get('btnDelete')}">×</button>
        </div>
        <div class="nlm-cart-item-summary">${escapeHtml(item.summary)}</div>
      </div>
    `;

    // Checkbox 变化时更新计数
    el.querySelector('input[type="checkbox"]').addEventListener('change', updateSelectedCount);

    // 删除单条
    el.querySelector('.nlm-cart-item-delete').addEventListener('click', async (e) => {
      e.stopPropagation();
      const items = await loadStashData();
      const filtered = items.filter(i => i.id !== item.id);
      await saveStashData(filtered);
      updateCartCount(filtered.length);

      // 恢复页面按钮
      const pageBtn = document.querySelector(`.nlm-stash-btn[data-stash-id="${item.id}"]`);
      if (pageBtn) {
        pageBtn.classList.remove('nlm-stashed');
        pageBtn.innerHTML = `${getSvgBookmarkAdd()}<span class="nlm-stash-label">${NLM.i18n.get('stashBtnLabel')}</span>`;
        delete pageBtn.dataset.stashId;
      }

      el.style.opacity = '0';
      el.style.transform = 'translateX(20px)';
      setTimeout(() => {
        el.remove();
        const listEl = cartPanel?.querySelector('.nlm-cart-list');
        if (listEl && listEl.querySelectorAll('.nlm-cart-item').length === 0) {
          listEl.innerHTML = `<div class="nlm-cart-empty">${NLM.i18n.get('cartEmpty')}</div>`;
        }
        updateSelectedCount();
      }, 200);
    });

    return el;
  }

  function toggleSelectAll() {
    if (!cartPanel) return;
    const checkboxes = cartPanel.querySelectorAll('.nlm-cart-item input[type="checkbox"]');
    const allChecked = Array.from(checkboxes).every(cb => cb.checked);
    checkboxes.forEach(cb => cb.checked = !allChecked);
    updateSelectedCount();
  }

  function updateSelectedCount() {
    if (!cartPanel) return;
    const checkboxes = cartPanel.querySelectorAll('.nlm-cart-item input[type="checkbox"]');
    const checked = Array.from(checkboxes).filter(cb => cb.checked).length;
    const total = checkboxes.length;
    const countEl = cartPanel.querySelector('.nlm-cart-selected-count');
    if (countEl) countEl.textContent = `${checked}/${total}`;
    const previewBtn = cartPanel.querySelector('.nlm-cart-preview-btn');
    if (previewBtn) previewBtn.disabled = checked === 0;
  }

  // --- 模块三核心：预览合并内容（复用 export.js 预览窗口） ---

  async function previewMergedContent() {
    if (!cartPanel) return;

    const checkedIds = new Set();
    cartPanel.querySelectorAll('.nlm-cart-item input[type="checkbox"]:checked').forEach(cb => {
      checkedIds.add(cb.dataset.id);
    });

    if (checkedIds.size === 0) return;

    const allItems = await loadStashData();
    const selectedItems = allItems.filter(item => checkedIds.has(item.id));

    // 关闭面板
    closeCartPanel();

    // 复用 export.js 的预览窗口
    if (NLM.Export && NLM.Export.openStashPreview) {
      NLM.Export.openStashPreview(selectedItems);
    } else {
      console.error(LOG, 'NLM.Export.openStashPreview 不可用');
    }
  }

  async function clearAllStashed() {
    const items = await loadStashData();
    if (items.length === 0) return;

    await saveStashData([]);
    updateCartCount(0);

    document.querySelectorAll('.nlm-stash-btn.nlm-stashed').forEach(btn => {
      btn.classList.remove('nlm-stashed');
      btn.innerHTML = `${getSvgBookmarkAdd()}<span class="nlm-stash-label">${NLM.i18n.get('stashBtnLabel') || '有用回答'}</span>`;
      delete btn.dataset.stashId;
    });

    document.querySelectorAll('.nlm-useful-recorded').forEach(el => {
      el.classList.remove('nlm-useful-recorded');
    });

    if (cartPanel) {
      const listEl = cartPanel.querySelector('.nlm-cart-list');
      if (listEl) listEl.innerHTML = `<div class="nlm-cart-empty">${NLM.i18n.get('cartEmpty')}</div>`;
      updateSelectedCount();
    }

    const rect = cartBadge.getBoundingClientRect();
    NLM.DOM.showToast(NLM.i18n.get('toastCartCleared'), rect.left, rect.top);
  }

  // --- 已暂存状态恢复 ---

  async function restoreStashedState() {
    const items = await loadStashData();
    if (items.length === 0) return;
    updateCartCount(items.length);

    const allBtns = document.querySelectorAll('.nlm-stash-btn');
    allBtns.forEach(btn => {
      const pair = btn.closest('.chat-message-pair, .individual-message');
      if (!pair) return;

      const contentEl = pair.querySelector('.message-text-content, .message-content, .mat-mdc-card-content') || pair;
      const clone = contentEl.cloneNode(true);
      clone.querySelectorAll('button, mat-icon, .mat-mdc-card-actions, .suggestions-container, .nlm-stash-btn, .nlm-useful-float-wrapper').forEach(el => el.remove());
      const text = (clone.innerText?.trim() || '').substring(0, 60).replace(/\n/g, ' ').trim();

      const matchedItem = items.find(item => {
        const storedSummary = item.summary.replace(/…$/, '');
        return text.startsWith(storedSummary) || storedSummary.startsWith(text.substring(0, 40));
      });

      if (matchedItem) {
        btn.classList.add('nlm-stashed');
        btn.innerHTML = `${getSvgBookmarkCheck()}<span class="nlm-stash-label">${NLM.i18n.get('stashBtnStashed') || '已记录'}</span>`;
        btn.dataset.stashId = matchedItem.id;
        pair.classList.add('nlm-useful-recorded');
        const modelCard = pair.querySelector('.to-user-message-card-content');
        if (modelCard) modelCard.classList.add('nlm-useful-recorded');
      }
    });
  }

  // --- SVG 图标 ---

  function getSvgBookmarkAdd() {
    return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>
      <line x1="12" y1="8" x2="12" y2="14"/><line x1="9" y1="11" x2="15" y2="11"/>
    </svg>`;
  }

  function getSvgBookmarkCheck() {
    return `<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>
      <polyline points="9 11 11 13 15 9" stroke="#fff" stroke-width="2" fill="none"/>
    </svg>`;
  }

  function getSvgCart() {
    return `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/>
      <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/>
    </svg>`;
  }

  function getSvgTrash() {
    return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <polyline points="3 6 5 6 21 6"/>
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
    </svg>`;
  }

  function getSvgCopy() {
    return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
    </svg>`;
  }

  function getSvgCheck() {
    return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <polyline points="20 6 9 17 4 12"/>
    </svg>`;
  }

  function escapeHtml(str) {
    return NLM.DOM.escapeHtml(str);
  }

  // --- 公共 API ---

  function init() {
    if (isInitialized) return;
    createCartBadge();
    injectStashButtons();
    window.addEventListener('resize', updatePosition);

    observer = new MutationObserver(() => {
      clearTimeout(observer._debounceTimer);
      observer._debounceTimer = setTimeout(injectStashButtons, 800);
    });
    const chatArea = document.querySelector('.chat-panel-content') || document.body;
    observer.observe(chatArea, { childList: true, subtree: true });

    setTimeout(restoreStashedState, 500);
    NLM.PanelManager?.register('stashCart', { close: closeCartPanel });
    isInitialized = true;
    console.log(LOG, '已启动 (v1.3.1.1)');
  }

  function destroy() {
    closeCartPanel();
    NLM.PanelManager?.unregister('stashCart');
    if (observer) { clearTimeout(observer._debounceTimer); observer.disconnect(); }
    if (posTimer) clearTimeout(posTimer);
    window.removeEventListener('resize', updatePosition);
    document.querySelectorAll('.nlm-stash-btn').forEach(btn => btn.remove());
    document.querySelectorAll('[data-has-nlm-stash]').forEach(el => delete el.dataset.hasNlmStash);
    if (cartBadge) { cartBadge.remove(); cartBadge = null; }
    if (cartPanel) { cartPanel.remove(); cartPanel = null; }
    document.removeEventListener('click', handleOutsideClick);
    observer = null;
    isInitialized = false;
  }

  async function stashText(text) {
    if (!text || !text.trim()) return false;
    try {
      const cleanText = text.trim();
      let summary = cleanText.split('\n')[0].substring(0, 40);
      if (cleanText.length > 40) summary += '...';
      
      const stashItem = {
        id: `stash_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        type: 'selection',
        summary: summary,
        markdown: cleanText,
        userMarkdown: '',
        modelMarkdown: cleanText,
        userHtml: '',
        modelHtml: '',
        timestamp: Date.now()
      };
      
      const items = await loadStashData();
      items.push(stashItem);
      await saveStashData(items);
      updateCartCount(items.length);
      return true;
    } catch (err) {
      console.error(LOG, 'Stash text error:', err);
      return false;
    }
  }

  return { init, destroy, closeCartPanel, stashText };
})();
