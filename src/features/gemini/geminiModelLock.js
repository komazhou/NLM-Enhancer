/**
 * Gemini Default Model Lock (新对话默认模型记忆与自动切换)
 * 职责：记录用户在模型菜单中手动选中的模型名称，并在新建空白对话（/app）时自动切换至已锁定模型。
 * 严格遵守无死循环轮询与对称 destroy() 规范。
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.GeminiModelLock = (() => {
  if (window.self !== window.top) {
    return { init() {}, destroy() {} };
  }

  const STORAGE_KEY = 'geminiPreferredModel';
  let isInitialized = false;
  let preferredModel = '';
  let lastAppliedUrl = '';
  let clickHandler = null;
  let urlObserver = null;
  let applyTimer = null;

  function isNewChatUrl() {
    const p = window.location.pathname.replace(/^\/u\/\d+/, '');
    return p === '/app' || p === '/app/' || p === '/';
  }

  function findModelTriggerButton() {
    const selectors = [
      '[data-test-id="bard-mode-menu-button"]',
      'bard-mode-switcher button',
      'button[aria-label*="model" i]',
      'button[aria-label*="模型"]'
    ];
    for (const sel of selectors) {
      const btn = document.querySelector(sel);
      if (btn && btn.offsetParent !== null) return btn;
    }
    return null;
  }

  function normalizeModelName(text) {
    return String(text || '').replace(/\s+/g, ' ').trim();
  }

  function handleGlobalClick(e) {
    const menuItem = e.target?.closest?.('[role="menuitem"], [role="menuitemradio"], .mat-mdc-menu-item');
    if (!menuItem) return;
    const menu = menuItem.closest('[role="menu"], .mat-mdc-menu-panel, .bard-mode-menu');
    if (!menu) return;
    const label = normalizeModelName(menuItem.querySelector('.title, .mode-title, span')?.textContent || menuItem.textContent);
    if (!label || label.length > 48) return;
    if (/gemini|flash|pro|thinking|思考|快速|高级|2\.|3\./i.test(label)) {
      preferredModel = label;
      NLM.Storage?.set?.(STORAGE_KEY, label);
    }
  }

  function tryApplyPreferredModel(retriesLeft = 4) {
    if (!preferredModel || !isNewChatUrl()) return;
    if (lastAppliedUrl === window.location.href) return;

    const trigger = findModelTriggerButton();
    if (!trigger) {
      if (retriesLeft > 0) {
        applyTimer = setTimeout(() => tryApplyPreferredModel(retriesLeft - 1), 600);
      }
      return;
    }

    const currentText = normalizeModelName(trigger.textContent);
    if (currentText.toLowerCase().includes(preferredModel.toLowerCase())) {
      lastAppliedUrl = window.location.href;
      return;
    }

    lastAppliedUrl = window.location.href;
    trigger.click();
    applyTimer = setTimeout(() => {
      const items = document.querySelectorAll('[role="menuitem"], [role="menuitemradio"], .mat-mdc-menu-item');
      for (const item of items) {
        const txt = normalizeModelName(item.textContent);
        if (txt.toLowerCase().includes(preferredModel.toLowerCase())) {
          item.click();
          return;
        }
      }
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    }, 280);
  }

  async function init() {
    if (isInitialized) return;
    preferredModel = (await NLM.Storage.get(STORAGE_KEY)) || '';
    clickHandler = handleGlobalClick;
    document.addEventListener('click', clickHandler, true);

    if (preferredModel && isNewChatUrl()) {
      applyTimer = setTimeout(() => tryApplyPreferredModel(4), 900);
    }

    let prevHref = window.location.href;
    urlObserver = new MutationObserver(() => {
      if (window.location.href !== prevHref) {
        prevHref = window.location.href;
        if (isNewChatUrl()) {
          lastAppliedUrl = '';
          if (applyTimer) clearTimeout(applyTimer);
          applyTimer = setTimeout(() => tryApplyPreferredModel(4), 700);
        }
      }
    });
    urlObserver.observe(document.body, { childList: true, subtree: false });
    isInitialized = true;
  }

  function destroy() {
    if (applyTimer) clearTimeout(applyTimer);
    if (clickHandler) {
      document.removeEventListener('click', clickHandler, true);
      clickHandler = null;
    }
    if (urlObserver) {
      urlObserver.disconnect();
      urlObserver = null;
    }
    applyTimer = null;
    isInitialized = false;
  }

  return { init, destroy };
})();
