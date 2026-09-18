/**
 * NLM Enhancer 提问吸顶预览条模块 (Pinned Question Preview)
 * 当长回答向下滚动导致原提问滚出视窗上方时，在对话区正顶部保留吸附预览卡片（2~3行），
 * 始终仅显示滚出视窗且距顶部最近的提问，点击可平滑滚回回答顶部。
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.PinnedQuestion = (() => {
  const LOG = '[NLM Enhancer PinnedQuestion]';

  // Iframe 安全门
  if (window.self !== window.top) {
    return { init() {}, destroy() {} };
  }

  let barEl = null;
  let currentPinnedTurn = null;
  let scrollContainer = null;
  let posTimer = null;
  let isInitialized = false;

  let lastBarDisplay = 'none';
  let lastBarTop = -1;
  let lastBarLeft = -1;
  let lastBarWidth = -1;

  /**
   * 递归定位聊天对话的滚动容器（下沉复用 NLM.DOM）
   */
  function findChatScrollContainer() {
    return NLM.DOM.findChatScrollContainer();
  }

  /**
   * 获取所有问答轮次列表
   */
  function getTurns() {
    const turns = [];
    const pairs = Array.from(document.querySelectorAll('.chat-message-pair'));

    if (pairs.length > 0) {
      pairs.forEach((pair, index) => {
        const qEl = pair.querySelector('.from-user-container, mat-mdc-card.from-user-message-card-content, .from-user-message-inner-content');
        const aEl = pair.querySelector('.to-user-container, mat-mdc-card.to-user-message-card-content, .to-user-message-inner-content');
        if (qEl) {
          const qText = extractCleanText(qEl);
          if (qText) {
            turns.push({
              index,
              element: pair,
              questionEl: qEl,
              answerEl: aEl || pair,
              text: qText
            });
          }
        }
      });
      return turns;
    }

    // 兜底：独立消息结构
    const userCards = Array.from(document.querySelectorAll('mat-mdc-card.from-user-message-card-content, .from-user-container'));
    userCards.forEach((qEl, index) => {
      const qText = extractCleanText(qEl);
      if (qText) {
        let aEl = qEl.nextElementSibling;
        turns.push({
          index,
          element: qEl.parentElement || qEl,
          questionEl: qEl,
          answerEl: aEl || qEl,
          text: qText
        });
      }
    });

    return turns;
  }

  /**
   * 提取纯净的问题文本，剔除操作按钮与角标
   */
  function extractCleanText(el) {
    if (!el) return '';
    const contentEl = el.querySelector('.message-text-content, .message-content, .mat-mdc-card-content') || el;
    const clone = contentEl.cloneNode(true);
    clone.querySelectorAll('button, mat-icon, .mat-mdc-card-actions, .suggestions-container, svg, .citation, .citation-marker').forEach(n => n.remove());
    return (clone.innerText || clone.textContent || '').trim();
  }

  /**
   * 创建吸顶预览条 DOM
   */
  function createBar() {
    if (barEl) return;

    barEl = document.createElement('div');
    barEl.className = 'nlm-pinned-question-bar';
    barEl.setAttribute('role', 'button');
    barEl.setAttribute('tabindex', '0');
    barEl.setAttribute('title', '点击回到此回答顶部');

    barEl.innerHTML = `
      <div class="nlm-pinned-question-badge">
        <span class="nlm-pinned-icon">💬</span>
        <span class="nlm-pinned-badge-text">提问</span>
      </div>
      <div class="nlm-pinned-question-body">
        <div class="nlm-pinned-question-text"></div>
      </div>
      <div class="nlm-pinned-question-action">
        <span class="nlm-pinned-action-text">回到顶部</span>
        <svg class="nlm-pinned-arrow-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="18 15 12 9 6 15"></polyline>
        </svg>
      </div>
    `;

    barEl.addEventListener('click', (e) => {
      e.stopPropagation();
      jumpToCurrentTurn();
    });

    document.body.appendChild(barEl);
  }

  /**
   * 点击平滑跳回该轮提问及回答顶部
   */
  function jumpToCurrentTurn() {
    if (!currentPinnedTurn) return;

    const targetEl = currentPinnedTurn.questionEl || currentPinnedTurn.element;
    if (targetEl) {
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });

      targetEl.classList.add('nlm-highlight-flash');
      if (currentPinnedTurn.answerEl && currentPinnedTurn.answerEl !== targetEl) {
        currentPinnedTurn.answerEl.classList.add('nlm-highlight-flash');
      }

      setTimeout(() => {
        targetEl.classList.remove('nlm-highlight-flash');
        currentPinnedTurn?.answerEl?.classList.remove('nlm-highlight-flash');
      }, 1500);
    }
  }

  /**
   * 核心检测：根据当前滚动位置计算应吸顶的问题
   */
  function checkPinnedQuestion() {
    if (!barEl) return;

    const sc = findChatScrollContainer();
    if (!sc) {
      hideBar();
      return;
    }

    const scRect = sc.getBoundingClientRect();
    if (scRect.width === 0 || scRect.height === 0) {
      hideBar();
      return;
    }

    const containerTop = scRect.top;
    const turns = getTurns();
    if (turns.length === 0) {
      hideBar();
      return;
    }

    let activeTurn = null;

    // 从后往前遍历，寻找提问已完全滚出视窗上方、且该轮次尚未完全离屏的最近提问
    for (let i = turns.length - 1; i >= 0; i--) {
      const t = turns[i];
      const qRect = t.questionEl.getBoundingClientRect();
      const turnRect = t.element.getBoundingClientRect();

      // 提问底沿已滚出滚动容器顶边
      if (qRect.bottom < containerTop) {
        // 且该轮次对应的回答区域仍在当前视窗可见范围内（用户正在读该回答）
        if (turnRect.bottom > containerTop + 35) {
          activeTurn = t;
          break;
        }
      }
    }

    if (!activeTurn) {
      hideBar();
      return;
    }

    // 更新内容与显示
    currentPinnedTurn = activeTurn;
    const textEl = barEl.querySelector('.nlm-pinned-question-text');
    if (textEl && textEl.textContent !== activeTurn.text) {
      textEl.textContent = activeTurn.text;
    }

    // 动态吸附定位在滚动容器顶沿正中间
    const barWidth = Math.round(Math.min(scRect.width - 32, 700));
    const leftPos = Math.round(scRect.left + (scRect.width - barWidth) / 2);
    const topPos = Math.round(containerTop);

    if (lastBarDisplay !== 'flex') {
      barEl.style.display = 'flex';
      // 触发进入微动效
      requestAnimationFrame(() => {
        barEl?.classList.add('nlm-pinned-visible');
      });
      lastBarDisplay = 'flex';
    }

    if (lastBarTop !== topPos) {
      barEl.style.top = `${topPos}px`;
      lastBarTop = topPos;
    }
    if (lastBarLeft !== leftPos) {
      barEl.style.left = `${leftPos}px`;
      lastBarLeft = leftPos;
    }
    if (lastBarWidth !== barWidth) {
      barEl.style.width = `${barWidth}px`;
      lastBarWidth = barWidth;
    }
  }

  function hideBar() {
    if (lastBarDisplay !== 'none' && barEl) {
      barEl.classList.remove('nlm-pinned-visible');
      currentPinnedTurn = null;
      // 待过渡动效完成后隐藏
      setTimeout(() => {
        if (!currentPinnedTurn && barEl) {
          barEl.style.display = 'none';
          lastBarDisplay = 'none';
        }
      }, 200);
    }
  }

  /**
   * 按需调度检测（使用 requestAnimationFrame 进行微任务级节流，避免高频滚动卡顿）
   */
  function scheduleCheck() {
    if (posTimer) return;
    posTimer = requestAnimationFrame(() => {
      posTimer = null;
      checkPinnedQuestion();
    });
  }

  let domObserver = null;

  function init() {
    if (isInitialized) return;
    isInitialized = true;

    createBar();

    // 绑定滚动容器监听
    scrollContainer = findChatScrollContainer();
    if (scrollContainer) {
      scrollContainer.addEventListener('scroll', scheduleCheck, { passive: true });
    }

    window.addEventListener('scroll', scheduleCheck, { passive: true });
    window.addEventListener('resize', scheduleCheck, { passive: true });

    // 监听 DOM 树变化（例如新消息插入或流式渲染），按需更新吸顶
    if (NLM.DOM && NLM.DOM.createDebouncedObserver) {
      domObserver = NLM.DOM.createDebouncedObserver(() => {
        // 如果当前没有找到滚动容器或容器发生替换，重新绑定
        if (!scrollContainer || !scrollContainer.isConnected) {
          if (scrollContainer) {
            scrollContainer.removeEventListener('scroll', scheduleCheck);
          }
          scrollContainer = findChatScrollContainer();
          if (scrollContainer) {
            scrollContainer.addEventListener('scroll', scheduleCheck, { passive: true });
          }
        }
        scheduleCheck();
      }, 300);
      domObserver.observe(document.body, { childList: true, subtree: true });
    }

    // 初始触发一次检测
    scheduleCheck();
    console.log(LOG, '已启动 (长回答提问吸顶预览条 - 事件驱动节能模式)');
  }

  function destroy() {
    if (posTimer) {
      cancelAnimationFrame(posTimer);
      posTimer = null;
    }
    if (domObserver) {
      domObserver.disconnect();
      domObserver = null;
    }
    if (scrollContainer) {
      scrollContainer.removeEventListener('scroll', scheduleCheck);
      scrollContainer = null;
    }
    window.removeEventListener('scroll', scheduleCheck);
    window.removeEventListener('resize', scheduleCheck);
    if (barEl) {
      barEl.remove();
      barEl = null;
    }
    isInitialized = false;
  }

  return {
    init,
    destroy
  };
})();
