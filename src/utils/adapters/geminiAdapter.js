/**
 * NLM Enhancer - Gemini 站点语义适配器 (NLM.Adapters.Gemini)
 * 职责：集中维护 gemini.google.com 的全部 DOM 选择器与语义化探测逻辑，
 * 将易变的官方 DOM 结构与上层功能引擎彻底解耦（单文件 < 220 行，单函数 < 50 行）。
 */

var NLM = window.NLM || {};
window.NLM = NLM;
NLM.Adapters = NLM.Adapters || {};

NLM.Adapters.Gemini = (() => {
  const INPUT_SELECTORS = [
    '[data-test-id="prompt-input"][contenteditable="true"]',
    'chat-window input-container rich-textarea [contenteditable="true"]',
    'chat-window input-container rich-textarea .ql-editor',
    'chat-window input-area-v2 [contenteditable="true"]',
    'input-container rich-textarea [contenteditable="true"]',
    'input-container rich-textarea .ql-editor',
    'rich-textarea [contenteditable="true"]',
    'rich-textarea .ql-editor',
    'div[contenteditable="true"][role="textbox"]',
    '.input-area textarea',
    'chat-window textarea',
    'chat-window [contenteditable="true"]'
  ];

  const INPUT_CONTAINER_SELECTORS = [
    'chat-window input-container .input-area-container',
    'chat-window input-area-v2',
    'chat-window fieldset.input-area-container',
    'chat-window input-container',
    'input-container .input-area-container',
    'input-area-v2',
    '.input-area-container',
    'fieldset.input-area-container',
    'input-container',
    '.input-area',
    'rich-textarea'
  ];

  const EXCLUDED_ANCESTOR_SELECTOR = [
    'immersive-panel',
    'immersive-editor',
    'code-immersive-panel',
    'extended-response-panel',
    'deep-research-immersive-panel',
    'immersive-entry-chip',
    'model-response',
    'response-container',
    'message-content',
    'user-query',
    '.user-query-container',
    'infinite-scroller.chat-history',
    '.chat-history-scroll-container',
    'nav',
    'aside',
    '[role="navigation"]',
    '[role="dialog"]',
    '[role="alertdialog"]',
    '.cdk-overlay-container',
    '[data-tm-translated-copy]'
  ].join(', ');

  const SEND_BUTTON_SELECTORS = [
    'button.send-button',
    'button[aria-label*="Send"]',
    'button[aria-label*="send"]',
    'button[aria-label*="发送"]',
    'button[aria-label*="傳送"]',
    '[data-send-button]'
  ];

  const USER_TURN_SELECTORS = [
    'section[data-test-id="user-query"]',
    '[data-test-id="user-query"]',
    '[data-testid="user-prompt-bubble"]',
    'user-query',
    '.user-query-container',
    'user-query-content',
    'div[aria-label="User message"]',
    '[data-message-author-role="user"]'
  ];

  const MODEL_TURN_SELECTORS = [
    'section[data-turn-content-visibility]:not([data-test-id="user-query"])',
    '[data-test-id="model-response"]',
    '[data-testid="model-response"]',
    'model-response',
    '.model-response',
    'response-container',
    '.presented-response-container',
    '[aria-label="Gemini response"]',
    '[data-message-author-role="assistant"]',
    '[data-message-author-role="model"]'
  ];

  function isVisible(el) {
    if (!el || typeof el.getBoundingClientRect !== 'function') return false;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    if (el.offsetParent === null) {
      const pos = window.getComputedStyle(el).position;
      if (pos !== 'fixed' && pos !== 'sticky') return false;
    }
    return true;
  }

  function isMatch() {
    return window.location.hostname.includes('gemini.google.com');
  }

  function getConversationId() {
    const match = window.location.pathname.match(/\/(?:app|gem\/[^/]+)\/([a-zA-Z0-9_-]+)/);
    return match ? match[1] : null;
  }

  function isChatPage() {
    const path = window.location.pathname.replace(/^\/u\/\d+(?=\/|$)/, '') || '/';
    if (path === '/' || path === '/app' || path.startsWith('/app/')) return true;
    if (/^\/gem\/(?!create(?:\/|$)|edit(?:\/|$)|view(?:\/|$))[^/]+(?:\/[^/]+)?\/?$/.test(path)) return true;
    return false;
  }

  function isValidChatElement(el, isContainer) {
    if (!isVisible(el)) return false;
    if (el.closest(EXCLUDED_ANCESTOR_SELECTOR)) return false;
    const rect = el.getBoundingClientRect();
    if (rect.bottom <= 0 || rect.top >= window.innerHeight) return false;
    const maxH = Math.max(360, window.innerHeight * 0.45);
    if (rect.height > maxH) return false;
    if (isContainer && rect.width < 120) return false;
    return true;
  }

  function hasPromptCue(el) {
    const label = (
      el.getAttribute?.('aria-label') ||
      el.getAttribute?.('placeholder') ||
      el.getAttribute?.('data-placeholder') ||
      ''
    ).trim();
    return /(提问|问|输入|Ask|prompt|Gemini|follow-up|message)/i.test(label);
  }

  function pickBottomMostCandidate(selectors, isContainer) {
    for (const sel of selectors) {
      let nodes;
      try {
        nodes = document.querySelectorAll(sel);
      } catch (_) {
        continue;
      }
      const valid = [];
      for (const el of nodes) {
        if (isValidChatElement(el, isContainer)) valid.push(el);
      }
      if (valid.length === 0) continue;
      valid.sort((a, b) => {
        const ra = a.getBoundingClientRect();
        const rb = b.getBoundingClientRect();
        if (Math.abs(rb.bottom - ra.bottom) > 8) return rb.bottom - ra.bottom;
        const aCue = !isContainer && hasPromptCue(a) ? 1 : 0;
        const bCue = !isContainer && hasPromptCue(b) ? 1 : 0;
        if (bCue !== aCue) return bCue - aCue;
        const aInChat = a.closest('chat-window, input-container') ? 1 : 0;
        const bInChat = b.closest('chat-window, input-container') ? 1 : 0;
        if (bInChat !== aInChat) return bInChat - aInChat;
        return ra.height - rb.height;
      });
      return valid[0];
    }
    return null;
  }

  function resolveComposerContainer(input) {
    const known = input.closest('.input-area-container, input-area-v2, input-container, form');
    if (known && isValidChatElement(known, true)) return known;

    const maxH = Math.max(360, window.innerHeight * 0.45);
    let cur = input.parentElement;
    for (let depth = 0; depth < 8 && cur && cur !== document.body; depth += 1, cur = cur.parentElement) {
      if (cur.matches('main, chat-window') || cur.closest(EXCLUDED_ANCESTOR_SELECTOR)) break;
      const r = cur.getBoundingClientRect();
      if (r.height > maxH || r.width > window.innerWidth * 0.85) break;
      if (r.width >= 260 && r.height >= 44 && cur.querySelector('button')) {
        const s = window.getComputedStyle(cur);
        const br = parseFloat(s.borderTopLeftRadius) || 0;
        const hasShadow = s.boxShadow && s.boxShadow !== 'none';
        const hasBorder = (parseFloat(s.borderTopWidth) || 0) > 0 && s.borderTopStyle !== 'none';
        if (br >= 14 || hasShadow || hasBorder) return cur;
      }
    }
    const fallback = input.parentElement;
    return isValidChatElement(fallback, true) ? fallback : input;
  }

  function findChatInput() {
    if (!isChatPage()) return null;
    return pickBottomMostCandidate(INPUT_SELECTORS, false);
  }

  function findChatInputContainer() {
    if (!isChatPage()) return null;
    const direct = pickBottomMostCandidate(INPUT_CONTAINER_SELECTORS, true);
    if (direct) return direct;
    const input = findChatInput();
    if (!input) return null;
    return resolveComposerContainer(input);
  }

  function findSendButton() {
    for (const sel of SEND_BUTTON_SELECTORS) {
      try {
        const btn = document.querySelector(sel);
        if (btn && btn.offsetParent !== null && !btn.disabled) return btn;
      } catch (_) {}
    }
    const container = findChatInputContainer();
    if (!container) return null;
    for (const btn of container.querySelectorAll('button')) {
      const icon = btn.querySelector('mat-icon, .material-icons, .material-symbols-outlined');
      if (icon && icon.textContent?.trim().toLowerCase() === 'send' && btn.offsetParent !== null) {
        return btn;
      }
    }
    return null;
  }

  function extractCleanText(el, contentSel) {
    if (!el) return '';
    const target = (contentSel && el.querySelector(contentSel)) || el;
    const clone = target.cloneNode(true);
    clone.querySelectorAll(
      'button, mat-icon, svg, .citation-marker, .nlm-quote-btn, .nlm-gemini-quote-btn, ' +
      '.response-footer, .message-actions, model-thoughts, .thoughts-container'
    ).forEach((n) => n.remove());
    return (clone.innerText || clone.textContent || '').trim();
  }

  function findAllMessages() {
    const root = document.querySelector('chat-window, infinite-scroller.chat-history, main') || document.body;
    const combined = `${USER_TURN_SELECTORS.join(', ')}, ${MODEL_TURN_SELECTORS.join(', ')}`;
    const rawNodes = Array.from(root.querySelectorAll(combined));
    const topNodes = rawNodes.filter((node) => {
      let p = node.parentElement;
      while (p && p !== root) {
        if (p.matches && p.matches(combined)) return false;
        p = p.parentElement;
      }
      return true;
    });

    const userCombined = USER_TURN_SELECTORS.join(', ');
    const messages = [];
    for (const el of topNodes) {
      if (el.style.display === 'none' || el.classList.contains('nlm-hidden-msg')) continue;
      const isUser = el.matches(userCombined);
      const contentSel = isUser
        ? '[data-testid="user-prompt-content"], .query-text, .user-query-bubble-with-background, .query-content'
        : '.markdown-main-panel, .markdown, message-content, .model-response-text';
      const text = extractCleanText(el, contentSel);
      if (text) {
        messages.push({ type: isUser ? 'user' : 'model', element: el, text });
      }
    }
    return messages;
  }

  function findTurns() {
    const turns = [];
    const containers = Array.from(document.querySelectorAll('.conversation-container, div[data-turn-id]'));
    if (containers.length > 0) {
      containers.forEach((pair, index) => {
        const qEl = pair.querySelector(USER_TURN_SELECTORS.join(', '));
        const aEl = pair.querySelector(MODEL_TURN_SELECTORS.join(', '));
        if (!qEl) return;
        const text = extractCleanText(qEl, '.query-text, .user-query-bubble-with-background');
        if (text) {
          turns.push({ index, element: pair, questionEl: qEl, answerEl: aEl || pair, text });
        }
      });
      if (turns.length > 0) return turns;
    }

    const msgs = findAllMessages();
    let idx = 0;
    for (let i = 0; i < msgs.length; i++) {
      if (msgs[i].type !== 'user') continue;
      const next = msgs[i + 1] && msgs[i + 1].type === 'model' ? msgs[i + 1].element : msgs[i].element;
      turns.push({
        index: idx++,
        element: msgs[i].element.parentElement || msgs[i].element,
        questionEl: msgs[i].element,
        answerEl: next,
        text: msgs[i].text
      });
    }
    return turns;
  }

  function findChatScrollContainer() {
    const direct = document.querySelector('infinite-scroller.chat-history, .chat-history-scroll-container, chat-window-content');
    if (direct && direct.scrollHeight > direct.clientHeight) return direct;
    const msg = document.querySelector(
      'section[data-test-id="user-query"], [data-test-id="user-query"], [data-testid="user-prompt-bubble"], user-query, model-response, .conversation-container'
    );
    if (msg) {
      let parent = msg.parentElement;
      while (parent && parent !== document.body) {
        const oy = window.getComputedStyle(parent).overflowY;
        if ((oy === 'auto' || oy === 'scroll') && parent.scrollHeight > parent.clientHeight + 20) {
          return parent;
        }
        parent = parent.parentElement;
      }
    }
    let best = null;
    let bestArea = 0;
    for (const el of document.querySelectorAll('div, main, section')) {
      if (el.scrollHeight <= el.clientHeight + 40) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 400 || r.height < 200) continue;
      const oy = window.getComputedStyle(el).overflowY;
      if (oy !== 'auto' && oy !== 'scroll') continue;
      const area = r.width * r.height;
      if (area > bestArea) {
        bestArea = area;
        best = el;
      }
    }
    return best || direct || document.querySelector('main') || document.documentElement;
  }

  function isAIGenerating() {
    const selectors = [
      'button[aria-label*="Stop"]',
      'button[aria-label*="stop"]',
      'button[aria-label*="停止"]',
      'button.stop-button',
      '.stop-icon',
      'model-response .loading-indicator'
    ];
    for (const sel of selectors) {
      try {
        const el = document.querySelector(sel);
        if (el && el.offsetParent !== null) return true;
      } catch (_) {}
    }
    return false;
  }

  return {
    name: 'gemini',
    isMatch,
    isChatPage,
    getConversationId,
    findChatInput,
    findChatInputContainer,
    findSendButton,
    findAllMessages,
    findTurns,
    findChatScrollContainer,
    isAIGenerating
  };
})();
