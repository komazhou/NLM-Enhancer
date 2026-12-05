/**
 * NLM Enhancer 选中文本引用回复模块
 * 选中任意文本后弹出"引用"按钮，点击后将文本以【引用内容】格式插入输入框，避免 Markdown 符号被吞噬
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.QuoteReply = (() => {
  const LOG = '[NLM Enhancer QuoteReply]';

  // Iframe 安全门
  if (window.self !== window.top) {
    return { init() {}, destroy() {} };
  }

  // 引用图标 SVG
  const QUOTE_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21c3 0 7-1 7-8V5c0-1.25-.756-2.017-2-2H4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2 1 0 1 0 1 1v1c0 1-1 2-2 2s-1 .008-1 1.031V20c0 1 0 1 1 1z"></path><path d="M15 21c3 0 7-1 7-8V5c0-1.25-.757-2.017-2-2h-4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2 1 0 1 0 1 1v1c0 1-1 2-2 2s-1 .008-1 1.031V20c0 1 0 1 1 1z"></path></svg>`;
  // 收藏图标 SVG
  const STASH_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path></svg>`;
  // 复制图标 SVG
  const COPY_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>`;

  let quoteBtn = null;
  let currentRange = null;
  let isInternalClick = false;
  let scrollRafId = null;
  let debounceTimer = null;
  let lastMousePos = null;
  let quoteFormatConfig = 'codeblock'; // 'codeblock' | 'markdown' | 'corner' | 'quotes'
  let storageListener = null;

  /**
   * 根据配置的引用格式将文本转换为对应格式
   */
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
    quoteBtn.className = 'nlm-quote-btn nlm-hidden';

    const quoteLabel = NLM.i18n.get('btnQuote') || '引用';
    const stashLabel = NLM.i18n.get('btnStashSelection') || '收藏';
    const copyLabel = NLM.i18n.get('btnCopySelection') || '复制';

    quoteBtn.innerHTML = `
      <button class="nlm-selection-item btn-quote" title="引用此文本到输入框">
        ${QUOTE_ICON}<span>${quoteLabel}</span>
      </button>
      <button class="nlm-selection-item btn-stash" title="收藏此文本到知识购物车">
        ${STASH_ICON}<span>${stashLabel}</span>
      </button>
      <button class="nlm-selection-item btn-copy" title="复制此文本到剪贴板">
        ${COPY_ICON}<span>${copyLabel}</span>
      </button>
    `;

    // 引用按钮监听
    quoteBtn.querySelector('.btn-quote').addEventListener('mousedown', (e) => {
      e.preventDefault(); e.stopPropagation();
      isInternalClick = true;
      handleQuote();
    });

    // 收藏按钮监听
    quoteBtn.querySelector('.btn-stash').addEventListener('mousedown', (e) => {
      e.preventDefault(); e.stopPropagation();
      isInternalClick = true;
      handleStash();
    });

    // 复制按钮监听
    quoteBtn.querySelector('.btn-copy').addEventListener('mousedown', (e) => {
      e.preventDefault(); e.stopPropagation();
      isInternalClick = true;
      handleCopy();
    });

    document.body.appendChild(quoteBtn);
  }

  function updatePosition() {
    if (!quoteBtn || !currentRange) return;

    const rangeRect = currentRange.getBoundingClientRect();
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

  /**
   * 委托 NLM.FormulaCopy 统一提取 Markdown 与 LaTeX 公式
   */
  function extractTextWithLatex(range) {
    if (!range) return '';
    if (NLM.FormulaCopy?.extractMarkdownFromRange) {
      return NLM.FormulaCopy.extractMarkdownFromRange(range);
    }
    return range.toString();
  }

  function handleQuote() {
    if (!currentRange) return;
    const selectedText = extractTextWithLatex(currentRange).trim();
    if (!selectedText) return;

    const input = NLM.DOM.findChatInput();
    if (!input) {
      console.warn(LOG, '未找到输入框');
      return;
    }

    const quoteBody = formatQuoteText(selectedText);

    setTimeout(() => {
      NLM.DOM.appendToInput(input, quoteBody + '\n', '\n');
      input.focus();
    }, 150);

    hideButton();
    currentRange = null;
    window.getSelection()?.removeAllRanges();
  }

  async function handleStash() {
    if (!currentRange) return;
    const selectedText = extractTextWithLatex(currentRange).trim();
    if (!selectedText) return;

    if (NLM.StashCart && typeof NLM.StashCart.stashText === 'function') {
      const success = await NLM.StashCart.stashText(selectedText);
      if (success) {
        NLM.DOM.showToast(NLM.i18n.get('toastStashed') || '✓ 已暂存到购物车', window.innerWidth / 2, 100, true);
      } else {
        NLM.DOM.showToast('❌ 暂存失败', window.innerWidth / 2, 100, false);
      }
    } else {
      NLM.DOM.showToast('❌ 未激活购物车模块，无法暂存', window.innerWidth / 2, 100, false);
    }

    hideButton();
    currentRange = null;
    window.getSelection()?.removeAllRanges();
  }

  async function handleCopy() {
    if (!currentRange) return;
    try {
      let success = false;
      if (NLM.FormulaCopy?.handleCopyFromRange) {
        success = await NLM.FormulaCopy.handleCopyFromRange(currentRange);
      } else {
        const text = extractTextWithLatex(currentRange);
        await navigator.clipboard.writeText(text);
        success = true;
      }
      NLM.DOM.showToast(success ? (NLM.i18n.get('toastCopied') || '✓ 已复制到剪贴板') : (NLM.i18n.get('toastCopyFailed') || '❌ 复制失败'), window.innerWidth / 2, 100, success);
    } catch (err) {
      console.error(LOG, 'Copy error:', err);
      NLM.DOM.showToast('❌ 复制失败', window.innerWidth / 2, 100, false);
    }

    hideButton();
    currentRange = null;
    window.getSelection()?.removeAllRanges();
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

      // 确保选中的是主内容区，而非导航栏等
      const anchor = selection.anchorNode;
      if (!anchor) return;
      const element = anchor.nodeType === Node.TEXT_NODE ? anchor.parentElement : anchor;

      // 排除输入框、导航栏、侧边栏
      if (element?.closest('[contenteditable="true"]') ||
          element?.closest('nav') ||
          element?.closest('[role="navigation"]') ||
          element?.closest('.sidebar') ||
          element?.closest('textarea')) {
        hideButton();
        return;
      }

      const range = selection.getRangeAt(0);
      const rect = range.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;

      currentRange = range;
      showButton();
    }, 250);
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

  // === 公开 API ===
  async function init() {
    createButton();
    try {
      const savedFormat = await NLM.Storage.get('quoteReplyFormat');
      if (savedFormat) quoteFormatConfig = savedFormat;
    } catch {}

    storageListener = (changes, area) => {
      if (changes.quoteReplyFormat) {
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
  }

  return { init, destroy };
})();
