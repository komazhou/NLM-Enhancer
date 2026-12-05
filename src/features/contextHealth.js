/**
 * NLM Enhancer - 对话健康度指示条与一键存入来源清空对话模块 (v1.8.9.8)
 * 1. 深度加固【存入来源并清空对话】DOM 自动化引擎：精准识别“复制的文字”弹窗，防误触网络搜索框；
 * 2. 安全熔断机制：必须 100% 确认来源插入成功并关闭弹窗后才允许清空对话，杜绝误删数据风险；
 * 3. 自适应衔接于左右按钮之间，全组件半透明毛玻璃质感；
 * 4. 封顶字数滑块扩展至 20w 字 (5,000 ~ 200,000)，封顶轮数扩展至 100 轮。
 */

(function() {
  const LOG = '[NLM ContextHealth]';
  const NLM = window.NLM || {};
  window.NLM = NLM;

  // Iframe 安全门
  if (window.self !== window.top) {
    NLM.ContextHealth = { init() {}, destroy() {}, updateUI() {}, executeArchiveAndClear() {} };
    return;
  }

  let isInitialized = false;
  let healthContainer = null;
  let capsuleEl = null;
  let configPanel = null;
  let posTimer = null;
  let observer = null;
  let lastWarnedThreshold = false;

  let officialMaxChars = 500000;

  // 用户可配置项（默认直接对齐官方单来源 50 万字配额标准）
  let config = {
    colorBase: 'chars',      // 默认按字数/字符负荷优先（对齐官方单来源上限）
    maxTurns: 50,            // 默认建议 50 轮
    maxChars: 500000,        // 默认 500,000 字（官方单来源 50 万字上限标准）
    isCustom: false          // 是否已开启个性化自定义，默认 false（即采用官方标准）
  };

  // 当前统计数据
  let currentStats = {
    turns: 0,
    chars: 0,
    percentage: 0,
    statusLevel: 'healthy'  // 'healthy' (<60%), 'warning' (60%~90%), 'danger' (>=90%)
  };

  /**
   * 加载全局用户配置（跨所有笔记本与对话共享）
   */
  async function loadConfig() {
    try {
      let saved = null;
      if (NLM.Storage && NLM.Storage.get) {
        saved = await NLM.Storage.get('contextHealthConfig');
      }
      if (!saved && chrome.storage && chrome.storage.local) {
        const localRes = await chrome.storage.local.get(['contextHealthConfig']);
        saved = localRes?.contextHealthConfig;
      }
      if (saved) {
        config = { ...config, ...saved };
      }
      // 异步检测并对齐官方配额上限 (RPC: ZwVcOc)
      checkOfficialQuota();
    } catch (e) {
      console.warn(LOG, '加载全局配置失败:', e);
    }
  }

  /**
   * 自动探测 Google 原生账户配额上限 (ZwVcOc)
   */
  async function checkOfficialQuota() {
    try {
      if (NLM.Rpc && NLM.Rpc.getAccountLimits) {
        const limits = await NLM.Rpc.getAccountLimits();
        if (limits && limits.maxCharsPerSource) {
          officialMaxChars = limits.maxCharsPerSource;
          // 若用户未进行个性化修改，自动与官方实际配额保持强绑定
          if (!config.isCustom) {
            config.maxChars = officialMaxChars;
            config.colorBase = 'chars';
            updateUI();
          }
        }
      }
    } catch (e) {}
  }

  /**
   * 保存用户配置至全局存储（立即同步至所有笔记本和标签页）
   */
  async function saveConfig() {
    try {
      if (NLM.Storage && NLM.Storage.set) {
        await NLM.Storage.set('contextHealthConfig', config);
      }
      // 双重持久化保障 (Local + Sync)
      if (chrome.storage && chrome.storage.local) {
        await chrome.storage.local.set({ contextHealthConfig: config });
      }
    } catch (e) {
      console.warn(LOG, '保存全局配置失败:', e);
    }
  }

  /**
   * 监听存储广播变化，使所有已打开的笔记本页面实时联动同步最大值
   */
  let storageListenerRegistered = false;
  function setupStorageListener() {
    if (storageListenerRegistered) return;
    try {
      if (chrome.storage && chrome.storage.onChanged) {
        chrome.storage.onChanged.addListener((changes, areaName) => {
          if (changes.contextHealthConfig) {
            const newVal = changes.contextHealthConfig.newValue;
            if (newVal && (newVal.maxTurns !== config.maxTurns || newVal.maxChars !== config.maxChars || newVal.colorBase !== config.colorBase)) {
              config = { ...config, ...newVal };
              updateUI();
              syncPanelSliders();
            }
          }
        });
        storageListenerRegistered = true;
      }
    } catch (e) {
      console.warn(LOG, '注册全局存储监听失败:', e);
    }
  }

  /**
   * 同步当前打开的配置面板中的滑块和数值
   */
  function syncPanelSliders() {
    if (!configPanel) return;
    const valTurns = configPanel.querySelector('#valTurns');
    const rangeTurns = configPanel.querySelector('#rangeTurns');
    const valChars = configPanel.querySelector('#valChars');
    const rangeChars = configPanel.querySelector('#rangeChars');
    const radios = configPanel.querySelectorAll('input[name="nlmColorBase"]');
    const officialBadge = configPanel.querySelector('#nlmOfficialBadge');
    const resetBtn = configPanel.querySelector('#btnResetOfficial');

    if (valTurns && rangeTurns) {
      valTurns.textContent = `${config.maxTurns} 轮`;
      rangeTurns.value = config.maxTurns;
    }
    if (valChars && rangeChars) {
      valChars.textContent = `${formatCharCount(config.maxChars)} 字`;
      rangeChars.value = config.maxChars;
    }
    if (radios) {
      radios.forEach(r => {
        r.checked = (r.value === config.colorBase);
      });
    }
    if (officialBadge) {
      officialBadge.style.display = config.isCustom ? 'none' : 'inline-flex';
    }
    if (resetBtn) {
      resetBtn.style.display = config.isCustom ? 'inline-flex' : 'none';
    }
  }

  /**
   * 统计当前对话的轮数与总字数
   * 轮数：以 1 个问答对 (.chat-message-pair) 为 1 轮
   */
  function calculateStats() {
    const pairs = document.querySelectorAll('.chat-message-pair');
    let turnCount = pairs.length;

    if (turnCount === 0) {
      const userMsgs = document.querySelectorAll('.from-user-message-card-content, [class*="from-user"]');
      turnCount = userMsgs.length;
    }

    // 统计总字符数
    let totalChars = 0;
    const chatContainer = document.querySelector('.chat-panel-content, .chat-messages-scroll-container') || document.body;
    const msgContents = chatContainer.querySelectorAll('.message-text-content, .message-content, .mat-mdc-card-content');
    
    msgContents.forEach(el => {
      const clone = el.cloneNode(true);
      clone.querySelectorAll('button, mat-icon, .mat-mdc-card-actions, .suggestions-container, svg, .citation').forEach(n => n.remove());
      const txt = clone.textContent || '';
      totalChars += txt.trim().length;
    });

    let percentage = 0;
    if (config.colorBase === 'chars') {
      percentage = Math.min(100, Math.round((totalChars / config.maxChars) * 100));
    } else {
      percentage = Math.min(100, Math.round((turnCount / config.maxTurns) * 100));
    }

    let statusLevel = 'healthy';
    if (percentage >= 90) {
      statusLevel = 'danger';
    } else if (percentage >= 60) {
      statusLevel = 'warning';
    }

    currentStats = {
      turns: turnCount,
      chars: totalChars,
      percentage: percentage,
      statusLevel: statusLevel
    };

    return currentStats;
  }

  /**
   * 格式化字数显示（如 50w 或 3,500）
   */
  function formatCharCount(chars) {
    if (chars >= 10000) {
      const w = chars / 10000;
      return (w % 1 === 0 ? w.toFixed(0) : w.toFixed(1)) + 'w';
    }
    return chars.toLocaleString();
  }

  let isLoadingAllHistory = false;

  /**
   * 递归定位聊天对话的滚动容器（下沉复用 NLM.DOM）
   */
  function findChatScrollContainer() {
    return NLM.DOM.findChatScrollContainer();
  }

  /**
   * 检查当前对话是否已全量载入到最顶端
   */
  function isFullyLoaded() {
    if (window.__NLM_IS_FULLY_LOADED) return true;

    // 如果消息总数为 0，视为初始空状态，无需全量载入
    const msgs = document.querySelectorAll('.chat-message-pair, .individual-message, .from-user-message-card-content, [class*="from-user"]');
    if (msgs.length === 0) return true;

    const sc = findChatScrollContainer();
    if (sc) {
      // 如果总滚动高度未超出容器可视高度，说明对话内容极短无滚动条，此时已天然全量
      if (sc.scrollHeight <= sc.clientHeight + 10) {
        window.__NLM_IS_FULLY_LOADED = true;
        return true;
      }
      // 检查滚动区域内部是否存在真正的顶部标识（排除外层常驻的 chat-panel-header 标签）
      const topEmpty = sc.querySelector('.chat-panel-empty-state, .notebook-empty-header, .welcome-message');
      if (topEmpty && (topEmpty.offsetWidth > 0 || topEmpty.offsetHeight > 0)) {
        window.__NLM_IS_FULLY_LOADED = true;
        return true;
      }
    }

    return false;
  }

  /**
   * 强制向上触顶回溯加载全部历史对话（核心前置守卫）
   */
  async function ensureFullHistoryLoaded(showProgress = true) {
    if (isFullyLoaded()) return true;

    const sc = findChatScrollContainer();
    if (!sc) return false;

    isLoadingAllHistory = true;
    capsuleEl?.classList.add('nlm-loading');
    updateUI();

    const rect = capsuleEl ? capsuleEl.getBoundingClientRect() : { left: window.innerWidth / 2, top: 100 };
    if (showProgress) {
      NLM.DOM.showToast('正在加载历史对话...', rect.left, rect.top - 8, true);
    }

    const match = window.location.pathname.match(/\/notebook\/([a-zA-Z0-9_-]+)/);
    const notebookId = match ? match[1] : null;
    if (notebookId && NLM.Rpc?.getChatHistory) {
      try {
        const history = await NLM.Rpc.getChatHistory(notebookId);
        if (Array.isArray(history) && history.length > 0) {
          const turns = Math.ceil(history.length / 2);
          const chars = history.reduce((acc, cur) => acc + (cur.text || '').length, 0);
          currentStats.turns = turns;
          currentStats.chars = chars;
          currentStats.percentage = config.colorBase === 'chars'
            ? Math.min(100, Math.round((chars / config.maxChars) * 100))
            : Math.min(100, Math.round((turns / config.maxTurns) * 100));
          currentStats.statusLevel = currentStats.percentage >= 90 ? 'danger' : (currentStats.percentage >= 60 ? 'warning' : 'healthy');
          window.__NLM_IS_FULLY_LOADED = true;
          isLoadingAllHistory = false;
          capsuleEl?.classList.remove('nlm-loading');
          updateUI();
          return true;
        }
      } catch (e) {
        console.warn(LOG, 'RPC 快速拉取全量对话失败，回退至 DOM 模拟滚动:', e);
      }
    }

    const originalScrollTop = sc.scrollTop;
    let prevCount = NLM.DOM.findAllMessages().length;
    let stagnantRounds = 0;
    const MAX_STAGNANT = 3;

    try {
      while (stagnantRounds < MAX_STAGNANT) {
        // 1. 模拟触顶滚动
        sc.scrollTop = 0;
        sc.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true }));
        sc.dispatchEvent(new Event('scroll', { bubbles: true }));

        // 2. 等待渲染与网络拉取
        await new Promise(r => setTimeout(r, 600));

        const currentCount = NLM.DOM.findAllMessages().length;
        if (currentCount > prevCount) {
          prevCount = currentCount;
          stagnantRounds = 0;
          calculateStats();
          updateUI();
        } else {
          stagnantRounds++;
        }

        // 检查滚动内部是否出现顶部标识
        const topEmpty = sc.querySelector('.chat-panel-empty-state, .notebook-empty-header, .welcome-message');
        if (topEmpty && stagnantRounds >= 1) {
          break;
        }
      }

      window.__NLM_IS_FULLY_LOADED = true;

      // 恢复滚动位置
      try {
        sc.scrollTop = originalScrollTop;
      } catch (_) {}

      return true;
    } catch (e) {
      console.warn(LOG, '全量回溯加载失败:', e);
      return false;
    } finally {
      isLoadingAllHistory = false;
      capsuleEl?.classList.remove('nlm-loading');
      updateUI();
    }
  }

  /**
   * 自动向上触顶回溯加载全部历史对话并重新计算统计
   */
  async function loadAllHistoryAndRecalculate() {
    if (isLoadingAllHistory) return;
    if (isFullyLoaded()) {
      toggleConfigPanel();
      return;
    }

    const rect = capsuleEl ? capsuleEl.getBoundingClientRect() : { left: window.innerWidth / 2, top: 100 };
    const success = await ensureFullHistoryLoaded(true);
    if (success) {
      NLM.DOM.showToast(`已加载 ${currentStats.turns} 轮对话 (${formatCharCount(currentStats.chars)} 字)`, rect.left, rect.top - 8, true);
      toggleConfigPanel();
    }
  }

  /**
   * 创建吸附在输入框正下方右侧的 Apple 风格胶囊进度条 (与左侧 AI 用量条对称)
   */
  function createHealthElement() {
    if (healthContainer) return;

    healthContainer = document.createElement('div');
    healthContainer.className = 'nlm-health-bar-container';
    healthContainer.innerHTML = `
      <div class="nlm-context-health-capsule" role="button" tabindex="0" title="${NLM.i18n.get('healthCapsuleTooltip') || '对话健康度与负荷（点击管理对话、存入来源或展开设置）'}">
        <div class="nlm-health-pill-icon">💬</div>
        <span class="nlm-health-label">轮数</span>
        <span class="nlm-health-value">0/20</span>
        <div class="nlm-health-mini-track">
          <div class="nlm-health-mini-indicator" style="width: 0%;"></div>
        </div>
        <span class="nlm-health-status-text">健康</span>
        <span class="nlm-health-divider">·</span>
        <span class="nlm-health-char-label">字数</span>
        <span class="nlm-health-char-value">0</span>
        <span class="nlm-health-arrow">›</span>
      </div>
    `;

    capsuleEl = healthContainer.querySelector('.nlm-context-health-capsule');

    healthContainer.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!isFullyLoaded()) {
        loadAllHistoryAndRecalculate();
      } else {
        toggleConfigPanel();
      }
    });

    document.body.appendChild(healthContainer);
    updateUI();
  }

  /**
   * 刷新界面指示条显示与红色预警状态
   */
  function updateUI() {
    if (!capsuleEl) return;

    calculateStats();

    const iconEl = capsuleEl.querySelector('.nlm-health-pill-icon');
    const labelEl = capsuleEl.querySelector('.nlm-health-label');
    const valEl = capsuleEl.querySelector('.nlm-health-value');
    const indEl = capsuleEl.querySelector('.nlm-health-mini-indicator');
    const statusEl = capsuleEl.querySelector('.nlm-health-status-text');
    const charLabelEl = capsuleEl.querySelector('.nlm-health-char-label');
    const charValEl = capsuleEl.querySelector('.nlm-health-char-value');

    const fullyLoaded = isFullyLoaded();

    if (isLoadingAllHistory) {
      capsuleEl.dataset.level = 'unloaded';
      capsuleEl.title = '正在回溯加载全部历史对话，请稍候...';
      if (iconEl) iconEl.textContent = '⚡';
      if (labelEl) labelEl.textContent = '全量载入中';
      if (valEl) valEl.textContent = `${currentStats.turns} 轮`;
      if (statusEl) {
        statusEl.textContent = '回溯中...';
        statusEl.style.color = '#f59e0b';
      }
      if (indEl) {
        indEl.style.width = '100%';
        indEl.style.backgroundColor = '#f59e0b';
      }
      return;
    }

    if (iconEl) iconEl.textContent = '💬';

    if (!fullyLoaded) {
      capsuleEl.dataset.level = 'unloaded';
      capsuleEl.title = '当前未全量加载历史对话，统计可能不完整。点击立即全量载入并重新计算';

      if (config.colorBase === 'chars') {
        if (labelEl) labelEl.textContent = '字数';
        if (valEl) valEl.textContent = `${formatCharCount(currentStats.chars)}+`;
        if (charLabelEl) charLabelEl.textContent = '轮数';
        if (charValEl) charValEl.textContent = `${currentStats.turns}+ 轮`;
      } else {
        if (labelEl) labelEl.textContent = '轮数';
        if (valEl) valEl.textContent = `${currentStats.turns}+ 轮`;
        if (charLabelEl) charLabelEl.textContent = '字数';
        if (charValEl) charValEl.textContent = `${formatCharCount(currentStats.chars)}+`;
      }

      if (statusEl) {
        statusEl.textContent = '点此全量';
        statusEl.style.color = '#f59e0b';
      }

      if (indEl) {
        const pct = `${currentStats.percentage}%`;
        indEl.style.width = pct;
        indEl.style.backgroundColor = '#f59e0b';
      }
    } else {
      capsuleEl.title = `对话健康度与负荷管理\n• 对话轮数: ${currentStats.turns}/${config.maxTurns} 轮\n• 对话字数: ${formatCharCount(currentStats.chars)}/${formatCharCount(config.maxChars)} 字\n• 负荷比例: ${currentStats.percentage}%\n点击管理对话、存入来源或展开设置`;
      capsuleEl.dataset.level = currentStats.statusLevel;

      if (config.colorBase === 'chars') {
        if (labelEl) labelEl.textContent = '字数';
        if (valEl) valEl.textContent = `${formatCharCount(currentStats.chars)}/${formatCharCount(config.maxChars)}`;
        if (charLabelEl) charLabelEl.textContent = '轮数';
        if (charValEl) charValEl.textContent = `${currentStats.turns} 轮`;
      } else {
        if (labelEl) labelEl.textContent = '轮数';
        if (valEl) valEl.textContent = `${currentStats.turns}/${config.maxTurns}`;
        if (charLabelEl) charLabelEl.textContent = '字数';
        if (charValEl) charValEl.textContent = formatCharCount(currentStats.chars);
      }

      let targetColor = '#10b981';
      let statusText = '健康';

      if (currentStats.statusLevel === 'danger') {
        targetColor = '#ef4444';
        statusText = '满载';
      } else if (currentStats.statusLevel === 'warning') {
        targetColor = '#f59e0b';
        statusText = '较多';
      }

      if (statusEl) {
        statusEl.textContent = statusText;
        statusEl.style.color = targetColor;
      }

      if (indEl) {
        const pct = `${currentStats.percentage}%`;
        indEl.style.width = pct;
        indEl.style.backgroundColor = targetColor;
      }
    }

    // 预警检测与气泡提醒
    if (fullyLoaded && currentStats.statusLevel === 'danger') {
      capsuleEl.classList.add('nlm-pulse-danger');
      if (!lastWarnedThreshold && currentStats.turns > 0) {
        lastWarnedThreshold = true;
        const rect = capsuleEl.getBoundingClientRect();
        NLM.DOM.showToast('⚠️ 会话负荷过高，建议点击进度条【存入来源并重置】', rect.left, rect.top - 8, false);
      }
    } else {
      capsuleEl.classList.remove('nlm-pulse-danger');
      if (currentStats.percentage < 85) {
        lastWarnedThreshold = false;
      }
    }

    if (configPanel) {
      const pStats = configPanel.querySelector('.nlm-panel-stats-summary');
      if (pStats) {
        const loadedHint = !fullyLoaded ? ' <span style="color:#f59e0b;font-weight:600;">(未全量)</span>' : '';
        pStats.innerHTML = `当前已交流 ${currentStats.turns} 轮 / ${formatCharCount(currentStats.chars)} 字 (负荷 ${currentStats.percentage}%)${loadedHint}`;
      }
    }
  }

  let lastHealthTop = -1;
  let lastHealthRight = -1;
  let lastHealthDisplay = '';
  let lastCompact = null;
  let lastMini = null;

  /**
   * 动态校准位置：对齐至输入框右下角，与左侧官方 AI 用量条对称布置
   */
  function updatePositions() {
    if (healthContainer) {
      const container = NLM.DOM.findChatInputContainer();
      if (container) {
        const inputRect = container.getBoundingClientRect();
        if (inputRect.width > 0 && inputRect.top > 0) {
          const clientWidth = document.documentElement.clientWidth || window.innerWidth;
          const topPos = Math.round(inputRect.bottom);
          const rightPos = Math.round(clientWidth - inputRect.right);

          if (lastHealthDisplay !== 'flex') {
            healthContainer.style.display = 'flex';
            lastHealthDisplay = 'flex';
          }
          if (lastHealthTop !== topPos) {
            healthContainer.style.top = `${topPos}px`;
            lastHealthTop = topPos;
          }
          if (lastHealthRight !== rightPos) {
            healthContainer.style.right = `${rightPos}px`;
            lastHealthRight = rightPos;
          }

          // 物理级宽度限制：单侧胶囊绝不超过输入框宽度的 48%，两端强制预留 >= 4% 安全间隙
          const maxAllowed = Math.round(inputRect.width * 0.48);
          healthContainer.style.maxWidth = `${maxAllowed}px`;

          // 多级智能响应式：
          // 1. inputRect.width < 700 时开启紧凑模式 (Top按钮精简为图标，底部隐藏冗余重置/字数文字)
          // 2. inputRect.width < 450 时开启极简模式 (底部隐藏轨道与标签，极简数字呈现)
          const isCompact = inputRect.width < 700;
          const isMini = inputRect.width < 450;
          if (lastCompact !== isCompact) {
            document.body.classList.toggle('nlm-toolbar-compact', isCompact);
            lastCompact = isCompact;
          }
          if (lastMini !== isMini) {
            document.body.classList.toggle('nlm-toolbar-mini', isMini);
            lastMini = isMini;
          }
        } else if (lastHealthDisplay !== 'none') {
          healthContainer.style.display = 'none';
          lastHealthDisplay = 'none';
        }
      } else if (lastHealthDisplay !== 'none') {
        healthContainer.style.display = 'none';
        lastHealthDisplay = 'none';
      }
    }
    posTimer = setTimeout(updatePositions, 350);
  }

  /**
   * 【存入来源并清空对话】高可靠全自动化工作流
   */
  async function executeArchiveAndClear() {
    try {
      if (configPanel) {
        configPanel.remove();
        configPanel = null;
      }

      const rect = capsuleEl ? capsuleEl.getBoundingClientRect() : { left: window.innerWidth / 2, top: 100 };

      // 步骤 0：全量前置守卫（存入前强制执行全量触顶回溯，杜绝漏存任何一轮对话！）
      if (!isFullyLoaded()) {
        NLM.DOM.showToast('⚡ 正在自动全量回溯加载全部历史对话，确保完整归档...', rect.left, rect.top - 8, true);
        await ensureFullHistoryLoaded(true);
      }

      // 重新准确统计
      calculateStats();
      const pairs = document.querySelectorAll('.chat-message-pair');
      const allMsgs = NLM.DOM.findAllMessages();

      if (pairs.length === 0 && allMsgs.length === 0) {
        NLM.DOM.showToast(NLM.i18n.get('toastNoConversation') || '当前暂无对话可存入', window.innerWidth / 2, 100, false);
        return;
      }

      NLM.DOM.showToast(`⏳ 正在提取全部 ${currentStats.turns} 轮对话并存入来源面板...`, rect.left, rect.top - 8, true);

      // 1. 生成全量结构化 Markdown
      const dateStr = new Date().toISOString().split('T')[0];
      const timeStr = new Date().toTimeString().split(' ')[0].replace(/:/g, '-');
      const sourceTitle = `💬 对话记录_${dateStr}_${timeStr}`;

      let fullMarkdown = '';
      if (pairs.length > 0) {
        fullMarkdown = `# ${sourceTitle}\n\n> 归档时间：${new Date().toLocaleString()} | 对话轮数：${pairs.length} 轮 | 总字符数：${formatCharCount(currentStats.chars)} 字\n\n---\n\n`;
        pairs.forEach((pair, idx) => {
          const userEl = pair.querySelector('.from-user-message-card-content, [class*="from-user"]');
          const modelEl = pair.querySelector('.to-user-message-card-content, [class*="to-user"]');
          const userText = userEl ? (userEl.innerText || '').trim() : '';
          const modelText = modelEl ? (modelEl.innerText || '').trim() : '';
          if (userText) fullMarkdown += `### 👤 提问 ${idx + 1}\n\n${userText}\n\n`;
          if (modelText) fullMarkdown += `### 🤖 回答 ${idx + 1}\n\n${modelText}\n\n---\n\n`;
        });
      } else {
        fullMarkdown = `# ${sourceTitle}\n\n> 归档时间：${new Date().toLocaleString()} | 消息总数：${allMsgs.length} 条 | 总字符数：${formatCharCount(currentStats.chars)} 字\n\n---\n\n`;
        let roundIdx = 1;
        allMsgs.forEach((msg) => {
          if (msg.type === 'user') {
            fullMarkdown += `### 👤 提问 ${roundIdx}\n\n${msg.text}\n\n`;
          } else {
            fullMarkdown += `### 🤖 回答 ${roundIdx}\n\n${msg.text}\n\n---\n\n`;
            roundIdx++;
          }
        });
      }

      // 2. 双重本地灾备机制：存入前强制备份至本地存储与剪贴板
      try {
        await chrome.storage.local.set({
          'nlm_last_archived_chat_backup': {
            title: sourceTitle,
            markdown: fullMarkdown,
            turns: currentStats.turns,
            chars: currentStats.chars,
            timestamp: Date.now()
          }
        });
        await navigator.clipboard.writeText(fullMarkdown);
      } catch (_) {}

      // 3. 自动存入左侧来源面板 (专属高可靠 DOM 自动化)
      const uploadSuccess = await uploadChatToSourcesDirect(sourceTitle, fullMarkdown);

      // 4. 安全熔断校验：如果上传未 100% 成功，绝不执行清空对话！
      if (!uploadSuccess) {
        NLM.DOM.showToast('⚠️ 来源添加未完成，已将完整记录安全备份至剪贴板，未清空对话！', rect.left, rect.top - 8, false);
        return;
      }

      NLM.DOM.showToast(`✓ 全部 ${currentStats.turns} 轮对话已成功沉淀为来源！正在清空当前会话...`, rect.left, rect.top - 8, true);
      await new Promise(r => setTimeout(r, 1000));

      // 5. 确认来源已保存后，安全清空当前对话记录（优先 RPC J7Gthc 静默清空，兜底 DOM 模拟）
      let clearSuccess = false;
      const nbMatch = window.location.pathname.match(/\/notebook\/([a-zA-Z0-9_-]+)/);
      if (nbMatch && NLM.Rpc?.deleteChatHistory) {
        try {
          const res = await NLM.Rpc.deleteChatHistory(nbMatch[1]);
          clearSuccess = Boolean(res?.success);
        } catch (rpcErr) {
          console.warn(LOG, 'RPC 清空对话失败，回退至 DOM 模拟:', rpcErr);
        }
      }
      if (!clearSuccess) {
        clearSuccess = await clearChatHistoryViaDOM();
      }
      if (clearSuccess) {
        window.__NLM_IS_FULLY_LOADED = true;
        currentStats = { turns: 0, chars: 0, percentage: 0, statusLevel: 'healthy' };
        updateUI();
        NLM.DOM.showToast('🎉 会话已安全重置，已开启崭新的无负担对话！', window.innerWidth / 2, 100, true);
      } else {
        NLM.DOM.showToast('✓ 对话已存入来源，您可点击右上角菜单手动清空对话。', window.innerWidth / 2, 100, true);
      }

      updateUI();
    } catch (err) {
      console.error(LOG, '存入来源并清空失败:', err);
      NLM.DOM.showToast('❌ 操作异常，对话已保留未受损', window.innerWidth / 2, 100, false);
    }
  }

  /**
   * 专有高可靠注入引擎：直接将 Markdown 插入到来源面板 (优先 RPC 瞬时静默入库，兜底 DOM 模拟)
   */
  async function uploadChatToSourcesDirect(sourceTitle, content) {
    try {
      const match = window.location.pathname.match(/\/notebook\/([a-zA-Z0-9_-]+)/);
      const notebookId = match ? match[1] : null;

      if (notebookId && NLM.Rpc?.addTextSource) {
        try {
          console.log(LOG, '优先使用 RPC 静默归档对话到来源...');
          await NLM.Rpc.addTextSource(notebookId, sourceTitle, content);
          console.log(LOG, '✓ RPC 静默归档对话成功！');
          return true;
        } catch (rpcErr) {
          console.warn(LOG, 'RPC 归档失败，回退至 DOM 模拟:', rpcErr);
        }
      }

      console.log(LOG, '开始执行 DOM 模拟上传对话到来源...');

      // Step 1: 寻找并点击“添加来源”按钮
      const addBtn = document.querySelector('button.add-source-button, button[aria-label="添加来源"], button[mattooltip="添加来源"]') ||
        Array.from(document.querySelectorAll('button')).find(b => {
          const txt = (b.textContent || b.innerText || '').trim();
          return txt.includes('添加来源') || txt.includes('Add source') || txt.includes('來源') || txt.includes('ソース');
        });

      if (!addBtn) {
        console.warn(LOG, '未找到添加来源按钮');
        return false;
      }

      addBtn.click();
      await new Promise(r => setTimeout(r, 800));

      // Step 2: 在弹出的多模态选择框中，严格寻找“复制的文字 / 粘贴文本”按钮（排除网络搜索框）
      let pasteBtn = null;
      const targetKeywords = ['复制的文字', '粘贴文本', '粘贴文字', 'Copied text', 'Pasted text', 'Paste text', '複製的文字', '貼上文字', 'コピーしたテキスト', '복사한 텍스트', 'Texto copiado'];

      for (let attempt = 0; attempt < 15; attempt++) {
        const dialogs = document.querySelectorAll('.dialog-container, mat-dialog-container, [role="dialog"], .mat-mdc-dialog-container');
        for (const dlg of dialogs) {
          const buttons = dlg.querySelectorAll('button, .drop-zone-icon-button, [role="button"]');
          for (const btn of buttons) {
            const txt = (btn.textContent || btn.innerText || '').trim();
            const iconTxt = (btn.querySelector('mat-icon')?.textContent || '').trim();

            // 严格黑名单：绝不匹配网络搜索
            if (txt.includes('搜索') || txt.includes('Search') || txt.includes('web') || txt.includes('Web') || txt.includes('网络')) {
              continue;
            }

            // 白名单匹配
            if (targetKeywords.some(k => txt.includes(k)) || iconTxt === 'content_paste' || iconTxt === 'paste') {
              if (btn.offsetWidth > 0 && btn.offsetHeight > 0) {
                pasteBtn = btn;
                break;
              }
            }
          }
          if (pasteBtn) break;
        }
        if (pasteBtn) break;
        await new Promise(r => setTimeout(r, 200));
      }

      if (!pasteBtn) {
        console.warn(LOG, '未找到“复制的文字”选项按钮');
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
        return false;
      }

      console.log(LOG, '点击“复制的文字”按钮...');
      pasteBtn.click();
      await new Promise(r => setTimeout(r, 600));

      // Step 3: 在二级弹窗中精准定位正文 textarea 输入框 (基于用户提供的真实 outerHTML)
      let targetTextarea = null;
      let activeDialog = null;

      for (let attempt = 0; attempt < 15; attempt++) {
        const dialogs = document.querySelectorAll('.dialog-container, mat-dialog-container, [role="dialog"]');
        for (const dlg of dialogs) {
          const ta = dlg.querySelector('textarea.copied-text-input-textarea, textarea[formcontrolname="copiedText"], textarea[aria-label="粘贴的文字"], textarea');
          if (ta && ta.offsetWidth > 0) {
            targetTextarea = ta;
            activeDialog = dlg;
            break;
          }
        }
        if (targetTextarea) break;
        await new Promise(r => setTimeout(r, 200));
      }

      if (!targetTextarea || !activeDialog) {
        console.warn(LOG, '未找到内容输入框 (textarea)');
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
        return false;
      }

      console.log(LOG, '正在填充 Markdown 内容与标题并触发 Angular 表单校验...');
      const formattedContent = `${sourceTitle}\n\n${content}`;
      targetTextarea.focus();

      const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
      nativeSetter.call(targetTextarea, formattedContent);

      // 全套事件链激活 Angular FormControl 与 MDC 校验
      targetTextarea.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      targetTextarea.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
      targetTextarea.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, data: formattedContent, inputType: 'insertText' }));

      await new Promise(r => setTimeout(r, 500));

      // Step 4: 寻找并点击“插入”按钮 (基于真实 outerHTML: jslog="279297" 或 mat-mdc-dialog-actions 内的插入按钮)
      let insertBtn = null;
      for (let attempt = 0; attempt < 10; attempt++) {
        const actionButtons = activeDialog.querySelectorAll('.mat-mdc-dialog-actions button, [mat-dialog-actions] button, button');
        for (const btn of actionButtons) {
          const txt = (btn.textContent || btn.innerText || '').trim();
          const jslog = btn.getAttribute('jslog') || '';
          if (txt === '插入' || txt === 'Insert' || txt === '挿入' || txt === '삽입' || txt === 'Insertar' || jslog.includes('279297')) {
            insertBtn = btn;
            break;
          }
        }
        if (insertBtn) break;
        await new Promise(r => setTimeout(r, 200));
      }

      if (!insertBtn) {
        console.warn(LOG, '未找到插入按钮');
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
        return false;
      }

      // 强制解锁并触发点击
      insertBtn.removeAttribute('disabled');
      insertBtn.disabled = false;
      insertBtn.click();
      console.log(LOG, '已点击插入按钮，等待弹窗完成...');

      // Step 5: 等待弹窗真正关闭（插入成功标志）
      let dialogClosed = false;
      for (let i = 0; i < 25; i++) {
        await new Promise(r => setTimeout(r, 300));
        if (!document.body.contains(targetTextarea) || targetTextarea.offsetWidth === 0) {
          dialogClosed = true;
          break;
        }
      }

      return dialogClosed;
    } catch (e) {
      console.error(LOG, '上传来源异常:', e);
      return false;
    }
  }

  /**
   * 模拟点击顶部“更多选项 -> 删除对话记录 -> 确认删除”
   */
  async function clearChatHistoryViaDOM() {
    try {
      const moreBtn = document.querySelector('button[aria-label="对话选项"]') ||
        Array.from(document.querySelectorAll('.chat-header-buttons button')).find(b => {
          const matIcon = b.querySelector('mat-icon');
          return matIcon && matIcon.textContent.trim() === 'more_vert';
        });

      if (!moreBtn) return false;
      moreBtn.click();
      await new Promise(r => setTimeout(r, 500));

      const menuItems = document.querySelectorAll('.mat-mdc-menu-item, [role="menuitem"], .chat-history-menu-item');
      let deleteItem = null;
      for (const item of menuItems) {
        const text = item.textContent || '';
        if (text.includes('删除对话记录') || text.includes('Delete chat history') || text.includes('刪除對話記錄')) {
          deleteItem = item.closest('button') || item;
          break;
        }
      }

      if (!deleteItem) {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
        return false;
      }

      deleteItem.click();
      await new Promise(r => setTimeout(r, 600));

      const dialogs = document.querySelectorAll('.dialog-container, [role="dialog"]');
      for (const dlg of dialogs) {
        const confirmBtn = dlg.querySelector('nb-button.yes-button button, button.yes-button') ||
          Array.from(dlg.querySelectorAll('button')).find(b => {
            const txt = (b.textContent || '').trim();
            return txt === '删除' || txt === 'Delete' || txt === '刪除';
          });

        if (confirmBtn) {
          confirmBtn.click();
          await new Promise(r => setTimeout(r, 600));
          return true;
        }
      }
      return false;
    } catch (e) {
      console.warn(LOG, '自动清空对话异常:', e);
      return false;
    }
  }

  /**
   * 弹出二级面板（包含【存入来源并清空对话】核心操作与设置）
   */
  function closeConfigPanel() {
    if (configPanel) {
      configPanel.remove();
      configPanel = null;
      NLM.PanelManager?.deactivate('contextHealth');
    }
  }

  function toggleConfigPanel() {
    if (configPanel) {
      closeConfigPanel();
      return;
    }

    NLM.PanelManager?.activate('contextHealth');

    configPanel = document.createElement('div');
    configPanel.className = 'nlm-prompt-panel nlm-health-config-panel';

    const rect = capsuleEl.getBoundingClientRect();
    const panelWidth = 300;
    const clientWidth = document.documentElement.clientWidth || window.innerWidth;
    const rightMargin = Math.max(12, Math.round(clientWidth - rect.right));

    configPanel.style.position = 'fixed';
    configPanel.style.right = `${rightMargin}px`;
    configPanel.style.bottom = `${Math.round(window.innerHeight - rect.top + 8)}px`;
    configPanel.style.width = `${panelWidth}px`;
    configPanel.style.zIndex = '99995';

    configPanel.innerHTML = `
      <div class="nlm-health-config-header">
        <h4>📊 对话负荷与健康管理</h4>
        <button class="nlm-config-close-btn">×</button>
      </div>
      <div class="nlm-health-config-body">
        <!-- 核心操作区：存入来源并清空对话 -->
        <div class="nlm-health-action-card">
          <div class="nlm-panel-stats-summary">
            当前已交流 ${currentStats.turns} 轮 / ${formatCharCount(currentStats.chars)} 字 (负荷 ${currentStats.percentage}%)
            ${!isFullyLoaded() ? '<div class="nlm-unloaded-notice" role="button" id="btnLoadAllHistoryInPanel" style="color: #f59e0b; font-size: 11.5px; margin-top: 5px; cursor: pointer; text-decoration: underline; font-weight: 500;">⚠️ 当前未全量载入历史，点此全量计算 ›</div>' : ''}
          </div>
          <button class="nlm-btn-archive-hero" id="btnArchiveAndClear">
            📥 存入来源并清空对话
          </button>
          <div class="nlm-action-tip">将当前对话转为 Markdown 存入左侧来源，并开启崭新对话</div>
        </div>

        <div class="nlm-config-divider"></div>

        <!-- 参数调节区 -->
        <div class="nlm-config-item" style="display:flex; justify-content:space-between; align-items:center; margin-bottom: 8px;">
          <span style="font-size:12px; font-weight:600; color:#374151;">配额标准：</span>
          <div>
            <span id="nlmOfficialBadge" class="nlm-val-badge" style="background:#e8f0fe; color:#1a73e8; border:1px solid #c2e7ff; ${config.isCustom ? 'display:none;' : 'display:inline-flex;'}">✓ 默认上限 (${formatCharCount(officialMaxChars)}字)</span>
            <button type="button" id="btnResetOfficial" style="font-size:11px; padding:2px 8px; border-radius:10px; border:1px solid #dadce0; background:#fff; cursor:pointer; color:#1a73e8; ${config.isCustom ? 'display:inline-flex;' : 'display:none;'}">恢复默认上限</button>
          </div>
        </div>

        <div class="nlm-config-item">
          <label class="nlm-config-label">指示基准：</label>
          <div class="nlm-radio-group">
            <label><input type="radio" name="nlmColorBase" value="chars" ${config.colorBase === 'chars' ? 'checked' : ''}> 按字数优先 (推荐)</label>
            <label><input type="radio" name="nlmColorBase" value="turns" ${config.colorBase === 'turns' ? 'checked' : ''}> 按轮数优先</label>
          </div>
        </div>

        <div class="nlm-config-item">
          <div class="nlm-range-header">
            <span>建议封顶字数：</span>
            <span class="nlm-val-badge" id="valChars">${formatCharCount(config.maxChars)} 字</span>
          </div>
          <input type="range" class="nlm-range-slider" id="rangeChars" min="10000" max="1000000" step="10000" value="${config.maxChars}">
        </div>

        <div class="nlm-config-item">
          <div class="nlm-range-header">
            <span>建议封顶轮数：</span>
            <span class="nlm-val-badge" id="valTurns">${config.maxTurns} 轮</span>
          </div>
          <input type="range" class="nlm-range-slider" id="rangeTurns" min="5" max="200" step="5" value="${config.maxTurns}">
        </div>
      </div>
    `;

    document.body.appendChild(configPanel);

    configPanel.querySelector('.nlm-config-close-btn').onclick = () => { closeConfigPanel(); };
    
    const btnLoad = configPanel.querySelector('#btnLoadAllHistoryInPanel');
    if (btnLoad) {
      btnLoad.onclick = async () => {
        closeConfigPanel();
        await loadAllHistoryAndRecalculate();
      };
    }

    configPanel.querySelector('#btnArchiveAndClear').onclick = async () => {
      await executeArchiveAndClear();
    };

    const resetOfficialBtn = configPanel.querySelector('#btnResetOfficial');
    if (resetOfficialBtn) {
      resetOfficialBtn.onclick = async () => {
        config.isCustom = false;
        config.maxChars = officialMaxChars || 500000;
        config.colorBase = 'chars';
        config.maxTurns = 50;
        await saveConfig();
        updateUI();
        syncPanelSliders();
      };
    }

    configPanel.querySelectorAll('input[name="nlmColorBase"]').forEach(radio => {
      radio.onchange = async (e) => {
        config.isCustom = true;
        config.colorBase = e.target.value;
        await saveConfig();
        updateUI();
        syncPanelSliders();
      };
    });

    let saveDebounceTimer = null;
    const triggerSave = () => {
      clearTimeout(saveDebounceTimer);
      saveDebounceTimer = setTimeout(async () => {
        await saveConfig();
      }, 200);
    };

    const rangeTurns = configPanel.querySelector('#rangeTurns');
    const valTurns = configPanel.querySelector('#valTurns');
    rangeTurns.oninput = (e) => {
      const val = parseInt(e.target.value, 10);
      valTurns.textContent = `${val} 轮`;
      config.isCustom = true;
      config.maxTurns = val;
      updateUI();
      syncPanelSliders();
      triggerSave();
    };
    rangeTurns.onchange = async (e) => {
      config.isCustom = true;
      config.maxTurns = parseInt(e.target.value, 10);
      await saveConfig();
      updateUI();
      syncPanelSliders();
    };

    const rangeChars = configPanel.querySelector('#rangeChars');
    const valChars = configPanel.querySelector('#valChars');
    rangeChars.oninput = (e) => {
      const val = parseInt(e.target.value, 10);
      valChars.textContent = `${formatCharCount(val)} 字`;
      config.isCustom = true;
      config.maxChars = val;
      updateUI();
      syncPanelSliders();
      triggerSave();
    };
    rangeChars.onchange = async (e) => {
      config.isCustom = true;
      config.maxChars = parseInt(e.target.value, 10);
      await saveConfig();
      updateUI();
      syncPanelSliders();
    };

    setTimeout(() => {
      const handleOutside = (e) => {
        if (configPanel && !configPanel.contains(e.target) && !capsuleEl.contains(e.target)) {
          closeConfigPanel();
          document.removeEventListener('click', handleOutside);
        }
      };
      document.addEventListener('click', handleOutside);
    }, 100);
  }

  /**
   * 初始化入口
   */
  async function init() {
    if (isInitialized) return;
    await loadConfig();
    setupStorageListener();
    createHealthElement();
    updatePositions();
    window.addEventListener('resize', updatePositions);
    updateUI();
    NLM.PanelManager?.register('contextHealth', { close: closeConfigPanel });

    observer = new MutationObserver(() => {
      clearTimeout(observer._timer);
      observer._timer = setTimeout(updateUI, 600);
    });

    const chatArea = document.querySelector('.chat-panel-content, .chat-messages-scroll-container') || document.body;
    observer.observe(chatArea, { childList: true, subtree: true });

    window.addEventListener('popstate', () => setTimeout(updateUI, 500));
    window.addEventListener('hashchange', () => setTimeout(updateUI, 500));

    isInitialized = true;
    console.log(LOG, '对话健康度模块已启动 (全局配置同步已就绪)');
  }

  function destroy() {
    closeConfigPanel();
    NLM.PanelManager?.unregister('contextHealth');
    if (observer) observer.disconnect();
    if (posTimer) clearTimeout(posTimer);
    window.removeEventListener('resize', updatePositions);
    if (healthContainer) healthContainer.remove();
    else if (capsuleEl) capsuleEl.remove();
    healthContainer = null;
    capsuleEl = null;
    isInitialized = false;
  }

  NLM.ContextHealth = { init, destroy, updateUI, executeArchiveAndClear };
})();
