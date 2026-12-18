/**
 * Gemini Layout Tweaks (Gemini 对话版面宽度与阅读字号自定义)
 * 职责：通过纯 CSS 注入实时调节 Gemini 对话容器宽度（40%–100%）与正文/代码字号（80%–150%），
 * 零 DOM 侵入、零性能开销，完整支持 init() / destroy() 对称生命周期。
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.GeminiLayoutTweaks = (() => {
  if (window.self !== window.top) {
    return { init() {}, destroy() {} };
  }

  const WIDTH_STYLE_ID = 'nlm-gemini-chat-width-style';
  const FONT_STYLE_ID = 'nlm-gemini-font-size-style';
  let isInitialized = false;
  let storageListener = null;

  function clamp(val, min, max, fallback) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.round(n)));
  }

  function applyWidth(percent) {
    const p = clamp(percent, 40, 100, 75);
    const screenWidth = screen.availWidth || screen.width || 1920;
    const widthPx = `${Math.round((p / 100) * screenWidth)}px`;

    let style = document.getElementById(WIDTH_STYLE_ID);
    if (!style) {
      style = document.createElement('style');
      style.id = WIDTH_STYLE_ID;
      document.head.appendChild(style);
    }

    style.textContent = `
      .content-wrapper:has(chat-window),
      .main-content:has(chat-window),
      .content-container:has(chat-window),
      .content-container:has(.conversation-container) {
        max-width: none !important;
      }
      .conversation-container,
      user-query,
      .user-query-container,
      model-response,
      .model-response,
      response-container,
      .presented-response-container,
      input-container,
      .input-area-container {
        max-width: min(${widthPx}, calc(100% - 24px)) !important;
      }
      .conversation-container {
        width: 100% !important;
        margin-left: auto !important;
        margin-right: auto !important;
      }
    `;
  }

  function applyFontSize(percent) {
    const p = clamp(percent, 80, 150, 100);
    if (p === 100) {
      document.getElementById(FONT_STYLE_ID)?.remove();
      return;
    }
    const sizeVal = `${p}%`;
    let style = document.getElementById(FONT_STYLE_ID);
    if (!style) {
      style = document.createElement('style');
      style.id = FONT_STYLE_ID;
      document.head.appendChild(style);
    }

    style.textContent = `
      .query-text,
      .query-text-line,
      user-query .gds-body-l,
      message-content,
      model-response .markdown,
      model-response .markdown-main-panel,
      model-response p,
      model-response li,
      model-response td,
      model-response th {
        font-size: ${sizeVal} !important;
        line-height: 1.6 !important;
      }
      model-response code,
      model-response pre,
      .formatted-code-block-internal-container pre,
      .formatted-code-block-internal-container code {
        font-size: calc(${sizeVal} * 0.875) !important;
        line-height: 1.5 !important;
      }
    `;
  }

  async function init() {
    if (isInitialized) return;
    const settings = await NLM.Storage.getAll();
    applyWidth(settings.geminiChatWidthPercent ?? 75);
    applyFontSize(settings.geminiFontSizePercent ?? 100);

    storageListener = (changes, area) => {
      if (area !== 'sync') return;
      if (changes.geminiChatWidthPercent !== undefined) {
        applyWidth(changes.geminiChatWidthPercent.newValue);
      }
      if (changes.geminiFontSizePercent !== undefined) {
        applyFontSize(changes.geminiFontSizePercent.newValue);
      }
    };
    chrome.storage.onChanged.addListener(storageListener);
    isInitialized = true;
  }

  function destroy() {
    document.getElementById(WIDTH_STYLE_ID)?.remove();
    document.getElementById(FONT_STYLE_ID)?.remove();
    if (storageListener) {
      chrome.storage.onChanged.removeListener(storageListener);
      storageListener = null;
    }
    isInitialized = false;
  }

  return { init, destroy, applyWidth, applyFontSize };
})();
