/**
 * Gemini Notebook Picker Filter (移动对话至笔记本弹窗极速检索过滤)
 * 职责：
 * 1. 精准探测 Gemini 的“移动对话”弹窗并内嵌挂载原生质感搜索栏；
 * 2. 状态标签化持久化追踪所有笔记本条目，解决过滤后无法恢复的致命问题；
 * 3. 支持实时空格分词检索、Enter 快捷确认首项与 Esc 一键清空；
 * 4. 遵守 SRP 与 DRY，单函数 < 60 行，单文件 < 500 行。
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.GeminiNotebookPickerFilter = (() => {
  const LOG = '[NLM Gemini Picker]';
  let bodyObserver = null;
  let debounceTimer = null;
  let isEnabled = true;

  const DIALOG_TITLE_REGEX = /(移动对话|选择要将此对话移入的笔记本|移入.*笔记本|Move\s+(?:chat|conversation)|Select\s+a\s+notebook)/i;

  function t(key, fallback) {
    if (NLM.i18n && typeof NLM.i18n.get === 'function') {
      const val = NLM.i18n.get(key);
      if (val && val !== key) return val;
    }
    return fallback;
  }

  /**
   * 严格判定目标弹窗是否为“移动对话”笔记本选择模态窗
   */
  function isMoveNotebookDialog(dialog) {
    if (!dialog || !(dialog instanceof HTMLElement)) return false;
    if (dialog.querySelector('.nlm-gemini-nb-search-wrap')) return true;

    // 优先检测叶子节点标题
    const candidates = dialog.querySelectorAll('h1, h2, h3, [role="heading"], .title, header, p, span, div');
    for (const el of candidates) {
      const txt = (el.textContent || '').trim();
      if (txt.length < 50 && DIALOG_TITLE_REGEX.test(txt) && el.children.length === 0) {
        return true;
      }
    }
    return false;
  }

  /**
   * 获取并持久标记弹窗内的所有真实笔记本列表项
   */
  function findNotebookItems(dialog) {
    // 1. 若已有标记项，直接返回全量列表（不受 display: none 影响，确保可完全恢复）
    const tagged = Array.from(dialog.querySelectorAll('[data-nlm-gemini-nb-item="true"]'));
    if (tagged.length > 0) return tagged;

    const isExcluded = (el) => {
      if (el.closest('.nlm-gemini-nb-search-wrap')) return true;
      if (el.closest('header, h1, h2, h3, [role="heading"]')) return true;
      const aria = (el.getAttribute('aria-label') || '').toLowerCase();
      if (aria.includes('close') || aria.includes('关闭')) return true;
      const txt = (el.textContent || '').trim();
      if (!txt || txt.length > 90) return true;
      if (/(移动对话|选择要将此对话移入的笔记本)/.test(txt)) return true;
      return false;
    };

    // 2. 依次匹配常见列表项特征选择器
    const selectors = [
      '[role="listitem"]',
      'mat-list-item',
      '.mat-mdc-list-item',
      '[role="option"]',
      '[role="button"]:not([aria-label*="close"]):not([aria-label*="关闭"])',
      'button:not([aria-label*="close"]):not([aria-label*="关闭"])'
    ];

    for (const sel of selectors) {
      const found = Array.from(dialog.querySelectorAll(sel)).filter(el => !isExcluded(el));
      if (found.length >= 2) {
        found.forEach(el => el.setAttribute('data-nlm-gemini-nb-item', 'true'));
        return found;
      }
    }

    // 3. 兜底策略：查找拥有多行相似子级的滚动容器
    const containers = Array.from(dialog.querySelectorAll('div, [role="list"]'));
    for (const c of containers) {
      if (c.closest('.nlm-gemini-nb-search-wrap')) continue;
      const children = Array.from(c.children).filter(child => !isExcluded(child));
      if (children.length >= 2) {
        const allValid = children.every(ch => {
          const t = (ch.textContent || '').trim();
          return t.length > 0 && t.length < 80;
        });
        if (allValid) {
          children.forEach(ch => ch.setAttribute('data-nlm-gemini-nb-item', 'true'));
          return children;
        }
      }
    }

    return [];
  }

  /**
   * 构造搜索框与空状态 DOM
   */
  function buildSearchElement() {
    const wrap = document.createElement('div');
    wrap.className = 'nlm-gemini-nb-search-wrap';

    const placeholder = t('geminiSearchNotebooksPlaceholder', '搜索笔记本...');
    const emptyText = t('geminiNoMatchingNotebooks', '未找到匹配的笔记本');

    wrap.innerHTML = `
      <div class="nlm-gemini-nb-search-box">
        <span class="nlm-gemini-nb-search-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24"><path d="M15.5 14h-.79l-.28-.27C15.41 12.59 16 11.11 16 9.5 16 5.91 13.09 3 9.5 3S3 5.91 3 9.5 5.91 16 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 14z"/></svg>
        </span>
        <input type="text"
               class="nlm-gemini-nb-search-input"
               placeholder="${placeholder}"
               aria-label="${placeholder}"
               spellcheck="false"
               autocomplete="off" />
        <span class="nlm-gemini-nb-count" style="display: none;"></span>
        <button type="button" class="nlm-gemini-nb-clear" style="display: none;" aria-label="清空" title="清空">
          <svg viewBox="0 0 24 24"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
        </button>
      </div>
      <div class="nlm-gemini-nb-empty" style="display: none;">
        <svg viewBox="0 0 24 24"><path d="M18 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zM6 4h5v8l-2.5-1.5L6 12V4z"/></svg>
        <span>${emptyText}</span>
      </div>
    `;
    return wrap;
  }

  /**
   * 执行列表项多关键词空格匹配过滤（支持 100% 完全还原）
   */
  function applyFilter(query, items, countEl, clearBtn, emptyEl) {
    const q = (query || '').trim().toLowerCase();
    const tokens = q.split(/\s+/).filter(Boolean);
    const hasQuery = tokens.length > 0;

    clearBtn.style.display = hasQuery ? 'flex' : 'none';

    let matchCount = 0;
    items.forEach((item) => {
      const text = (item.textContent || '').toLowerCase();
      const matched = !hasQuery || tokens.every(tok => text.includes(tok));
      if (matched) {
        item.classList.remove('nlm-gemini-item-hidden');
        item.style.display = '';
        matchCount++;
      } else {
        item.classList.add('nlm-gemini-item-hidden');
        item.style.display = 'none';
      }
    });

    if (items.length > 0) {
      countEl.style.display = 'inline-block';
      countEl.textContent = hasQuery ? `${matchCount} / ${items.length}` : `${items.length}`;
    } else {
      countEl.style.display = 'none';
    }

    emptyEl.style.display = (hasQuery && matchCount === 0) ? 'flex' : 'none';
  }

  /**
   * 绑定输入框键盘流交互（Enter 直选首项，Esc 清空/退出）
   */
  function bindInputEvents(input, itemsGetter, countEl, clearBtn, emptyEl) {
    input.addEventListener('input', () => {
      applyFilter(input.value, itemsGetter(), countEl, clearBtn, emptyEl);
    });

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (input.value) {
          e.preventDefault();
          e.stopPropagation();
          input.value = '';
          applyFilter('', itemsGetter(), countEl, clearBtn, emptyEl);
        }
      } else if (e.key === 'Enter') {
        const visibleItems = itemsGetter().filter(item => !item.classList.contains('nlm-gemini-item-hidden') && item.style.display !== 'none');
        if (visibleItems.length > 0) {
          e.preventDefault();
          e.stopPropagation();
          const target = visibleItems[0].querySelector('button, [role="button"]') || visibleItems[0];
          target.click();
        }
      }
    });

    clearBtn.addEventListener('click', () => {
      input.value = '';
      applyFilter('', itemsGetter(), countEl, clearBtn, emptyEl);
      input.focus();
    });
  }

  /**
   * 准确在弹窗正文内部挂载搜索框（紧随副标题之后）
   */
  function mountSearchWrap(dialog, searchWrap) {
    // 严格定位文字长度 < 60 的真实副标题叶子节点，杜绝匹配顶层大容器
    const candidates = Array.from(dialog.querySelectorAll('p, div, span, h2, h3, header'));
    const subtitleEl = candidates.find((el) => {
      const txt = (el.textContent || '').trim();
      return txt.length > 0 && txt.length < 60 && /(选择.*移入.*笔记本|Select.*notebook.*move)/i.test(txt) && el.children.length <= 1;
    });

    if (subtitleEl && subtitleEl.parentElement) {
      subtitleEl.insertAdjacentElement('afterend', searchWrap);
      return;
    }

    // 备选：定位标题元素
    const titleEl = candidates.find((el) => {
      const txt = (el.textContent || '').trim();
      return txt.length > 0 && txt.length < 40 && /(移动对话|Move\s+(?:chat|conversation))/i.test(txt) && el.children.length <= 1;
    });

    if (titleEl && titleEl.parentElement) {
      titleEl.insertAdjacentElement('afterend', searchWrap);
      return;
    }

    // 备选：查找列表容器并插入其前
    const items = findNotebookItems(dialog);
    if (items.length > 0 && items[0].parentElement) {
      const listParent = items[0].parentElement;
      listParent.parentElement.insertBefore(searchWrap, listParent);
      return;
    }

    // 最终内层保底：插入在弹窗表面层内部首位
    const surface = dialog.querySelector('.mat-mdc-dialog-surface, .mdc-dialog__surface, [role="dialog"]') || dialog;
    if (surface.firstElementChild) {
      surface.insertBefore(searchWrap, surface.firstElementChild.nextSibling || surface.firstElementChild);
    } else {
      surface.appendChild(searchWrap);
    }
  }

  /**
   * 对目标模态窗执行组件装配
   */
  function enhanceNotebookPicker(dialog) {
    if (dialog.dataset.nlmNbPickerEnhanced || dialog.querySelector('.nlm-gemini-nb-search-wrap')) {
      return;
    }
    dialog.dataset.nlmNbPickerEnhanced = 'true';

    const searchWrap = buildSearchElement();
    const input = searchWrap.querySelector('.nlm-gemini-nb-search-input');
    const countEl = searchWrap.querySelector('.nlm-gemini-nb-count');
    const clearBtn = searchWrap.querySelector('.nlm-gemini-nb-clear');
    const emptyEl = searchWrap.querySelector('.nlm-gemini-nb-empty');

    const getItems = () => findNotebookItems(dialog);
    bindInputEvents(input, getItems, countEl, clearBtn, emptyEl);
    mountSearchWrap(dialog, searchWrap);

    // 首次计算数量
    const initItems = getItems();
    if (initItems.length > 0) {
      countEl.style.display = 'inline-block';
      countEl.textContent = `${initItems.length}`;
    }

    // 毫秒级自动聚焦，提供极致键盘流体验
    setTimeout(() => { input?.focus(); }, 60);

    // 监听选中事件，即刻广播并持久化笔记本归属更新
    dialog.addEventListener('click', (e) => {
      const item = e.target.closest('[data-nlm-gemini-nb-item="true"]');
      if (item) {
        const title = (item.textContent || '').trim();
        const convMatch = location.pathname.match(/\/app\/([a-zA-Z0-9_-]+)/);
        const convId = convMatch ? convMatch[1] : null;
        if (convId && title) {
          try {
            chrome.storage?.local?.get('nlm_gemini_notebook_bindings', (res) => {
              const bindings = res?.nlm_gemini_notebook_bindings || {};
              bindings[convId] = { convId, notebookTitle: title, updatedAt: Date.now() };
              chrome.storage?.local?.set({ nlm_gemini_notebook_bindings: bindings });
            });
          } catch (err) {}
          window.dispatchEvent(new CustomEvent('nlm-gemini-notebook-updated', {
            detail: { convId, notebookTitle: title }
          }));
        }
      }
    });

    // 若列表项异步渲染，监听内部变动自动标记并刷新
    if (initItems.length === 0) {
      const innerObserver = new MutationObserver(() => {
        const freshItems = getItems();
        if (freshItems.length > 0) {
          innerObserver.disconnect();
          applyFilter(input.value, freshItems, countEl, clearBtn, emptyEl);
        }
      });
      innerObserver.observe(dialog, { childList: true, subtree: true });
      setTimeout(() => innerObserver.disconnect(), 4000);
    }
  }

  /**
   * 扫描全页面查找尚未增强的移动笔记本模态窗
   */
  function scanForDialogs() {
    if (!isEnabled) return;
    const dialogs = document.querySelectorAll(
      '[role="dialog"], dialog, mat-dialog-container, .mat-mdc-dialog-container, div[aria-modal="true"], .cdk-overlay-pane'
    );
    for (const dialog of dialogs) {
      if (isMoveNotebookDialog(dialog)) {
        enhanceNotebookPicker(dialog);
      }
    }
  }

  function init() {
    if (bodyObserver) return;
    isEnabled = true;

    scanForDialogs();

    bodyObserver = new MutationObserver(() => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(scanForDialogs, 40);
    });

    bodyObserver.observe(document.body || document.documentElement, {
      childList: true,
      subtree: true
    });

    console.log(LOG, 'Gemini 移动对话笔记本快速检索模块已就绪');
  }

  function destroy() {
    isEnabled = false;
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (bodyObserver) {
      bodyObserver.disconnect();
      bodyObserver = null;
    }
    document.querySelectorAll('.nlm-gemini-nb-search-wrap').forEach(el => el.remove());
    document.querySelectorAll('[data-nlm-gemini-nb-item="true"]').forEach((el) => {
      el.classList.remove('nlm-gemini-item-hidden');
      el.style.display = '';
      el.removeAttribute('data-nlm-gemini-nb-item');
    });
  }

  return { init, destroy };
})();
