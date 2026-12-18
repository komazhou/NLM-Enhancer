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

  // Iframe 安全门
  if (window.self !== window.top) {
    return { init() {}, destroy() {} };
  }

  let toolbar = null;
  let searchPanel = null;
  let posTimer = null;
  let isInitialized = false;
  let isLoadingAll = false;

  /**
   * 递归定位当前聊天对话的滚动容器（下沉复用 NLM.DOM）
   */
  function findChatScrollContainer() {
    return NLM.DOM.findChatScrollContainer();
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

  let cachedRpcMessages = null;
  let lastRpcNotebookId = null;

  /**
   * 获取所有对话记录（包含用户提问与模型回答，优先 RPC 全量缓存）
   */
  function getAllMessages() {
    const domMessages = NLM.DOM.findAllMessages ? NLM.DOM.findAllMessages() : [];
    if (cachedRpcMessages && cachedRpcMessages.length > 0) {
      // 通过文本特征动态对齐真实 DOM 节点，彻底杜绝虚拟列表下标倒错
      return cachedRpcMessages.map((m, idx) => {
        const mText = (m.text || '').trim();
        const domMatch = domMessages.find(dm => {
          const dText = (dm.text || '').trim();
          return dm.type === m.type && (dText.includes(mText.slice(0, 25)) || mText.includes(dText.slice(0, 25)));
        });

        return {
          ...m,
          index: idx + 1,
          element: domMatch ? domMatch.element : null
        };
      });
    }

    return domMessages.map((msg, index) => ({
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

    // 2. 搜索对话记录（支持秒开：优先利用全量会话快速建立索引，告别卡顿滚屏等待）
    btnSearch.addEventListener('click', (e) => {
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

      openPanel();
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

    // 预拉取全量 RPC 历史，确保搜索毫秒级穿透
    prefetchRpcMessages();

    // 点击外部关闭
    setTimeout(() => {
      document.addEventListener('click', handleOutsideClick);
    }, 100);
    
    updatePanelPosition();
  }

  /**
   * 静默预拉取全量会话供搜索面板即时检索
   */
  function prefetchRpcMessages() {
    const currentMatch = window.location.pathname.match(/\/notebook\/([a-zA-Z0-9_-]+)/);
    const notebookId = currentMatch ? currentMatch[1] : null;
    if (!notebookId || !NLM.Rpc?.getChatHistory) return;
    if (lastRpcNotebookId === notebookId && cachedRpcMessages) return;

    lastRpcNotebookId = notebookId;
    NLM.Rpc.getChatHistory(notebookId).then(history => {
      if (Array.isArray(history) && history.length > 0) {
        cachedRpcMessages = history.map((m, idx) => ({
          index: idx + 1,
          type: m.role === 'assistant' ? 'model' : 'user',
          text: m.text || '',
          element: null
        }));
        if (searchPanel) {
          const input = searchPanel.querySelector('.nlm-search-input');
          renderList(input ? input.value : '');
        }
      }
    }).catch(e => {
      console.warn(LOG, 'RPC 搜索数据拉取失败:', e);
    });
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
   * 点击尚未渲染至 DOM 的搜索结果时，自动唤醒回溯加载并居中高亮定位
   */
  function jumpToVirtualSearchResult(target) {
    const sc = findChatScrollContainer();
    if (!sc) return;

    if (NLM.DOM?.showToast) {
      NLM.DOM.showToast(NLM.i18n.get('exportPreloadTitle') || '正在为您回溯加载历史对话...', window.innerWidth / 2, 100, true);
    }

    sc.scrollTo({ top: 0, behavior: 'smooth' });
    sc.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true }));
    sc.dispatchEvent(new Event('scroll', { bubbles: true }));

    let attempts = 0;
    const targetSnippet = (target.text || '').trim().slice(0, 25);
    const checkTimer = setInterval(() => {
      attempts++;
      const currentDomMsgs = NLM.DOM.findAllMessages ? NLM.DOM.findAllMessages() : [];
      const matched = currentDomMsgs.find(dm => {
        const dText = (dm.text || '').trim();
        return dm.type === target.type && (dText.includes(targetSnippet) || targetSnippet.includes(dText.slice(0, 25)));
      });

      if (matched) {
        clearInterval(checkTimer);
        matched.element.scrollIntoView({ behavior: 'smooth', block: 'center' });
        matched.element.classList.add('nlm-highlight-flash');
        setTimeout(() => matched.element.classList.remove('nlm-highlight-flash'), 1500);
      } else if (attempts >= 12) {
        clearInterval(checkTimer);
      }
    }, 350);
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
        if (target) {
          if (target.element) {
            target.element.scrollIntoView({ behavior: 'smooth', block: 'center' });
            target.element.classList.add('nlm-highlight-flash');
            setTimeout(() => target.element.classList.remove('nlm-highlight-flash'), 1500);
            closePanel();
          } else {
            jumpToVirtualSearchResult(target);
            closePanel();
          }
        }
      });
    });
  }

  let lastTlLeft = -1;
  let lastTlTop = -1;
  let lastTlDisplay = '';

  /**
   * 定位逻辑：置于圆点时间轴左侧，保持实时联动与高可用兜底
   * @param {number} [dotBarLeft] - 时间轴圆点的 left 像素坐标
   */
  function updatePosition(dotBarLeft, syncCenterY) {
    if (!toolbar) return;

    // 如果未传坐标（例如 resize 触发或心跳检测），优先委托给 NLM.Timeline 计算
    if (typeof dotBarLeft === 'undefined') {
      if (NLM.Timeline && typeof NLM.Timeline.updatePosition === 'function') {
        NLM.Timeline.updatePosition();
        return;
      }
    }

    const isGemini = window.location.hostname.includes('gemini.google.com');
    const chatArea = isGemini
      ? (document.querySelector('chat-window, main') || document.body)
      : document.querySelector('.chat-panel-content, section.chat-panel, .chat-panel, chat-panel');
    const isChat = isGemini
      ? (NLM.Adapters?.Gemini?.isChatPage ? NLM.Adapters.Gemini.isChatPage() : true)
      : window.location.pathname.includes('/notebook/');
    const hasDialog = NLM.DOM.isDialogOrModalVisible && NLM.DOM.isDialogOrModalVisible();

    if (!chatArea || !isChat || hasDialog) {
      if (lastTlDisplay !== 'none') {
        toolbar.style.display = 'none';
        lastTlDisplay = 'none';
        closePanel();
      }
      return;
    }

    const rect = chatArea.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      if (lastTlDisplay !== 'none') {
        toolbar.style.display = 'none';
        lastTlDisplay = 'none';
        closePanel();
      }
      return;
    }

    // 优先依附圆点左侧 6px；若圆点坐标暂未就绪（-1 或 0），自主贴靠在对话面板右边缘内侧 14px
    const refLeft = (typeof dotBarLeft === 'number' && dotBarLeft > 100)
      ? dotBarLeft
      : Math.round(rect.right - 14);

    const barW = toolbar.offsetWidth > 0 ? toolbar.offsetWidth : 20;
    const left = Math.round(refLeft - barW - 6);
    const top = (typeof syncCenterY === 'number' && syncCenterY > 100)
      ? syncCenterY
      : Math.round(rect.top + rect.height / 2);

    if (lastTlDisplay !== 'flex') {
      toolbar.style.display = 'flex';
      lastTlDisplay = 'flex';
    }
    if (lastTlLeft !== left) {
      toolbar.style.left = `${left}px`;
      lastTlLeft = left;
    }
    if (lastTlTop !== top) {
      toolbar.style.top = `${top}px`;
      lastTlTop = top;
    }
    if (searchPanel) {
      updatePanelPosition();
    }
  }

  function schedulePeriodicCheck() {
    if (posTimer) clearTimeout(posTimer);
    posTimer = setTimeout(() => {
      updatePosition();
      schedulePeriodicCheck();
    }, 1000);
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
    prefetchRpcMessages();
    updatePosition();
    schedulePeriodicCheck();
    window.addEventListener('resize', updatePosition);
    isInitialized = true;
    console.log(LOG, '已启动 (全量对话记录搜索与右侧快捷导航工具栏)');
  }

  function destroy() {
    if (toolbar) toolbar.remove();
    if (searchPanel) searchPanel.remove();
    if (posTimer) clearTimeout(posTimer);
    window.removeEventListener('resize', updatePosition);
    toolbar = null;
    searchPanel = null;
    cachedRpcMessages = null;
    lastRpcNotebookId = null;
    isInitialized = false;
  }

  return { init, destroy, updatePosition };
})();
