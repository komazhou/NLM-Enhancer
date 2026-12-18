/**
 * NLM Enhancer - Gemini 输入框上方「📦 归档 ▾」与新对话专属「🔗 接续」按钮 (NLM.GeminiArchiveTrigger)
 * 职责：
 * 1. 已有对话时：紧贴「⚡ 提示词」按钮左侧渲染「📦 归档 ▾」二级菜单（生成收尾交接 / 归档到笔记本）
 * 2. 新对话且尚无消息时：同一锚点切换为「🔗 接续」按钮，发出首条消息即隐藏
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.GeminiArchiveTrigger = (() => {
  if (window.self !== window.top) {
    return { init() {}, destroy() {} };
  }

  let triggerBtn = null;
  let continueBtn = null;
  let menuEl = null;
  let posTimer = null;
  let lastArchivePos = { left: -1, top: -1, display: '' };
  let lastContinuePos = { left: -1, top: -1, display: '' };

  function getTitleAndToast() {
    const rawTitle = NLM.GeminiChatTitle?.detectCurrentTitle?.() || document.title || '';
    const showToast = NLM.GeminiChatTitle?.showToast || ((msg) => NLM.DOM?.showToast?.(msg, window.innerWidth / 2, 90, true));
    return { rawTitle, showToast };
  }

  function closeMenu() {
    if (menuEl) {
      menuEl.remove();
      menuEl = null;
    }
    triggerBtn?.setAttribute('aria-expanded', 'false');
    document.removeEventListener('click', handleOutsideClick, true);
    window.removeEventListener('keydown', handleEscapeKey, true);
  }

  function handleOutsideClick(e) {
    if (!menuEl) return;
    if (menuEl.contains(e.target) || triggerBtn?.contains(e.target)) return;
    closeMenu();
  }

  function handleEscapeKey(e) {
    if (e.key === 'Escape') closeMenu();
  }

  function openMenu() {
    if (!triggerBtn) return;
    closeMenu();

    menuEl = document.createElement('div');
    menuEl.className = 'nlm-archive-popover';
    menuEl.setAttribute('role', 'menu');
    menuEl.innerHTML = `
      <button type="button" class="nlm-archive-menu-item" role="menuitem" data-action="handoff">
        <span class="nlm-archive-menu-icon" aria-hidden="true">🏁</span>
        <span class="nlm-archive-menu-text">
          <strong>1. 生成收尾交接</strong>
          <small>一键发送指令，生成常量/变量摘要与推荐标题</small>
        </span>
      </button>
      <button type="button" class="nlm-archive-menu-item" role="menuitem" data-action="archive">
        <span class="nlm-archive-menu-icon" aria-hidden="true">📦</span>
        <span class="nlm-archive-menu-text">
          <strong>2. 归档到笔记本</strong>
          <small>优先原生关联 NotebookLM 并改名，失败自动降级 MD</small>
        </span>
      </button>
      <div class="nlm-archive-menu-sep" role="separator"></div>
      <button type="button" class="nlm-archive-menu-item" role="menuitem" data-action="rename">
        <span class="nlm-archive-menu-icon" aria-hidden="true">🏷️</span>
        <span class="nlm-archive-menu-text">
          <strong>自动规范重命名</strong>
          <small>生成约定格式标题并自动改名（无须归档）</small>
        </span>
      </button>
    `;

    menuEl.querySelector('[data-action="handoff"]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      closeMenu();
      const { rawTitle, showToast } = getTitleAndToast();
      NLM.GeminiChatExporter?.triggerHandoffSend?.(rawTitle, showToast);
    });

    menuEl.querySelector('[data-action="archive"]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      closeMenu();
      const { rawTitle, showToast } = getTitleAndToast();
      NLM.GeminiArchiveModal?.open?.({ rawTitle, showToast });
    });

    menuEl.querySelector('[data-action="rename"]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      closeMenu();
      const { rawTitle, showToast } = getTitleAndToast();
      NLM.GeminiAutoRename?.triggerAutoRename?.(rawTitle, showToast);
    });

    document.body.appendChild(menuEl);
    positionMenu();
    triggerBtn.setAttribute('aria-expanded', 'true');
    setTimeout(() => {
      document.addEventListener('click', handleOutsideClick, true);
      window.addEventListener('keydown', handleEscapeKey, true);
    }, 0);
  }

  function positionMenu() {
    if (!menuEl || !triggerBtn) return;
    const rect = triggerBtn.getBoundingClientRect();
    const menuW = menuEl.offsetWidth || 268;
    const left = Math.max(12, Math.min(rect.right - menuW, window.innerWidth - menuW - 12));
    const bottom = window.innerHeight - rect.top + 6;
    menuEl.style.left = `${Math.round(left)}px`;
    menuEl.style.bottom = `${Math.round(bottom)}px`;
  }

  function createTriggers() {
    if (!triggerBtn || !document.body.contains(triggerBtn)) {
      triggerBtn = document.createElement('button');
      triggerBtn.type = 'button';
      triggerBtn.className = 'nlm-archive-trigger';
      triggerBtn.setAttribute('aria-haspopup', 'menu');
      triggerBtn.setAttribute('aria-expanded', 'false');
      triggerBtn.title = '收尾交接与归档到 NotebookLM';
      triggerBtn.innerHTML = '<span aria-hidden="true">📦</span><span class="nlm-trigger-label">归档</span><span class="nlm-archive-caret" aria-hidden="true">▾</span>';
      triggerBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (menuEl) closeMenu();
        else openMenu();
      });
      document.body.appendChild(triggerBtn);
    }

    if (!continueBtn || !document.body.contains(continueBtn)) {
      continueBtn = document.createElement('button');
      continueBtn.type = 'button';
      continueBtn.className = 'nlm-continue-trigger';
      continueBtn.title = '检索本地交接锚点或历史对话，一键预填接续';
      continueBtn.innerHTML = '<span aria-hidden="true">🔗</span><span class="nlm-trigger-label">接续</span>';
      continueBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const { showToast } = getTitleAndToast();
        NLM.GeminiContinueModal?.open?.({ showToast });
      });
      document.body.appendChild(continueBtn);
    }
  }

  function setButtonDisplay(btn, stateObj, displayVal) {
    if (btn && stateObj.display !== displayVal) {
      btn.style.display = displayVal;
      stateObj.display = displayVal;
    }
  }

  function hideAll() {
    closeMenu();
    setButtonDisplay(triggerBtn, lastArchivePos, 'none');
    setButtonDisplay(continueBtn, lastContinuePos, 'none');
  }

  function hasExistingMessages() {
    const msgs = NLM.Adapters?.Gemini?.findAllMessages?.();
    return Array.isArray(msgs) && msgs.length > 0;
  }

  function computeRightAnchor(containerRect) {
    const promptBtn = document.querySelector('.nlm-prompt-trigger:not(.nlm-mermaid-trigger)');
    const mermaidBtn = document.querySelector('.nlm-mermaid-trigger');
    if (promptBtn && promptBtn.offsetWidth > 0 && promptBtn.style.display !== 'none') {
      const pRect = promptBtn.getBoundingClientRect();
      if (pRect.left > 0) return pRect.left - 6;
    }
    if (mermaidBtn && mermaidBtn.offsetWidth > 0 && mermaidBtn.style.display !== 'none') {
      const mRect = mermaidBtn.getBoundingClientRect();
      if (mRect.left > 0) return mRect.left - 6;
    }
    return containerRect.right - 8;
  }

  function placeButton(btn, stateObj, containerRect) {
    setButtonDisplay(btn, stateObj, '');
    const rightAnchor = computeRightAnchor(containerRect);
    const left = Math.max(8, Math.round(rightAnchor - btn.offsetWidth));
    const top = Math.round(containerRect.top - btn.offsetHeight);
    if (stateObj.left !== left) { btn.style.left = `${left}px`; stateObj.left = left; }
    if (stateObj.top !== top) { btn.style.top = `${top}px`; stateObj.top = top; }
  }

  function updatePosition() {
    if (!triggerBtn || !continueBtn) return;
    const isChatPage = NLM.Adapters?.Gemini?.isChatPage?.() ?? true;
    const container = isChatPage ? NLM.DOM?.findChatInputContainer?.() : null;

    if (!container) {
      hideAll();
      posTimer = setTimeout(updatePosition, 350);
      return;
    }

    const rect = container.getBoundingClientRect();
    if (rect.width <= 0 || rect.top <= 0) {
      hideAll();
      posTimer = setTimeout(updatePosition, 350);
      return;
    }

    const convId = NLM.Adapters?.Gemini?.getConversationId?.();
    const isEmptyNewChat = !convId && !hasExistingMessages();

    if (isEmptyNewChat) {
      closeMenu();
      setButtonDisplay(triggerBtn, lastArchivePos, 'none');
      placeButton(continueBtn, lastContinuePos, rect);
    } else if (convId || hasExistingMessages()) {
      setButtonDisplay(continueBtn, lastContinuePos, 'none');
      placeButton(triggerBtn, lastArchivePos, rect);
      if (menuEl) positionMenu();
    } else {
      hideAll();
    }

    posTimer = setTimeout(updatePosition, 350);
  }

  function init() {
    createTriggers();
    if (posTimer) clearTimeout(posTimer);
    updatePosition();
  }

  function destroy() {
    closeMenu();
    NLM.GeminiAutoRename?.destroy?.();
    NLM.GeminiContinueModal?.close?.();
    if (posTimer) { clearTimeout(posTimer); posTimer = null; }
    if (triggerBtn) { triggerBtn.remove(); triggerBtn = null; }
    if (continueBtn) { continueBtn.remove(); continueBtn = null; }
    lastArchivePos = { left: -1, top: -1, display: '' };
    lastContinuePos = { left: -1, top: -1, display: '' };
  }

  return { init, destroy };
})();
