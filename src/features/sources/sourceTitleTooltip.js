/**
 * NLM Enhancer - 来源列表长标题悬停完整展示模块
 * 将侧边栏来源标题限制为最多 2 行，仅对被截断的长标题在悬停 400ms 后弹出完整标题浮窗
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.SourceTitleTooltip = (() => {
  const LOG = '[NLM SourceTitleTooltip]';
  const HOVER_DELAY_MS = 400;
  const TOOLTIP_CLASS = 'nlm-source-title-tooltip';
  const CARD_SELECTOR = [
    'single-source-container',
    '.single-source-container',
    'mat-list-item.single-source',
    '.mat-mdc-list-item.single-source-container',
    '.source-card',
    '.nlm-source-card-item'
  ].join(', ');

  if (window.self !== window.top) {
    return { init() {}, destroy() {} };
  }

  let isInitialized = false;
  let tooltipEl = null;
  let hoverTimer = null;
  let activeCard = null;
  let listeners = [];

  function addTrackedListener(target, eventName, handler, options) {
    target.addEventListener(eventName, handler, options);
    listeners.push({ target, eventName, handler, options });
  }

  function ensureTooltipElement() {
    if (tooltipEl && document.body.contains(tooltipEl)) {
      return tooltipEl;
    }
    tooltipEl = document.createElement('div');
    tooltipEl.className = TOOLTIP_CLASS;
    tooltipEl.setAttribute('role', 'tooltip');
    document.body.appendChild(tooltipEl);
    return tooltipEl;
  }

  function isDarkThemeActive() {
    const root = document.documentElement;
    const body = document.body;
    if (
      root.classList.contains('dark-theme') ||
      (body && (body.classList.contains('dark-theme') || body.classList.contains('dark') || body.classList.contains('theme-dark'))) ||
      root.getAttribute('data-theme') === 'dark' ||
      (body && body.getAttribute('data-theme') === 'dark')
    ) {
      return true;
    }
    if (body) {
      const bg = window.getComputedStyle(body).backgroundColor;
      const nums = bg && bg.match(/\d+(\.\d+)?/g);
      if (nums && nums.length >= 3) {
        const [r, g, b] = nums.map(Number);
        const alpha = nums.length >= 4 ? Number(nums[3]) : 1;
        const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        if (alpha > 0 && luminance < 128) return true;
      }
    }
    return Boolean(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  }

  function isSuppressedTarget(target) {
    if (!target || typeof target.closest !== 'function') return false;
    if (target.closest('.nlm-card-tag-dot, mat-checkbox, .mdc-checkbox, input, .nlm-gemini-source-jump')) {
      return true;
    }
    const btn = target.closest('button');
    return Boolean(btn && !btn.classList.contains('source-stretched-button'));
  }

  function findClampedTitleElement(card) {
    const selectors = [
      '.source-title > .nlm-card-clean-title',
      '.source-title > span:not(.nlm-card-tag-dots-container):not(.source-title-lock-icon):not(.nlm-card-tag-dot)',
      '.source-title',
      '.mat-mdc-list-item-line',
      '.gemini-chat-group-title'
    ];
    for (const sel of selectors) {
      const el = card.querySelector(sel);
      if (el && el.clientHeight > 0 && (el.textContent || '').trim()) {
        return el;
      }
    }
    return null;
  }

  function getTruncatedTitleInfo(card) {
    if (!card || !document.body.contains(card) || card.classList.contains('nlm-source-hidden')) {
      return null;
    }
    const titleEl = findClampedTitleElement(card);
    if (!titleEl) return null;

    const isOverflowY = titleEl.scrollHeight > titleEl.clientHeight + 2;
    const isOverflowX = titleEl.scrollWidth > titleEl.clientWidth + 2;
    if (!isOverflowY && !isOverflowX) return null;

    const fullTitle = (NLM.SourceDOM && typeof NLM.SourceDOM.extractSourceTitle === 'function')
      ? NLM.SourceDOM.extractSourceTitle(card)
      : (titleEl.textContent || '').trim();
    if (!fullTitle) return null;

    return { title: fullTitle };
  }

  function positionTooltip(el, card) {
    const cardRect = card.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const rightSpace = vw - cardRect.right - 18;
    const useRightPlacement = rightSpace >= 240;

    el.style.maxWidth = useRightPlacement
      ? `${Math.min(380, rightSpace)}px`
      : `${Math.min(360, vw - 24)}px`;

    const tipRect = el.getBoundingClientRect();
    let left;
    let top;

    if (useRightPlacement) {
      left = cardRect.right + 10;
      top = cardRect.top + (cardRect.height - tipRect.height) / 2;
      el.dataset.placement = 'right';
    } else {
      left = cardRect.left + 8;
      const canShowBelow = cardRect.bottom + 6 + tipRect.height <= vh - 8;
      top = canShowBelow ? (cardRect.bottom + 6) : (cardRect.top - tipRect.height - 6);
      el.dataset.placement = canShowBelow ? 'bottom' : 'top';
    }

    left = Math.max(8, Math.min(left, vw - tipRect.width - 8));
    top = Math.max(8, Math.min(top, vh - tipRect.height - 8));

    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
  }

  function showTooltipForCard(card) {
    const info = getTruncatedTitleInfo(card);
    if (!info) return;

    const el = ensureTooltipElement();
    el.textContent = info.title;
    el.classList.toggle('nlm-dark', isDarkThemeActive());
    el.classList.remove('nlm-show');
    el.style.left = '-9999px';
    el.style.top = '-9999px';
    el.style.display = 'block';

    positionTooltip(el, card);
    requestAnimationFrame(() => {
      if (activeCard === card && tooltipEl) {
        tooltipEl.classList.add('nlm-show');
      }
    });
  }

  function hideTooltip() {
    clearTimeout(hoverTimer);
    hoverTimer = null;
    if (tooltipEl) {
      tooltipEl.classList.remove('nlm-show');
      tooltipEl.style.display = 'none';
    }
  }

  function handleMouseOver(e) {
    const target = e.target;
    if (!target || typeof target.closest !== 'function') return;

    const card = target.closest(CARD_SELECTOR);
    if (!card || isSuppressedTarget(target)) {
      if (activeCard) {
        activeCard = null;
        hideTooltip();
      }
      return;
    }

    if (card === activeCard) return;

    activeCard = card;
    hideTooltip();

    hoverTimer = setTimeout(() => {
      if (activeCard === card) {
        showTooltipForCard(card);
      }
    }, HOVER_DELAY_MS);
  }

  function handleMouseOut(e) {
    if (!activeCard) return;
    const related = e.relatedTarget;
    if (related && activeCard.contains(related) && !isSuppressedTarget(related)) {
      return;
    }
    activeCard = null;
    hideTooltip();
  }

  function handleDismiss() {
    activeCard = null;
    hideTooltip();
  }

  function handleKeyDown(e) {
    if (e.key === 'Escape') {
      handleDismiss();
    }
  }

  function init() {
    if (isInitialized) return;
    addTrackedListener(document, 'mouseover', handleMouseOver, { passive: true });
    addTrackedListener(document, 'mouseout', handleMouseOut, { passive: true });
    addTrackedListener(document, 'mousedown', handleDismiss, true);
    addTrackedListener(document, 'keydown', handleKeyDown);
    addTrackedListener(window, 'scroll', handleDismiss, { capture: true, passive: true });
    addTrackedListener(window, 'resize', handleDismiss, { passive: true });
    addTrackedListener(window, 'blur', handleDismiss);
    isInitialized = true;
    console.log(LOG, '✅ 模块已成功启动');
  }

  function destroy() {
    handleDismiss();
    listeners.forEach(({ target, eventName, handler, options }) => {
      target.removeEventListener(eventName, handler, options);
    });
    listeners = [];
    if (tooltipEl) {
      tooltipEl.remove();
      tooltipEl = null;
    }
    document.querySelectorAll(`.${TOOLTIP_CLASS}`).forEach(el => el.remove());
    isInitialized = false;
    console.log(LOG, '❌ 模块已成功注销');
  }

  return {
    init,
    destroy,
    isCardTruncated: (card) => Boolean(getTruncatedTitleInfo(card))
  };
})();
