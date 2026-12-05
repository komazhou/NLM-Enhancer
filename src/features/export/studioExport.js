/**
 * NLM Enhancer Studio 产物导出器 (Studio Export)
 * 职责：侦测并接管 NotebookLM Studio 面板产物（Note 笔记、Report 报告/学习指南、Flashcard 闪卡、Quiz 测验）
 * 实现 iframe 数据桥接、按钮注入与多维导出调度
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.StudioExport = (() => {
  const LOG = '[NLM StudioExport]';
  const i18n = NLM.i18n;
  const parser = NLM.ExportParser;

  let latestAppData = null;
  let latestProcessedCards = [];

  // === 1. Iframe 安全门与数据抽取 ===
  function setupIframeSync() {
    if (window.self === window.top) {
      window.addEventListener('message', (event) => {
        if (event.data && event.data.type === 'NLM_DATA_SYNC') {
          latestAppData = event.data.data;
          latestProcessedCards = event.data.processedCards || [];
        }
      });
      return;
    }

    function decodeHtml(text) {
      if (!text) return '';
      const ta = document.createElement('textarea');
      ta.innerHTML = text;
      return ta.value;
    }

    function tryPushData() {
      try {
        const appRoot = document.querySelector('app-root');
        if (appRoot && appRoot.hasAttribute('data-app-data')) {
          const raw = decodeHtml(appRoot.getAttribute('data-app-data'));
          const appData = JSON.parse(raw);
          const quizList = appData.quiz || appData.questions || [];
          const flashList = appData.flashcards || appData.cards || [];

          let cards = [];
          if (flashList.length > 0) {
            cards = flashList.map(c => ({ front: c.f || c.front || '', back: c.b || c.back || '' }));
          } else if (quizList.length > 0) {
            cards = quizList.map(q => {
              const opts = q.answerOptions || q.options || [];
              const answerObj = opts.find(o => o.isCorrect);
              return {
                question: q.q || q.question || '',
                options: opts.map(o => o.text || o).join(' | '),
                answer: answerObj ? (answerObj.text || answerObj) : '',
                rationale: answerObj ? (answerObj.rationale || '') : '',
                hint: q.hint || '',
                rawOptions: opts
              };
            });
          }

          if (cards.length > 0) {
            window.top.postMessage({ type: 'NLM_DATA_SYNC', data: appData, processedCards: cards }, '*');
            return true;
          }
        }
      } catch (e) { console.error(LOG, 'Iframe push error:', e); }
      return false;
    }

    const observer = new MutationObserver(() => {
      if (tryPushData()) observer.disconnect();
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });

    window.addEventListener('message', (e) => {
      if (e.data && e.data.type === 'NLM_GET_CARD_DATA') tryPushData();
    });
  }

  // === 2. 按钮创建与注入 ===
  function createExportBtn(label, onClick) {
    const btn = document.createElement('button');
    btn.className = 'mdc-button mat-mdc-button-base button-small mdc-button--outlined mat-mdc-outlined-button mat-unthemed _mat-animation-noopable nlm-studio-export-btn';
    btn.style.marginLeft = '8px';
    btn.innerHTML = `
      <span class="mat-mdc-button-persistent-ripple mdc-button__ripple"></span>
      <mat-icon role="img" class="mat-icon notranslate material-symbols-outlined mat-icon-rtl-mirror google-symbols mat-icon-no-color">file_download</mat-icon>
      <span class="mdc-button__label" style="margin-left: 4px;">${label}</span>
      <span class="mat-focus-indicator"></span>
      <span class="mat-mdc-button-touch-target"></span>
    `;
    btn.onclick = onClick;
    return btn;
  }

  function injectStudioExportButton() {
    if (window.self !== window.top) return;

    // 1. 笔记底部注入
    const noteFooters = document.querySelectorAll('.studio-panel .panel-footer.note-view-footer:not([data-has-nlm-export])');
    noteFooters.forEach(footer => {
      footer.dataset.hasNlmExport = 'true';
      const btn = createExportBtn(i18n.get('btnExportNote') || '导出笔记', () => {
        const panel = footer.closest('.studio-panel');
        if (panel) openArtifactExportPreview(panel);
      });
      footer.appendChild(btn);
    });

    // 2. 报告/闪卡/测验底部注入
    const artifactFooters = document.querySelectorAll('.artifact-viewer-container .artifact-footer:not([data-has-nlm-export])');
    artifactFooters.forEach(footer => {
      const viewer = footer.closest('.artifact-viewer-container') || footer.closest('artifact-viewer');
      if (!viewer) return;

      if (viewer.querySelector('report-viewer')) {
        footer.dataset.hasNlmExport = 'true';
        const btn = createExportBtn(i18n.get('btnExportReport') || '导出报告', () => openArtifactExportPreview(viewer));
        footer.appendChild(btn);
        return;
      }

      const appViewer = viewer.querySelector('app-viewer');
      if (appViewer) {
        footer.dataset.hasNlmExport = 'true';
        const title = viewer.querySelector('.artifact-title')?.value || '';
        const isQuiz = title.includes('测验') || title.toLowerCase().includes('quiz');
        const label = isQuiz ? (i18n.get('btnExportQuiz') || '导出测验') : (i18n.get('btnExportFlashcard') || '导出闪卡');

        const btn = createExportBtn(label, () => {
          NLM.AnkiExporter.showCardExportModal(viewer, isQuiz ? 'quiz' : 'flashcard', latestProcessedCards);
        });
        footer.appendChild(btn);
      }
    });
  }

  // === 3. 笔记与报告预览打开 ===
  function openArtifactExportPreview(container) {
    let contentContainer = container.querySelector('.note-editor');
    let noteTitle = '';

    if (contentContainer) {
      const titleEl = container.querySelector('.note-header__editable-title');
      noteTitle = titleEl ? titleEl.value.trim() : '';
    } else {
      contentContainer = container.querySelector('report-viewer labs-tailwind-doc-viewer') || container.querySelector('report-viewer');
      if (contentContainer) {
        const titleInput = container.querySelector('input.artifact-title');
        noteTitle = titleInput ? titleInput.value.trim() : '';
      }
    }

    if (!contentContainer) {
      NLM.DOM.showToast('未找到可导出的内容', window.innerWidth / 2, 100, false);
      return;
    }

    noteTitle = noteTitle || i18n.get('exportDefaultTitle') || '导出文档';
    const cleanHtml = parser.extractCleanHtml(contentContainer);

    NLM.ExportPreview.openPreviewWindow({
      title: noteTitle,
      defaultTitle: noteTitle,
      toolbarTitle: i18n.get('exportToolbarTitle') || 'Studio 成果导出',
      sourcesHtml: '',
      contentHtml: `<div class="content">${cleanHtml}</div>`,
      showCanvasBtn: true,
      isChat: false
    });
  }

  setupIframeSync();

  return {
    injectStudioExportButton,
    openArtifactExportPreview,
    getLatestProcessedCards: () => latestProcessedCards
  };
})();
