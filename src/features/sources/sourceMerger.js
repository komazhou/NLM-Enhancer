/**
 * NLM Enhancer - 来源自动化合并与抽取向导模块
 * 自动提取多个来源文档正文、计算字数额度、导出 TXT 或自动化上传合并新文档
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.SourceMerger = (() => {
  const LOG = '[NLM SourceMerger]';

  if (window.self !== window.top) {
    return {};
  }

  function findViewerElement() {
    const candidates = document.querySelectorAll([
      'labs-tailwind-doc-viewer',
      'report-viewer',
      'div[class*="source-viewer"]',
      'div[class*="reader"]',
      'main'
    ].join(', '));

    for (const el of candidates) {
      if (el.closest('.nlm-delete-sources-modal-overlay') || el.closest('.nlm-merge-wizard-overlay')) continue;
      if (el.closest('chat-panel') || el.closest('.chat-panel') || el.closest('chat-message') || el.closest('.chat-message-pair')) continue;
      
      if (el.offsetWidth > 0 && el.offsetHeight > 0) {
        return el;
      }
    }
    return null;
  }

  function extractTextFromViewer(viewer) {
    if (!viewer) return '';

    const allNodes = Array.from(viewer.querySelectorAll('paragraph-element-view, .paragraph, [class*="paragraph"], span[data-start-index]'));
    if (allNodes.length > 0) {
      const topLevelNodes = allNodes.filter(node => {
        return !allNodes.some(other => other !== node && other.contains(node));
      });

      const textList = [];
      topLevelNodes.forEach(p => {
        const txt = (p.textContent || p.innerText || '').trim();
        if (txt) {
          textList.push(txt);
        }
      });
      if (textList.length > 0) {
        return textList.join('\n\n');
      }
    }

    return (viewer.innerText || viewer.textContent || '').trim();
  }

  async function navigateBackToSourceList() {
    const viewer = findViewerElement();
    if (!viewer) {
      return true;
    }

    const panelNow = NLM.SourceDOM.findPanelContainer();
    const panelArea = panelNow || document.body;
    const allButtons = panelArea.querySelectorAll('button');
    let backBtn = null;

    for (const btn of allButtons) {
      if (btn.closest('.nlm-sidebar-actions-toolbar') ||
          btn.closest('.nlm-sidebar-search-container') ||
          btn.closest('.nlm-merge-wizard-overlay') ||
          btn.closest('.nlm-delete-sources-modal-overlay') ||
          btn.closest('chat-panel') ||
          btn.closest('.chat-panel')) {
        continue;
      }

      const icon = btn.querySelector('mat-icon');
      if (icon) {
        const iconText = (icon.textContent || '').trim();
        if (iconText === 'collapse_content' || iconText === 'arrow_back' || iconText === 'close') {
          backBtn = btn;
          break;
        }
      }

      const aria = (btn.getAttribute('aria-label') || '').toLowerCase();
      if (aria.includes('close') || aria.includes('back') || aria.includes('返回')) {
        backBtn = btn;
        break;
      }
    }

    if (backBtn) {
      NLM.SourceDOM.simulateClick(backBtn);
      await new Promise(r => setTimeout(r, 600));
      
      const checkViewerClosed = await NLM.SourceDOM.pollForCondition(() => {
        return !findViewerElement() ? true : null;
      }, 3000, 100);
      
      if (checkViewerClosed) {
        return true;
      }
    }

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
    await new Promise(r => setTimeout(r, 500));
    if (!findViewerElement()) {
      return true;
    }

    return false;
  }

  async function fetchSingleSourceContent(panel, title) {
    await navigateBackToSourceList();
    await new Promise(r => setTimeout(r, 300));

    let targetItem = NLM.SourceDOM.findItemByTitleGlobally(title);
    const scrollContainer = NLM.SourceDOM.findScrollContainer(panel);
    let originalScrollTop = scrollContainer ? scrollContainer.scrollTop : 0;
    let hasScrolled = false;

    if (!targetItem && scrollContainer) {
      scrollContainer.style.scrollBehavior = 'auto';
      hasScrolled = true;

      let lastTop = -1;
      let isAtBottom = false;
      let scrollAttempts = 0;

      while (!targetItem && !isAtBottom && scrollAttempts < 25) {
        scrollAttempts++;
        const currentTop = scrollContainer.scrollTop;
        targetItem = NLM.SourceDOM.findItemByTitleGlobally(title);
        if (targetItem) break;

        if (lastTop !== -1 && Math.abs(currentTop - lastTop) < 2) {
          isAtBottom = true;
          break;
        }

        if (currentTop + scrollContainer.clientHeight >= scrollContainer.scrollHeight - 5) {
          isAtBottom = true;
          break;
        }

        lastTop = currentTop;
        scrollContainer.scrollTop += (scrollContainer.clientHeight - 20);
        await new Promise(r => setTimeout(r, 80));
      }

      if (!targetItem) {
        scrollContainer.scrollTop = 0;
        await new Promise(r => setTimeout(r, 80));

        lastTop = -1;
        isAtBottom = false;
        scrollAttempts = 0;

        while (!targetItem && !isAtBottom && scrollAttempts < 25) {
          scrollAttempts++;
          const currentTop = scrollContainer.scrollTop;
          targetItem = NLM.SourceDOM.findItemByTitleGlobally(title);
          if (targetItem) break;

          if (lastTop !== -1 && Math.abs(currentTop - lastTop) < 2) {
            isAtBottom = true;
            break;
          }
          if (currentTop + scrollContainer.clientHeight >= scrollContainer.scrollHeight - 5) {
            isAtBottom = true;
            break;
          }

          lastTop = currentTop;
          scrollContainer.scrollTop += (scrollContainer.clientHeight - 20);
          await new Promise(r => setTimeout(r, 80));
        }
      }
    }

    if (!targetItem) {
      if (hasScrolled && scrollContainer) {
        scrollContainer.scrollTop = originalScrollTop;
        scrollContainer.style.scrollBehavior = '';
      }
      console.warn(LOG, `无法定位来源: "${title}"`);
      return '';
    }

    let previousText = '';
    const initialViewer = findViewerElement();
    if (initialViewer) {
      previousText = extractTextFromViewer(initialViewer);
    }

    targetItem.scrollIntoView({ block: 'nearest', behavior: 'auto' });
    await new Promise(r => setTimeout(r, 200));
    
    let clickTarget = targetItem.querySelector('button.source-stretched-button, button[jslog*="source"], button.stretched-link');
    if (!clickTarget) {
      const allButtons = targetItem.querySelectorAll('button');
      for (const btn of allButtons) {
        const aria = (btn.getAttribute('aria-label') || '').toLowerCase();
        const titleText = (btn.getAttribute('title') || '').toLowerCase();
        const innerText = (btn.textContent || '').trim().toLowerCase();
        
        if (
          !aria.includes('delete') && !aria.includes('删除') && !aria.includes('remove') && !aria.includes('trash') &&
          !aria.includes('more') && !aria.includes('更多') &&
          !titleText.includes('delete') && !titleText.includes('删除') && !titleText.includes('remove') && !titleText.includes('trash') &&
          !titleText.includes('more') && !titleText.includes('更多') &&
          innerText !== 'delete' && innerText !== '删除' && innerText !== 'more' && innerText !== 'more_vert' && innerText !== '更多'
        ) {
          clickTarget = btn;
          break;
        }
      }
    }
    if (!clickTarget) {
      clickTarget = targetItem;
    }

    NLM.SourceDOM.simulateClick(clickTarget);

    let content = '';
    const MAX_CLICK_RETRIES = 3;
    
    for (let attempt = 0; attempt < MAX_CLICK_RETRIES; attempt++) {
      if (attempt > 0) {
        await new Promise(r => setTimeout(r, 400));
        NLM.SourceDOM.simulateClick(clickTarget);
      }
      await new Promise(r => setTimeout(r, 300));

      let lastLength = -1;
      let stableCount = 0;
      const maxPolls = 80;
      const pollInterval = 100;
      let foundNewContent = false;

      for (let poll = 0; poll < maxPolls; poll++) {
        const viewer = findViewerElement();
        if (viewer) {
          const viewerHeader = viewer.querySelector('[class*="title"], [class*="header"], h1, h2, h3, [role="heading"]');
          const viewerHeaderText = viewerHeader ? (viewerHeader.textContent || '').trim() : '';
          
          const text = extractTextFromViewer(viewer);
          const textLen = text.length;

          const titleMatched = viewerHeaderText && (title.includes(viewerHeaderText) || viewerHeaderText.includes(title));
          const contentChanged = textLen > 10 && text !== previousText;

          if (contentChanged || titleMatched) {
            if (textLen === lastLength) {
              stableCount++;
              if (stableCount >= 2) {
                content = text;
                foundNewContent = true;
                break;
              }
            } else {
              stableCount = 0;
            }
            lastLength = textLen;
            content = text;
          }
        }
        await new Promise(r => setTimeout(r, pollInterval));
      }
      
      if (foundNewContent) {
        break;
      }
    }
    
    if (!content) {
      const viewer = findViewerElement();
      if (viewer) {
        const fallbackText = extractTextFromViewer(viewer);
        if (fallbackText && fallbackText.length > 10) {
          content = fallbackText;
        }
      }
    }

    await navigateBackToSourceList();

    const scrollContainerAfter = NLM.SourceDOM.findScrollContainer(panel);
    if (scrollContainerAfter) {
      scrollContainerAfter.scrollTop = originalScrollTop;
      scrollContainerAfter.style.scrollBehavior = '';
    }

    return content;
  }

  async function autoUploadMergedText(panel, sourceTitle, content) {
    const currentMatch = window.location.pathname.match(/\/notebook\/([a-zA-Z0-9_-]+)/);
    const currentNotebookId = currentMatch ? currentMatch[1] : null;

    if (currentNotebookId && NLM.Rpc?.addTextSource) {
      try {
        console.log(LOG, '优先通过 RPC 静默写入合并来源...');
        await NLM.Rpc.addTextSource(currentNotebookId, sourceTitle, content);
        return true;
      } catch (e) {
        console.warn(LOG, 'RPC 写入合并来源受阻，降级为 DOM 模拟:', e);
      }
    }

    const targetPanel = panel || NLM.SourceDOM.findPanelContainer();
    await navigateBackToSourceList();
    await new Promise(r => setTimeout(r, 400));

    let addBtn = NLM.SourceDOM.findAddSourceButton();
    if (!addBtn) {
      await navigateBackToSourceList();
      await new Promise(r => setTimeout(r, 600));
      addBtn = NLM.SourceDOM.findAddSourceButton();
    }
    if (!addBtn) {
      console.warn(LOG, '未找到"添加来源"按钮');
      return false;
    }

    NLM.SourceDOM.simulateClick(addBtn);
    await new Promise(r => setTimeout(r, 1000));

    const pasteOption = await NLM.SourceDOM.pollForCondition(() => {
      const dialogs = document.querySelectorAll(
        '.dialog-container, mat-dialog-container, [role="dialog"], .mat-mdc-dialog-container, .cdk-overlay-pane'
      );
      for (const dlg of dialogs) {
        if (dlg.closest('.nlm-merge-wizard-overlay')) continue;

        const buttons = dlg.querySelectorAll('button');
        for (const btn of buttons) {
          const text = (btn.textContent || btn.innerText || '').trim();
          const icon = btn.querySelector('mat-icon');
          const iconText = icon ? (icon.textContent || '').trim() : '';
          
          if (
            text.includes('复制的文字') || 
            iconText === 'content_paste' || 
            (btn.classList.contains('drop-zone-icon-button') && text.includes('复制'))
          ) {
            if (btn.offsetWidth > 0 && btn.offsetHeight > 0) {
              return btn;
            }
          }
        }
      }
      return null;
    }, 5000);

    if (!pasteOption) {
      console.warn(LOG, '未找到"粘贴文本"按钮');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
      return false;
    }

    NLM.SourceDOM.simulateClick(pasteOption);
    await new Promise(r => setTimeout(r, 800));

    const inputElements = await NLM.SourceDOM.pollForCondition(() => {
      const dialogs = document.querySelectorAll(
        '.dialog-container, mat-dialog-container, [role="dialog"], .mat-mdc-dialog-container'
      );
      for (const dlg of dialogs) {
        if (dlg.closest('.nlm-merge-wizard-overlay')) continue;

        const textarea = dlg.querySelector('textarea.copied-text-input-textarea, textarea[formcontrolname="copiedText"], textarea');
        if (textarea) {
          return { dialog: dlg, textarea };
        }
      }
      return null;
    }, 5000);

    if (!inputElements) {
      console.warn(LOG, '未找到正文输入框');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
      return false;
    }

    const { dialog, textarea } = inputElements;
    const formattedContent = `${sourceTitle}\n\n${content}`;
    const nativeTextareaValueSetter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
    nativeTextareaValueSetter.call(textarea, formattedContent);
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    textarea.dispatchEvent(new Event('change', { bubbles: true }));

    textarea.focus();
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    textarea.dispatchEvent(new KeyboardEvent('keypress', { key: 'a', bubbles: true }));
    textarea.dispatchEvent(new KeyboardEvent('keyup', { key: 'a', bubbles: true }));

    await new Promise(r => setTimeout(r, 800));

    let insertBtn = null;
    const dlgButtons = dialog.querySelectorAll('button');
    for (const btn of dlgButtons) {
      const text = (btn.textContent || btn.innerText || '').trim();
      if (
        text === '插入' || text === 'Insert' || 
        (btn.getAttribute('color') === 'primary' && text.includes('插入')) ||
        btn.classList.contains('mat-primary')
      ) {
        btn.removeAttribute('disabled');
        btn.disabled = false;
        if (btn.offsetWidth > 0) {
          insertBtn = btn;
          break;
        }
      }
    }

    if (!insertBtn) {
      const visibleBtns = Array.from(dlgButtons).filter(b => b.offsetWidth > 0);
      if (visibleBtns.length > 0) {
        insertBtn = visibleBtns[visibleBtns.length - 1];
        insertBtn.removeAttribute('disabled');
        insertBtn.disabled = false;
      }
    }

    if (insertBtn) {
      NLM.SourceDOM.simulateClick(insertBtn);
    } else {
      console.warn(LOG, '未找到"插入"按钮');
      return false;
    }

    try {
      await navigator.clipboard.writeText(sourceTitle);
      if (NLM.DOM && typeof NLM.DOM.showToast === 'function') {
        NLM.DOM.showToast(`✓ 已复制文件名 "${sourceTitle}"，上传成功后请手动重命名`);
      }
    } catch (e) {
      console.error(LOG, '复制标题到剪贴板失败:', e);
    }

    setTimeout(() => {
      const activeDialog = document.querySelector('mat-dialog-container, .dialog-container:not(.nlm-merge-wizard-overlay *), [role="dialog"]:not(.nlm-merge-wizard-overlay *)');
      if (activeDialog) {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
      }
    }, 1000);

    return true;
  }

  function showMergeConfirmDialog(panel, selectedSources, mergedContents) {
    const existing = document.querySelector('.nlm-merge-wizard-overlay');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.className = 'nlm-merge-wizard-overlay';

    const defaultTitle = `合并来源_${selectedSources[0]?.title || '未命名'}`;
    const MAX_CHARS = 500000;

    function renderDialog(bodyHtml, footerHtml) {
      overlay.innerHTML = `
        <div class="nlm-merge-wizard-panel" style="width: 500px;">
          <div class="nlm-merge-wizard-header">
            <div class="nlm-merge-wizard-title">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" class="title-icon">
                <path d="M8 6L12 2L16 6"/>
                <path d="M12 2V8"/>
                <path d="M4 14C4 14 4 10 8 10"/>
                <path d="M20 14C20 14 20 10 16 10"/>
                <path d="M8 10H16"/>
                <path d="M4 14V20C4 21 5 22 6 22H18C19 22 20 21 20 20V14"/>
              </svg>
              <span>合并来源确认</span>
            </div>
            <button class="nlm-merge-wizard-close" type="button">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
            </button>
          </div>
          <div class="nlm-merge-wizard-body">
            ${bodyHtml}
          </div>
          <div class="nlm-merge-wizard-footer">
            ${footerHtml}
          </div>
        </div>
      `;
      document.body.appendChild(overlay);

      overlay.querySelector('.nlm-merge-wizard-close').onclick = closeDialog;
      overlay.onclick = (e) => { if (e.target === overlay) closeDialog(); };
    }

    function closeDialog() {
      overlay.style.opacity = '0';
      overlay.style.transition = 'opacity 0.2s ease';
      setTimeout(() => overlay.remove(), 200);
    }

    function generateMergedText(addSeparator) {
      let mergedText = '';
      mergedContents.forEach((item, idx) => {
        if (addSeparator && idx > 0) {
          mergedText += `\n\n--- 来源: ${item.title} ---\n\n`;
        } else if (idx > 0) {
          mergedText += '\n\n';
        }
        mergedText += item.content;
      });
      return mergedText;
    }

    function showMainSettings() {
      const initialText = generateMergedText(true);
      const totalChars = initialText.length;
      const percentage = ((totalChars / MAX_CHARS) * 100).toFixed(1);
      const previewText = initialText.length > 1000
        ? initialText.substring(0, 1000) + '\n\n... (仅预览前 1000 字)'
        : initialText;

      const bodyHtml = `
        <div class="nlm-merge-config-section">
          <div class="nlm-merge-sources-summary">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
              <polyline points="14 2 14 8 20 8"/>
            </svg>
            <span>已成功提取 ${selectedSources.length} 个来源，共 ${totalChars.toLocaleString()} 字符 (额度占比 ${percentage}%)</span>
          </div>
        </div>

        <div class="nlm-merge-config-section">
          <label class="nlm-merge-config-label">合并后的来源文档标题</label>
          <input type="text" class="nlm-merge-title-input" id="nlm-merge-title" value="${defaultTitle.replace(/"/g, '&quot;')}">
        </div>

        <div class="nlm-merge-config-section" style="display: flex; flex-direction: column; gap: 8px;">
          <div class="nlm-merge-separator-row" onclick="this.querySelector('input').click()">
            <input type="checkbox" class="nlm-modal-checkbox" id="nlm-merge-add-separator" checked>
            <label class="nlm-merge-checkbox-label" for="nlm-merge-add-separator">在来源内容之间插入分隔线与标题标注</label>
          </div>
          <div class="nlm-merge-checkbox-row" onclick="this.querySelector('input').click()">
            <input type="checkbox" class="nlm-modal-checkbox" id="nlm-merge-delete-originals" checked>
            <label class="nlm-merge-checkbox-label" for="nlm-merge-delete-originals">上传成功后自动删除这 ${selectedSources.length} 个原始文件</label>
          </div>
        </div>

        <div class="nlm-merge-config-section">
          <label class="nlm-merge-config-label">合并后内容预览</label>
          <div class="nlm-merge-preview-text" style="max-height: 120px; font-size: 12px;">${previewText.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</div>
        </div>
      `;

      const footerHtml = `
        <button class="nlm-merge-btn-secondary" id="nlm-merge-download-btn" type="button">下载 TXT</button>
        <button class="nlm-merge-btn-secondary" id="nlm-merge-cancel-btn" type="button">取消</button>
        <button class="nlm-merge-btn-primary" id="nlm-merge-upload-btn" type="button">自动上传</button>
      `;

      renderDialog(bodyHtml, footerHtml);

      const titleInput = overlay.querySelector('#nlm-merge-title');
      const addSeparatorCb = overlay.querySelector('#nlm-merge-add-separator');
      const deleteOriginalsCb = overlay.querySelector('#nlm-merge-delete-originals');
      const uploadBtn = overlay.querySelector('#nlm-merge-upload-btn');
      const downloadBtn = overlay.querySelector('#nlm-merge-download-btn');
      const cancelBtn = overlay.querySelector('#nlm-merge-cancel-btn');

      cancelBtn.onclick = closeDialog;

      addSeparatorCb.onchange = () => {
        const currentText = generateMergedText(addSeparatorCb.checked);
        const curChars = currentText.length;
        const curPct = ((curChars / MAX_CHARS) * 100).toFixed(1);
        overlay.querySelector('.nlm-merge-sources-summary span').textContent = 
          `已成功提取 ${selectedSources.length} 个来源，共 ${curChars.toLocaleString()} 字符 (额度占比 ${curPct}%)`;
      };

      downloadBtn.onclick = () => {
        const mergedText = generateMergedText(addSeparatorCb.checked);
        const blob = new Blob([mergedText], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${titleInput.value.trim() || '合并来源'}.txt`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      };

      uploadBtn.onclick = async () => {
        const targetTitle = titleInput.value.trim();
        if (!targetTitle) {
          titleInput.focus();
          titleInput.style.borderColor = '#ef4444';
          return;
        }

        const mergedText = generateMergedText(addSeparatorCb.checked);
        const shouldDeleteOriginals = deleteOriginalsCb.checked;

        overlay.style.display = 'none';

        try {
          let success = false;
          const currentMatch = window.location.pathname.match(/\/notebook\/([a-zA-Z0-9_-]+)/);
          const currentNotebookId = currentMatch ? currentMatch[1] : null;

          if (currentNotebookId && NLM.Rpc?.addTextSource) {
            try {
              NLM.SourceDOM.showFloatingProgress(0, 100, '正在上传合并文档...', 'direct');
              await NLM.Rpc.addTextSource(currentNotebookId, targetTitle, mergedText);
              success = true;
            } catch (rpcUploadErr) {
              console.warn(LOG, 'RPC 合并上传失败，降级为 DOM 模拟:', rpcUploadErr);
            }
          }

          if (!success) {
            NLM.SourceDOM.showFloatingProgress(0, 100, '正在粘贴上传合并文档至 NotebookLM...', 'direct');
            success = await autoUploadMergedText(panel, targetTitle, mergedText);
          }

          if (success) {
            if (shouldDeleteOriginals) {
              NLM.SourceDOM.showFloatingProgress(0, selectedSources.length, '已完成上传！正在清理原始来源...', 'direct');
              const titlesToDelete = selectedSources.map(s => s.title);
              let deletedViaRpc = false;

              if (currentNotebookId && NLM.Rpc?.deleteSources && NLM.Rpc?.getNotebookSources) {
                try {
                  const allRpcSources = await NLM.Rpc.getNotebookSources(currentNotebookId);
                  const matchedIds = allRpcSources.filter(s => {
                    const sTitle = (s.title || '').trim().toLowerCase();
                    return titlesToDelete.some(t => {
                      const ct = t.trim().toLowerCase();
                      return sTitle === ct || (ct && sTitle && (sTitle.startsWith(ct) || ct.startsWith(sTitle)));
                    });
                  }).map(s => s.id);

                  if (matchedIds.length > 0) {
                    await NLM.Rpc.deleteSources(matchedIds, currentNotebookId);
                    deletedViaRpc = true;
                    if (NLM.DOM?.showToast) {
                      NLM.DOM.showToast('✓ 已成功上传合并文档并清理原文件');
                    }
                  }
                } catch (rpcDelErr) {
                  console.warn(LOG, 'RPC 清理旧来源受阻，降级为 DOM 模拟:', rpcDelErr);
                }
              }

              if (!deletedViaRpc) {
                try {
                  await NLM.SourceDOM.executeBatchDeleteSequence(panel, titlesToDelete, (current, total, title) => {
                    NLM.SourceDOM.showFloatingProgress(current, total, title);
                  });
                  if (NLM.DOM && typeof NLM.DOM.showToast === 'function') {
                    NLM.DOM.showToast('✓ 已成功上传合并文档并清理了原始文件');
                  }
                } catch (err) {
                  console.error(LOG, '合并清理旧来源出错:', err);
                  alert('已成功合并上传，但部分旧来源删除失败。请手动清理。');
                }
              }
            } else if (NLM.DOM && typeof NLM.DOM.showToast === 'function') {
              NLM.DOM.showToast(`✓ 已成功上传合并文档: ${targetTitle}`);
            }

            NLM.SourceDOM.hideFloatingProgress();
            closeDialog();
          } else {
            NLM.SourceDOM.hideFloatingProgress();
            overlay.style.display = 'flex';
            showFallbackUI(mergedText, targetTitle);
          }
        } catch (err) {
          console.error(LOG, '合并上传异常:', err);
          NLM.SourceDOM.hideFloatingProgress();
          overlay.style.display = 'flex';
          showFallbackUI(mergedText, targetTitle);
        }
      };
    }

    function showFallbackUI(mergedText, targetTitle) {
      const wizardBody = overlay.querySelector('.nlm-merge-wizard-body');
      wizardBody.innerHTML = `
        <div class="nlm-merge-upload-status">
          <div class="nlm-merge-fallback-tip">
            自动上传遇到了障碍（可能是系统响应超时或弹窗被阻挡）。为防止数据丢失，已为您生成 TXT 下载。
          </div>
        </div>
      `;
      overlay.querySelector('.nlm-merge-wizard-footer').innerHTML = `
        <button class="nlm-merge-btn-secondary" id="nlm-merge-fallback-download-btn" type="button">下载 TXT 文件</button>
        <button class="nlm-merge-btn-primary" id="nlm-merge-fallback-close-btn" type="button">关闭</button>
      `;

      overlay.querySelector('#nlm-merge-fallback-download-btn').onclick = () => {
        const blob = new Blob([mergedText], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${targetTitle || '合并来源'}.txt`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      };
      overlay.querySelector('#nlm-merge-fallback-close-btn').onclick = closeDialog;
    }

    showMainSettings();
  }

  async function startMergeFlow(panel, selectedSources) {
    if (!selectedSources || selectedSources.length < 2) {
      alert('请至少勾选 2 个来源进行合并。');
      return;
    }

    NLM.SourceDOM.showFloatingProgress(0, selectedSources.length, '准备提取来源内容...', 'direct');
    const mergedContents = [];

    const currentMatch = window.location.pathname.match(/\/notebook\/([a-zA-Z0-9_-]+)/);
    const currentNotebookId = currentMatch ? currentMatch[1] : null;
    let allRpcSources = null;

    if (currentNotebookId && NLM.Rpc?.getNotebookSources && NLM.Rpc?.getSourceContent) {
      try {
        allRpcSources = await NLM.Rpc.getNotebookSources(currentNotebookId);
      } catch (e) {
        console.warn(LOG, '获取 RPC 来源列表失败，降级为 DOM 提取:', e);
      }
    }

    function resolveSourceId(rawTitle) {
      if (!rawTitle || !Array.isArray(allRpcSources)) return null;
      let clean = rawTitle.trim();
      clean = clean.replace(/^((?:\s*(?:\[[^\]]+\]|【[^】]+】|#[^\s_]+)\s*)+)/, '').trim();
      const cleanLower = clean.toLowerCase();

      let hit = allRpcSources.find(s => (s.title || '').trim().toLowerCase() === cleanLower);
      if (hit) return hit.id;

      const baseClean = cleanLower.replace(/\.{2,}$/, '').trim();
      hit = allRpcSources.find(s => {
        const st = (s.title || '').trim().toLowerCase();
        return st === baseClean || (st && baseClean && (st.startsWith(baseClean) || baseClean.startsWith(st)));
      });
      if (hit) return hit.id;

      const origLower = rawTitle.trim().toLowerCase();
      hit = allRpcSources.find(s => (s.title || '').trim().toLowerCase() === origLower);
      return hit ? hit.id : null;
    }

    try {
      for (let i = 0; i < selectedSources.length; i++) {
        const src = selectedSources[i];
        NLM.SourceDOM.showFloatingProgress(i + 1, selectedSources.length, `正在提取 (${i + 1}/${selectedSources.length}): ${src.title}`, 'direct');

        let content = '';
        const sourceId = resolveSourceId(src.title);
        if (sourceId && currentNotebookId) {
          try {
            const rpcData = await NLM.Rpc.getSourceContent(currentNotebookId, sourceId);
            content = rpcData?.content || '';
          } catch (rpcErr) {
            console.warn(LOG, `RPC 静默提取 [${src.title}] 失败，降级为 DOM 模拟:`, rpcErr);
          }
        }

        if (!content) {
          content = await fetchSingleSourceContent(panel, src.title);
        }

        mergedContents.push({ 
          title: src.title, 
          content: content || `[无法提取内容: ${src.title}]` 
        });
      }
    } catch (err) {
      console.error(LOG, '合并提取内容出错:', err);
      alert('提取内容失败，请刷新重试。');
      NLM.SourceDOM.hideFloatingProgress();
      await navigateBackToSourceList();
      return;
    }

    NLM.SourceDOM.hideFloatingProgress();
    await navigateBackToSourceList();
    showMergeConfirmDialog(panel, selectedSources, mergedContents);
  }

  return {
    findViewerElement,
    extractTextFromViewer,
    navigateBackToSourceList,
    fetchSingleSourceContent,
    autoUploadMergedText,
    showMergeConfirmDialog,
    startMergeFlow
  };
})();
