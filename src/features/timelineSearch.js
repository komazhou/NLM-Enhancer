/**
 * NLM Enhancer 对话导航与全量对话记录搜索模块
 * 在对话区域右侧提供导航工具栏：到顶加载、搜索对话记录、到底
 * 维护 window.__NLM_IS_FULLY_LOADED 会话级状态机，实现智能前置全量加载与秒开
 */

var NLM = window.NLM || {};
window.NLM = NLM;

// 会话级全量加载状态（0/false 为未全量加载，1/true 为已全量加载，页面刷新自动重置为 false）
window.__NLM_IS_FULLY_LOADED = window.__NLM_IS_FULLY_LOADED || false;

NLM.TimelineSearch = (() => {
  const LOG = '[NLM Enhancer TimelineSearch]';

  let toolbar = null;
  let searchPanel = null;
  let posTimer = null;
  let isInitialized = false;
  let isLoadingAll = false;

  /**
   * 递归定位当前聊天对话的滚动容器
   */
  function findChatScrollContainer() {
    const msg = document.querySelector('.individual-message, .chat-message-pair, mat-mdc-card.from-user-message-card-content, mat-mdc-card.to-user-message-card-content');
    if (msg) {
      let parent = msg.parentElement;
      while (parent && parent !== document.body) {
        const style = window.getComputedStyle(parent);
        const overflowY = style.overflowY;
        if ((overflowY === 'auto' || overflowY === 'scroll') && parent.scrollHeight > parent.clientHeight) {
          return parent;
        }
        parent = parent.parentElement;
      }
    }
    return document.querySelector('.chat-panel-content, .scroll-area-desktop, .scroll-container, cdk-virtual-scroll-viewport, .chat-viewport, .chat-panel') || document.documentElement;
  }

  /**
   * 连续自动向上触顶回溯加载全部历史记录直至最顶端
   */
  async function loadAllHistoryToTop(sc) {
    let prevCount = NLM.DOM.findAllMessages().length;
    let stagnantRounds = 0;
    const MAX_STAGNANT = 3;

    while (isLoadingAll && stagnantRounds < MAX_STAGNANT) {
      // 1. 触顶滚动
      sc.scrollTop = 0;
      
      // 2. 触发懒加载事件
      sc.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true }));
      sc.dispatchEvent(new Event('scroll', { bubbles: true }));

      // 3. 等待渲染与网络拉取
      await new Promise(r => setTimeout(r, 550));

      if (!isLoadingAll) break;

      const currentCount = NLM.DOM.findAllMessages().length;
      if (currentCount > prevCount) {
        prevCount = currentCount;
        stagnantRounds = 0;
      } else {
        stagnantRounds++;
      }

      // 检查是否有明显的顶部欢迎卡片或顶部标识
      const topWelcome = document.querySelector('.notebook-empty-header, .welcome-message, .notebook-title-header');
      if (topWelcome && stagnantRounds >= 1) {
        break;
      }
    }

    if (isLoadingAll) {
      sc.scrollTop = 0;
      window.__NLM_IS_FULLY_LOADED = true;
    }
  }

  /**
   * 获取所有对话记录（包含用户提问与模型回答）
   */
  function getAllMessages() {
    return NLM.DOM.findAllMessages()
      .map((msg, index) => ({
        index: index + 1,
        type: msg.type, // 'user' | 'model'
        text: msg.text || '',
        element: msg.element
      }));
  }

  /**
   * 创建 UI 元素
   */
  function createUI() {
    if (toolbar) return;

    // 创建右侧垂直超紧凑导航栏
    toolbar = document.createElement('div');
    toolbar.className = 'nlm-chat-nav-toolbar';
    toolbar.innerHTML = `
      <button class="nlm-chat-nav-btn nlm-nav-btn-top" type="button" title="${NLM.i18n.get('navScrollToTop') || '滚动到顶部（加载前序历史）'}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="18 15 12 9 6 15"></polyline>
          <polyline points="18 9 12 3 6 9"></polyline>
        </svg>
      </button>
      <button class="nlm-chat-nav-btn nlm-nav-btn-search" type="button" title="${NLM.i18n.get('navSearchQuestions') || '搜索对话记录'}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="11" cy="11" r="8"></circle>
          <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
        </svg>
      </button>
      <button class="nlm-chat-nav-btn nlm-nav-btn-bottom" type="button" title="${NLM.i18n.get('navScrollToBottom') || '滚动到底部（最新消息）'}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="6 9 12 15 18 9"></polyline>
          <polyline points="6 15 12 21 18 15"></polyline>
        </svg>
      </button>
    `;

    const btnTop = toolbar.querySelector('.nlm-nav-btn-top');
    const btnSearch = toolbar.querySelector('.nlm-nav-btn-search');
    const btnBottom = toolbar.querySelector('.nlm-nav-btn-bottom');

    const topIconSvg = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        <polyline points="18 15 12 9 6 15"></polyline>
        <polyline points="18 9 12 3 6 9"></polyline>
      </svg>
    `;

    const searchIconSvg = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="11" cy="11" r="8"></circle>
        <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
      </svg>
    `;

    const spinIconSvg = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="animation: nlm-merge-spin 0.8s linear infinite;">
        <line x1="12" y1="2" x2="12" y2="6"></line>
        <line x1="12" y1="18" x2="12" y2="22"></line>
        <line x1="4.93" y1="4.93" x2="7.76" y2="7.76"></line>
        <line x1="16.24" y1="16.24" x2="19.07" y2="19.07"></line>
        <line x1="2" y1="12" x2="6" y2="12"></line>
        <line x1="18" y1="12" x2="22" y2="12"></line>
        <line x1="4.93" y1="19.07" x2="7.76" y2="16.24"></line>
        <line x1="16.24" y1="7.76" x2="19.07" y2="4.93"></line>
      </svg>
    `;

    // 1. 到顶加载（如果未全量加载则自动全量回溯加载至顶端）
    btnTop.addEventListener('click', async (e) => {
      e.stopPropagation();

      if (isLoadingAll) {
        isLoadingAll = false;
        btnTop.innerHTML = topIconSvg;
        btnSearch.innerHTML = searchIconSvg;
        return;
      }

      const sc = findChatScrollContainer();
      if (!sc) return;

      // 如果已经全量加载过，直接秒滑到最顶部
      if (window.__NLM_IS_FULLY_LOADED) {
        sc.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }

      // 未全量加载：执行回溯加载
      isLoadingAll = true;
      btnTop.innerHTML = spinIconSvg;

      try {
        await loadAllHistoryToTop(sc);
      } catch (err) {
        console.error(LOG, '到顶加载出错:', err);
      } finally {
        isLoadingAll = false;
        btnTop.innerHTML = topIconSvg;
      }
    });

    // 2. 搜索对话记录（状态机检查：如果状态为 1 直接秒开，如果为 0 先全量加载再弹出搜索）
    btnSearch.addEventListener('click', async (e) => {
      e.stopPropagation();

      if (isLoadingAll) {
        isLoadingAll = false;
        btnTop.innerHTML = topIconSvg;
        btnSearch.innerHTML = searchIconSvg;
        return;
      }

      if (searchPanel) {
        closePanel();
        return;
      }

      const sc = findChatScrollContainer();

      // 检查是否已经全量加载 (状态为 1)
      if (window.__NLM_IS_FULLY_LOADED || !sc) {
        openPanel();
        return;
      }

      // 状态为 0：先执行全量回溯加载，再弹出搜索界面
      isLoadingAll = true;
      btnSearch.innerHTML = spinIconSvg;

      try {
        await loadAllHistoryToTop(sc);
      } catch (err) {
        console.error(LOG, '搜索前置全量加载出错:', err);
      } finally {
        isLoadingAll = false;
        btnSearch.innerHTML = searchIconSvg;
        openPanel();
      }
    });

    // 3. 底部滚动
    btnBottom.addEventListener('click', (e) => {
      e.stopPropagation();
      const sc = findChatScrollContainer();
      if (sc) {
        sc.scrollTo({ top: sc.scrollHeight, behavior: 'smooth' });
      }
    });

    document.body.appendChild(toolbar);
  }

  /**
   * 打开搜索面板
   */
  function openPanel() {
    if (searchPanel) return;

    searchPanel = document.createElement('div');
    searchPanel.className = 'nlm-timeline-search-panel';
    
    searchPanel.innerHTML = `
      <div class="nlm-search-header">
        <input type="text" placeholder="${NLM.i18n.get('searchHistoryPlaceholder') || '搜索全部对话内容(提问与回答)...'}" class="nlm-search-input" />
      </div>
      <div class="nlm-search-list"></div>
    `;

    document.body.appendChild(searchPanel);

    const input = searchPanel.querySelector('.nlm-search-input');
    input.focus();

    // 搜索事件
    input.addEventListener('input', (e) => {
      renderList(e.target.value);
    });

    // 初始化渲染列表
    renderList();

    // 点击外部关闭
    setTimeout(() => {
      document.addEventListener('click', handleOutsideClick);
    }, 100);
    
    updatePanelPosition();
  }

  function closePanel() {
    if (searchPanel) searchPanel.remove();
    searchPanel = null;
    document.removeEventListener('click', handleOutsideClick);
  }

  function handleOutsideClick(e) {
    if (searchPanel && !searchPanel.contains(e.target) && (!toolbar || !toolbar.contains(e.target))) {
      closePanel();
    }
  }

  /**
   * 渲染对话记录列表（支持用户提问与模型回答全文检索）
   */
  function renderList(query = '') {
    if (!searchPanel) return;
    const listContainer = searchPanel.querySelector('.nlm-search-list');
    const allMsgs = getAllMessages();
    
    const filtered = allMsgs.filter(m => 
      m.text.toLowerCase().includes(query.toLowerCase())
    );

    if (filtered.length === 0) {
      listContainer.innerHTML = `<div class="nlm-search-empty">${NLM.i18n.get('searchNoResults') || '未找到匹配的对话记录'}</div>`;
      return;
    }

    listContainer.innerHTML = filtered.map(m => {
      const isUser = m.type === 'user';
      const roleIcon = isUser ? '👤' : '🤖';
      const roleClass = isUser ? 'nlm-search-user' : 'nlm-search-model';
      const cleanText = NLM.DOM.getInputText({ innerText: m.text }).substring(0, 120);

      return `
        <div class="nlm-search-item ${roleClass}" data-idx="${m.index}">
          <span class="nlm-search-item-num">${roleIcon} ${m.index}</span>
          <span class="nlm-search-item-text">${cleanText}</span>
        </div>
      `;
    }).join('');

    // 绑定点击跳转
    listContainer.querySelectorAll('.nlm-search-item').forEach(item => {
      item.addEventListener('click', () => {
        const idx = parseInt(item.dataset.idx) - 1;
        const allMsgs = getAllMessages();
        const target = allMsgs[idx];
        if (target && target.element) {
          target.element.scrollIntoView({ behavior: 'smooth', block: 'center' });
          target.element.classList.add('nlm-highlight-flash');
          setTimeout(() => target.element.classList.remove('nlm-highlight-flash'), 1500);
          closePanel();
        }
      });
    });
  }

  /**
   * 定位逻辑：置于对话区域的右侧，紧贴右边缘
   */
  function updatePosition() {
    if (toolbar) {
      const chatArea = document.querySelector('.chat-panel-content') || document.querySelector('.chat-panel') || document.querySelector('chat-panel');
      const isInNotebook = window.location.pathname.includes('/notebook/');
      const hasDialog = NLM.DOM.isDialogOrModalVisible && NLM.DOM.isDialogOrModalVisible();

      if (chatArea && isInNotebook && !hasDialog) {
        const rect = chatArea.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          toolbar.style.display = 'flex';
          toolbar.style.left = `${rect.right - toolbar.offsetWidth}px`;
          toolbar.style.top = `${rect.top + rect.height / 2}px`;
          if (searchPanel) {
            updatePanelPosition();
          }
        } else {
          toolbar.style.display = 'none';
          closePanel();
        }
      } else {
        toolbar.style.display = 'none';
        closePanel();
      }
    }
    posTimer = requestAnimationFrame(updatePosition);
  }

  /**
   * 面板位置计算：向左展开
   */
  function updatePanelPosition() {
    if (!searchPanel || !toolbar) return;
    const tbRect = toolbar.getBoundingClientRect();
    const panelWidth = 340;
    // 面板在导航条左侧展开，留出 10px 间距
    searchPanel.style.left = `${tbRect.left - panelWidth - 10}px`;
    searchPanel.style.top = `${Math.max(20, Math.min(window.innerHeight - 520, tbRect.top - 150))}px`;
  }

  function init() {
    if (isInitialized) return;
    createUI();
    updatePosition();
    isInitialized = true;
    console.log(LOG, '已启动 (全量对话记录搜索与右侧快捷导航工具栏)');
  }

  function destroy() {
    if (toolbar) toolbar.remove();
    if (searchPanel) searchPanel.remove();
    if (posTimer) cancelAnimationFrame(posTimer);
    toolbar = null;
    searchPanel = null;
    isInitialized = false;
  }

  return { init, destroy };
})();
