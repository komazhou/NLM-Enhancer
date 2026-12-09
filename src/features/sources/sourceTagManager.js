/**
 * NLM Enhancer - 来源标签系统与批量重命名模块
 * 管理来源卡片标题的前缀标签解析、彩点装饰、侧边栏胶囊过滤条与改名弹窗
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.SourceTagManager = (() => {
  const LOG = '[NLM SourceTagManager]';

  if (window.self !== window.top) {
    return {};
  }

  // 基础高反差调色板
  const HIGH_CONTRAST_PALETTE = [
    { bg: 'rgba(37, 99, 235, 0.15)',  text: '#60a5fa', border: 'rgba(37, 99, 235, 0.45)',  dot: '#2563eb' },
    { bg: 'rgba(234, 88, 12, 0.15)',  text: '#fb923c', border: 'rgba(234, 88, 12, 0.45)',  dot: '#ea580c' },
    { bg: 'rgba(5, 150, 105, 0.15)',  text: '#34d399', border: 'rgba(5, 150, 105, 0.45)',  dot: '#059669' },
    { bg: 'rgba(219, 39, 119, 0.15)', text: '#f472b6', border: 'rgba(219, 39, 119, 0.45)', dot: '#db2777' },
    { bg: 'rgba(124, 58, 237, 0.15)', text: '#a78bfa', border: 'rgba(124, 58, 237, 0.45)', dot: '#7c3aed' },
    { bg: 'rgba(202, 138, 4, 0.15)',  text: '#facc15', border: 'rgba(202, 138, 4, 0.45)',  dot: '#ca8a04' },
    { bg: 'rgba(8, 145, 178, 0.15)',  text: '#22d3ee', border: 'rgba(8, 145, 178, 0.45)',  dot: '#0891b2' },
    { bg: 'rgba(220, 38, 38, 0.15)',  text: '#f87171', border: 'rgba(220, 38, 38, 0.45)',  dot: '#dc2626' },
    { bg: 'rgba(13, 148, 136, 0.15)', text: '#2dd4bf', border: 'rgba(13, 148, 136, 0.45)', dot: '#0d9488' },
  ];

  let lastInteractedSourceCard = null;
  document.addEventListener('click', (e) => {
    const card = e.target.closest('.source-item, mat-list-item, [class*="source-card"]');
    if (card) {
      lastInteractedSourceCard = card;
    }
  }, true);

  /**
   * 自动探测并校准 Google 原生重命名弹窗
   * 当用户未刷新页面点击原生“重命名”菜单时，将云端新标题同步填充至输入框，杜绝显示旧名字
   */
  function syncNativeRenameDialog() {
    const dialog = document.querySelector('div.dialog-container[role="dialog"], mat-dialog-container, .mat-mdc-dialog-container');
    if (!dialog || dialog.dataset.nlmSynced === 'true') return;
    if (dialog.closest('.nlm-merge-wizard-overlay') || dialog.closest('.nlm-tag-modal-overlay') || dialog.closest('.nlm-update-notice-overlay')) return;

    const input = dialog.querySelector('input.title-input, input[formcontrolname="title"], input.mat-mdc-input-element, input');
    if (!input || !lastInteractedSourceCard) return;

    const realTitle = lastInteractedSourceCard.dataset.nlmRealTitle;
    if (realTitle && input.value && input.value !== realTitle && realTitle.includes(input.value)) {
      dialog.dataset.nlmSynced = 'true';
      input.value = realTitle;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }

  if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined') {
    const dialogObserver = new MutationObserver(() => {
      syncNativeRenameDialog();
    });
    dialogObserver.observe(document.documentElement, { childList: true, subtree: true });
  }

  function getTagColor(tagName, optionalIndex) {
    if (!tagName) return HIGH_CONTRAST_PALETTE[0];

    if (typeof optionalIndex === 'number' && optionalIndex >= 0) {
      if (optionalIndex < HIGH_CONTRAST_PALETTE.length) {
        return HIGH_CONTRAST_PALETTE[optionalIndex];
      }
      const goldenHue = Math.round((217 + optionalIndex * 137.508) % 360);
      return {
        bg: `hsla(${goldenHue}, 80%, 55%, 0.15)`,
        text: `hsl(${goldenHue}, 85%, 65%)`,
        border: `hsla(${goldenHue}, 80%, 55%, 0.45)`,
        dot: `hsl(${goldenHue}, 85%, 45%)`
      };
    }

    let hash = 0;
    for (let i = 0; i < tagName.length; i++) {
      hash = (hash << 5) - hash + tagName.charCodeAt(i);
      hash |= 0;
    }
    const idx = Math.abs(hash) % HIGH_CONTRAST_PALETTE.length;
    return HIGH_CONTRAST_PALETTE[idx];
  }

  function extractAllTagsFromTitle(title) {
    if (!title) return [];
    const clean = title.trim();
    const tags = [];
    const prefixMatch = clean.match(/^((?:\s*(?:\[[^\]]+\]|【[^】]+】|#[^\s_]+)\s*)+)/);
    if (prefixMatch) {
      const prefixStr = prefixMatch[1];
      const regex = /\[([^\]]+)\]|【([^】]+)】|#([^\s_]+)/g;
      let match;
      while ((match = regex.exec(prefixStr)) !== null) {
        const t = (match[1] || match[2] || match[3] || '').trim();
        if (t && !tags.includes(t)) {
          tags.push(t);
        }
      }
    }
    return tags;
  }

  function extractTagFromTitle(title) {
    const tags = extractAllTagsFromTitle(title);
    return tags.length > 0 ? tags[0] : null;
  }

  function stripAllTagsFromTitle(title) {
    if (!title) return '';
    const clean = title.trim();
    return clean.replace(/^((?:\s*(?:\[[^\]]+\]|【[^】]+】|#[^\s_]+)\s*)+)/, '').trim();
  }

  function stripTagFromTitle(title) {
    return stripAllTagsFromTitle(title);
  }

  function stripSpecificTagFromTitle(title, targetTag) {
    if (!title || !targetTag) return title;
    const currentTags = extractAllTagsFromTitle(title);
    const remainingTags = currentTags.filter(t => t !== targetTag);
    const baseName = stripAllTagsFromTitle(title);
    if (remainingTags.length === 0) return baseName;
    return remainingTags.map(t => `[${t}]`).join('') + ' ' + baseName;
  }

  function addTagToTitle(title, newTag, mode = 'append') {
    if (!newTag) return title;
    const baseName = stripAllTagsFromTitle(title);
    if (mode === 'replace') {
      return `[${newTag}] ${baseName}`;
    }
    const currentTags = extractAllTagsFromTitle(title);
    if (!currentTags.includes(newTag)) {
      currentTags.push(newTag);
    }
    return currentTags.map(t => `[${t}]`).join('') + ' ' + baseName;
  }

  function extractAllTagsStats(panel) {
    const targetPanel = panel || NLM.SourceDOM.findPanelContainer();
    const cards = NLM.SourceDOM.findSourceItems(targetPanel);
    const stats = {
      allCount: cards.length,
      untaggedCount: 0,
      tags: {}
    };

    cards.forEach(card => {
      const title = NLM.SourceDOM.extractSourceTitle(card);
      const tags = extractAllTagsFromTitle(title);
      if (tags.length > 0) {
        tags.forEach(t => {
          stats.tags[t] = (stats.tags[t] || 0) + 1;
        });
      } else {
        stats.untaggedCount++;
      }
    });

    return stats;
  }

  /**
   * 将 DOM 中可能被省略号截断的标题，精准映射回 RPC 全量来源中的完整真实标题与元数据
   */
  function findMatchedRpcSource(rpcSources, title) {
    if (!Array.isArray(rpcSources) || !title) return null;
    const raw = title.trim();
    const ct = raw.toLowerCase();

    // 1. 严格全等匹配
    let matched = rpcSources.find(s => (s.title || '').trim().toLowerCase() === ct);
    if (matched) return matched;

    // 2. 剥离末尾各类省略号 (..., … 等)
    const cleanPrefix = ct.replace(/(\.{2,}|…|\.\.\.)$/, '').trim();
    if (cleanPrefix.length >= 3) {
      matched = rpcSources.find(s => {
        const st = (s.title || '').trim().toLowerCase();
        return st.startsWith(cleanPrefix);
      });
      if (matched) return matched;
    }

    // 3. 剥离原有标签后的纯正文前缀匹配
    const baseTitle = stripAllTagsFromTitle(raw).replace(/(\.{2,}|…|\.\.\.)$/, '').trim().toLowerCase();
    if (baseTitle.length >= 3) {
      matched = rpcSources.find(s => {
        const stBase = stripAllTagsFromTitle(s.title || '').trim().toLowerCase();
        return stBase.startsWith(baseTitle) || stBase.includes(baseTitle);
      });
      if (matched) return matched;
    }

    return null;
  }

  /**
   * 同步更新 DOM 中的卡片标题与视觉属性 (0ms 本地即时响应)
   */
  function updateDomCardTitle(panel, originalTitle, newTitle) {
    const targetItem = NLM.SourceDOM.findItemByTitle(panel, originalTitle) ||
                       NLM.SourceDOM.findItemByTitleGlobally(originalTitle);
    if (!targetItem) return;

    targetItem.dataset.nlmRealTitle = newTitle;
    delete targetItem.dataset.nlmRenderedTags;

    const titleEl = targetItem.querySelector('.source-title, .gemini-chat-group-title, [class*="source-title"], [class*="group-title"]');
    if (titleEl) {
      titleEl.textContent = newTitle;
      titleEl.title = newTitle;
      titleEl.setAttribute('aria-label', newTitle);
    }

    const stretchedBtn = targetItem.querySelector('.source-stretched-button[aria-label]');
    if (stretchedBtn) {
      stretchedBtn.setAttribute('aria-label', newTitle);
    }
  }

  async function renameSource(panel, originalTitle, newTitle) {
    if (originalTitle === newTitle) return true;

    // 优先尝试原生 RPC (b7Wfje): 静默、秒级、无界面闪烁
    const match = window.location.pathname.match(/\/notebook\/([a-zA-Z0-9_-]+)/);
    const notebookId = match ? match[1] : null;

    if (notebookId && NLM.Rpc?.renameSource && NLM.Rpc?.getNotebookSources) {
      try {
        const allRpcSources = await NLM.Rpc.getNotebookSources(notebookId);
        const target = findMatchedRpcSource(allRpcSources, originalTitle);

        if (target && target.id) {
          // 若原标题被省略号截断，基于全真名重构真实 newTitle，杜绝文件名永久损坏！
          let realNewTitle = newTitle;
          if (newTitle.endsWith('...') || newTitle.endsWith('…')) {
            const allTags = extractAllTagsFromTitle(newTitle);
            const fullBase = stripAllTagsFromTitle(target.title);
            const tagPrefix = allTags.length > 0 ? allTags.map(t => `[${t}]`).join('') + ' ' : '';
            realNewTitle = `${tagPrefix}${fullBase}`;
          }

          const res = await NLM.Rpc.renameSource(notebookId, target.id, realNewTitle);
          if (res === true || res?.success) {
            const confirmedTitle = res?.title || realNewTitle;
            updateDomCardTitle(panel, originalTitle, confirmedTitle);
            return true;
          }
        }
      } catch (rpcErr) {
        console.warn(LOG, 'RPC 重命名异常，回退至 DOM 模拟模式:', rpcErr);
      }
    }

    const existingDialogs = document.querySelectorAll('div.dialog-container[role="dialog"], mat-dialog-container, .mat-mdc-dialog-container');
    for (const d of existingDialogs) {
      if (!d.closest('.nlm-merge-wizard-overlay') && !d.closest('.nlm-tag-modal-overlay')) {
        const cancel = d.querySelector('.cancel-button, button.cancel-button, button[aria-label*="取消"]');
        if (cancel) cancel.click();
        else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
      }
    }
    await new Promise(r => setTimeout(r, 200));

    const scrollContainer = NLM.SourceDOM.findScrollContainer(panel);
    let targetItem = null;

    if (scrollContainer) {
      let isAtBottom = false;
      let lastTop = -1;
      scrollContainer.scrollTop = 0;
      await new Promise(r => setTimeout(r, 100));

      while (!targetItem && !isAtBottom) {
        const currentTop = scrollContainer.scrollTop;
        targetItem = NLM.SourceDOM.findItemByTitle(panel, originalTitle);
        if (targetItem) break;

        if (currentTop + scrollContainer.clientHeight >= scrollContainer.scrollHeight || currentTop === lastTop) {
          await new Promise(r => setTimeout(r, 80));
          if (scrollContainer.scrollTop === currentTop) {
            isAtBottom = true;
            break;
          }
        }

        lastTop = currentTop;
        scrollContainer.scrollTop += scrollContainer.clientHeight / 2;
        await new Promise(r => setTimeout(r, 120));
      }
    } else {
      targetItem = NLM.SourceDOM.findItemByTitle(panel, originalTitle);
    }

    if (!targetItem) {
      console.warn(LOG, `重命名定位失败: "${originalTitle}"`);
      return false;
    }

    targetItem.scrollIntoView({ block: 'nearest', behavior: 'auto' });
    targetItem.classList.add('nlm-item-deleting');
    await new Promise(r => setTimeout(r, 100));

    const moreBtn = targetItem.querySelector('.source-item-more-button, button[aria-haspopup="menu"], button[aria-label*="更多"], button[aria-label*="More"], button[mattooltip*="更多"], button[jslog*="more_vert"]');
    if (!moreBtn) {
      console.warn(LOG, '未找到更多按钮');
      targetItem.classList.remove('nlm-item-deleting');
      return false;
    }

    moreBtn.click();

    const renameMenuStartTime = Date.now();
    const renameBtn = await NLM.SourceDOM.pollForCondition(() => {
      const activeMenu = document.querySelector('.mat-mdc-menu-panel, .cdk-overlay-pane .mat-mdc-menu-panel, .mat-menu-panel, .mat-mdc-menu-content');
      if (activeMenu) {
        const classBtn = activeMenu.querySelector('.more-menu-edit-source-button') || 
                         activeMenu.querySelector('[jslog*="210632"]') ||
                         activeMenu.querySelector('[jslog*="edit_source"]');
        if (classBtn) return classBtn;

        const buttons = activeMenu.querySelectorAll('button, [role="menuitem"]');
        for (const btn of buttons) {
          const text = (btn.textContent || btn.innerText || '').trim().toLowerCase();
          const hasEditIcon = !!btn.querySelector('mat-icon') && (btn.querySelector('mat-icon').textContent || '').includes('edit');

          if (text.includes('重命名') || text.includes('rename') || 
              text.includes('edit') || text.includes('编辑') || 
              hasEditIcon) {
            return btn;
          }
        }

        if (buttons.length > 1 && (Date.now() - renameMenuStartTime > 1200)) {
          return buttons[1];
        }
      }
      return null;
    }, 2500);

    if (!renameBtn) {
      console.warn(LOG, '未找到菜单中的重命名选项');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
      targetItem.classList.remove('nlm-item-deleting');
      await new Promise(r => setTimeout(r, 150));
      return false;
    }

    NLM.SourceDOM.simulateClick(renameBtn);

    const dialogElements = await NLM.SourceDOM.pollForCondition(() => {
      const dialog = document.querySelector('div.dialog-container[role="dialog"], mat-dialog-container, .dialog-container, [role="dialog"], .mat-mdc-dialog-container');
      if (dialog && !dialog.closest('.nlm-merge-wizard-overlay') && !dialog.closest('.nlm-tag-modal-overlay')) {
        const input = dialog.querySelector('input.title-input') || 
                      dialog.querySelector('input[formcontrolname="title"]') || 
                      dialog.querySelector('input.mat-mdc-input-element') ||
                      dialog.querySelector('input');
        if (input) {
          return { dialog, input };
        }
      }
      return null;
    }, 2500);

    if (!dialogElements) {
      console.warn(LOG, '重命名对话框或输入框未在指定时间内加载');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
      targetItem.classList.remove('nlm-item-deleting');
      return false;
    }

    const { dialog, input } = dialogElements;
    await new Promise(r => setTimeout(r, 350));

    for (let attempt = 0; attempt < 3; attempt++) {
      input.focus();
      input.click();
      await new Promise(r => setTimeout(r, 40));

      let insertOk = false;
      try {
        document.execCommand('selectAll', false, null);
        insertOk = document.execCommand('insertText', false, newTitle);
      } catch (e) {}

      if (!insertOk || input.value !== newTitle) {
        const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set ||
                             Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')?.set;
        if (nativeSetter) {
          nativeSetter.call(input, newTitle);
        } else {
          input.value = newTitle;
        }
      }

      input.dispatchEvent(new Event('focus', { bubbles: true }));
      input.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, composed: true, data: newTitle, inputType: 'insertText' }));
      input.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, data: newTitle, inputType: 'insertText' }));
      input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      input.dispatchEvent(new Event('change', { bubbles: true, composed: true }));

      if (input.value === newTitle) break;
      await new Promise(r => setTimeout(r, 80));
    }

    input.dispatchEvent(new Event('blur', { bubbles: true, composed: true }));
    await new Promise(r => setTimeout(r, 150));

    let saveBtn = dialog.querySelector('button.submit-button') || 
                  dialog.querySelector('.submit-button') ||
                  dialog.querySelector('button[type="submit"]');
    if (!saveBtn) {
      const dialogButtons = dialog.querySelectorAll('button');
      for (const btn of dialogButtons) {
        const text = (btn.textContent || btn.innerText || '').trim();
        if (text.includes('保存') || text.includes('確定') || text.includes('确定') || 
            text.includes('Save') || text.includes('Submit') || text.includes('OK')) {
          saveBtn = btn;
          break;
        }
      }
      if (!saveBtn && dialogButtons.length > 0) {
        saveBtn = dialogButtons[dialogButtons.length - 1];
      }
    }

    if (saveBtn) {
      if (saveBtn.hasAttribute('disabled')) {
        saveBtn.removeAttribute('disabled');
      }
      saveBtn.disabled = false;
      saveBtn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window }));
      saveBtn.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window }));
      saveBtn.click();
      const label = saveBtn.querySelector('.mdc-button__label');
      if (label) label.click();
    }

    if (input.form) {
      try {
        input.form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      } catch (e) {}
    }

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
    input.dispatchEvent(new KeyboardEvent('keypress', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
    input.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));

    const closed = await NLM.SourceDOM.pollForCondition(() => {
      const d = document.querySelector('div.dialog-container[role="dialog"], mat-dialog-container, [role="dialog"]:not(.nlm-merge-wizard-overlay *):not(.nlm-tag-modal *)');
      return !d;
    }, 3500, 80);

    if (!closed) {
      console.warn(LOG, `重命名弹窗未自动关闭，执行取消防堆叠: "${originalTitle}"`);
      const cancelBtn = dialog.querySelector('button.cancel-button, .cancel-button, button[aria-label*="取消"]');
      if (cancelBtn) {
        cancelBtn.click();
      } else {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
      }
      await new Promise(r => setTimeout(r, 200));
      if (dialog && dialog.parentNode) {
        dialog.remove();
      }
      targetItem.classList.remove('nlm-item-deleting');
      return false;
    }
    
    await NLM.SourceDOM.pollForCondition(() => {
      const updatedTitle = NLM.SourceDOM.extractSourceTitle(targetItem);
      return updatedTitle && updatedTitle.trim() === newTitle.trim();
    }, 2500);

    targetItem.dataset.nlmRealTitle = newTitle;
    delete targetItem.dataset.nlmRenderedTags;
    targetItem.classList.remove('nlm-item-deleting');
    return true;
  }

  async function showTagManagerModal(panel, preSelected) {
    const targetPanel = panel || NLM.SourceDOM.findPanelContainer();
    let visibleSelected = preSelected;
    if (!visibleSelected || visibleSelected.length === 0) {
      if (NLM.BatchDelete && typeof NLM.BatchDelete.getVisibleSelectedSources === 'function') {
        const checked = NLM.BatchDelete.getVisibleSelectedSources(targetPanel);
        if (checked && checked.length > 0) {
          visibleSelected = checked;
        }
      }
      if (!visibleSelected || visibleSelected.length === 0) {
        const allCards = NLM.SourceDOM.findSourceItems(targetPanel).filter(c => !c.classList.contains('nlm-source-hidden') && c.style.display !== 'none');
        visibleSelected = allCards.map(c => ({ title: NLM.SourceDOM.extractSourceTitle(c) })).filter(s => s.title && s.title !== '未命名来源');
      }
    }

    if (visibleSelected.length === 0) {
      alert('未找到可操作的来源，请先添加源资料。');
      return;
    }

    // 预拉取 RPC 全量来源，将 DOM 中被省略号截断的标题恢复为完整真实全名
    const match = window.location.pathname.match(/\/notebook\/([a-zA-Z0-9_-]+)/);
    const notebookId = match ? match[1] : null;
    let rpcSources = null;
    if (notebookId && NLM.Rpc?.getNotebookSources) {
      try {
        rpcSources = await NLM.Rpc.getNotebookSources(notebookId);
        if (Array.isArray(rpcSources) && rpcSources.length > 0) {
          visibleSelected = visibleSelected.map(item => {
            const matched = findMatchedRpcSource(rpcSources, item.title);
            return {
              ...item,
              title: matched ? matched.title : item.title,
              id: matched ? matched.id : null
            };
          });
        }
      } catch (e) {
        console.warn(LOG, '预拉取 RPC 全量来源标题失败:', e);
      }
    }

    const modal = document.createElement('div');
    modal.className = 'nlm-merge-wizard-overlay nlm-tag-modal-overlay';
    modal.style.zIndex = '100005';

    const selectedTitles = visibleSelected.map(s => s.title);
    const stats = extractAllTagsStats(targetPanel);
    const existingTags = Object.keys(stats.tags);

    let chipsHtml = '';
    existingTags.forEach(t => {
      chipsHtml += `<div class="nlm-tag-chip" data-tag="${t.replace(/"/g, '&quot;')}">🏷️ ${t}</div>`;
    });

    const firstTitle = selectedTitles[0] || '';
    const lastDotIdx = firstTitle.lastIndexOf('.');
    const defaultBaseName = lastDotIdx > 0 ? firstTitle.substring(0, lastDotIdx) : firstTitle;

    modal.innerHTML = `
      <div class="nlm-merge-wizard-panel nlm-tag-modal" style="width: 480px; background: rgba(32, 33, 36, 0.96); border: 1px solid rgba(255, 255, 255, 0.1); box-shadow: 0 24px 80px rgba(0, 0, 0, 0.5); border-radius: 12px;">
        <div class="nlm-merge-wizard-header" style="border-bottom: 1px solid rgba(255, 255, 255, 0.08); padding: 16px 20px; display: flex; align-items: center; justify-content: space-between;">
          <div class="nlm-merge-wizard-title" style="display: flex; align-items: center; gap: 8px; font-size: 15px; font-weight: 600; color: #e8eaed;">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="color: #60a5fa; width: 18px; height: 18px;">
              <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"></path>
              <line x1="7" y1="7" x2="7.01" y2="7"></line>
            </svg>
            <span>${NLM.i18n.get('tagQuickModalTitle') || '来源打标签与重命名'}</span>
            <span style="font-size: 11px; color: #9aa0a6; font-weight: normal; margin-left: 4px;">(共 ${selectedTitles.length} 项)</span>
          </div>
          <button class="nlm-merge-wizard-close" style="width: 28px; height: 28px; border-radius: 8px; border: none; background: rgba(255, 255, 255, 0.06); color: #9aa0a6; cursor: pointer; display: flex; align-items: center; justify-content: center; font-size: 18px;">&times;</button>
        </div>

        <div style="display: flex; border-bottom: 1px solid rgba(255, 255, 255, 0.08); padding: 0 20px;">
          <button id="tabQuickTagBtn" style="flex: 1; padding: 10px 0; background: none; border: none; border-bottom: 2px solid #3b82f6; color: #60a5fa; font-weight: 600; font-size: 13px; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 6px;">
            <span>${NLM.i18n.get('tabQuickTag') || '🏷️ 快速打标签'}</span>
          </button>
          <button id="tabBatchRenameBtn" style="flex: 1; padding: 10px 0; background: none; border: none; border-bottom: 2px solid transparent; color: #9aa0a6; font-weight: 500; font-size: 13px; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 6px;">
            <span>${NLM.i18n.get('tabBatchRename') || '✏️ 批量重命名'}</span>
          </button>
        </div>

        <div class="nlm-merge-wizard-body" style="padding: 18px 20px; color: #e8eaed; display: flex; flex-direction: column; gap: 14px; max-height: 480px; overflow-y: auto;">
          <div id="panelQuickTag" style="display: flex; flex-direction: column; gap: 12px;">
            <div>
              <label style="display: block; font-size: 12px; color: #9aa0a6; margin-bottom: 6px;">${NLM.i18n.get('tagInputLabel') || '标签名称'}</label>
              <input type="text" id="quickTagInput" class="nlm-merge-title-input" placeholder="${NLM.i18n.get('tagInputPlaceholder') || '输入标签（例如：论文、会议、香肠工艺）'}" style="width: 100%; box-sizing: border-box;">
              ${existingTags.length > 0 ? `
                <div style="font-size: 11px; color: #80868b; margin-top: 6px;">已有标签 (点击快捷填入):</div>
                <div class="nlm-tag-chip-container">${chipsHtml}</div>
              ` : ''}
            </div>

            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 4px; font-size: 12px; color: #9aa0a6;">
              <label style="display: flex; align-items: center; gap: 6px; cursor: pointer;">
                <input type="radio" name="tagActionType" value="append" checked>
                <span>${NLM.i18n.get('tagActionAppend') || '追加标签 (保留已有)'}</span>
              </label>
              <label style="display: flex; align-items: center; gap: 6px; cursor: pointer;">
                <input type="radio" name="tagActionType" value="replace">
                <span>${NLM.i18n.get('tagActionReplace') || '替换为唯一标签'}</span>
              </label>
              <label style="display: flex; align-items: center; gap: 6px; cursor: pointer;">
                <input type="radio" name="tagActionType" value="remove_specific">
                <span>${NLM.i18n.get('tagActionRemoveSpecific') || '移除输入框指定标签'}</span>
              </label>
              <label style="display: flex; align-items: center; gap: 6px; cursor: pointer;">
                <input type="radio" name="tagActionType" value="remove_all">
                <span>${NLM.i18n.get('tagActionRemoveAll') || '清空全部标签'}</span>
              </label>
            </div>

            <div>
              <label style="display: block; font-size: 12px; color: #9aa0a6; margin-bottom: 4px;">${NLM.i18n.get('tagPreviewLabel') || '重命名预览效果'}:</label>
              <div id="quickTagPreviewList" class="nlm-tag-preview-list"></div>
            </div>
          </div>

          <div id="panelBatchRename" style="display: none; flex-direction: column; gap: 12px;">
            <div>
              <label style="display: block; font-size: 12px; color: #9aa0a6; margin-bottom: 6px;">${NLM.i18n.get('sourceOrganizerRenameMode') || '重命名模式'}</label>
              <select id="renameModeSelect" class="nlm-merge-title-input" style="background:#2d2d30; cursor:pointer; width: 100%; box-sizing: border-box;">
                <option value="prefix_suffix" selected>${NLM.i18n.get('sourceOrganizerRenameModeAdd') || '添加前缀与后缀'}</option>
                <option value="replace">${NLM.i18n.get('sourceOrganizerRenameModeReplace') || '查找并替换文本'}</option>
                <option value="numeric">${NLM.i18n.get('sourceOrganizerRenameModeNumeric') || '统一命名 + 自动编号'}</option>
              </select>
            </div>
            
            <div id="sectionPrefixSuffix" style="display: flex; flex-direction: column; gap: 10px;">
              <div>
                <label style="display: block; font-size: 12px; color: #9aa0a6; margin-bottom: 4px;">${NLM.i18n.get('sourceOrganizerRenamePrefix') || '置首文字 (前缀)'}</label>
                <input type="text" id="renamePrefixInput" class="nlm-merge-title-input" placeholder="例如：【参考】" style="width: 100%; box-sizing: border-box;">
              </div>
              <div>
                <label style="display: block; font-size: 12px; color: #9aa0a6; margin-bottom: 4px;">${NLM.i18n.get('sourceOrganizerRenameSuffix') || '置尾文字 (后缀)'}</label>
                <input type="text" id="renameSuffixInput" class="nlm-merge-title-input" placeholder="例如：_v1" style="width: 100%; box-sizing: border-box;">
              </div>
            </div>
            
            <div id="sectionReplace" style="display:none; flex-direction: column; gap: 10px;">
              <div>
                <label style="display: block; font-size: 12px; color: #9aa0a6; margin-bottom: 4px;">${NLM.i18n.get('sourceOrganizerRenameFind') || '查找内容'}</label>
                <input type="text" id="renameFindInput" class="nlm-merge-title-input" placeholder="请输入被替换的原文字" style="width: 100%; box-sizing: border-box;">
              </div>
              <div>
                <label style="display: block; font-size: 12px; color: #9aa0a6; margin-bottom: 4px;">${NLM.i18n.get('sourceOrganizerRenameReplace') || '替换为'}</label>
                <input type="text" id="renameReplaceInput" class="nlm-merge-title-input" placeholder="请输入替换后的文字" style="width: 100%; box-sizing: border-box;">
              </div>
            </div>
            
            <div id="sectionNumeric" style="display:none; flex-direction: column; gap: 10px;">
              <div>
                <label style="display: block; font-size: 12px; color: #9aa0a6; margin-bottom: 4px;">${NLM.i18n.get('sourceOrganizerRenameBase') || '新文件名基准'}</label>
                <input type="text" id="renameBaseInput" class="nlm-merge-title-input" value="${defaultBaseName}" placeholder="例如：香肠工艺研究" style="width: 100%; box-sizing: border-box;">
              </div>
              <div style="display:flex; gap:10px;">
                <div style="flex:1;">
                  <label style="display: block; font-size: 12px; color: #9aa0a6; margin-bottom: 4px;">${NLM.i18n.get('sourceOrganizerRenameStartNum') || '起始编号'}</label>
                  <input type="number" id="renameStartNumInput" class="nlm-merge-title-input" value="1" min="0" style="width: 100%; box-sizing: border-box;">
                </div>
                <div style="flex:1;">
                  <label style="display: block; font-size: 12px; color: #9aa0a6; margin-bottom: 4px;">${NLM.i18n.get('sourceOrganizerRenameDigits') || '编号位数'}</label>
                  <select id="renameDigitsSelect" class="nlm-merge-title-input" style="width: 100%; box-sizing: border-box; cursor: pointer;">
                    <option value="1">1 (1, 2...)</option>
                    <option value="2" selected>2 (01, 02...)</option>
                    <option value="3">3 (001, 002...)</option>
                  </select>
                </div>
              </div>
            </div>

            <div>
              <label style="display: block; font-size: 12px; color: #9aa0a6; margin-bottom: 4px;">${NLM.i18n.get('tagPreviewLabel') || '重命名预览效果'}:</label>
              <div id="batchRenamePreviewList" class="nlm-tag-preview-list"></div>
            </div>
          </div>
        </div>

        <div class="nlm-merge-wizard-footer" style="border-top: 1px solid rgba(255, 255, 255, 0.08); display: flex; justify-content: flex-end; gap: 10px; padding: 14px 20px;">
          <button class="nlm-merge-btn-secondary" id="tagCancelBtn" style="padding: 8px 16px; border-radius: 8px; font-size: 13px;">${NLM.i18n.get('sourceOrganizerRenameCancel') || '取消'}</button>
          <button class="nlm-merge-btn-primary" id="tagConfirmBtn" style="padding: 8px 22px; border-radius: 8px; border: none; background: linear-gradient(135deg, #3b82f6 0%, #6366f1 100%); color: #fff; font-size: 13px; font-weight: 600; cursor: pointer; box-shadow: 0 2px 12px rgba(59, 130, 246, 0.35);">${NLM.i18n.get('tagApplyBtn') || '开始应用'}</button>
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    let activeTab = 'quick';
    const tabQuickTagBtn = modal.querySelector('#tabQuickTagBtn');
    const tabBatchRenameBtn = modal.querySelector('#tabBatchRenameBtn');
    const panelQuickTag = modal.querySelector('#panelQuickTag');
    const panelBatchRename = modal.querySelector('#panelBatchRename');

    tabQuickTagBtn.onclick = () => {
      activeTab = 'quick';
      tabQuickTagBtn.style.borderBottom = '2px solid #3b82f6';
      tabQuickTagBtn.style.color = '#60a5fa';
      tabQuickTagBtn.style.fontWeight = '600';
      tabBatchRenameBtn.style.borderBottom = '2px solid transparent';
      tabBatchRenameBtn.style.color = '#9aa0a6';
      tabBatchRenameBtn.style.fontWeight = '500';
      panelQuickTag.style.display = 'flex';
      panelBatchRename.style.display = 'none';
      updateQuickTagPreview();
    };

    tabBatchRenameBtn.onclick = () => {
      activeTab = 'batch';
      tabBatchRenameBtn.style.borderBottom = '2px solid #3b82f6';
      tabBatchRenameBtn.style.color = '#60a5fa';
      tabBatchRenameBtn.style.fontWeight = '600';
      tabQuickTagBtn.style.borderBottom = '2px solid transparent';
      tabQuickTagBtn.style.color = '#9aa0a6';
      tabQuickTagBtn.style.fontWeight = '500';
      panelBatchRename.style.display = 'flex';
      panelQuickTag.style.display = 'none';
      updateBatchRenamePreview();
    };

    modal.querySelectorAll('.nlm-tag-chip').forEach(chip => {
      chip.onclick = () => {
        const val = chip.getAttribute('data-tag');
        modal.querySelector('#quickTagInput').value = val;
        updateQuickTagPreview();
      };
    });

    const quickTagInput = modal.querySelector('#quickTagInput');
    const tagActionRadios = modal.querySelectorAll('input[name="tagActionType"]');
    const quickTagPreviewList = modal.querySelector('#quickTagPreviewList');

    function calculateQuickTagResults() {
      const tagText = quickTagInput.value.trim();
      const action = modal.querySelector('input[name="tagActionType"]:checked')?.value || 'append';
      
      return selectedTitles.map(oldTitle => {
        let newTitle = oldTitle;
        if (action === 'remove_all') {
          newTitle = stripAllTagsFromTitle(oldTitle) || oldTitle;
        } else if (action === 'remove_specific' && tagText) {
          newTitle = stripSpecificTagFromTitle(oldTitle, tagText) || oldTitle;
        } else if (action === 'replace' && tagText) {
          newTitle = addTagToTitle(oldTitle, tagText, 'replace');
        } else if (action === 'append' && tagText) {
          newTitle = addTagToTitle(oldTitle, tagText, 'append');
        }
        return { oldTitle, newTitle };
      });
    }

    function updateQuickTagPreview() {
      const results = calculateQuickTagResults();
      let html = '';
      results.forEach(r => {
        html += `
          <div class="nlm-tag-preview-item">
            <span class="nlm-tag-preview-old" title="${r.oldTitle.replace(/"/g, '&quot;')}">${r.oldTitle}</span>
            <span class="nlm-tag-preview-arrow">➔</span>
            <span class="nlm-tag-preview-new" title="${r.newTitle.replace(/"/g, '&quot;')}">${r.newTitle}</span>
          </div>
        `;
      });
      quickTagPreviewList.innerHTML = html;
    }

    quickTagInput.addEventListener('input', updateQuickTagPreview);
    tagActionRadios.forEach(r => r.addEventListener('change', updateQuickTagPreview));
    updateQuickTagPreview();

    const modeSelect = modal.querySelector('#renameModeSelect');
    const secPrefixSuffix = modal.querySelector('#sectionPrefixSuffix');
    const secReplace = modal.querySelector('#sectionReplace');
    const secNumeric = modal.querySelector('#sectionNumeric');
    const batchRenamePreviewList = modal.querySelector('#batchRenamePreviewList');

    function calculateBatchRenameResults() {
      const mode = modeSelect.value;
      return selectedTitles.map((oldTitle, index) => {
        let newTitle = oldTitle;
        if (mode === 'prefix_suffix') {
          const prefix = modal.querySelector('#renamePrefixInput').value;
          const suffix = modal.querySelector('#renameSuffixInput').value;
          newTitle = prefix + oldTitle + suffix;
        } else if (mode === 'replace') {
          const findText = modal.querySelector('#renameFindInput').value;
          const replaceText = modal.querySelector('#renameReplaceInput').value;
          if (findText) {
            newTitle = oldTitle.replaceAll(findText, replaceText);
          }
        } else if (mode === 'numeric') {
          const baseName = modal.querySelector('#renameBaseInput').value || '未命名来源';
          const startNum = parseInt(modal.querySelector('#renameStartNumInput').value, 10) || 1;
          const digits = parseInt(modal.querySelector('#renameDigitsSelect').value, 10) || 2;
          const numStr = String(startNum + index).padStart(digits, '0');
          newTitle = `${baseName}_${numStr}`;
        }
        return { oldTitle, newTitle };
      });
    }

    function updateBatchRenamePreview() {
      const results = calculateBatchRenameResults();
      let html = '';
      results.forEach(r => {
        html += `
          <div class="nlm-tag-preview-item">
            <span class="nlm-tag-preview-old" title="${r.oldTitle.replace(/"/g, '&quot;')}">${r.oldTitle}</span>
            <span class="nlm-tag-preview-arrow">➔</span>
            <span class="nlm-tag-preview-new" title="${r.newTitle.replace(/"/g, '&quot;')}">${r.newTitle}</span>
          </div>
        `;
      });
      batchRenamePreviewList.innerHTML = html;
    }

    modeSelect.onchange = () => {
      const mode = modeSelect.value;
      secPrefixSuffix.style.display = mode === 'prefix_suffix' ? 'flex' : 'none';
      secReplace.style.display = mode === 'replace' ? 'flex' : 'none';
      secNumeric.style.display = mode === 'numeric' ? 'flex' : 'none';
      updateBatchRenamePreview();
    };

    modal.querySelectorAll('#sectionPrefixSuffix input, #sectionReplace input, #sectionNumeric input, #sectionNumeric select')
      .forEach(el => el.addEventListener('input', updateBatchRenamePreview));

    const closeModal = () => modal.remove();
    modal.querySelector('.nlm-merge-wizard-close').onclick = closeModal;
    modal.querySelector('#tagCancelBtn').onclick = closeModal;

    modal.querySelector('#tagConfirmBtn').onclick = async () => {
      const results = (activeTab === 'quick') ? calculateQuickTagResults() : calculateBatchRenameResults();
      const validTasks = results.filter(t => t.oldTitle !== t.newTitle);

      if (validTasks.length === 0) {
        alert('新标题与原标题一致，无需重命名。');
        return;
      }

      closeModal();
      await new Promise(r => setTimeout(r, 200));

      const match = window.location.pathname.match(/\/notebook\/([a-zA-Z0-9_-]+)/);
      const notebookId = match ? match[1] : null;

      // 预取 RPC 全量来源映射表，避免在循环中重复请求网络
      let rpcSources = null;
      if (notebookId && NLM.Rpc?.renameSource && NLM.Rpc?.getNotebookSources) {
        try {
          rpcSources = await NLM.Rpc.getNotebookSources(notebookId);
        } catch (e) {
          console.warn(LOG, '预拉取 RPC 来源清单失败，将按需或回退 DOM 处理:', e);
        }
      }

      let successCount = 0;
      for (let i = 0; i < validTasks.length; i++) {
        const { oldTitle, newTitle } = validTasks[i];
        NLM.SourceDOM.showFloatingProgress(i + 1, validTasks.length, newTitle, 'direct');

        let ok = false;
        // 尝试通过预取的 RPC 来源列表进行极速改名 (b7Wfje: 零弹窗、零闪烁)
        if (notebookId && Array.isArray(rpcSources) && NLM.Rpc?.renameSource) {
          const matchedSource = findMatchedRpcSource(rpcSources, oldTitle);

          if (matchedSource && matchedSource.id) {
            // 若原标题被省略号截断，基于全真名重构真实 newTitle，杜绝文件名永久损坏！
            let realNewTitle = newTitle;
            if (newTitle.endsWith('...') || newTitle.endsWith('…')) {
              const allTags = extractAllTagsFromTitle(newTitle);
              const fullBase = stripAllTagsFromTitle(matchedSource.title);
              const tagPrefix = allTags.length > 0 ? allTags.map(t => `[${t}]`).join('') + ' ' : '';
              realNewTitle = `${tagPrefix}${fullBase}`;
            }

            try {
              const res = await NLM.Rpc.renameSource(notebookId, matchedSource.id, realNewTitle);
              if (res === true || res?.success) {
                ok = true;
                const confirmedTitle = res?.title || realNewTitle;
                updateDomCardTitle(targetPanel, oldTitle, confirmedTitle);
                matchedSource.title = confirmedTitle;
              }
            } catch (err) {
              console.warn(LOG, `RPC 改名 [${oldTitle}] 失败，尝试回退 DOM:`, err);
            }
          }
        }

        // 若 RPC 无法匹配或失败，优雅回退到原有的 DOM 模拟点击
        if (!ok) {
          ok = await renameSource(targetPanel, oldTitle, newTitle);
          if (!ok) {
            console.log(LOG, `第 ${i + 1} 项重命名首试未成功，启动二次重试: "${oldTitle}"`);
            await new Promise(r => setTimeout(r, 300));
            ok = await renameSource(targetPanel, oldTitle, newTitle);
          }
        }

        if (ok) successCount++;
        await new Promise(r => setTimeout(r, ok ? 50 : 200));
      }

      NLM.SourceDOM.hideFloatingProgress();
      
      const cards = NLM.SourceDOM.findSourceItems(targetPanel);
      cards.forEach(card => {
        delete card.dataset.nlmRenderedTags;
      });
      decorateSourceCardsWithTags(targetPanel);
      injectSidebarTagBar(targetPanel);

      if (NLM.BatchDelete && typeof NLM.BatchDelete.applySidebarCombinedFilters === 'function') {
        NLM.BatchDelete.applySidebarCombinedFilters(targetPanel);
      }

      if (NLM.DOM && typeof NLM.DOM.showToast === 'function') {
        const baseMsg = NLM.i18n.get('tagSuccessToast', [successCount.toString()]) || `✓ 成功更新了 ${successCount} 个来源`;
        NLM.DOM.showToast(`${baseMsg}（已同步至 Google 云端）`, window.innerWidth / 2, 80, true);
      }
    };
  }

  function showBatchRenameModal(selectedTitles, onConfirm) {
    showTagManagerModal(NLM.SourceDOM.findPanelContainer(), selectedTitles.map(t => ({ title: t })));
  }

  let globalTagBubble = null;

  function initGlobalTagBubble() {
    if (globalTagBubble && document.body.contains(globalTagBubble)) return;
    globalTagBubble = document.createElement('div');
    globalTagBubble.className = 'nlm-global-tag-bubble';
    globalTagBubble.innerHTML = `
      <span class="nlm-global-tag-bubble-text"></span>
      <div class="nlm-global-tag-bubble-arrow"></div>
    `;
    document.body.appendChild(globalTagBubble);
  }

  function showTagBubble(e, tagName, color) {
    initGlobalTagBubble();
    const target = e.currentTarget;
    const rect = target.getBoundingClientRect();

    const textEl = globalTagBubble.querySelector('.nlm-global-tag-bubble-text');
    const arrowEl = globalTagBubble.querySelector('.nlm-global-tag-bubble-arrow');

    textEl.textContent = `🏷️ ${tagName}`;
    globalTagBubble.style.background = color.dot;
    globalTagBubble.style.border = `1px solid rgba(255, 255, 255, 0.25)`;
    globalTagBubble.style.color = '#ffffff';
    globalTagBubble.style.boxShadow = `0 6px 18px rgba(0, 0, 0, 0.35), 0 0 12px ${color.dot}60`;
    arrowEl.style.borderTopColor = color.dot;

    globalTagBubble.classList.add('nlm-show');
    const bubbleRect = globalTagBubble.getBoundingClientRect();
    const left = rect.left + rect.width / 2 - bubbleRect.width / 2;
    const top = rect.top - bubbleRect.height - 7;

    globalTagBubble.style.left = `${Math.max(8, left)}px`;
    globalTagBubble.style.top = `${top}px`;
  }

  function hideTagBubble() {
    if (globalTagBubble) {
      globalTagBubble.classList.remove('nlm-show');
    }
  }

  function decorateSourceCardsWithTags(panel) {
    const targetPanel = panel || NLM.SourceDOM.findPanelContainer();
    const cards = NLM.SourceDOM.findSourceItems(targetPanel);
    cards.forEach(card => {
      card.classList.add('nlm-source-card-item');
      const fullTitle = NLM.SourceDOM.extractSourceTitle(card);
      const tags = extractAllTagsFromTitle(fullTitle);
      const titleContainer = card.querySelector('.source-title');
      if (!titleContainer) return;

      const tagKey = tags.join(',');
      if (card.dataset.nlmRenderedTags === tagKey) return;
      card.dataset.nlmRenderedTags = tagKey;

      let dotsContainer = titleContainer.querySelector('.nlm-card-tag-dots-container');

      if (tags.length > 0) {
        const cleanTitle = stripAllTagsFromTitle(fullTitle);

        if (!dotsContainer) {
          dotsContainer = document.createElement('span');
          dotsContainer.className = 'nlm-card-tag-dots-container';
          titleContainer.insertBefore(dotsContainer, titleContainer.firstChild);
        }

        dotsContainer.innerHTML = '';
        const allKnownTags = Object.keys(extractAllTagsStats(targetPanel).tags);
        tags.forEach(t => {
          const tagIdx = allKnownTags.indexOf(t);
          const color = getTagColor(t, tagIdx >= 0 ? tagIdx : undefined);
          const dot = document.createElement('span');
          dot.className = 'nlm-card-tag-dot';
          dot.style.background = `${color.dot}`;
          dot.style.boxShadow = `0 0 4px ${color.dot}90`;
          dot.onmouseenter = (e) => showTagBubble(e, t, color);
          dot.onmouseleave = hideTagBubble;
          dotsContainer.appendChild(dot);
        });

        let cleanSpan = titleContainer.querySelector('.nlm-card-clean-title');
        if (!cleanSpan) {
          cleanSpan = document.createElement('span');
          cleanSpan.className = 'nlm-card-clean-title';
          titleContainer.appendChild(cleanSpan);
        }
        cleanSpan.textContent = cleanTitle;

        Array.from(titleContainer.childNodes).forEach(child => {
          if (child !== dotsContainer && child !== cleanSpan) {
            child.remove();
          }
        });
      } else {
        if (dotsContainer) dotsContainer.remove();
        const cleanSpan = titleContainer.querySelector('.nlm-card-clean-title');
        if (cleanSpan) {
          cleanSpan.textContent = fullTitle;
        } else if ((titleContainer.textContent || '').trim() !== fullTitle) {
          titleContainer.textContent = fullTitle;
        }
      }
    });
  }

  let currentActiveTag = 'all';

  function injectSidebarTagBar(panel, onTagFilterChange) {
    const targetPanel = panel || NLM.SourceDOM.findPanelContainer();
    if (!targetPanel) return;

    const searchContainer = targetPanel.querySelector('.nlm-sidebar-search-container');
    if (!searchContainer) return;

    let tagBar = targetPanel.querySelector('.nlm-sidebar-tag-bar');
    if (!tagBar) {
      tagBar = document.createElement('div');
      tagBar.className = 'nlm-sidebar-tag-bar';
      if (searchContainer.nextSibling) {
        searchContainer.parentNode.insertBefore(tagBar, searchContainer.nextSibling);
      } else {
        searchContainer.parentNode.appendChild(tagBar);
      }
    }

    const stats = extractAllTagsStats(targetPanel);
    const tagsList = Object.keys(stats.tags);

    if (stats.allCount === 0) {
      tagBar.innerHTML = '';
      delete tagBar.dataset.nlmSignature;
      return;
    }

    const signature = JSON.stringify(stats) + '|' + currentActiveTag;
    if (tagBar.dataset.nlmSignature === signature && tagBar.children.length > 0) {
      decorateSourceCardsWithTags(targetPanel);
      return;
    }
    tagBar.dataset.nlmSignature = signature;

    let pillsHtml = `
      <div class="nlm-tag-pill ${currentActiveTag === 'all' ? 'active' : ''}" data-tag="all">
        <span>${NLM.i18n.get('tagFilterAll') || '全部'}</span>
        <span class="nlm-tag-pill-count">${stats.allCount}</span>
      </div>
    `;

    tagsList.forEach((t, idx) => {
      const color = getTagColor(t, idx);
      const isActive = (currentActiveTag === t);
      pillsHtml += `
        <div class="nlm-tag-pill ${isActive ? 'active' : ''}" data-tag="${t.replace(/"/g, '&quot;')}" style="${isActive ? `background: ${color.bg}; border-color: ${color.border}; color: ${color.text};` : ''}">
          <span class="nlm-tag-pill-dot" style="background: ${color.dot}; box-shadow: 0 0 5px ${color.dot}80;"></span>
          <span>${t}</span>
          <span class="nlm-tag-pill-count">${stats.tags[t]}</span>
        </div>
      `;
    });

    if (stats.untaggedCount > 0 && tagsList.length > 0) {
      pillsHtml += `
        <div class="nlm-tag-pill ${currentActiveTag === '__untagged__' ? 'active' : ''}" data-tag="__untagged__">
          <span>${NLM.i18n.get('tagFilterUntagged') || '未打标'}</span>
          <span class="nlm-tag-pill-count">${stats.untaggedCount}</span>
        </div>
      `;
    }

    tagBar.innerHTML = pillsHtml;

    tagBar.querySelectorAll('.nlm-tag-pill').forEach(pill => {
      pill.onclick = () => {
        const tag = pill.getAttribute('data-tag');
        currentActiveTag = tag;
        delete tagBar.dataset.nlmSignature;
        injectSidebarTagBar(targetPanel, onTagFilterChange);
        if (onTagFilterChange) {
          onTagFilterChange(currentActiveTag);
        } else if (NLM.BatchDelete && typeof NLM.BatchDelete.applySidebarCombinedFilters === 'function') {
          NLM.BatchDelete.applySidebarCombinedFilters(targetPanel);
        }
      };
    });

    decorateSourceCardsWithTags(targetPanel);
  }

  function getCurrentActiveTag() {
    return currentActiveTag;
  }

  function resetCurrentActiveTag() {
    currentActiveTag = 'all';
  }

  return {
    getTagColor,
    extractAllTagsFromTitle,
    extractTagFromTitle,
    stripAllTagsFromTitle,
    stripTagFromTitle,
    stripSpecificTagFromTitle,
    addTagToTitle,
    extractAllTagsStats,
    renameSource,
    showTagManagerModal,
    showBatchRenameModal,
    decorateSourceCardsWithTags,
    injectSidebarTagBar,
    getCurrentActiveTag,
    resetCurrentActiveTag,
    initGlobalTagBubble,
    showTagBubble,
    hideTagBubble
  };
})();
