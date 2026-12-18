/**
 * NLM Enhancer 对话时间轴导航模块
 * 在页面右侧显示圆点时间轴，每个圆点对应一轮对话，点击可快速跳转
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.Timeline = (() => {
  const LOG = '[NLM Enhancer Timeline]';

  // Iframe 安全门
  if (window.self !== window.top) {
    return { init() {}, destroy() {} };
  }

  let timelineBar = null;
  let tooltip = null;
  let observer = null;
  let resizeObserver = null;
  let isInitialized = false;

  let cachedRpcTurns = null;
  let lastLoadedNotebookId = null;
  let isFetchingRpc = false;

  /**
   * 通过 RPC 异步预拉取全量会话的所有用户提问
   */
  async function fetchRpcTurns() {
    const match = window.location.pathname.match(/\/notebook\/([a-zA-Z0-9_-]+)/);
    const notebookId = match ? match[1] : null;
    if (!notebookId || !NLM.Rpc?.getChatHistory) return;
    if (lastLoadedNotebookId === notebookId && cachedRpcTurns) return;
    if (isFetchingRpc) return;

    isFetchingRpc = true;
    try {
      const history = await NLM.Rpc.getChatHistory(notebookId);
      if (Array.isArray(history) && history.length > 0) {
        const userTurns = [];
        let uIdx = 0;
        for (const item of history) {
          if (item.role === 'user' || item.type === 'user') {
            userTurns.push({
              index: uIdx++,
              text: (item.text || '').substring(0, 60).trim(),
              fullText: item.text || ''
            });
          }
        }
        cachedRpcTurns = userTurns;
        lastLoadedNotebookId = notebookId;
        renderDots();
      }
    } catch (e) {
      console.warn(LOG, 'RPC 预取全量对话轮次失败:', e);
    } finally {
      isFetchingRpc = false;
    }
  }

  /**
   * 聚合 RPC 全量轮次与当前 DOM 节点
   */
  function findConversationTurns() {
    const domMessages = (NLM.DOM.findAllMessages ? NLM.DOM.findAllMessages() : []).filter(m => m.type === 'user');

    if (cachedRpcTurns && cachedRpcTurns.length > 0) {
      return cachedRpcTurns.map((rpcTurn, rpcIdx) => {
        const matchedDom = domMessages.find(dm => {
          const dText = dm.text || '';
          return dText.includes(rpcTurn.text.slice(0, 20)) || rpcTurn.text.includes(dText.slice(0, 20));
        });

        return {
          index: rpcIdx,
          element: matchedDom ? matchedDom.element : null,
          text: rpcTurn.text || NLM.i18n.get('timelineQuestion', [String(rpcIdx + 1)]),
          fullText: rpcTurn.fullText,
          isVirtual: !matchedDom
        };
      });
    }

    return domMessages.map((msg, index) => ({
      index: index,
      element: msg.element,
      text: (msg.text || '').substring(0, 60).trim() || NLM.i18n.get('timelineQuestion', [String(index + 1)]),
      fullText: msg.text || '',
      isVirtual: false
    }));
  }

  /**
   * 创建时间轴 UI
   */
  function createTimeline() {
    // 清除旧的
    if (timelineBar) timelineBar.remove();
    if (tooltip) tooltip.remove();

    timelineBar = document.createElement('div');
    timelineBar.className = 'nlm-timeline-bar';

    tooltip = document.createElement('div');
    tooltip.className = 'nlm-timeline-tooltip nlm-hidden';
    document.body.appendChild(tooltip);

    document.body.appendChild(timelineBar);
  }

  let dragRafId = null;

  /**
   * 确保对面板进行尺寸监听
   */
  function ensureObserved() {
    if (!resizeObserver) return;
    const chatPanel = document.querySelector('section.chat-panel, .chat-panel, chat-panel');
    const studioPanel = document.querySelector('section.studio-panel, .studio-panel, studio-panel');
    if (chatPanel && !chatPanel.__nlm_observed) {
      chatPanel.__nlm_observed = true;
      resizeObserver.observe(chatPanel);
    }
    if (studioPanel && !studioPanel.__nlm_observed) {
      studioPanel.__nlm_observed = true;
      resizeObserver.observe(studioPanel);
    }
  }

  function isSupportedChatPage() {
    if (window.location.hostname.includes('gemini.google.com')) {
      return NLM.Adapters?.Gemini?.isChatPage ? NLM.Adapters.Gemini.isChatPage() : true;
    }
    return window.location.pathname.includes('/notebook/');
  }

  /**
   * 精确获取官方分界线 X 坐标与容器几何数据
   */
  function getDividerGeometry() {
    const isGemini = window.location.hostname.includes('gemini.google.com');
    const chatArea = isGemini
      ? (document.querySelector('chat-window') || document.body)
      : (document.querySelector('section.chat-panel, .chat-panel, chat-panel, .chat-panel-content') || document.body);
    const studio = isGemini
      ? null
      : document.querySelector('section.studio-panel, .studio-panel, studio-panel, .studio-panel-content');
    let splitX = isGemini ? window.innerWidth : 0;
    let top = 56;
    let height = window.innerHeight - 120;

    if (chatArea && typeof chatArea.getBoundingClientRect === 'function') {
      const cRect = chatArea.getBoundingClientRect();
      if (cRect.right > 100) splitX = Math.round(cRect.right);
      if (cRect.top > 0) top = Math.round(cRect.top);
      if (cRect.height > 100) height = Math.round(cRect.height);
    }

    if (studio && studio.offsetWidth > 0) {
      const sRect = studio.getBoundingClientRect();
      if (sRect.left > 100) {
        splitX = splitX > 0 ? Math.min(splitX, Math.round(sRect.left)) : Math.round(sRect.left);
      }
    }

    // 精确探测底部输入框位置：排除页面上方任何误匹配的输入框，仅在处于下半屏时作为底边界
    const chatInput = NLM.DOM && typeof NLM.DOM.findChatInput === 'function' ? NLM.DOM.findChatInput() : null;
    if (chatInput && typeof chatInput.getBoundingClientRect === 'function') {
      const inputRect = chatInput.getBoundingClientRect();
      if (inputRect.top > top + 250) {
        height = Math.max(160, Math.round(inputRect.top - top));
      }
    }

    return { splitX, top, height };
  }

  /**
   * 动态更新时间轴位置：
   * 向左微调避开分界线，悬浮在分界线与微型工具栏之间，并驱动导航条同步！
   */
  function updatePosition() {
    if (!timelineBar) return;

    const isChat = isSupportedChatPage();
    const hasDialog = NLM.DOM.isDialogOrModalVisible && NLM.DOM.isDialogOrModalVisible();

    if (!isChat || hasDialog) {
      timelineBar.style.display = 'none';
      if (NLM.TimelineSearch && typeof NLM.TimelineSearch.updatePosition === 'function') {
        NLM.TimelineSearch.updatePosition(-1);
      }
      return;
    }

    ensureObserved();

    const { splitX, top, height } = getDividerGeometry();
    if (splitX > 0 && height > 0) {
      const barWidth = 8;
      // 圆点向左微调，居于分界线与微型工具栏之间，留出 8px 安全缓冲至分界线
      const dotBarLeft = splitX - 16;
      const centerY = Math.round(top + height / 2);

      timelineBar.style.left = `${dotBarLeft}px`;
      timelineBar.style.top = `${centerY}px`;
      timelineBar.style.width = `${barWidth}px`;
      timelineBar.style.height = 'auto';
      timelineBar.style.maxHeight = `${Math.max(160, height - 30)}px`;
      timelineBar.style.transform = 'translateY(-50%)';
      timelineBar.style.display = timelineBar.children.length > 0 ? 'flex' : 'none';

      // 实时驱动微型导航工具栏同步更新（位于圆点左侧 6px 间隙处，共享相同 centerY）
      if (NLM.TimelineSearch && typeof NLM.TimelineSearch.updatePosition === 'function') {
        NLM.TimelineSearch.updatePosition(dotBarLeft, centerY);
      }
    } else {
      timelineBar.style.display = 'none';
      if (NLM.TimelineSearch && typeof NLM.TimelineSearch.updatePosition === 'function') {
        NLM.TimelineSearch.updatePosition(-1);
      }
    }
  }

  function handleDraggingMouseMove(e) {
    if ((e.buttons & 1) === 1) { // 鼠标左键按住拖拽中，RAF 节流确保 60fps 平滑跟踪
      if (!dragRafId) {
        dragRafId = requestAnimationFrame(() => {
          dragRafId = null;
          updatePosition();
        });
      }
    }
  }

  function handleMouseUp() {
    requestAnimationFrame(updatePosition);
  }

  /**
   * 点击尚未渲染至 DOM 的历史圆点时，自动唤醒回溯加载并定位
   */
  function jumpToVirtualTurn(turn) {
    const sc = NLM.DOM.findChatScrollContainer();
    if (!sc) return;

    if (NLM.DOM?.showToast) {
      NLM.DOM.showToast(NLM.i18n.get('exportPreloadTitle') || '正在为您回溯加载历史对话...', window.innerWidth / 2, 100, true);
    }

    sc.scrollTo({ top: 0, behavior: 'smooth' });
    sc.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true }));
    sc.dispatchEvent(new Event('scroll', { bubbles: true }));

    let attempts = 0;
    const checkTimer = setInterval(() => {
      attempts++;
      const currentDomMsgs = (NLM.DOM.findAllMessages ? NLM.DOM.findAllMessages() : []).filter(m => m.type === 'user');
      const matched = currentDomMsgs.find(dm => {
        const dText = dm.text || '';
        return dText.includes(turn.text.slice(0, 20)) || turn.text.includes(dText.slice(0, 20));
      });

      if (matched) {
        clearInterval(checkTimer);
        matched.element.scrollIntoView({ behavior: 'smooth', block: 'start' });
        matched.element.classList.add('nlm-highlight-flash');
        setTimeout(() => matched.element.classList.remove('nlm-highlight-flash'), 1500);
      } else if (attempts >= 10) {
        clearInterval(checkTimer);
      }
    }, 400);
  }

  /**
   * 渲染时间轴圆点
   */
  function renderDots() {
    if (!timelineBar) return;

    const match = window.location.pathname.match(/\/notebook\/([a-zA-Z0-9_-]+)/);
    const notebookId = match ? match[1] : null;
    if (notebookId && (!cachedRpcTurns || lastLoadedNotebookId !== notebookId)) {
      fetchRpcTurns();
    }

    const turns = findConversationTurns();
    timelineBar.innerHTML = '';

    const isChat = isSupportedChatPage();
    const hasDialog = NLM.DOM.isDialogOrModalVisible && NLM.DOM.isDialogOrModalVisible();

    if (turns.length === 0 || !isChat || hasDialog) {
      timelineBar.style.display = 'none';
      return;
    }
    timelineBar.style.display = '';

    // 根据轮次数动态计算自适应间距与圆点尺寸，确保长对话优雅居中不溢出
    let dotGap = 8;
    let dotSize = 6;
    if (turns.length > 70) {
      dotGap = 2;
      dotSize = 3;
    } else if (turns.length > 45) {
      dotGap = 4;
      dotSize = 4;
    } else if (turns.length > 25) {
      dotGap = 6;
      dotSize = 5;
    }
    timelineBar.style.gap = `${dotGap}px`;
    timelineBar.style.overflowY = turns.length > 70 ? 'auto' : 'visible';
    timelineBar.style.scrollbarWidth = 'none';

    turns.forEach((turn) => {
      const dot = document.createElement('div');
      dot.className = `nlm-timeline-dot nlm-dot-user`;
      dot.dataset.index = turn.index;
      if (dotSize !== 6) {
        dot.style.width = `${dotSize}px`;
        dot.style.height = `${dotSize}px`;
      }

      // 悬停显示预览（向左气泡，绝不遮挡时间轴及上下圆点）
      dot.addEventListener('mouseenter', (e) => {
        tooltip.textContent = turn.text;
        tooltip.classList.remove('nlm-hidden');
        const rect = dot.getBoundingClientRect();
        
        const rightOffset = window.innerWidth - rect.left + 12;
        tooltip.style.right = `${rightOffset}px`;
        tooltip.style.left = 'auto';
        tooltip.style.top = `${rect.top + rect.height / 2}px`;
        tooltip.style.transform = 'translateY(-50%)';
      });

      dot.addEventListener('mouseleave', () => {
        tooltip.classList.add('nlm-hidden');
      });

      // 点击跳转：已在 DOM 则秒级滚动，未在 DOM 则自动唤醒回溯加载
      dot.addEventListener('click', () => {
        if (turn.element) {
          turn.element.scrollIntoView({ behavior: 'smooth', block: 'start' });
          turn.element.classList.add('nlm-highlight-flash');
          setTimeout(() => turn.element.classList.remove('nlm-highlight-flash'), 1500);
        } else {
          jumpToVirtualTurn(turn);
        }
      });

      timelineBar.appendChild(dot);
    });

    updatePosition();
    updateActiveDot();
  }

  /**
   * 根据当前滚动位置更新活跃圆点
   */
  function updateActiveDot() {
    if (!timelineBar) return;

    const turns = findConversationTurns();
    const dots = timelineBar.querySelectorAll('.nlm-timeline-dot');
    if (dots.length === 0) return;

    const scrollTop = window.scrollY || document.documentElement.scrollTop;
    const viewportCenter = scrollTop + window.innerHeight / 3;

    let activeIndex = -1;
    turns.forEach((turn, i) => {
      if (turn.element) {
        const rect = turn.element.getBoundingClientRect();
        const elementTop = rect.top + scrollTop;
        if (elementTop <= viewportCenter) {
          activeIndex = i;
        }
      }
    });

    dots.forEach((dot, i) => {
      dot.classList.toggle('nlm-dot-active', i === activeIndex);
    });
  }

  // === 公开 API ===
  function init() {
    if (isInitialized) return;

    createTimeline();
    fetchRpcTurns();
    renderDots();

    // 监听 DOM 变化以捕获新消息
    observer = NLM.DOM.createDebouncedObserver(() => {
      renderDots();
    }, 1000);

    observer.observe(document.body, { childList: true, subtree: true });

    // 滚动时更新活跃圆点（capture: true 兼容嵌套滚动容器，如 Gemini Neon 聊天区）
    let scrollTimer = null;
    window.addEventListener('scroll', () => {
      if (scrollTimer) cancelAnimationFrame(scrollTimer);
      scrollTimer = requestAnimationFrame(updateActiveDot);
    }, { passive: true, capture: true });

    window.addEventListener('resize', () => {
      if (scrollTimer) cancelAnimationFrame(scrollTimer);
      scrollTimer = requestAnimationFrame(updatePosition);
    }, { passive: true });

    // 监听拖拽实时鼠标移动与释放联动
    window.addEventListener('mousemove', handleDraggingMouseMove, { passive: true });
    window.addEventListener('mouseup', handleMouseUp, { passive: true });

    // 监听主面板与 Studio 侧边栏的尺寸动态变动
    if (window.ResizeObserver) {
      resizeObserver = new ResizeObserver(() => {
        updatePosition();
      });
      ensureObserved();
    }

    isInitialized = true;
    console.log(LOG, '已启动');
  }

  function destroy() {
    if (observer) observer.disconnect();
    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    }
    if (dragRafId) {
      cancelAnimationFrame(dragRafId);
      dragRafId = null;
    }
    window.removeEventListener('mousemove', handleDraggingMouseMove);
    window.removeEventListener('mouseup', handleMouseUp);
    if (timelineBar) timelineBar.remove();
    if (tooltip) tooltip.remove();
    timelineBar = null;
    tooltip = null;
    observer = null;
    cachedRpcTurns = null;
    lastLoadedNotebookId = null;
    isInitialized = false;
  }

  return { init, destroy, refresh: renderDots, updatePosition };
})();
