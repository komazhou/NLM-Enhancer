/**
 * NLM Enhancer 对话导航与提问搜索模块
 * 在对话区域右侧提供导航工具栏：到顶加载、搜索定位、到底
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.TimelineSearch = (() => {
  const LOG = '[NLM Enhancer TimelineSearch]';

  let toolbar = null;
  let searchPanel = null;
  let posTimer = null;
  let isInitialized = false;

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
   * 获取所有用户提问
   */
  function getUserQuestions() {
    return NLM.DOM.findAllMessages()
      .filter(msg => msg.type === 'user')
      .map((msg, index) => ({
        index: index + 1,
        text: msg.text,
        element: msg.element
      }));
  }

  /**
   * 创建 UI 元素
   */
  function createUI() {
    if (toolbar) return;

    // 创建右侧垂直导航栏
    toolbar = document.createElement('div');
    toolbar.className = 'nlm-chat-nav-toolbar';
    toolbar.innerHTML = `
      <button class="nlm-chat-nav-btn nlm-nav-btn-top" type="button" title="${NLM.i18n.get('navScrollToTop') || '滚动到顶部（加载前序历史）'}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="18 15 12 9 6 15"></polyline>
          <polyline points="18 9 12 3 6 9"></polyline>
        </svg>
      </button>
      <button class="nlm-chat-nav-btn nlm-nav-btn-search" type="button" title="${NLM.i18n.get('navSearchQuestions') || '搜索定位历史提问'}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <line x1="8" y1="6" x2="21" y2="6"></line>
          <line x1="8" y1="12" x2="21" y2="12"></line>
          <line x1="8" y1="18" x2="21" y2="18"></line>
          <line x1="3" y1="6" x2="3.01" y2="6"></line>
          <line x1="3" y1="12" x2="3.01" y2="12"></line>
          <line x1="3" y1="18" x2="3.01" y2="18"></line>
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

    // 1. 顶部加载与滚动
    btnTop.addEventListener('click', (e) => {
      e.stopPropagation();
      const sc = findChatScrollContainer();
      if (sc) {
        sc.scrollTo({ top: 0, behavior: 'smooth' });
        // 触发触顶加载事件
        setTimeout(() => {
          sc.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true }));
          sc.dispatchEvent(new Event('scroll', { bubbles: true }));
        }, 150);
      }
    });

    // 2. 搜索定位展开
    btnSearch.addEventListener('click', (e) => {
      e.stopPropagation();
      togglePanel();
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
   * 切换面板显示状态
   */
  function togglePanel() {
    if (searchPanel) {
      closePanel();
    } else {
      openPanel();
    }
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
        <input type="text" placeholder="${NLM.i18n.get('searchPlaceholder') || '搜索历史提问...'}" class="nlm-search-input" />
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
   * 渲染提问列表
   */
  function renderList(query = '') {
    if (!searchPanel) return;
    const listContainer = searchPanel.querySelector('.nlm-search-list');
    const questions = getUserQuestions();
    
    const filtered = questions.filter(q => 
      q.text.toLowerCase().includes(query.toLowerCase())
    );

    if (filtered.length === 0) {
      listContainer.innerHTML = `<div class="nlm-search-empty">${NLM.i18n.get('searchNoResults') || '未找到匹配的提问'}</div>`;
      return;
    }

    listContainer.innerHTML = filtered.map(q => `
      <div class="nlm-search-item" data-idx="${q.index}">
        <span class="nlm-search-item-num">${q.index}</span>
        <span class="nlm-search-item-text">${NLM.DOM.getInputText({innerText: q.text}).substring(0, 100)}</span>
      </div>
    `).join('');

    // 绑定点击跳转
    listContainer.querySelectorAll('.nlm-search-item').forEach(item => {
      item.addEventListener('click', () => {
        const idx = parseInt(item.dataset.idx) - 1;
        const questions = getUserQuestions();
        const target = questions[idx];
        if (target) {
          target.element.scrollIntoView({ behavior: 'smooth', block: 'center' });
          target.element.classList.add('nlm-highlight-flash');
          setTimeout(() => target.element.classList.remove('nlm-highlight-flash'), 1500);
          closePanel();
        }
      });
    });
  }

  /**
   * 定位逻辑：置于对话区域的右侧，从右向内放置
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
          // 放置于对话区域右边缘内侧 (从右向内放置，保留 10px 边距)
          toolbar.style.left = `${rect.right - toolbar.offsetWidth - 10}px`;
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
    console.log(LOG, '已启动 (右侧快捷导航工具栏)');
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
