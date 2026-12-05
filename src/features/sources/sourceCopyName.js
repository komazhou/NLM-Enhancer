/**
 * NLM Enhancer - 来源三点菜单“复制文件名”扩展模块
 * 监听来源卡片的更多菜单 (mat-mdc-menu)，在菜单中动态注入“复制文件名”选项
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.SourceCopyName = (() => {
  const LOG = '[NLM SourceCopyName]';

  // Iframe 安全门
  if (window.self !== window.top) {
    return { init() {}, destroy() {} };
  }

  let lastClickedSourceName = '';
  let menuObserver = null;
  let isInitialized = false;

  /**
   * 拦截全局点击，如果是来源文件的三个点菜单按钮，缓存其文件名
   */
  function handleSourceMoreClick(e) {
    const item = e.target.closest('single-source-container, .single-source-container, mat-list-item, .mat-mdc-list-item, .source-card, .source-item');
    if (!item) return;

    const btn = e.target.closest('button');
    if (!btn) return;

    let title = '';
    const titleEl = item.querySelector('.source-title, .title, h4, [class*="title"], [class*="name"]');
    if (titleEl) {
      title = titleEl.getAttribute('title') || titleEl.getAttribute('aria-label') || titleEl.innerText.trim();
    } else {
      let cloned = item.cloneNode(true);
      cloned.querySelectorAll('mat-icon, button, img, .material-symbols-outlined').forEach(el => el.remove());
      title = cloned.innerText.trim().split('\n')[0].trim();
    }

    if (title) {
      lastClickedSourceName = title;
    }
  }

  /**
   * 动态监测 mat-mdc-menu 插入并注入复制文件名按钮
   */
  function setupMenuMutationObserver() {
    if (menuObserver) return;

    menuObserver = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (node.nodeType !== Node.ELEMENT_NODE) continue;

          const menuContent = node.querySelector('.mat-mdc-menu-content') ||
                              (node.classList.contains('mat-mdc-menu-content') ? node : null);

          if (menuContent) {
            if (menuContent.querySelector('.nlm-copy-source-name-button')) continue;

            const hasDeleteBtn = menuContent.querySelector('.more-menu-delete-source-button');
            const hasEditBtn = menuContent.querySelector('.more-menu-edit-source-button');

            if (hasDeleteBtn || hasEditBtn) {
              injectCopyNameButton(menuContent);
            }
          }
        }
      }
    });

    menuObserver.observe(document.body, { childList: true, subtree: true });
  }

  /**
   * 注入“复制文件名”按钮
   */
  function injectCopyNameButton(menuContent) {
    const refItem = menuContent.querySelector('.more-menu-edit-source-button, .more-menu-delete-source-button');
    if (!refItem) return;

    const parentDiv = refItem.parentElement;
    if (!parentDiv) return;

    const newDiv = parentDiv.cloneNode(true);
    newDiv.className = 'ng-star-inserted';

    const btn = newDiv.querySelector('button');
    btn.className = 'mat-mdc-menu-item mat-focus-indicator more-menu-button nlm-copy-source-name-button';
    btn.removeAttribute('jslog');

    const icon = btn.querySelector('mat-icon');
    if (icon) {
      icon.textContent = 'content_copy';
    }

    const textSpan = btn.querySelector('.mat-mdc-menu-item-text');
    if (textSpan) {
      textSpan.textContent = NLM.i18n.get('btnCopySourceName') || '复制文件名';
    }

    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();

      if (lastClickedSourceName) {
        navigator.clipboard.writeText(lastClickedSourceName).then(() => {
          NLM.DOM.showToast(NLM.i18n.get('toastSourceNameCopied') || '✓ 文件名已复制', window.innerWidth / 2, 100, false);
        }).catch(err => {
          console.error(LOG, '复制文件名失败:', err);
        });
      }

      const overlayPane = menuContent.closest('.cdk-overlay-pane');
      if (overlayPane) {
        const backdrop = document.querySelector('.cdk-overlay-backdrop');
        if (backdrop) backdrop.click();
        else overlayPane.remove();
      }
    });

    menuContent.appendChild(newDiv);
  }

  function init() {
    if (isInitialized) return;
    document.addEventListener('click', handleSourceMoreClick, true);
    setupMenuMutationObserver();
    isInitialized = true;
  }

  function destroy() {
    if (!isInitialized) return;
    document.removeEventListener('click', handleSourceMoreClick, true);
    if (menuObserver) {
      menuObserver.disconnect();
      menuObserver = null;
    }
    lastClickedSourceName = '';
    isInitialized = false;
  }

  return { init, destroy };
})();
