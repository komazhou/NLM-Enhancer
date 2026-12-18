/**
 * NLM Enhancer 官方 AI 用量监控与进度条模块 (Usage Tracker)
 * 在对话输入框下方优雅呈现当前 Gemini Notebook AI 用量进度、重置倒计时与每周限额，
 * 并与官方原生用量面板实时双向关联。
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.UsageTracker = (() => {
  const LOG = '[NLM Enhancer UsageTracker]';

  // Iframe 安全门
  if (window.self !== window.top) {
    return { init() {}, destroy() {}, refresh() {} };
  }

  const isGeminiSite = () => window.location.hostname.includes('gemini.google.com');
  const STORAGE_KEY = isGeminiSite() ? 'geminiCachedUsageData' : 'nlmCachedUsageData';
  const PRIMARY_LABEL = isGeminiSite() ? '5h' : '日';
  const PRIMARY_DEFAULT_RESET = isGeminiSite() ? '5小时重置' : '每日重置';

  let barContainer = null;
  let posTimer = null;
  let dialogObserver = null;
  let isInitialized = false;

  // 内存中缓存的用量数据
  let usageData = {
    currentPercent: 0,
    currentReset: '',
    weeklyPercent: 0,
    weeklyReset: '',
    hasLoaded: false,
    updateTime: 0
  };

  /**
   * 从本地缓存加载已保存的用量数据
   */
  async function loadCachedData() {
    try {
      const result = await chrome.storage.local.get([STORAGE_KEY]);
      if (result && result[STORAGE_KEY]) {
        usageData = Object.assign(usageData, result[STORAGE_KEY]);
        updateBarUI();
      }
    } catch (e) {
      console.warn(LOG, '加载用量缓存失败:', e);
    }
  }

  /**
   * 保存当前用量数据到本地缓存 (带 1000ms 防抖，杜绝并发冲击 Chrome Storage)
   */
  let saveDebounceTimer = null;
  function saveCachedData() {
    if (saveDebounceTimer) clearTimeout(saveDebounceTimer);
    saveDebounceTimer = setTimeout(async () => {
      try {
        await chrome.storage.local.set({ [STORAGE_KEY]: usageData });
      } catch (e) {
        console.warn(LOG, '保存用量缓存失败:', e);
      }
    }, 1000);
  }

  /**
   * 格式化官方重置时间文案（智能去重与多语言兼容）
   */
  function formatResetTime(rawStr, defaultFallback) {
    if (!rawStr) return defaultFallback;
    const clean = rawStr.replace(/^(重置时间|Reset time)[：:]\s*/i, '').trim();
    if (!clean) return defaultFallback;
    if (/重置|reset/i.test(clean)) return clean;
    return `${clean}重置`;
  }

  /**
   * 创建挂载在输入框下方的 Apple 风格胶囊进度条
   */
  function createBarElement() {
    if (barContainer) return;
    barContainer = document.createElement('div');
    barContainer.className = 'nlm-usage-bar-container';
    barContainer.innerHTML = `
      <div class="nlm-usage-capsule" role="button" tabindex="0" title="点击查看账号用量和限额">
        <div class="nlm-usage-pill-icon">⚡</div>
        <span class="nlm-usage-label">${PRIMARY_LABEL}</span>
        <span class="nlm-usage-value">--%</span>
        <div class="nlm-usage-mini-track">
          <div class="nlm-usage-mini-indicator" style="width: 0%;"></div>
        </div>
        <span class="nlm-usage-reset-text">同步中...</span>
        <span class="nlm-usage-divider">·</span>
        <span class="nlm-usage-weekly-label">周</span>
        <span class="nlm-usage-weekly-value">--%</span>
        <div class="nlm-usage-mini-track">
          <div class="nlm-usage-weekly-indicator" style="width: 0%;"></div>
        </div>
        <span class="nlm-usage-weekly-reset-text">每周重置</span>
        <span class="nlm-usage-arrow">›</span>
      </div>
    `;

    barContainer.addEventListener('click', (e) => {
      e.stopPropagation();
      openOfficialUsageDialog();
    });

    document.body.appendChild(barContainer);
    updateBarUI();
  }

  /**
   * 刷新进度条界面的文案与填充长度 (细粒度脏值比对，避免无谓触发 DOM 变更)
   */
  function updateBarUI() {
    if (!barContainer) return;
    const valEl = barContainer.querySelector('.nlm-usage-value');
    const indEl = barContainer.querySelector('.nlm-usage-mini-indicator');
    const resetEl = barContainer.querySelector('.nlm-usage-reset-text');

    const weeklyValEl = barContainer.querySelector('.nlm-usage-weekly-value');
    const weeklyIndEl = barContainer.querySelector('.nlm-usage-weekly-indicator');
    const weeklyResetEl = barContainer.querySelector('.nlm-usage-weekly-reset-text');

    if (!usageData.hasLoaded) {
      if (valEl && valEl.textContent !== '点此查询') valEl.textContent = '点此查询';
      if (indEl && indEl.style.width !== '0%') indEl.style.width = '0%';
      if (resetEl && resetEl.textContent !== PRIMARY_DEFAULT_RESET) resetEl.textContent = PRIMARY_DEFAULT_RESET;
      if (weeklyValEl && weeklyValEl.textContent !== '--%') weeklyValEl.textContent = '--%';
      if (weeklyIndEl && weeklyIndEl.style.width !== '0%') weeklyIndEl.style.width = '0%';
      if (weeklyResetEl && weeklyResetEl.textContent !== '每周重置') weeklyResetEl.textContent = '每周重置';
      return;
    }

    // 1. 日用量数据更新
    const cur = Math.min(Math.max(usageData.currentPercent, 0), 100);
    const curText = `${cur}%`;
    if (valEl && valEl.textContent !== curText) valEl.textContent = curText;
    if (indEl) {
      const curWidth = `${cur}%`;
      if (indEl.style.width !== curWidth) indEl.style.width = curWidth;
      let targetColor = '#0071e3';
      if (cur >= 90) targetColor = '#ef4444';
      else if (cur >= 75) targetColor = '#f59e0b';
      if (indEl.style.backgroundColor !== targetColor) indEl.style.backgroundColor = targetColor;
    }

    if (resetEl) {
      const text = formatResetTime(usageData.currentReset, '今日重置');
      if (resetEl.textContent !== text) resetEl.textContent = text;
    }

    // 2. 周用量数据更新 (进度条 + 重置时间)
    const weekly = Math.min(Math.max(usageData.weeklyPercent, 0), 100);
    const weeklyText = `${weekly}%`;
    if (weeklyValEl && weeklyValEl.textContent !== weeklyText) weeklyValEl.textContent = weeklyText;
    if (weeklyIndEl) {
      const weeklyWidth = `${weekly}%`;
      if (weeklyIndEl.style.width !== weeklyWidth) weeklyIndEl.style.width = weeklyWidth;
      let targetColor = '#0071e3';
      if (weekly >= 90) targetColor = '#ef4444';
      else if (weekly >= 75) targetColor = '#f59e0b';
      if (weeklyIndEl.style.backgroundColor !== targetColor) weeklyIndEl.style.backgroundColor = targetColor;
    }

    if (weeklyResetEl) {
      const text = formatResetTime(usageData.weeklyReset, '每周重置');
      if (weeklyResetEl.textContent !== text) weeklyResetEl.textContent = text;
    }

    // 3. 更新悬停详细浮标提示
    const capsuleEl = barContainer.querySelector('.nlm-usage-capsule');
    if (capsuleEl) {
      capsuleEl.title = `账号用量监控\n• ${PRIMARY_LABEL}用量: ${cur}% (${resetEl?.textContent || PRIMARY_DEFAULT_RESET})\n• 周用量: ${weekly}% (${weeklyResetEl?.textContent || '每周重置'})\n点击打开用量与限额面板`;
    }
  }

  /**
   * 持续动态校准用量条位置（居中悬浮在输入框正下方，带坐标脏值比对）
   */
  let lastTrackerTop = -1;
  let lastTrackerLeft = -1;
  let lastTrackerDisplay = '';

  function updatePosition() {
    if (barContainer) {
      const container = NLM.DOM.findChatInputContainer();
      if (container) {
        const rect = container.getBoundingClientRect();
        if (rect.width > 0 && rect.top > 0) {
          const topPos = Math.round(rect.bottom);
          const leftPos = Math.round(rect.left);
          if (lastTrackerDisplay !== 'flex') {
            barContainer.style.display = 'flex';
            lastTrackerDisplay = 'flex';
          }
          if (lastTrackerTop !== topPos) {
            barContainer.style.top = `${topPos}px`;
            lastTrackerTop = topPos;
          }
          if (lastTrackerLeft !== leftPos) {
            barContainer.style.left = `${leftPos}px`;
            lastTrackerLeft = leftPos;
          }
          // 物理级宽度限制：单侧胶囊绝不超过输入框宽度的 48%，与右侧对称
          const maxAllowed = Math.round(rect.width * 0.48);
          barContainer.style.maxWidth = `${maxAllowed}px`;
        } else if (lastTrackerDisplay !== 'none') {
          barContainer.style.display = 'none';
          lastTrackerDisplay = 'none';
        }
      } else if (lastTrackerDisplay !== 'none') {
        barContainer.style.display = 'none';
        lastTrackerDisplay = 'none';
      }
    }
    posTimer = setTimeout(updatePosition, 350);
  }

  /**
   * 精确查找顶部导航栏中的“设置”按钮
   */
  function findSettingsButton() {
    const candidates = Array.from(document.querySelectorAll('header button, .header button, nav button, side-navigation-v2 button, button, [role="button"]'));
    for (const btn of candidates) {
      if (btn.offsetWidth === 0 || btn.offsetHeight === 0) continue;
      const rect = btn.getBoundingClientRect();
      // NLM 在顶部导航栏 (y < 120)，Gemini 设置按钮常在侧边栏底部或顶部
      if (!isGeminiSite() && (rect.top > 120 || rect.bottom <= 0)) continue;

      const text = (btn.textContent || '').trim();
      const aria = (btn.getAttribute('aria-label') || '').toLowerCase();
      const tooltip = (btn.getAttribute('mattooltip') || '').toLowerCase();
      const icon = btn.querySelector('mat-icon');
      const iconText = icon ? (icon.textContent || '').trim().toLowerCase() : '';

      if (
        iconText === 'settings' || iconText === 'tune' ||
        text === '设置' || text.startsWith('设置') || text.toLowerCase().startsWith('settings') ||
        aria.includes('设置') || aria.includes('setting') ||
        tooltip.includes('设置') || tooltip.includes('setting')
      ) {
        return btn;
      }
    }
    return null;
  }

  /**
   * 在弹出的 Material 菜单中精准查找“用量”项，严格黑名单剔除“帮助”与“反馈”等任何外链
   */
  function findUsageMenuItem() {
    const menuPanels = document.querySelectorAll('.cdk-overlay-pane, .mat-mdc-menu-panel, [role="menu"]');
    for (const panel of menuPanels) {
      const items = panel.querySelectorAll('accessibility-button button, button[role="menuitem"], [role="menuitem"], button');
      for (const item of items) {
        if (item.offsetWidth === 0 && item.offsetHeight === 0) continue;
        const id = (item.id || '').toUpperCase();
        const aria = (item.getAttribute('aria-label') || '').toLowerCase();
        const text = (item.textContent || '').trim();
        const icon = item.querySelector('mat-icon');
        const iconText = icon ? (icon.textContent || '').trim().toLowerCase() : '';

        // 严苛黑名单：绝不匹配帮助、反馈、Discord、许可、水印、模式、语言、管理订阅等外链
        if (
          id === 'HELP' || id === 'FEEDBACK' || id === 'DISCORD' || id === 'LICENSES' || id === 'UPGRADE_OR_MANAGE_PLUS' ||
          text.includes('帮助') || text.toLowerCase().includes('help') ||
          text.includes('反馈') || text.toLowerCase().includes('feedback') ||
          text.includes('水印') || text.toLowerCase().includes('watermark') ||
          text.includes('模式') || text.toLowerCase().includes('mode') ||
          text.includes('语言') || text.toLowerCase().includes('language') ||
          text.includes('许可') || text.toLowerCase().includes('license') ||
          text.includes('订阅') || text.toLowerCase().includes('manage') ||
          aria.includes('帮助') || aria.includes('help') ||
          aria.includes('反馈') || aria.includes('feedback')
        ) {
          continue;
        }

        // 精准白名单匹配：带有“用量”标识或 data_usage 图标
        if (
          aria.includes('用量') || aria.includes('usage') ||
          iconText === 'data_usage' ||
          text.includes('用量') || text.toLowerCase().includes('usage')
        ) {
          return item;
        }
      }
    }
    return null;
  }

  /**
   * 抓取官方用量对话框内的数据 (带严密脏值比对与死循环熔断)
   */
  function scrapeUsageDialog(dialogEl) {
    try {
      if (!dialogEl) return;
      const currentBox = dialogEl.querySelector('.current-usage-box, .usage-box:first-child');
      const weeklyBox = dialogEl.querySelector('.weekly-usage-box, .usage-box:nth-child(2)');

      let newCurrentPercent = usageData.currentPercent;
      let newCurrentReset = usageData.currentReset;
      let newWeeklyPercent = usageData.weeklyPercent;
      let newWeeklyReset = usageData.weeklyReset;
      let foundAny = false;

      if (currentBox) {
        const pctEl = currentBox.querySelector('.usage-percentage');
        const resetEl = currentBox.querySelector('.usage-reset');
        const progEl = currentBox.querySelector('[role="progressbar"], .custom-progress-bar-track');
        const indEl = currentBox.querySelector('.custom-progress-bar-indicator');

        // 策略 1：从 .usage-percentage 提取文本 (如 "已使用 1%", "1% used")
        if (pctEl) {
          const match = pctEl.textContent.match(/(\d+)%/);
          if (match) {
            newCurrentPercent = parseInt(match[1], 10);
            foundAny = true;
          }
        }
        // 策略 2：从 aria-valuenow 提取
        if (!foundAny && progEl && progEl.hasAttribute('aria-valuenow')) {
          const val = parseInt(progEl.getAttribute('aria-valuenow'), 10);
          if (!isNaN(val)) {
            newCurrentPercent = val;
            foundAny = true;
          }
        }
        // 策略 3：从 inline-size / width 样式提取
        if (!foundAny && indEl) {
          const wMatch = (indEl.style.inlineSize || indEl.style.width || '').match(/(\d+)%/);
          if (wMatch) {
            newCurrentPercent = parseInt(wMatch[1], 10);
            foundAny = true;
          }
        }

        if (resetEl) {
          newCurrentReset = resetEl.textContent.trim();
          foundAny = true;
        }
      }

      if (weeklyBox) {
        const pctEl = weeklyBox.querySelector('.usage-percentage');
        const resetEl = weeklyBox.querySelector('.usage-reset');
        const progEl = weeklyBox.querySelector('[role="progressbar"], .custom-progress-bar-track');
        const indEl = weeklyBox.querySelector('.custom-progress-bar-indicator');

        if (pctEl) {
          const match = pctEl.textContent.match(/(\d+)%/);
          if (match) {
            newWeeklyPercent = parseInt(match[1], 10);
            foundAny = true;
          }
        } else if (progEl && progEl.hasAttribute('aria-valuenow')) {
          const val = parseInt(progEl.getAttribute('aria-valuenow'), 10);
          if (!isNaN(val)) {
            newWeeklyPercent = val;
            foundAny = true;
          }
        } else if (indEl) {
          const wMatch = (indEl.style.inlineSize || indEl.style.width || '').match(/(\d+)%/);
          if (wMatch) {
            newWeeklyPercent = parseInt(wMatch[1], 10);
            foundAny = true;
          }
        }

        if (resetEl) {
          newWeeklyReset = resetEl.textContent.trim();
          foundAny = true;
        }
      }

      if (!foundAny && isGeminiSite()) {
        // Gemini 通用启发式回退：匹配用量面板中两个带百分比与进度条的卡片（5小时 / 每周）
        const bars = Array.from(dialogEl.querySelectorAll('[role="progressbar"], mat-progress-bar'));
        const pcts = [];
        bars.forEach((bar) => {
          const val = parseInt(bar.getAttribute('aria-valuenow') || '', 10);
          if (!isNaN(val)) {
            const card = bar.closest('section, .usage-card, .limit-item, div') || bar.parentElement;
            const txt = (card?.textContent || '').trim();
            const resetMatch = txt.match(/(?:重置时间|Resets?|重置)[：:\s]*([^\n·]+)/i);
            pcts.push({ pct: val, reset: resetMatch ? resetMatch[1].trim() : '' });
          }
        });
        if (pcts.length >= 1) {
          newCurrentPercent = pcts[0].pct;
          if (pcts[0].reset) newCurrentReset = pcts[0].reset;
          foundAny = true;
        }
        if (pcts.length >= 2) {
          newWeeklyPercent = pcts[1].pct;
          if (pcts[1].reset) newWeeklyReset = pcts[1].reset;
        }
      }

      if (!foundAny) return;

      // 核心熔断：脏值比对！只有当数据真正发生改变时才更新 UI 和触发存储，彻底阻断自激死循环！
      const isChanged = (
        newCurrentPercent !== usageData.currentPercent ||
        newWeeklyPercent !== usageData.weeklyPercent ||
        newCurrentReset !== usageData.currentReset ||
        newWeeklyReset !== usageData.weeklyReset ||
        !usageData.hasLoaded
      );

      if (isChanged) {
        usageData.currentPercent = newCurrentPercent;
        usageData.weeklyPercent = newWeeklyPercent;
        usageData.currentReset = newCurrentReset;
        usageData.weeklyReset = newWeeklyReset;
        usageData.hasLoaded = true;
        usageData.updateTime = Date.now();
        updateBarUI();
        saveCachedData();
        console.log(LOG, '✅ 成功抓取并同步官方用量数据:', usageData);
      }
    } catch (e) {
      console.warn(LOG, '解析官方用量失败:', e);
    }
  }

  /**
   * 模拟呼出官方用量对话框（高可靠防误触）
   */
  let isOpeningDialog = false;
  function openOfficialUsageDialog() {
    if (isOpeningDialog) return;

    // 1. 如果对话框已在 DOM 中且可见
    const existing = document.querySelector('base-dialog[title*="用量"], .usage-limits-content');
    if (existing && existing.offsetWidth > 0) {
      scrapeUsageDialog(existing);
      return;
    }

    const resetEl = barContainer?.querySelector('.nlm-usage-reset-text');
    if (resetEl) resetEl.textContent = '同步中...';
    const weeklyResetEl = barContainer?.querySelector('.nlm-usage-weekly-reset-text');
    if (weeklyResetEl) weeklyResetEl.textContent = '同步中...';

    // 2. 如果菜单已经处于打开状态，直接查找用量菜单项
    let usageItem = findUsageMenuItem();
    if (usageItem) {
      usageItem.click();
      return;
    }

    // 3. 点击顶部“设置”按钮唤出菜单
    const settingsBtn = findSettingsButton();
    if (!settingsBtn) {
      console.warn(LOG, '未找到顶部设置按钮');
      if (resetEl) resetEl.textContent = '未找到设置';
      if (weeklyResetEl) weeklyResetEl.textContent = '未找到设置';
      return;
    }

    isOpeningDialog = true;
    settingsBtn.click();

    // 4. 轮询等待 Material 菜单渲染（间隔 100ms，降低 CPU 冲击，最多 1.5 秒）
    const startTime = Date.now();
    const pollInterval = setInterval(() => {
      usageItem = findUsageMenuItem();
      if (usageItem) {
        clearInterval(pollInterval);
        isOpeningDialog = false;
        usageItem.click();
        console.log(LOG, '✅ 成功点击官方“用量”菜单项');
      } else if (Date.now() - startTime > 1500) {
        clearInterval(pollInterval);
        isOpeningDialog = false;
        console.warn(LOG, '等待官方“用量”菜单超时');
        if (resetEl) resetEl.textContent = '同步超时';
        if (weeklyResetEl) weeklyResetEl.textContent = '请重试';
      }
    }, 100);
  }

  /**
   * 监听全局 DOM 变化，自动抓取官方用量对话框 (带防抖与容器过滤)
   */
  let observerDebounce = null;
  function setupObserver() {
    if (dialogObserver) return;
    dialogObserver = new MutationObserver((mutations) => {
      // 快速短路：如果变更全部发生在本插件自身的 barContainer 内部，直接忽略！
      if (barContainer) {
        let onlyBarContainer = true;
        for (const m of mutations) {
          if (m.target !== barContainer && !barContainer.contains(m.target)) {
            onlyBarContainer = false;
            break;
          }
        }
        if (onlyBarContainer) return;
      }

      if (observerDebounce) clearTimeout(observerDebounce);
      observerDebounce = setTimeout(() => {
        const dialog = document.querySelector('base-dialog[title*="用量"], .usage-limits-content, .current-usage-box');
        if (dialog && dialog.offsetWidth > 0) {
          scrapeUsageDialog(dialog);
        }
      }, 300);
    });
    dialogObserver.observe(document.body, { childList: true, subtree: true });

    // 跨标签页数据同步
    if (chrome.storage && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener((changes) => {
        if (changes[STORAGE_KEY] && changes[STORAGE_KEY].newValue) {
          usageData = Object.assign(usageData, changes[STORAGE_KEY].newValue);
          updateBarUI();
        }
      });
    }
  }

  /**
   * 初始化模块
   */
  async function init() {
    if (isInitialized) return;
    await loadCachedData();
    createBarElement();
    updatePosition();
    window.addEventListener('resize', updatePosition);
    setupObserver();
    isInitialized = true;
    console.log(LOG, '✅ 官方 AI 用量监控进度条已成功挂载 (高性能防死循环版本)');
  }

  /**
   * 销毁模块
   */
  function destroy() {
    if (barContainer) barContainer.remove();
    barContainer = null;
    if (posTimer) clearTimeout(posTimer);
    window.removeEventListener('resize', updatePosition);
    if (observerDebounce) clearTimeout(observerDebounce);
    if (saveDebounceTimer) clearTimeout(saveDebounceTimer);
    if (dialogObserver) {
      dialogObserver.disconnect();
      dialogObserver = null;
    }
    isInitialized = false;
  }

  return { init, destroy, refresh: openOfficialUsageDialog };
})();

