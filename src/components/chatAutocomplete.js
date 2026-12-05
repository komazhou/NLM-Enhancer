/**
 * NLM Enhancer 聊天输入框通用自动补全下拉组件 (Chat Autocomplete)
 * 统一抽象光标位置计算、触发字符探测、浮层定位、键盘导航 (上下切换/回车/Tab) 与互斥销毁
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.ChatAutocomplete = (() => {
  const LOG = '[NLM ChatAutocomplete]';

  // 全局唯一下拉实例追踪（确保同一时刻只能存在一个可见的补全下拉浮层）
  let activeInstance = null;

  /**
   * 判断元素是否为当前聊天输入框
   */
  function isChatInput(el) {
    if (!el) return false;
    const input = NLM.DOM.findChatInput();
    return el === input || (input && input.contains(el));
  }

  /**
   * 分析输入框文本，检测光标位置是否命中触发条件
   * @param {HTMLElement} input
   * @param {string[]} validTriggers - 允许的触发字符数组
   * @param {Function} [validatePrecedingChar] - 前置字符校验函数 (prevChar, trigger) => boolean
   * @returns {{trigger: string, query: string, index: number}|null}
   */
  function getTriggerInfo(input, validTriggers, validatePrecedingChar) {
    if (!validTriggers || validTriggers.length === 0) return null;

    let text = '';
    let cursor = 0;

    if (input instanceof HTMLTextAreaElement || input instanceof HTMLInputElement) {
      cursor = input.selectionStart || 0;
      text = input.value.substring(0, cursor);
    } else {
      // contenteditable 模式
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount) return null;
      const range = sel.getRangeAt(0);
      const textNode = range.startContainer;
      if (input.contains(textNode) && textNode.nodeType === Node.TEXT_NODE) {
        text = textNode.textContent.substring(0, range.startOffset);
        cursor = range.startOffset;
      } else {
        return null;
      }
    }

    // 寻找最靠近光标的触发字符
    let maxIndex = -1;
    let matchedTrigger = null;

    for (const t of validTriggers) {
      const idx = text.lastIndexOf(t);
      if (idx > maxIndex) {
        maxIndex = idx;
        matchedTrigger = t;
      }
    }

    if (maxIndex === -1 || !matchedTrigger) return null;

    // 前置字符校验（例如斜杠前面不能为字母数字）
    if (maxIndex > 0 && typeof validatePrecedingChar === 'function') {
      const prevChar = text.charAt(maxIndex - 1);
      if (!validatePrecedingChar(prevChar, matchedTrigger)) {
        return null;
      }
    }

    const query = text.substring(maxIndex + matchedTrigger.length);

    // 查询词中包含空格或换行视为退出联想
    if (/[\s\n]/.test(query)) return null;

    return { trigger: matchedTrigger, query, index: maxIndex };
  }

  /**
   * 创建一个自动补全控制器实例
   * @param {Object} options
   */
  function createInstance(options) {
    const {
      id = 'autocomplete_' + Math.random().toString(36).substring(2, 8),
      getTriggers,                      // () => string[] 触发字符数组
      validatePrecedingChar,           // (prevChar, trigger) => boolean
      fetchItems,                      // async (trigger, query) => Array<item>
      renderItem,                      // (item, index, isActive) => string
      emptyHtml = '<div class="nlm-autocomplete-empty">无匹配结果</div>',
      footerHtml = '<div class="nlm-autocomplete-footer">按 ↑↓ 切换，Enter/Tab 确认，Esc 取消</div>',
      onSelect                         // (input, item, triggerInfo) => void
    } = options;

    let dropdownEl = null;
    let currentTriggerInfo = null;
    let currentItems = [];
    let activeIndex = 0;
    let isAttached = false;
    let renderRequestId = 0;
    let debounceTimer = null;
    let isComposing = false;

    function close() {
      renderRequestId++;
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      if (dropdownEl) {
        dropdownEl.remove();
        dropdownEl = null;
      }
      document.removeEventListener('click', handleOutsideClick);
      currentTriggerInfo = null;
      currentItems = [];
      activeIndex = 0;
      if (activeInstance && activeInstance.id === id) {
        activeInstance = null;
      }
    }

    function handleOutsideClick(e) {
      if (dropdownEl && !dropdownEl.contains(e.target)) {
        close();
      }
    }

    function updateActiveHighlight() {
      if (!dropdownEl) return;
      dropdownEl.querySelectorAll('.nlm-autocomplete-item').forEach((item, idx) => {
        if (idx === activeIndex) {
          item.classList.add('active');
          item.scrollIntoView({ block: 'nearest' });
        } else {
          item.classList.remove('active');
        }
      });
    }

    function scheduleInputCheck(input) {
      if (debounceTimer) {
        clearTimeout(debounceTimer);
      }
      const delay = isComposing ? 180 : 100;
      debounceTimer = setTimeout(() => {
        processInput(input);
      }, delay);
    }

    async function processInput(input) {
      if (!isChatInput(input)) {
        close();
        return;
      }

      const triggers = typeof getTriggers === 'function' ? getTriggers() : getTriggers;
      if (!triggers || triggers.length === 0) {
        close();
        return;
      }

      const triggerInfo = getTriggerInfo(input, triggers, validatePrecedingChar);
      if (!triggerInfo) {
        close();
        return;
      }

      // 互斥关闭其他已打开的下拉实例
      if (activeInstance && activeInstance.id !== id) {
        activeInstance.close();
      }
      activeInstance = { id, close };

      currentTriggerInfo = triggerInfo;
      await render(input, triggerInfo);
    }

    function handleInput(e) {
      const input = e.target;
      if (!isChatInput(input)) {
        close();
        return;
      }
      scheduleInputCheck(input);
    }

    function handleCompositionStart() {
      isComposing = true;
    }

    function handleCompositionEnd(e) {
      isComposing = false;
      const input = e.target;
      if (isChatInput(input)) {
        scheduleInputCheck(input);
      }
    }

    async function render(input, triggerInfo) {
      const thisRequestId = ++renderRequestId;
      let items = [];
      try {
        items = await fetchItems(triggerInfo.trigger, triggerInfo.query);
      } catch (err) {
        console.warn(LOG, `[${id}] 获取项目失败:`, err);
        items = [];
      }

      // 关键竞态锁：如果在此请求处理期间又有新输入发起或已关闭，直接丢弃过期回包
      if (thisRequestId !== renderRequestId) {
        return;
      }

      currentItems = items;

      if (!dropdownEl) {
        dropdownEl = document.createElement('div');
        dropdownEl.className = 'nlm-autocomplete-dropdown';
        document.body.appendChild(dropdownEl);

        setTimeout(() => {
          document.addEventListener('click', handleOutsideClick);
        }, 50);
      }

      const container = NLM.DOM.findChatInputContainer();
      if (container) {
        const rect = container.getBoundingClientRect();
        dropdownEl.style.left = `${rect.left}px`;
        dropdownEl.style.bottom = `${window.innerHeight - rect.top + 8}px`;
        dropdownEl.style.width = `${Math.min(380, rect.width)}px`;
      }

      if (currentItems.length === 0) {
        const emptyContent = typeof emptyHtml === 'function' ? emptyHtml(triggerInfo.query) : emptyHtml;
        dropdownEl.innerHTML = emptyContent;
        return;
      }

      activeIndex = 0;
      const itemsHtml = currentItems.map((item, index) => {
        return renderItem(item, index, index === 0);
      }).join('');

      dropdownEl.innerHTML = itemsHtml + footerHtml;

      dropdownEl.querySelectorAll('.nlm-autocomplete-item').forEach(itemEl => {
        itemEl.addEventListener('click', (e) => {
          e.stopPropagation();
          const index = parseInt(itemEl.dataset.index, 10);
          const selected = currentItems[index];
          if (selected && currentTriggerInfo && typeof onSelect === 'function') {
            onSelect(input, selected, currentTriggerInfo);
            close();
          }
        });

        itemEl.addEventListener('mouseenter', () => {
          activeIndex = parseInt(itemEl.dataset.index, 10);
          updateActiveHighlight();
        });
      });
    }

    function handleKeydown(e) {
      const input = e.target;
      if (!isChatInput(input) || !dropdownEl) return;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (currentItems.length > 0) {
          activeIndex = (activeIndex + 1) % currentItems.length;
          updateActiveHighlight();
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (currentItems.length > 0) {
          activeIndex = (activeIndex - 1 + currentItems.length) % currentItems.length;
          updateActiveHighlight();
        }
      } else if (e.key === 'Enter' || e.key === 'Tab') {
        if (currentItems.length > 0 && activeIndex < currentItems.length) {
          e.preventDefault();
          e.stopPropagation();
          const selected = currentItems[activeIndex];
          if (selected && currentTriggerInfo && typeof onSelect === 'function') {
            onSelect(input, selected, currentTriggerInfo);
            close();
          }
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    }

    function attach() {
      if (isAttached) return;
      document.addEventListener('input', handleInput, true);
      document.addEventListener('keydown', handleKeydown, true);
      document.addEventListener('compositionstart', handleCompositionStart, true);
      document.addEventListener('compositionend', handleCompositionEnd, true);
      isAttached = true;
    }

    function detach() {
      close();
      document.removeEventListener('input', handleInput, true);
      document.removeEventListener('keydown', handleKeydown, true);
      document.removeEventListener('compositionstart', handleCompositionStart, true);
      document.removeEventListener('compositionend', handleCompositionEnd, true);
      isAttached = false;
    }

    return {
      id,
      attach,
      detach,
      close
    };
  }

  return {
    createInstance,
    getTriggerInfo,
    isChatInput
  };
})();
