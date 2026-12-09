/**
 * NLM Enhancer 导出功能入口协调器 (Export Coordinator)
 * 职责：作为轻量高层协调者，编排子模块生命周期、管理聊天导出浮动按钮定位与 Studio 面板侦测
 * 遵循 SRP 原则与轻量协调者模式，具体解析与导出算法下沉至 export/ 独立子模块
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.Export = (() => {
  const LOG = '[NLM Enhancer Export]';
  const i18n = NLM.i18n;

  let isInitialized = false;
  let posTimer = null;
  let exportBtn = null;
  let studioObserver = null;
  let lastExportLeft = -1;
  let lastExportTop = -1;
  let lastExportDisplay = '';
  let lastStudioExpanded = null;

  /**
   * 动态对齐定位聊天输入框右下角的导出悬浮按钮
   */
  function updateFloatingPosition() {
    if (exportBtn) {
      const container = NLM.DOM.findChatInputContainer();
      if (container) {
        const rect = container.getBoundingClientRect();
        if (rect && rect.width > 0 && rect.top > 0) {
          const left = Math.round(rect.right - exportBtn.offsetWidth);
          const top = Math.round(rect.top - exportBtn.offsetHeight);
          if (lastExportDisplay !== '') {
            exportBtn.style.display = '';
            lastExportDisplay = '';
          }
          if (lastExportLeft !== left) {
            exportBtn.style.left = `${left}px`;
            lastExportLeft = left;
          }
          if (lastExportTop !== top) {
            exportBtn.style.top = `${top}px`;
            lastExportTop = top;
          }
        } else if (lastExportDisplay !== 'none') {
          exportBtn.style.display = 'none';
          lastExportDisplay = 'none';
        }
      } else if (lastExportDisplay !== 'none') {
        exportBtn.style.display = 'none';
        lastExportDisplay = 'none';
      }
    }

    checkStudioExpanded();
    posTimer = setTimeout(updateFloatingPosition, 350);
  }

  /**
   * 检测 Studio 面板是否处于展开状态并挂载 body 类名
   */
  function checkStudioExpanded() {
    let expanded = false;
    const studioPanel = document.querySelector('.studio-panel');
    if (studioPanel && studioPanel.offsetWidth / window.innerWidth > 0.6) {
      expanded = true;
    }
    if (!expanded) {
      const artifactViewer = document.querySelector('artifact-viewer, .artifact-viewer-container');
      if (artifactViewer && artifactViewer.offsetWidth / window.innerWidth > 0.5) {
        expanded = true;
      }
    }
    if (!expanded) {
      const chatPanel = document.querySelector('.chat-panel');
      if (chatPanel && chatPanel.offsetWidth < 100 && studioPanel && studioPanel.offsetWidth > 0) {
        expanded = true;
      }
    }
    if (lastStudioExpanded !== expanded) {
      document.body.classList.toggle('nlm-studio-expanded', expanded);
      lastStudioExpanded = expanded;
    }
  }

  /**
   * 创建并挂载聊天栏主导出按钮组
   */
  function createChatExportButtons() {
    exportBtn = document.createElement('div');
    exportBtn.className = 'nlm-export-btn-group';
    exportBtn.innerHTML = `
      <button class="nlm-export-sub-btn nlm-btn-export-chat" type="button" title="导出当前完整对话（支持清洗角标、仅看精选、Word/Obsidian/PDF下载）">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
          <polyline points="7 10 12 15 17 10"></polyline>
          <line x1="12" y1="15" x2="12" y2="3"></line>
        </svg>
        <span>${i18n.get('btnExportChat') || '导出对话'}</span>
      </button>
      <button class="nlm-export-sub-btn nlm-btn-save-chat-source" type="button" title="将当前对话记录一键沉淀为新来源">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path>
          <polyline points="17 21 17 13 7 13 7 21"></polyline>
          <polyline points="7 3 7 8 15 8"></polyline>
        </svg>
        <span>${i18n.get('btnSaveChatAsSource') || '存为来源'}</span>
      </button>
    `;

    exportBtn.querySelector('.nlm-btn-export-chat').onclick = (e) => {
      e.stopPropagation();
      NLM.ExportPreview.openFullExportWithPreload();
    };

    exportBtn.querySelector('.nlm-btn-save-chat-source').onclick = (e) => {
      e.stopPropagation();
      if (NLM.SaveChatAsSource?.saveFullConversation) {
        NLM.SaveChatAsSource.saveFullConversation({ askClear: true });
      }
    };

    document.body.appendChild(exportBtn);
  }

  function init() {
    if (isInitialized) return;
    if (window.self !== window.top) return;

    createChatExportButtons();
    updateFloatingPosition();
    window.addEventListener('resize', updateFloatingPosition);

    studioObserver = new MutationObserver(() => {
      clearTimeout(studioObserver._debounceTimer);
      studioObserver._debounceTimer = setTimeout(() => {
        NLM.StudioExport.injectStudioExportButton();
      }, 500);
    });
    studioObserver.observe(document.body, { childList: true, subtree: true });

    // 初始立即执行一次探测注入
    NLM.StudioExport.injectStudioExportButton();
    isInitialized = true;
  }

  function destroy() {
    if (exportBtn) exportBtn.remove();
    if (posTimer) clearTimeout(posTimer);
    window.removeEventListener('resize', updateFloatingPosition);
    if (studioObserver) {
      clearTimeout(studioObserver._debounceTimer);
      studioObserver.disconnect();
    }
    document.querySelectorAll('.nlm-studio-export-btn').forEach(btn => btn.remove());
    document.querySelectorAll('[data-has-nlm-export]').forEach(el => delete el.dataset.hasNlmExport);
    document.body.classList.remove('nlm-studio-expanded');
    isInitialized = false;
  }

  return {
    init,
    destroy,
    htmlToMarkdown: (el) => NLM.ExportParser.htmlToMarkdown(el),
    extractCleanHtml: (el) => NLM.ExportParser.extractCleanHtml(el),
    openStashPreview: (items) => NLM.ExportPreview.openStashPreview(items),
    openExportPreview: () => NLM.ExportPreview.openExportPreview(),
    openFullExportWithPreload: () => NLM.ExportPreview.openFullExportWithPreload()
  };
})();
