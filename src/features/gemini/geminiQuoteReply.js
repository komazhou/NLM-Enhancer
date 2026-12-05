/**
 * Gemini Quote Reply (Gemini 选中文本悬浮引用回复与快捷复制)
 * 职责：
 * 1. 监听 Gemini 对话区域的文本选取，智能排除侧边栏、导航栏与输入框；
 * 2. 选中文本后在光标/选区上方居中弹出毛玻璃悬浮工具栏；
 * 3. 支持依配置（Markdown >、代码块、直角引号、双引号）快速将文本引用填入 Gemini 输入框；
 * 4. 支持一键复制选中文本到剪贴板并提供微交互 Toast 反馈；
 * 5. 严格遵守 SRP 与 DRY，单函数 < 60 行，单文件 < 500 行。
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.GeminiQuoteReply = (() => {
  const LOG = '[NLM Gemini QuoteReply]';

  // 顶层窗口守卫
  if (window.self !== window.top) {
    return { init() {}, destroy() {} };
  }

  const ICONS = {
    quote: `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21c3 0 7-1 7-8V5c0-1.25-.756-2.017-2-2H4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2 1 0 1 0 1 1v1c0 1-1 2-2 2s-1 .008-1 1.031V20c0 1 0 1 1 1z"></path><path d="M15 21c3 0 7-1 7-8V5c0-1.25-.757-2.017-2-2h-4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2 1 0 1 0 1 1v1c0 1-1 2-2 2s-1 .008-1 1.031V20c0 1 0 1 1 1z"></path></svg>`,
    copy: `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>`
  };

  let quoteBtn = null;
  let currentRange = null;
  let isInternalClick = false;
  let scrollRafId = null;
  let debounceTimer = null;
  let lastMousePos = null;
  let quoteFormatConfig = 'codeblock';
  let storageListener = null;

  function formatQuoteText(text) {
    if (!text) return '';
    switch (quoteFormatConfig) {
      case 'markdown':
        return text.split('\n').map(line => `> ${line}`).join('\n');
      case 'corner':
        return `「${text}」`;
      case 'quotes':
        return `“${text}”`;
      case 'codeblock':
      default:
        return `\`\`\`\n${text}\n\`\`\``;
    }
  }

  function createButton() {
    if (quoteBtn) return;
    quoteBtn = document.createElement('div');
    quoteBtn.className = 'nlm-gemini-quote-btn nlm-hidden';

    const quoteLabel = NLM.i18n.get('btnQuote') || '引用';
    const copyLabel = NLM.i18n.get('btnCopySelection') || '复制';

    quoteBtn.innerHTML = `
      <button class="nlm-gemini-selection-item btn-quote" title="引用此文本到提问输入框">
        ${ICONS.quote}<span>${quoteLabel}</span>
      </button>
      <button class="nlm-gemini-selection-item btn-copy" title="复制此文本到剪贴板">
        ${ICONS.copy}<span>${copyLabel}</span>
      </button>
    `;

    quoteBtn.querySelector('.btn-quote').addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      isInternalClick = true;
      handleQuote();
    });

    quoteBtn.querySelector('.btn-copy').addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      isInternalClick = true;
      handleCopy();
    });

    document.body.appendChild(quoteBtn);
  }

  function updatePosition() {
    if (!quoteBtn || !currentRange) return;

    const rangeRect = currentRange.getBoundingClientRect();
    if (rangeRect.width === 0 && rangeRect.height === 0) {
      quoteBtn.classList.add('nlm-hidden');
      return;
    }

    const isOffScreen = rangeRect.bottom < 0 || rangeRect.top > window.innerHeight;
    if (isOffScreen) {
      quoteBtn.classList.add('nlm-hidden');
      return;
    }
    quoteBtn.classList.remove('nlm-hidden');

    const btnRect = quoteBtn.getBoundingClientRect();
    let top, left;

    if (lastMousePos) {
      top = lastMousePos.y - btnRect.height - 12;
      left = lastMousePos.x - btnRect.width / 2;
    } else {
      const firstRect = (typeof currentRange.getClientRects === 'function'
        ? currentRange.getClientRects()[0]
        : null) || rangeRect;
      top = firstRect.top - btnRect.height - 12;
      left = rangeRect.left + rangeRect.width / 2 - btnRect.width / 2;
    }

    if (top < 10) {
      top = rangeRect.bottom + 10;
    }

    const maxLeft = window.innerWidth - btnRect.width - 10;
    const maxTop = window.innerHeight - btnRect.height - 10;

    quoteBtn.style.top = `${Math.min(maxTop, Math.max(10, top))}px`;
    quoteBtn.style.left = `${Math.min(maxLeft, Math.max(10, left))}px`;
  }

  function onScrollOrResize() {
    if (scrollRafId) return;
    scrollRafId = requestAnimationFrame(() => {
      lastMousePos = null;
      updatePosition();
      scrollRafId = null;
    });
  }

  function showButton() {
    if (!quoteBtn) createButton();
    updatePosition();
    window.addEventListener('scroll', onScrollOrResize, { capture: true, passive: true });
    window.addEventListener('resize', onScrollOrResize, { passive: true });
  }

  function hideButton() {
    if (quoteBtn) quoteBtn.classList.add('nlm-hidden');
    window.removeEventListener('scroll', onScrollOrResize, { capture: true });
    window.removeEventListener('resize', onScrollOrResize);
    if (scrollRafId) {
      cancelAnimationFrame(scrollRafId);
      scrollRafId = null;
    }
  }

  function handleQuote() {
    if (!currentRange) return;
    const selectedText = currentRange.toString().trim();
    if (!selectedText) return;

    const input = NLM.DOM.findChatInput();
    if (!input) {
      console.warn(LOG, '未找到 Gemini 输入框');
      NLM.DOM.showToast('未找到提问输入框', window.innerWidth / 2, window.innerHeight - 80, false);
      return;
    }

    const quoteBody = formatQuoteText(selectedText);

    setTimeout(() => {
      NLM.DOM.appendToInput(input, quoteBody + '\n', '\n');
      input.focus();
    }, 100);

    hideButton();
    currentRange = null;
    window.getSelection()?.removeAllRanges();
  }

  async function handleCopy() {
    if (!currentRange) return;
    const selectedText = currentRange.toString();
    if (!selectedText) return;

    const successMsg = NLM.i18n.get('toastCopied') || '✓ 已复制到剪贴板';
    const success = await NLM.DOM.copyToClipboard(selectedText, successMsg);
    if (!success) {
      NLM.DOM.showToast('❌ 复制失败', window.innerWidth / 2, window.innerHeight - 80, false);
    }

    hideButton();
    currentRange = null;
    window.getSelection()?.removeAllRanges();
  }

  function isExcludedSelection(element) {
    if (!element) return true;
    return !!(
      element.closest('[contenteditable="true"]') ||
      element.closest('textarea') ||
      element.closest('input') ||
      element.closest('side-navigation') ||
      element.closest('mat-sidenav') ||
      element.closest('nav') ||
      element.closest('.sidebar') ||
      element.closest('aside') ||
      element.closest('.nlm-gemini-title-bar') ||
      element.closest('.nlm-gemini-quote-btn')
    );
  }

  function handleSelectionChange() {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
        hideButton();
        currentRange = null;
        return;
      }

      const text = selection.toString().trim();
      if (!text) {
        hideButton();
        currentRange = null;
        return;
      }

      const anchor = selection.anchorNode;
      if (!anchor) return;
      const element = anchor.nodeType === Node.TEXT_NODE ? anchor.parentElement : anchor;
      if (isExcludedSelection(element)) {
        hideButton();
        return;
      }

      const range = selection.getRangeAt(0);
      const rect = range.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;

      currentRange = range;
      showButton();
    }, 180);
  }

  function onMouseUp(e) {
    if (isInternalClick) {
      isInternalClick = false;
      return;
    }
    if (e && typeof e.clientX === 'number') {
      lastMousePos = { x: e.clientX, y: e.clientY };
    } else {
      lastMousePos = null;
    }
    handleSelectionChange();
  }

  function onKeyUp(e) {
    if (e.key === 'Shift' || e.key.startsWith('Arrow')) {
      lastMousePos = null;
      handleSelectionChange();
    }
  }

  async function init() {
    createButton();
    try {
      const savedFormat = await NLM.Storage.get('quoteReplyFormat');
      if (savedFormat) quoteFormatConfig = savedFormat;
    } catch {}

    storageListener = (changes, area) => {
      if (area === 'sync' && changes.quoteReplyFormat) {
        quoteFormatConfig = changes.quoteReplyFormat.newValue || 'codeblock';
      }
    };
    NLM.Storage.onChange(storageListener);

    document.addEventListener('mouseup', onMouseUp);
    document.addEventListener('keyup', onKeyUp);
    console.log(LOG, '已启动');
  }

  function destroy() {
    hideButton();
    if (debounceTimer) clearTimeout(debounceTimer);
    if (storageListener) {
      NLM.Storage.offChange(storageListener);
      storageListener = null;
    }
    document.removeEventListener('mouseup', onMouseUp);
    document.removeEventListener('keyup', onKeyUp);
    if (quoteBtn) quoteBtn.remove();
    quoteBtn = null;
    console.log(LOG, '已停止');
  }

  return { init, destroy };
})();
