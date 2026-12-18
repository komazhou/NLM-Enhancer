/**
 * Gemini Dual-Side Usage Bar (Gemini 5h/周限额双侧防遮挡指示条 + /usage 静默同步)
 * 职责：
 * 1. 对话/首页：在输入框下方左右两侧分别展示 5h 与周限额单行胶囊，中间完全留空避免遮挡免责声明或对话/任务切换；
 * 2. 刷新按钮采用纯图标（无“点此查询”冗字），点击后通过后台静默标签页抓取 /usage 并即时同步到所有 Gemini 标签页；
 * 3. 在 /usage 页面自动解析当前用量（5h）与每周限额百分比及重置时间并持久化缓存。
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.GeminiUsageBar = (() => {
  if (window.self !== window.top) {
    return { init() {}, destroy() {}, refresh() {} };
  }

  const STORAGE_KEY = 'geminiCachedUsageData';
  const STALE_MS = 10 * 60 * 1000;          // 10 分钟定时自动刷新周期
  const POST_SEND_COOLDOWN_MS = 3 * 60 * 1000; // 发送后自动刷新冷却（3 分钟内最多触发一次）
  const REFRESH_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg>`;

  let leftPill = null;
  let rightPill = null;
  let posTimer = null;
  let autoRefreshTimer = null;
  let postSendTimer = null;
  let usageObserver = null;
  let scrapeDebounce = null;
  let scrapePollTimer = null;
  let syncFallbackTimer = null;
  let storageListener = null;
  let visibilityHandler = null;
  let sendDetectClickHandler = null;
  let sendDetectKeyHandler = null;
  let isInitialized = false;
  let isSyncing = false;
  let autoSyncTriggered = false;
  let lastPath = '';

  let usageData = {
    currentPercent: null,
    currentReset: '',
    weeklyPercent: null,
    weeklyReset: '',
    hasLoaded: false,
    updateTime: 0
  };

  function getAccountPrefix() {
    const m = window.location.pathname.match(/^\/u\/\d+/);
    return m ? m[0] : '';
  }

  function isUsagePage() {
    return /\/usage(?:\/|$)/.test(window.location.pathname);
  }

  function formatCompactReset(raw) {
    if (!raw) return '';
    let s = String(raw)
      .replace(/^(重置时间|Reset time|Resets?)[：:\s]*/i, '')
      .replace(/重置$/g, '')
      .trim();
    s = s.replace(/(\d{1,2})月(\d{1,2})日\s*/, '$1/$2 ');
    return s.length > 14 ? s.slice(0, 14) : s;
  }

  function parseResetTargetMs(raw, refUpdateTime) {
    if (!raw) return null;
    const s = String(raw).trim();
    const now = new Date();
    const ref = refUpdateTime ? new Date(refUpdateTime) : now;

    // 匹配 HH:MM（可选 上午/下午/AM/PM 及可选 M月D日）
    const tm = s.match(/(?:(\d{1,2})\s*[月\/-]\s*(\d{1,2})\s*日?\s*)?(上午|下午|AM|PM)?\s*(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
    if (!tm) return null;

    let hour = parseInt(tm[4], 10);
    const minute = parseInt(tm[5], 10);
    if (hour > 23 || minute > 59) return null;

    const meridiem = (tm[3] || tm[6] || '').toUpperCase();
    if ((meridiem === 'PM' || meridiem === '下午') && hour < 12) hour += 12;
    if ((meridiem === 'AM' || meridiem === '上午') && hour === 12) hour = 0;

    const target = new Date(ref.getTime());
    if (tm[1] && tm[2]) {
      const month = parseInt(tm[1], 10) - 1;
      const day = parseInt(tm[2], 10);
      target.setMonth(month, day);
    }
    target.setHours(hour, minute, 0, 0);

    // 若未标明日期且目标时刻早于上次同步时间，说明跨零点为次日
    if (!tm[1] && target.getTime() <= ref.getTime() - 60 * 1000) {
      target.setDate(target.getDate() + 1);
    }
    return target.getTime();
  }

  function formatCountdown(raw, refUpdateTime) {
    const targetMs = parseResetTargetMs(raw, refUpdateTime);
    if (targetMs === null) return formatCompactReset(raw);
    const diffMs = targetMs - Date.now();
    if (diffMs <= 0) return '已重置';
    const totalMin = Math.ceil(diffMs / 60000);
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    if (h >= 24) {
      const d = Math.floor(h / 24);
      const remH = h % 24;
      return remH > 0 ? `${d}d${remH}h` : `${d}d`;
    }
    if (h > 0) return m > 0 ? `${h}h${m}m` : `${h}h`;
    return `${Math.max(1, m)}m`;
  }

  function getBarColor(pct) {
    if (pct >= 90) return '#ef4444';
    if (pct >= 75) return '#f59e0b';
    return '#1a73e8';
  }

  function collectTextWithShadow(root) {
    if (!root) return '';
    const chunks = [];
    const walk = (node) => {
      if (!node) return;
      if (node.nodeType === Node.TEXT_NODE) {
        const t = node.textContent?.trim();
        if (t) chunks.push(t);
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const tag = node.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT') return;
      if (node.shadowRoot) {
        for (const child of node.shadowRoot.childNodes) walk(child);
      }
      for (const child of node.childNodes) walk(child);
    };
    walk(root);
    return chunks.join('\n');
  }

  function extractChunkMetrics(chunk) {
    if (!chunk) return { pct: null, reset: '' };
    const pm = chunk.match(/(?:已使用|已用|Used)?\s*(\d{1,3})\s*%/i);
    const pct = pm ? Math.min(100, Math.max(0, parseInt(pm[1], 10))) : null;
    const rm = chunk.match(
      /(?:重置时间|重置時間|Reset time|Resets?(?:\s+at|\s+on)?)[：:\s]*([^\n\r%]{2,32}?)(?=\s*(?:\d{1,3}\s*%|已使用|已用|Used|每周|每週|Weekly|使用\s*AI|用量设置|Upgrade|Usage settings|$))/i
    );
    const reset = rm ? rm[1].trim() : '';
    return { pct, reset };
  }

  function parseUsageText(rawText) {
    if (!rawText) return { cur: { pct: null, reset: '' }, wk: { pct: null, reset: '' } };
    const text = String(rawText).replace(/\u00a0/g, ' ');
    const curMatch = text.match(/(?:当前用量|當前用量|Current usage|5[\s-]?hour(?:\s+usage|\s+limit)?)/i);
    const wkMatch = text.match(/(?:每周限额|每週限額|Weekly limit|Weekly usage)/i);

    let cur = { pct: null, reset: '' };
    let wk = { pct: null, reset: '' };

    if (curMatch) {
      const start = curMatch.index;
      const end = wkMatch && wkMatch.index > start ? wkMatch.index : start + 260;
      cur = extractChunkMetrics(text.slice(start, end));
    }
    if (wkMatch) {
      const start = wkMatch.index;
      const tail = text.slice(start, start + 260);
      const stopMatch = tail.match(/(?:使用\s*AI|用量设置|Upgrade|Usage settings)/i);
      const wkChunk = stopMatch ? tail.slice(0, stopMatch.index) : tail;
      wk = extractChunkMetrics(wkChunk);
    }
    return { cur, wk };
  }

  function scrapeUsagePage() {
    const body = document.body;
    if (!body) return false;

    const candidates = [body.innerText || '', collectTextWithShadow(body), body.textContent || ''];
    let cur = { pct: null, reset: '' };
    let wk = { pct: null, reset: '' };

    for (const text of candidates) {
      const parsed = parseUsageText(text);
      if (cur.pct === null && parsed.cur.pct !== null) cur.pct = parsed.cur.pct;
      if (!cur.reset && parsed.cur.reset) cur.reset = parsed.cur.reset;
      if (wk.pct === null && parsed.wk.pct !== null) wk.pct = parsed.wk.pct;
      if (!wk.reset && parsed.wk.reset) wk.reset = parsed.wk.reset;
      if (cur.pct !== null && wk.pct !== null) break;
    }

    // 兜底：若文本结构变化，尝试从原生 progressbar 读取百分比
    if (cur.pct === null && wk.pct === null) {
      const bars = Array.from(document.querySelectorAll('[role="progressbar"][aria-valuenow], mat-progress-bar[aria-valuenow]'))
        .map((el) => parseFloat(el.getAttribute('aria-valuenow')))
        .filter((v) => Number.isFinite(v) && v >= 0 && v <= 100);
      if (bars.length > 0) cur.pct = Math.round(bars[0]);
      if (bars.length > 1) wk.pct = Math.round(bars[1]);
    }

    if (cur.pct === null && wk.pct === null) return false;

    const next = {
      currentPercent: cur.pct !== null ? cur.pct : usageData.currentPercent,
      currentReset: cur.reset || usageData.currentReset,
      weeklyPercent: wk.pct !== null ? wk.pct : usageData.weeklyPercent,
      weeklyReset: wk.reset || usageData.weeklyReset,
      hasLoaded: true,
      updateTime: Date.now()
    };

    usageData = next;
    chrome.storage.local.set({ [STORAGE_KEY]: next });
    console.log('[NLM GeminiUsage] 已抓取真实用量:', next);
    try {
      chrome.runtime.sendMessage({ action: 'NLM_GEMINI_USAGE_SYNCED' });
    } catch (_) {}
    return true;
  }

  function stopUsagePageScraper() {
    if (scrapeDebounce) { clearTimeout(scrapeDebounce); scrapeDebounce = null; }
    if (scrapePollTimer) { clearTimeout(scrapePollTimer); scrapePollTimer = null; }
    if (usageObserver) { usageObserver.disconnect(); usageObserver = null; }
  }

  function startUsagePageScraper() {
    stopUsagePageScraper();
    let attempts = 0;
    const maxAttempts = 28; // 最多轮询 14s，适配后台标签页限频

    const tryScrape = () => {
      if (scrapeUsagePage()) {
        stopUsagePageScraper();
        return true;
      }
      return false;
    };

    const poll = () => {
      attempts += 1;
      if (tryScrape()) return;
      if (attempts >= maxAttempts) {
        console.warn('[NLM GeminiUsage] /usage 页面超时未解析到用量文本，预览:', (document.body?.textContent || '').slice(0, 200));
        stopUsagePageScraper();
        return;
      }
      scrapePollTimer = setTimeout(poll, 500);
    };

    usageObserver = new MutationObserver(() => {
      if (scrapeDebounce) clearTimeout(scrapeDebounce);
      scrapeDebounce = setTimeout(tryScrape, 250);
    });
    usageObserver.observe(document.body, { childList: true, subtree: true, characterData: true });
    scrapePollTimer = setTimeout(poll, 400);
  }

  function triggerSilentSync() {
    if (isSyncing) return;
    isSyncing = true;
    leftPill?.querySelector('.nlm-gu-refresh')?.classList.add('is-syncing');
    if (syncFallbackTimer) clearTimeout(syncFallbackTimer);
    syncFallbackTimer = setTimeout(() => {
      isSyncing = false;
      leftPill?.querySelector('.nlm-gu-refresh')?.classList.remove('is-syncing');
    }, 15500);
    try {
      chrome.runtime.sendMessage(
        { action: 'NLM_SYNC_GEMINI_USAGE', accountPrefix: getAccountPrefix() },
        (resp) => {
          if (chrome.runtime.lastError || resp?.success === false) {
            clearTimeout(syncFallbackTimer);
            isSyncing = false;
            leftPill?.querySelector('.nlm-gu-refresh')?.classList.remove('is-syncing');
          }
        }
      );
    } catch (_) {
      clearTimeout(syncFallbackTimer);
      isSyncing = false;
      leftPill?.querySelector('.nlm-gu-refresh')?.classList.remove('is-syncing');
    }
  }

  function openUsagePage() {
    window.open(`https://gemini.google.com${getAccountPrefix()}/usage`, '_blank', 'noopener');
  }

  function createPills() {
    if (!leftPill) {
      leftPill = document.createElement('div');
      leftPill.className = 'nlm-gu-pill nlm-gu-left';
      leftPill.innerHTML = `
        <span class="nlm-gu-icon">⚡</span>
        <span class="nlm-gu-label">5h</span>
        <span class="nlm-gu-val">--%</span>
        <span class="nlm-gu-track"><span class="nlm-gu-fill" style="width:0%"></span></span>
        <span class="nlm-gu-reset"></span>
        <button type="button" class="nlm-gu-refresh" title="同步最新用量">${REFRESH_SVG}</button>
      `;
      leftPill.querySelector('.nlm-gu-refresh').addEventListener('click', (e) => {
        e.stopPropagation();
        triggerSilentSync();
      });
      leftPill.addEventListener('click', openUsagePage);
      document.body.appendChild(leftPill);
    }

    if (!rightPill) {
      rightPill = document.createElement('div');
      rightPill.className = 'nlm-gu-pill nlm-gu-right';
      rightPill.innerHTML = `
        <span class="nlm-gu-label">周</span>
        <span class="nlm-gu-val">--%</span>
        <span class="nlm-gu-track"><span class="nlm-gu-fill" style="width:0%"></span></span>
        <span class="nlm-gu-reset"></span>
      `;
      rightPill.addEventListener('click', openUsagePage);
      document.body.appendChild(rightPill);
    }
    updateUI();
  }

  function updateUI() {
    if (!leftPill || !rightPill) return;
    const curPct = usageData.hasLoaded && usageData.currentPercent !== null ? usageData.currentPercent : null;
    const wkPct = usageData.hasLoaded && usageData.weeklyPercent !== null ? usageData.weeklyPercent : null;

    const lVal = leftPill.querySelector('.nlm-gu-val');
    const lFill = leftPill.querySelector('.nlm-gu-fill');
    const lReset = leftPill.querySelector('.nlm-gu-reset');
    if (curPct !== null) {
      lVal.textContent = `${curPct}%`;
      lFill.style.width = `${curPct}%`;
      lFill.style.minWidth = curPct > 0 ? '3px' : '0';
      lFill.style.backgroundColor = getBarColor(curPct);
      lReset.textContent = formatCountdown(usageData.currentReset, usageData.updateTime);
    } else {
      lVal.textContent = '--%';
      lFill.style.width = '0%';
      lFill.style.minWidth = '0';
      lReset.textContent = '';
    }
    const syncTimeStr = usageData.updateTime
      ? new Date(usageData.updateTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      : '';
    const autoHint = syncTimeStr ? `\n上次同步：${syncTimeStr}（每10分钟及发问后自动刷新）` : '\n每10分钟及发问后自动刷新';
    const curCountdown = usageData.currentReset ? formatCountdown(usageData.currentReset, usageData.updateTime) : '';
    const curResetTip = usageData.currentReset
      ? `（约 ${curCountdown} 后恢复 · 原定时点 ${usageData.currentReset}）`
      : '';

    leftPill.title = curPct !== null
      ? `当前 5h 用量：${curPct}%${curResetTip}${autoHint}\n点击打开用量页，点击刷新图标立即同步`
      : '点击刷新图标同步 Gemini 用量，或点击打开用量页';

    const rVal = rightPill.querySelector('.nlm-gu-val');
    const rFill = rightPill.querySelector('.nlm-gu-fill');
    const rReset = rightPill.querySelector('.nlm-gu-reset');
    if (wkPct !== null) {
      rVal.textContent = `${wkPct}%`;
      rFill.style.width = `${wkPct}%`;
      rFill.style.minWidth = wkPct > 0 ? '3px' : '0';
      rFill.style.backgroundColor = getBarColor(wkPct);
      rReset.textContent = formatCompactReset(usageData.weeklyReset);
    } else {
      rVal.textContent = '--%';
      rFill.style.width = '0%';
      rFill.style.minWidth = '0';
      rReset.textContent = '';
    }
    rightPill.title = wkPct !== null
      ? `每周限额：${wkPct}%${usageData.weeklyReset ? `（重置：${usageData.weeklyReset}）` : ''}\n点击打开用量页`
      : '点击打开 Gemini 用量页';
  }

  function updatePosition() {
    if (!leftPill || !rightPill) return;

    // 监听 SPA 路由切换：从对话页进入 /usage 时自动抓取并隐藏胶囊
    const currentPath = window.location.pathname;
    if (currentPath !== lastPath) {
      lastPath = currentPath;
      if (isUsagePage()) {
        leftPill.style.display = 'none';
        rightPill.style.display = 'none';
        startUsagePageScraper();
        posTimer = setTimeout(updatePosition, 500);
        return;
      }
      stopUsagePageScraper();
    }
    if (isUsagePage()) {
      leftPill.style.display = 'none';
      rightPill.style.display = 'none';
      posTimer = setTimeout(updatePosition, 500);
      return;
    }

    // 统一走 NLM.DOM.findChatInputContainer()，在搜索弹窗/对话框打开时自动隐藏防遮挡
    const container = NLM.DOM?.findChatInputContainer?.();
    if (!container) {
      leftPill.style.display = 'none';
      rightPill.style.display = 'none';
      posTimer = setTimeout(updatePosition, 350);
      return;
    }

    const rect = container.getBoundingClientRect();
    if (rect.width < 120 || rect.bottom <= 0) {
      leftPill.style.display = 'none';
      rightPill.style.display = 'none';
      posTimer = setTimeout(updatePosition, 400);
      return;
    }

    leftPill.style.display = 'inline-flex';
    rightPill.style.display = 'inline-flex';

    // 根据输入框宽度动态收缩，确保中间留出 >= 260px 给官方免责声明与「对话/任务」切换条
    const compact = rect.width < 660;
    const mini = rect.width < 460;
    leftPill.classList.toggle('nlm-gu-compact', compact);
    rightPill.classList.toggle('nlm-gu-compact', compact);
    leftPill.classList.toggle('nlm-gu-mini', mini);
    rightPill.classList.toggle('nlm-gu-mini', mini);

    const topPx = Math.min(Math.round(rect.bottom + 5), window.innerHeight - 26);
    const leftPx = Math.max(8, Math.round(rect.left + 8));
    const rightPx = Math.max(8, Math.round(window.innerWidth - rect.right + 8));

    leftPill.style.top = `${topPx}px`;
    leftPill.style.left = `${leftPx}px`;
    rightPill.style.top = `${topPx}px`;
    rightPill.style.right = `${rightPx}px`;

    posTimer = setTimeout(updatePosition, 400);
  }

  async function init() {
    if (isInitialized) return;
    isInitialized = true;

    const stored = await chrome.storage.local.get([STORAGE_KEY]);
    if (stored?.[STORAGE_KEY]) {
      usageData = Object.assign(usageData, stored[STORAGE_KEY]);
    }

    if (isUsagePage()) {
      startUsagePageScraper();
      return;
    }

    createPills();
    updatePosition();
    window.addEventListener('resize', updatePosition);

    storageListener = (changes, area) => {
      if (area === 'local' && changes[STORAGE_KEY]?.newValue) {
        usageData = Object.assign(usageData, changes[STORAGE_KEY].newValue);
        if (syncFallbackTimer) { clearTimeout(syncFallbackTimer); syncFallbackTimer = null; }
        isSyncing = false;
        leftPill?.querySelector('.nlm-gu-refresh')?.classList.remove('is-syncing');
        updateUI();
      }
    };
    chrome.storage.onChanged.addListener(storageListener);

    const isStale = !usageData.hasLoaded || (Date.now() - (usageData.updateTime || 0) > STALE_MS);
    if (isStale && !autoSyncTriggered) {
      autoSyncTriggered = true;
      setTimeout(triggerSilentSync, 1500);
    }

    // 定时自动刷新（每 30 秒更新一次倒计时显示；每 10 分钟检查一次后台同步，多标签自动去重）
    const scheduleAutoRefresh = () => {
      if (!isInitialized) return;
      autoRefreshTimer = setTimeout(() => {
        if (!isInitialized) return;
        if (!isUsagePage()) updateUI();
        const elapsed = Date.now() - (usageData.updateTime || 0);
        if (document.visibilityState === 'visible' && !isUsagePage() && elapsed >= STALE_MS) {
          triggerSilentSync();
        }
        scheduleAutoRefresh();
      }, 30 * 1000);
    };
    scheduleAutoRefresh();

    // 切回标签页时若数据已过期则自动补刷一次
    visibilityHandler = () => {
      if (document.visibilityState === 'visible' && !isUsagePage()) {
        const elapsed = Date.now() - (usageData.updateTime || 0);
        if (elapsed >= STALE_MS) triggerSilentSync();
      }
    };
    document.addEventListener('visibilitychange', visibilityHandler);

    // 发送提问后延迟 25 秒静默刷新一次（3 分钟冷却防频繁开后台标签）
    const schedulePostSendSync = () => {
      if (isUsagePage() || NLM.Adapters?.Gemini?.isChatPage?.() === false) return;
      if (Date.now() - (usageData.updateTime || 0) < POST_SEND_COOLDOWN_MS) return;
      if (postSendTimer) clearTimeout(postSendTimer);
      postSendTimer = setTimeout(() => {
        if (isInitialized && document.visibilityState === 'visible' && Date.now() - (usageData.updateTime || 0) >= POST_SEND_COOLDOWN_MS) {
          triggerSilentSync();
        }
      }, 25000);
    };
    sendDetectClickHandler = (e) => {
      const btn = e.target?.closest?.('button.send-button, button[aria-label*="Send"], button[aria-label*="发送"], [data-send-button]');
      if (btn) schedulePostSendSync();
    };
    sendDetectKeyHandler = (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        const inEditor = e.target?.closest?.('rich-textarea, .input-area-container, textarea');
        if (inEditor) schedulePostSendSync();
      }
    };
    document.addEventListener('click', sendDetectClickHandler, true);
    document.addEventListener('keydown', sendDetectKeyHandler, true);
  }

  function destroy() {
    if (posTimer) clearTimeout(posTimer);
    if (autoRefreshTimer) clearTimeout(autoRefreshTimer);
    if (postSendTimer) clearTimeout(postSendTimer);
    if (syncFallbackTimer) clearTimeout(syncFallbackTimer);
    stopUsagePageScraper();
    if (storageListener) {
      chrome.storage.onChanged.removeListener(storageListener);
      storageListener = null;
    }
    if (visibilityHandler) {
      document.removeEventListener('visibilitychange', visibilityHandler);
      visibilityHandler = null;
    }
    if (sendDetectClickHandler) {
      document.removeEventListener('click', sendDetectClickHandler, true);
      sendDetectClickHandler = null;
    }
    if (sendDetectKeyHandler) {
      document.removeEventListener('keydown', sendDetectKeyHandler, true);
      sendDetectKeyHandler = null;
    }
    window.removeEventListener('resize', updatePosition);
    leftPill?.remove();
    rightPill?.remove();
    leftPill = null;
    rightPill = null;
    posTimer = null;
    autoRefreshTimer = null;
    postSendTimer = null;
    syncFallbackTimer = null;
    lastPath = '';
    isInitialized = false;
  }

  return { init, destroy, refresh: triggerSilentSync };
})();
