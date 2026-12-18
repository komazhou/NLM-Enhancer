/**
 * Gemini Title Layout Submodule (Gemini 顶部悬浮标题栏位置与防侵占几何计算)
 * 职责：
 * 1. 探测侧边栏右分界线位置 (getRedLineX)，跟随侧边栏展开/收起；
 * 2. 探测中间正文/输入区左边界 (getChatContentLeft)，动态限制胶囊最大安全宽度；
 * 3. 输出并应用 left、--nlm-gemini-max-w 与窄留白标记。
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.GeminiTitleLayout = (() => {
  const LEFT_OFFSET = 14;
  const SAFE_GAP = 16;
  const MIN_READABLE_W = 160;
  const NARROW_THRESHOLD = 170;
  const MAX_SAFE_W = 360;
  const MAX_CUSTOM_W = 720;
  const FALLBACK_W = 300;
  const CUSTOM_WIDTH_KEY = 'nlm_gemini_title_custom_width';
  let customWidthPx = null;

  const CONTENT_SELECTORS = [
    'message-content',
    'model-response',
    'user-query',
    '.conversation-container',
    '.response-container'
  ];

  const INPUT_FALLBACK_SELECTORS = [
    'input-area-v2',
    'rich-textarea',
    '.input-area-container',
    '.text-input-field'
  ];

  const EXCLUDED_CONTAINERS = [
    '.nlm-gemini-title-bar',
    '.nlm-gemini-nb-history-popover',
    'side-navigation-v2',
    'bard-side-nav',
    'mat-sidenav',
    'aside',
    '[role="navigation"]'
  ].join(', ');

  function getRedLineX() {
    const sidebarCandidates = [
      ...document.querySelectorAll('a[href*="/app/"]'),
      ...document.querySelectorAll('[role="listitem"], .conversation-item'),
      ...document.querySelectorAll('button, a')
    ];

    const activeRow = sidebarCandidates.find((el) => {
      if (el.offsetWidth <= 0 || el.offsetHeight <= 0) return false;
      const r = el.getBoundingClientRect();
      return r.left <= 40 && r.width >= 160 && r.width <= 440;
    });

    if (activeRow) {
      let curr = activeRow;
      while (curr && curr !== document.body) {
        const r = curr.getBoundingClientRect();
        if (r.left <= 20 && r.width >= 180 && r.width <= 480 && r.height > window.innerHeight * 0.5) {
          return r.right;
        }
        curr = curr.parentElement;
      }
      return activeRow.getBoundingClientRect().right + 12;
    }

    const navSelectors = [
      'side-navigation-v2', 'bard-side-nav', 'side-navigation',
      'mat-sidenav', 'mat-drawer', '[role="navigation"]', '.side-nav-container', 'aside'
    ];
    for (const sel of navSelectors) {
      const el = document.querySelector(sel);
      if (el) {
        const r = el.getBoundingClientRect();
        if (r.left <= 20 && r.width >= 40 && r.width <= 480) return r.right;
      }
    }

    const menuBtn = document.querySelector(
      'button[aria-label*="菜单"], button[aria-label*="Menu"], button[aria-label*="展开"], button[aria-label*="Expand"], button[aria-label*="收起"], button[aria-label*="折叠"]'
    );
    if (menuBtn) {
      const r = menuBtn.getBoundingClientRect();
      if (r.left <= 40 && r.right > 30) return Math.max(r.right + 16, 68);
    }

    return 280;
  }

  function findMinValidLeft(selectors, redLineX) {
    const avail = window.innerWidth - redLineX;
    let minLeft = null;
    for (const sel of selectors) {
      const nodes = document.querySelectorAll(sel);
      for (const el of nodes) {
        if (el.closest(EXCLUDED_CONTAINERS)) continue;
        const r = el.getBoundingClientRect();
        const isValidColumn = r.width >= 260 && r.width <= 1120 && r.width < avail * 0.92 && r.height > 12 && r.left > redLineX - 10;
        if (isValidColumn && (minLeft === null || r.left < minLeft)) {
          minLeft = r.left;
        }
      }
    }
    return minLeft;
  }

  function getChatContentLeft(redLineX) {
    const contentLeft = findMinValidLeft(CONTENT_SELECTORS, redLineX);
    if (contentLeft !== null) return contentLeft;
    return findMinValidLeft(INPUT_FALLBACK_SELECTORS, redLineX);
  }

  function computeBarGeometry() {
    const redLineX = getRedLineX();
    const left = Math.round(redLineX + LEFT_OFFSET);
    const viewportAvail = Math.max(MIN_READABLE_W, Math.floor(window.innerWidth - left - SAFE_GAP));
    const chatLeft = getChatContentLeft(redLineX);

    let isNarrow = false;
    let maxWidth = FALLBACK_W;

    if (chatLeft !== null) {
      const gutter = Math.floor(chatLeft - left - SAFE_GAP);
      isNarrow = gutter < NARROW_THRESHOLD;
      maxWidth = isNarrow ? MIN_READABLE_W : Math.min(MAX_SAFE_W, gutter);
    } else {
      isNarrow = viewportAvail < 240;
      maxWidth = Math.min(FALLBACK_W, viewportAvail);
    }

    maxWidth = Math.min(maxWidth, viewportAvail);
    return { left, maxWidth, isNarrow };
  }

  function setCustomWidth(px, persist = false) {
    if (px === null || px === undefined || !Number.isFinite(px)) {
      customWidthPx = null;
      if (persist) {
        try { chrome.storage?.local?.remove?.(CUSTOM_WIDTH_KEY); } catch (_) {}
      }
      return null;
    }
    customWidthPx = Math.max(MIN_READABLE_W, Math.min(MAX_CUSTOM_W, Math.round(px)));
    if (persist) {
      try { chrome.storage?.local?.set?.({ [CUSTOM_WIDTH_KEY]: customWidthPx }); } catch (_) {}
    }
    return customWidthPx;
  }

  function loadCustomWidth(onLoaded) {
    try {
      chrome.storage?.local?.get?.([CUSTOM_WIDTH_KEY], (res) => {
        const saved = res?.[CUSTOM_WIDTH_KEY];
        if (typeof saved === 'number' && Number.isFinite(saved) && saved >= MIN_READABLE_W) {
          customWidthPx = Math.min(MAX_CUSTOM_W, Math.round(saved));
          onLoaded?.(customWidthPx);
        }
      });
    } catch (_) {}
  }

  function applyBarGeometry(barEl) {
    if (!barEl) return null;
    const geom = computeBarGeometry();
    const viewportAvail = Math.max(MIN_READABLE_W, Math.floor(window.innerWidth - geom.left - SAFE_GAP));
    const effectiveW = customWidthPx !== null ? Math.min(customWidthPx, viewportAvail) : geom.maxWidth;
    barEl.style.left = `${geom.left}px`;
    barEl.style.setProperty('--nlm-gemini-max-w', `${effectiveW}px`);
    barEl.classList.toggle('is-narrow-gutter', customWidthPx === null && geom.isNarrow);
    barEl.classList.toggle('has-custom-width', customWidthPx !== null);
    return { ...geom, maxWidth: effectiveW };
  }

  return {
    getRedLineX,
    getChatContentLeft,
    computeBarGeometry,
    applyBarGeometry,
    setCustomWidth,
    loadCustomWidth
  };
})();
