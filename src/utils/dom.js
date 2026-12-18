/**
 * NLM Enhancer DOM 工具模块
 * 提供 MutationObserver、元素查找等通用 DOM 操作辅助
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.DOM = (() => {
  /**
   * 检查当前页面是否弹出了可见的对话框/模态覆盖层
   * @returns {boolean}
   */
  function isDialogOrModalVisible() {
    const dialogSelectors = [
      'mat-dialog-container',
      '.mat-mdc-dialog-container',
      '.nlm-delete-sources-modal-overlay',
      '.nlm-merge-wizard-overlay',
      'div.dialog-container[role="dialog"]',
      'search-dialog',
      '.search-dialog-container',
      '.cdk-overlay-backdrop.cdk-overlay-dark-backdrop.cdk-overlay-backdrop-showing'
    ];
    for (const sel of dialogSelectors) {
      const els = document.querySelectorAll(sel);
      for (const el of els) {
        if (el.offsetWidth > 0 && el.offsetHeight > 0) {
          return true;
        }
      }
    }
    // 兼容 Gemini 搜索浮层及其他无特定类名的模态对话框（排除插件自身弹窗与小气泡）
    const genericOverlays = document.querySelectorAll('[role="dialog"], [aria-modal="true"], .cdk-overlay-pane > *');
    for (const el of genericOverlays) {
      if (el.closest('[class*="nlm-"]')) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width >= 300 && rect.height >= 200) {
        return true;
      }
    }
    return false;
  }

  /**
   * 查找 Gemini 聊天提问输入框
   * @returns {HTMLElement|null}
   */
  function findGeminiChatInput() {
    const geminiSelectors = [
      'rich-textarea [contenteditable="true"]',
      'rich-textarea .ql-editor',
      'div[contenteditable="true"][role="textbox"]',
      '.input-area textarea',
      'chat-window textarea',
      'chat-window [contenteditable="true"]',
      'textarea[placeholder*="Ask"]'
    ];
    for (const sel of geminiSelectors) {
      try {
        const el = document.querySelector(sel);
        if (el && typeof el.getBoundingClientRect === 'function' && el.getBoundingClientRect().height > 0 && el.offsetParent !== null) {
          return el;
        }
      } catch { /* skip */ }
    }
    return null;
  }

  /**
   * 查找 NotebookLM 或 Gemini 的聊天输入框 (适配多种可能的 DOM 结构与更新版本)
   * @returns {HTMLElement|null}
   */
  function findChatInput() {
    const isGemini = window.location.hostname.includes('gemini.google.com');
    if (!isGemini && !window.location.pathname.includes('/notebook/')) {
      return null;
    }
    if (isDialogOrModalVisible()) {
      return null;
    }
    if (isGemini) {
      if (NLM.Adapters?.Gemini?.findChatInput) {
        return NLM.Adapters.Gemini.findChatInput();
      }
      return findGeminiChatInput();
    }

    // 优先匹配：对话面板或 omnibar 内的 textarea
    const chatPanel = document.querySelector('section.chat-panel, chat-panel, .chat-panel, omnibar, .omnibar-container');
    if (chatPanel) {
      const input = chatPanel.querySelector(
        'omnibar textarea.query-box-input, omnibar textarea, .omnibar-container textarea, textarea.query-box-input, textarea[placeholder*="开始输入"], textarea[placeholder*="Start typing"], textarea[placeholder*="输入"], textarea[placeholder*="type"], textarea[placeholder*="Ask"], textarea[placeholder*="ask"], textarea[placeholder*="提问"], textarea[placeholder*="创作"]'
      );
      if (input && typeof input.getBoundingClientRect === 'function' && input.getBoundingClientRect().height > 0 && input.offsetParent !== null) {
        return input;
      }
    }

    // === 策略1：通过 placeholder 精确匹配聊天输入框 ===
    const placeholderSelectors = [
      'textarea[placeholder*="开始输入"]',
      'textarea[placeholder*="Start typing"]',
      'textarea[placeholder*="输入"]',
      'textarea[placeholder*="type"]',
      'textarea[placeholder*="Ask"]',
      'textarea[placeholder*="ask"]',
      'textarea[placeholder*="提问"]',
      'textarea[placeholder*="创作"]',
      'div[contenteditable="true"][data-placeholder*="输入"]',
      'div[contenteditable="true"][data-placeholder*="type"]',
      'div[contenteditable="true"][aria-placeholder*="输入"]',
    ];

    for (const selector of placeholderSelectors) {
      try {
        const els = document.querySelectorAll(selector);
        for (const el of els) {
          if (typeof el.getBoundingClientRect === 'function' && el.getBoundingClientRect().height > 0 && el.offsetParent !== null) {
            return el;
          }
        }
      } catch { /* 选择器无效时跳过 */ }
    }

    // === 策略2：在右侧主内容区查找输入框，排除左侧面板 ===
    const allInputs = document.querySelectorAll(
      'textarea, div[contenteditable="true"][role="textbox"], div[contenteditable="true"]'
    );

    for (const el of allInputs) {
      if (el.closest('aside') || el.closest('[role="complementary"]') ||
          el.closest('nav') || el.closest('[role="navigation"]')) {
        continue;
      }

      const placeholder = (el.getAttribute('placeholder') || el.getAttribute('aria-label') || '').toLowerCase();
      if (placeholder.includes('搜索') || placeholder.includes('search') ||
          placeholder.includes('source') || placeholder.includes('来源') ||
          placeholder.includes('url') || placeholder.includes('网络')) {
        continue;
      }

      if (typeof el.getBoundingClientRect === 'function' && el.getBoundingClientRect().height > 0 && el.offsetParent !== null) {
        return el;
      }
    }

    // === 策略3：通过位置启发式——取页面底部的可见输入框 ===
    let bestCandidate = null;
    let bestBottom = 0;
    for (const el of allInputs) {
      if (typeof el.getBoundingClientRect !== 'function') continue;
      const rect = el.getBoundingClientRect();
      if (rect.height > 0 && el.offsetParent !== null && rect.bottom > bestBottom) {
        bestBottom = rect.bottom;
        bestCandidate = el;
      }
    }
    return bestCandidate;
  }

  /**
   * 查找输入框的容器（视觉外框）
   * @returns {HTMLElement|null}
   */
  function findChatInputContainer() {
    if (isDialogOrModalVisible()) {
      return null;
    }
    if (window.location.hostname.includes('gemini.google.com') && NLM.Adapters?.Gemini) {
      return NLM.Adapters.Gemini.findChatInputContainer();
    }
    if (!window.location.pathname.includes('/notebook/')) {
      return null;
    }

    // 优先取对话面板内 omnibar 的 query-box 视觉外框
    const chatPanel = document.querySelector('section.chat-panel, chat-panel, .chat-panel, omnibar, .omnibar-container');
    if (chatPanel) {
      const queryBox = chatPanel.querySelector('omnibar .query-box, omnibar .query-box-container, omnibar .input-group, omnibar .bottom-container, .query-box, .query-box-container');
      if (queryBox && queryBox.offsetWidth > 0 && queryBox.offsetHeight > 0) {
        return queryBox;
      }
    }

    const input = findChatInput();
    if (!input) return null;

    return input.closest('.query-box') || 
           input.closest('.query-box-container') ||
           input.closest('.input-group') ||
           input.closest('omnibar') ||
           input.parentElement;
  }

  /**
   * 获取输入框的文本内容
   * @param {HTMLElement} input
   * @returns {string}
   */
  function getInputText(input) {
    if (input instanceof HTMLTextAreaElement) {
      return input.value;
    }
    return input.innerText ?? input.textContent ?? '';
  }

  /**
   * 设置输入框的文本内容
   * @param {HTMLElement} input
   * @param {string} text
   */
  function setInputText(input, text) {
    if (input instanceof HTMLTextAreaElement) {
      // 使用原生 setter 以触发 React 的事件系统
      const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
        window.HTMLTextAreaElement.prototype, 'value'
      ).set;
      nativeInputValueSetter.call(input, text);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    } else {
      // contenteditable
      input.focus();
      document.execCommand('selectAll', false, null);
      document.execCommand('insertText', false, text);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }

  /**
   * 在输入框末尾追加文本
   * @param {HTMLElement} input
   * @param {string} text
   * @param {string} [separator] 可选分隔符，默认 '\n\n'
   */
  function appendToInput(input, text, separator = '\n\n') {
    if (input instanceof HTMLTextAreaElement) {
      const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
        window.HTMLTextAreaElement.prototype, 'value'
      ).set;
      const current = input.value;
      let prefix = '';
      if (current.trim().length > 0) {
        if (separator === '\n') {
          prefix = current.endsWith('\n') ? '' : '\n';
        } else {
          prefix = separator;
        }
      }
      nativeInputValueSetter.call(input, current + prefix + text);
      input.selectionStart = input.selectionEnd = input.value.length;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    } else {
      // contenteditable（兼容 Gemini Neon Lexical 编辑器、Quill 及 ProseMirror）
      input.focus();
      const sel = window.getSelection();
      const range = document.createRange();
      const lastChild = input.lastElementChild || input;
      range.selectNodeContents(lastChild);
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);

      const current = (input.innerText ?? '').trim();
      let prefix = '';
      if (current.length > 0) {
        if (separator === '\n') {
          prefix = current.endsWith('\n') ? '' : '\n';
        } else {
          prefix = separator;
        }
      }
      const payload = prefix + text;
      const beforeLen = (input.innerText ?? '').length;
      let inserted = false;

      // 优先通过原生 ClipboardEvent('paste') 写入 Lexical 编辑器，首击即生效且 100% 保留换行
      if (input.dataset?.lexicalEditor === 'true') {
        try {
          const dt = new DataTransfer();
          dt.setData('text/plain', payload);
          const pasteEvt = new ClipboardEvent('paste', {
            bubbles: true,
            cancelable: true,
            clipboardData: dt
          });
          input.dispatchEvent(pasteEvt);
          inserted = (input.innerText ?? '').length > beforeLen;
        } catch (_) {}
      }

      if (!inserted) {
        try {
          document.execCommand('insertText', false, payload);
          inserted = (input.innerText ?? '').length > beforeLen;
        } catch (_) {}
      }

      if (!inserted) {
        input.appendChild(document.createTextNode(payload));
      }

      if (input.classList) {
        input.classList.remove('ql-blank');
      }
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }

  /**
   * 查找发送按钮
   * @returns {HTMLElement|null}
   */
  function findSendButton() {
    if (window.location.hostname.includes('gemini.google.com') && NLM.Adapters?.Gemini) {
      return NLM.Adapters.Gemini.findSendButton();
    }
    const selectors = [
      'omnibar button[aria-label*="Send"]',
      'omnibar button[aria-label*="send"]',
      'omnibar button[aria-label*="发送"]',
      'omnibar .send-button',
      'button[aria-label*="Send"]',
      'button[aria-label*="send"]',
      'button[aria-label*="发送"]',
      'button[data-tooltip*="Send"]',
      'button[data-tooltip*="send"]',
      'button[mattooltip*="Send"]',
      '[data-send-button]',
      '.send-button',
    ];

    for (const selector of selectors) {
      try {
        const btn = document.querySelector(selector);
        if (btn && btn.offsetParent !== null) return btn;
      } catch { /* 选择器无效时跳过 */ }
    }

    // 兜底：仅在对话面板或 omnibar 内部查找含 send 图标的按钮
    const chatContainer = document.querySelector('section.chat-panel, chat-panel, omnibar, .chat-panel');
    if (chatContainer) {
      const buttons = chatContainer.querySelectorAll('button');
      for (const btn of buttons) {
        const icon = btn.querySelector('mat-icon, .material-icons, .material-symbols-outlined');
        if (icon && icon.textContent?.trim().toLowerCase() === 'send' && btn.offsetParent !== null) {
          return btn;
        }
      }
    }
    return null;
  }

  /**
   * 等待元素出现
   * @param {string} selector
   * @param {number} timeout - 超时时间(ms)
   * @returns {Promise<HTMLElement>}
   */
  function waitForElement(selector, timeout = 10000) {
    return new Promise((resolve, reject) => {
      const existing = document.querySelector(selector);
      if (existing) {
        resolve(existing);
        return;
      }

      const observer = new MutationObserver(() => {
        const el = document.querySelector(selector);
        if (el) {
          observer.disconnect();
          resolve(el);
        }
      });

      observer.observe(document.body, { childList: true, subtree: true });

      setTimeout(() => {
        observer.disconnect();
        reject(new Error(`[NLM Enhancer] 等待元素超时: ${selector}`));
      }, timeout);
    });
  }

  /**
   * 查找所有对话消息节点
   * @returns {Array<{type: 'user'|'model', element: HTMLElement, text: string}>}
   */
  function findAllMessages() {
    if (window.location.hostname.includes('gemini.google.com') && NLM.Adapters?.Gemini) {
      return NLM.Adapters.Gemini.findAllMessages();
    }
    const messages = [];
    const chatArea = document.querySelector('.chat-panel-content, .chat-panel, section.chat-panel, main') || document.body;

    // 优先匹配新版 / 标准消息对结构
    const pairs = chatArea.querySelectorAll('.chat-message-pair, chat-message');
    if (pairs.length > 0) {
      pairs.forEach(pair => {
        if (pair.style.display === 'none' || pair.classList.contains('nlm-hidden-msg')) return;

        // 用户提问消息
        const userContainer = pair.querySelector('.from-user-container, .from-user-message-card-content, [data-message-author-role="user"]');
        if (userContainer) {
          const contentEl = userContainer.querySelector('.message-text-content, .message-content, p') || userContainer;
          const clone = contentEl.cloneNode(true);
          clone.querySelectorAll('button, mat-icon, .citation-marker, .nlm-quote-btn').forEach(el => el.remove());
          const text = clone.innerText?.trim() || clone.textContent?.trim() || '';
          if (text) {
            messages.push({ type: 'user', element: userContainer, text });
          }
        }

        // AI 回答消息
        const modelContainer = pair.querySelector('.to-user-container, .to-user-message-card-content, [data-message-author-role="assistant"]');
        if (modelContainer) {
          const contentEl = modelContainer.querySelector('.message-text-content, .message-content, .markdown') || modelContainer;
          const clone = contentEl.cloneNode(true);
          clone.querySelectorAll('.mat-mdc-card-actions, .suggestions-container, button, mat-icon, .citation-marker, .nlm-quote-btn').forEach(el => el.remove());
          const text = clone.innerText?.trim() || clone.textContent?.trim() || '';
          if (text) {
            messages.push({ type: 'model', element: modelContainer, text });
          }
        }
      });

      if (messages.length > 0) return messages;
    }

    // 兼容历史版本单卡片选择器
    const containerSelectors = [
      '.individual-message',
      'mat-mdc-card.from-user-message-card-content',
      'mat-mdc-card.to-user-message-card-content'
    ];

    let messageEls = [];
    for (const sel of containerSelectors) {
      const els = chatArea.querySelectorAll(sel);
      if (els.length > 0) {
        messageEls = Array.from(els);
        break;
      }
    }

    messageEls.forEach((child) => {
      if (child.style.display === 'none' || child.classList.contains('nlm-hidden-msg')) return;
      const contentEl = child.querySelector('.message-text-content, .message-content, .mat-mdc-card-content') || child;
      const clone = contentEl.cloneNode(true);
      clone.querySelectorAll('.mat-mdc-card-actions, .suggestions-container, button, mat-icon, .citation-marker, .nlm-quote-btn').forEach(el => el.remove());
      const text = clone.innerText?.trim() || clone.textContent?.trim() || '';
      if (!text) return;

      const isUser = child.classList.contains('from-user-message-card-content') ||
                     child.querySelector('.from-user-message-card-content, .from-user-container') !== null ||
                     child.classList.contains('user');

      messages.push({
        type: isUser ? 'user' : 'model',
        element: child,
        text
      });
    });

    return messages;
  }

  /**
   * 创建一个带防抖的 MutationObserver
   * @param {Function} callback
   * @param {number} debounceMs
   * @returns {MutationObserver}
   */
  function createDebouncedObserver(callback, debounceMs = 300) {
    let timer = null;
    return new MutationObserver(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(callback, debounceMs);
    });
  }

  /**
   * 显示临时 Toast 提示
   * @param {string} message
   * @param {number} x - 水平位置
   * @param {number} y - 垂直位置
   * @param {boolean} success
   * @param {number} duration - 显示时长(ms)
   */
  function showToast(message, x, y, success = true, duration = 2000) {
    const toast = document.createElement('div');
    toast.className = 'nlm-toast';
    toast.textContent = message;
    toast.style.cssText = `
      position: fixed;
      left: ${x}px;
      top: ${y - 40}px;
      z-index: 999999;
      padding: 6px 14px;
      border-radius: 8px;
      font-size: 13px;
      font-weight: 500;
      font-family: 'Google Sans', 'Segoe UI', sans-serif;
      pointer-events: none;
      opacity: 0;
      transform: translateY(8px);
      transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
      ${success
        ? 'background: rgba(52, 168, 83, 0.9); color: #fff; box-shadow: 0 4px 12px rgba(52,168,83,0.3);'
        : 'background: rgba(234, 67, 53, 0.9); color: #fff; box-shadow: 0 4px 12px rgba(234,67,53,0.3);'
      }
    `;
    document.body.appendChild(toast);

    requestAnimationFrame(() => {
      toast.style.opacity = '1';
      toast.style.transform = 'translateY(0)';
    });

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(-8px)';
      setTimeout(() => toast.remove(), 300);
    }, duration);
  }

  /**
   * 递归定位当前聊天对话的滚动容器
   * @returns {HTMLElement}
   */
  function findChatScrollContainer() {
    if (window.location.hostname.includes('gemini.google.com') && NLM.Adapters?.Gemini) {
      return NLM.Adapters.Gemini.findChatScrollContainer();
    }
    const msg = document.querySelector('.individual-message, .chat-message-pair, mat-mdc-card.from-user-message-card-content, mat-mdc-card.to-user-message-card-content');
    if (msg) {
      let parent = msg.parentElement;
      while (parent && parent !== document.body) {
        const style = window.getComputedStyle(parent);
        const overflowY = style.overflowY;
        if ((overflowY === 'auto' || overflowY === 'scroll') && parent.scrollHeight > parent.clientHeight) {
          return parent;
        }
        parent = parent.parentElement;
      }
    }
    return document.querySelector('.chat-panel-content, .scroll-area-desktop, .scroll-container, cdk-virtual-scroll-viewport, .chat-viewport, .chat-panel') || document.documentElement;
  }

  /**
   * 安全转义 HTML 特殊字符，防 XSS
   * @param {string} str
   * @returns {string}
   */
  function escapeHtml(str) {
    if (str == null) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  /**
   * 为面板绑定右上角鼠标拖拽调整尺寸交互
   * @param {HTMLElement} panel - 目标面板元素
   * @param {Object} options - 配置项 { handleSelector, minWidth, minHeight, onResizeEnd }
   */
  function makeResizable(panel, options = {}) {
    const {
      handleSelector = '.nlm-resize-handle-tr',
      minWidth = 300,
      minHeight = 300,
      onResizeEnd = null
    } = options;

    const handle = panel.querySelector(handleSelector);
    if (!handle) return;

    let isResizing = false;
    let startX, startY, startWidth, startHeight;
    let finalWidth = 0, finalHeight = 0;

    const onMouseMove = (e) => {
      if (!isResizing) return;
      const dx = e.clientX - startX;
      const dy = startY - e.clientY; // 底部固定向上拉伸
      finalWidth = Math.max(minWidth, startWidth + dx);
      finalHeight = Math.max(minHeight, startHeight + dy);
      panel.style.width = `${finalWidth}px`;
      panel.style.height = `${finalHeight}px`;
    };

    const onMouseUp = () => {
      if (isResizing) {
        isResizing = false;
        document.removeEventListener('mousemove', onMouseMove);
        document.removeEventListener('mouseup', onMouseUp);
        if (typeof onResizeEnd === 'function') {
          onResizeEnd({ width: finalWidth, height: finalHeight });
        }
      }
    };

    handle.addEventListener('mousedown', (e) => {
      isResizing = true;
      startX = e.clientX;
      startY = e.clientY;
      startWidth = panel.offsetWidth;
      startHeight = panel.offsetHeight;
      finalWidth = startWidth;
      finalHeight = startHeight;
      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);
      e.preventDefault();
    });
  }

  /**
   * 统一剪贴板复制工具，带 execCommand 兜底
   * @param {string} text - 要复制的文本
   * @param {string} [successMsg] - 复制成功时提示的 Toast 消息 (可选)
   * @returns {Promise<boolean>}
   */
  async function copyToClipboard(text, successMsg = null) {
    if (!text) return false;
    let success = false;
    try {
      await navigator.clipboard.writeText(text);
      success = true;
    } catch (e) {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        textarea.style.pointerEvents = 'none';
        document.body.appendChild(textarea);
        textarea.select();
        success = document.execCommand('copy');
        textarea.remove();
      } catch (fallbackErr) {
        console.warn('[NLM DOM] 复制到剪贴板失败:', fallbackErr);
        success = false;
      }
    }
    if (success && successMsg) {
      showToast(successMsg, window.innerWidth / 2, window.innerHeight - 80, true);
    }
    return success;
  }

  /**
   * 获取或创建顶部导航栏右侧共享操作容器（避开对话区右上角，不遮挡原生按钮）
   */
  function getOrCreateTopActionBar() {
    let bar = document.getElementById('nlm-top-action-bar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'nlm-top-action-bar';
      bar.addEventListener('click', (e) => e.stopPropagation());
      bar.addEventListener('mousedown', (e) => e.stopPropagation());
    }
    const candidates = Array.from(document.querySelectorAll('header button, mat-toolbar button, button'));
    const anchor = candidates.find(btn => {
      if (btn.closest('#nlm-top-action-bar') || btn.offsetParent === null) return false;
      const rect = btn.getBoundingClientRect();
      if (rect.top < 0 || rect.bottom > 90 || rect.width <= 20) return false;
      const cls = String(btn.className || '');
      const label = `${btn.textContent || ''} ${btn.getAttribute('aria-label') || ''}`;
      return /create-notebook|share-button/i.test(cls) || /创建笔记本|Create notebook|分享|Share/i.test(label);
    });
    if (anchor && anchor.parentElement) {
      let insertRef = anchor;
      while (insertRef.parentElement && insertRef.parentElement !== document.body) {
        const p = insertRef.parentElement;
        if (p.tagName === 'HEADER' || p.tagName === 'MAT-TOOLBAR') break;
        const siblings = Array.from(p.children).filter(c => c.id !== 'nlm-top-action-bar');
        if (siblings.length === 1) {
          insertRef = p;
        } else {
          break;
        }
      }
      bar.style.cssText = 'display:inline-flex;align-items:center;gap:6px;margin-right:8px;flex-shrink:0;position:relative;z-index:9990;font-family:system-ui,-apple-system,sans-serif;';
      if (bar.parentElement !== insertRef.parentElement || bar.nextElementSibling !== insertRef) {
        insertRef.parentElement.insertBefore(bar, insertRef);
      }
      return bar;
    }
    bar.style.cssText = 'position:fixed;top:12px;left:50%;transform:translateX(-50%);display:inline-flex;align-items:center;gap:6px;z-index:9990;font-family:system-ui,-apple-system,sans-serif;';
    if (bar.parentElement !== document.body) {
      document.body.appendChild(bar);
    }
    return bar;
  }

  return {
    findChatInput,
    getInputText,
    setInputText,
    appendToInput,
    findSendButton,
    waitForElement,
    findAllMessages,
    createDebouncedObserver,
    showToast,
    findChatInputContainer,
    isDialogOrModalVisible,
    findChatScrollContainer,
    escapeHtml,
    makeResizable,
    copyToClipboard,
    getOrCreateTopActionBar,
  };
})();

/**
 * NLM Enhancer 统一面板互斥管理器 (PanelManager)
 * 实现跨模块互斥面板解耦管理，杜绝各功能模块直接硬编码互相调用的紧耦合
 */
NLM.PanelManager = (() => {
  const panels = new Map(); // id -> { close: Function }
  let activeId = null;

  function register(id, handlers) {
    panels.set(id, handlers);
  }

  function unregister(id) {
    panels.delete(id);
    if (activeId === id) activeId = null;
  }

  function activate(id) {
    if (activeId && activeId !== id) {
      const prev = panels.get(activeId);
      if (prev && typeof prev.close === 'function') {
        try { prev.close(); } catch (e) { console.warn('[NLM PanelManager] 关闭面板异常:', e); }
      }
    }
    activeId = id;
  }

  function deactivate(id) {
    if (activeId === id) {
      activeId = null;
    }
  }

  function closeAll() {
    if (activeId) {
      const prev = panels.get(activeId);
      if (prev && typeof prev.close === 'function') {
        try { prev.close(); } catch (e) {}
      }
      activeId = null;
    }
  }

  function getActive() {
    return activeId;
  }

  return { register, unregister, activate, deactivate, closeAll, getActive };
})();
