/**
 * NLM Enhancer 导出预览窗口 (Export Preview)
 * 职责：负责对话全量/当前导出、暂存车导出的统一预览弹窗渲染、工具栏绑定、精准删除与 PDF 打印
 * 严格遵循 DRY 原则，下沉统一的 HTML 骨架与交互事件
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.ExportPreview = (() => {
  const LOG = '[NLM ExportPreview]';
  const i18n = NLM.i18n;
  const parser = NLM.ExportParser;

  /**
   * 折叠面板兼容的来源抓取函数
   */
  function extractSourcesForExport() {
    const sources = [];
    const panelSels = ['.source-panel', '.sources-list-container', '.sources-panel', 'aside', '[role="complementary"]'];
    let sourcePanel = null;
    for (const sel of panelSels) {
      const el = document.querySelector(sel);
      if (el) {
        if (el.offsetWidth > 0) { sourcePanel = el; break; }
        if (!sourcePanel) sourcePanel = el;
      }
    }
    if (!sourcePanel) return sources;

    const itemSels = ['single-source-container', '.single-source-container', 'mat-list-item', '.mat-mdc-list-item', '.source-card'];
    let items = [];
    for (const sel of itemSels) {
      items = Array.from(sourcePanel.querySelectorAll(sel));
      if (items.length > 0) break;
    }

    for (const item of items) {
      const titleEl = item.querySelector('.source-title, .title, h4, [class*="title"]');
      const title = titleEl ? titleEl.innerText.trim() : '';
      if (!title) continue;
      const imgEl = item.querySelector('img');
      const icon = (imgEl && imgEl.getAttribute('src')) ? imgEl.getAttribute('src') : '📄';
      sources.push({ title, icon });
    }

    const seen = new Set();
    return sources.filter(s => {
      if (seen.has(s.title)) return false;
      seen.add(s.title);
      return true;
    });
  }

  /**
   * 渲染来源卡片 HTML
   */
  function buildSourcesHtml(sources) {
    if (!sources || sources.length === 0) return '';
    const sourcesTitle = i18n.get('exportSourcesTitle') || '来源列表';
    const itemsHtml = sources.map(src => {
      const isImg = src.icon.startsWith('http') || src.icon.startsWith('data:') || src.icon.startsWith('chrome-extension:');
      const iconHtml = isImg ? `<img class="nlm-export-source-icon" src="${src.icon}" />` : `<span class="nlm-export-source-icon">📄</span>`;
      return `<li class="nlm-export-source-item">${iconHtml}<span class="nlm-export-source-item-title">${src.title}</span></li>`;
    }).join('');

    return `
      <div class="nlm-export-sources-container">
        <h3 class="nlm-export-sources-title">📌 ${sourcesTitle} (${sources.length})</h3>
        <ul class="nlm-export-sources-list">${itemsHtml}</ul>
      </div>`;
  }

  /**
   * 生成预览窗口核心 HTML 模板
   */
  function buildPreviewHtml(options) {
    const { title, toolbarTitle, sourcesHtml, contentHtml, showCanvasBtn } = options;
    return `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8">
          <title>${i18n.get('exportPreviewTitle', [document.title])}</title>
          <link rel="stylesheet" href="${chrome.runtime.getURL('lib/katex.min.css')}">
          <style>
            body { font-family: -apple-system, "Segoe UI", Roboto, sans-serif; background: #f0f2f5; margin: 0; padding: 0; color: #1f1f1f; }
            .toolbar { position: sticky; top: 0; background: rgba(255,255,255,0.9); backdrop-filter: blur(10px); padding: 12px 40px; box-shadow: 0 1px 3px rgba(0,0,0,0.1); display: flex; justify-content: space-between; align-items: center; z-index: 1000; }
            .toolbar-title { font-size: 16px; font-weight: 600; color: #1a73e8; }
            .btn-group { display: flex; gap: 8px; flex-wrap: wrap; }
            button { padding: 8px 16px; border: none; border-radius: 6px; cursor: pointer; font-size: 13px; font-weight: 500; transition: all 0.2s; display: inline-flex; align-items: center; gap: 4px; }
            .btn-md { background: #fff; border: 1px solid #dadce0; color: #3c4043; }
            .btn-md:hover { background: #f8f9fa; border-color: #bdc1c6; }
            .btn-word { background: #e8f0fe; border: 1px solid #1a73e8; color: #1a73e8; }
            .btn-word:hover { background: #d2e3fc; }
            .btn-obsidian { background: #f3e8ff; border: 1px solid #9333ea; color: #9333ea; }
            .btn-obsidian:hover { background: #e9d5ff; }
            .btn-canvas { background: #ecfdf5; border: 1px solid #059669; color: #059669; }
            .btn-canvas:hover { background: #d1fae5; }
            .btn-add-source { background: #e6fffa; border: 1px solid #319795; color: #319795; }
            .btn-add-source:hover { background: #b2f5ea; }
            .btn-pdf { background: #1a73e8; color: white; }
            .btn-pdf:hover { background: #1765cc; }
            .btn-mode-toggle { background: #f1f3f4; color: #3c4043; border: 1px solid #dadce0; }
            .btn-mode-toggle.active { background: #fce8e6; color: #d93025; border-color: #f19f97; }

            .btn-filter { background: #fff; border: 1px solid #dadce0; color: #5f6368; }
            .btn-filter:hover { background: #f8f9fa; color: #1a73e8; border-color: #1a73e8; }
            .btn-filter.active { background: #e8f0fe; color: #1a73e8; border-color: #1a73e8; font-weight: 600; }
            body.nlm-answer-only .msg.user { display: none !important; }
            body.nlm-curated-only .msg-pair:not([data-curated="true"]) { display: none !important; }
            .citation-marker { display: inline-block; font-size: 11px; color: #1a73e8; background: #e8f0fe; padding: 0 4px; border-radius: 4px; margin: 0 2px; vertical-align: baseline; font-family: monospace; }
            body.nlm-clean-citations .citation-marker, body.nlm-clean-citations .source-annotation { display: none !important; }

            .nlm-preview-toast { position: fixed; top: 60px; left: 50%; transform: translateX(-50%); background: #202124; color: #fff; padding: 10px 18px; border-radius: 8px; box-shadow: 0 6px 20px rgba(0,0,0,0.25); display: flex; align-items: center; gap: 10px; font-size: 13px; z-index: 999999; transition: all 0.25s ease; max-width: 90%; }
            .nlm-preview-toast.warn { background: #fff8e1; color: #b06000; border: 1px solid #ffe082; }
            .nlm-preview-toast .nlm-toast-close { background: transparent; border: none; color: inherit; cursor: pointer; font-size: 14px; padding: 0 4px; opacity: 0.7; }
            .nlm-preview-toast .nlm-toast-close:hover { opacity: 1; }

            .preview-container { max-width: 850px; margin: 30px auto; background: #fff; padding: 50px; box-shadow: 0 1px 3px rgba(0,0,0,0.1); border-radius: 8px; position: relative; }
            h1#editableTitle { text-align: center; font-size: 24px; margin: 0; font-weight: 700; border-radius: 6px; padding: 4px 12px; border-bottom: 2px dashed rgba(26, 115, 232, 0.3); transition: all 0.2s ease; outline: none; cursor: text; }
            h1#editableTitle:hover { background: rgba(26, 115, 232, 0.04); border-bottom-color: #1a73e8; }
            .meta { text-align: center; color: #70757a; font-size: 13px; margin: 12px 0 30px; }

            .msg-pair { position: relative; margin-bottom: 20px; border-radius: 12px; transition: background 0.2s; }
            .msg { padding: 12px 20px; border-radius: 8px; margin-bottom: 10px; }
            .user { background: #f8f9fa; border-left: 4px solid #1a73e8; }
            .model { background: #fff; border-bottom: 1px solid #f1f3f4; }
            .role { font-size: 12px; font-weight: 700; margin-bottom: 6px; color: #5f6368; text-transform: uppercase; }
            .content { font-size: 15px; line-height: 1.7; }
            pre { background: #f1f3f4; padding: 16px; border-radius: 8px; overflow-x: auto; font-family: monospace; }
            table { border-collapse: collapse; width: 100%; margin: 16px 0; border: 1px solid #dadce0; }
            th, td { border: 1px solid #dadce0; padding: 8px 12px; text-align: left; vertical-align: top; }
            th { background: #f8f9fa; font-weight: 600; }

            .nlm-delete-mask { position: absolute; display: none; background: rgba(234, 67, 53, 0.15); border: 1px solid #ea4335; pointer-events: none; z-index: 10000; }
            .nlm-delete-label { position: fixed; background: rgba(31, 31, 31, 0.9); color: white; padding: 6px 12px; border-radius: 4px; font-size: 11px; font-weight: 500; display: none; align-items: center; gap: 6px; box-shadow: 0 4px 12px rgba(0,0,0,0.3); pointer-events: none; white-space: nowrap; z-index: 10001; }
            .nlm-delete-target-hover { cursor: crosshair !important; }

            .nlm-export-sources-container { background: #f8f9fa; border: 1px solid #dadce0; border-radius: 8px; padding: 16px; margin-bottom: 24px; }
            .nlm-export-sources-title { font-size: 14px; font-weight: 600; color: #3c4043; margin: 0 0 12px; display: flex; align-items: center; gap: 6px; }
            .nlm-export-sources-list { display: flex; flex-wrap: wrap; gap: 8px; margin: 0; padding: 0; list-style: none; }
            .nlm-export-source-item { background: #fff; border: 1px solid #dadce0; border-radius: 16px; padding: 6px 12px; font-size: 13px; color: #3c4043; display: flex; align-items: center; gap: 6px; }
            .nlm-export-source-icon { width: 16px; height: 16px; }

            @media print {
              .toolbar, .nlm-delete-mask, .nlm-delete-label { display: none !important; }
              body { background: #fff !important; color: #000 !important; margin: 0 !important; padding: 0 !important; }
              .preview-container { box-shadow: none !important; margin: 0 !important; padding: 0 !important; width: 100% !important; max-width: none !important; }
              .msg-pair, tr, pre, blockquote, .katex-display { page-break-inside: avoid; break-inside: avoid; }
              h1, h2, h3, h4, h5, h6 { page-break-after: avoid; break-after: avoid; }
            }
          </style>
        </head>
        <body>
          <div class="toolbar">
            <div class="toolbar-title">${toolbarTitle}</div>
            <div class="btn-group">
              <button class="btn-filter" id="toggleCleanCitations" title="隐藏 [1][2] 来源标注角标">🧹 清洗角标</button>
              <button class="btn-filter" id="toggleAnswerOnly" title="仅显示模型回答，隐藏用户提问">💬 仅看回答</button>
              <button class="btn-filter" id="toggleCuratedOnly" title="仅显示标记为有用的问答轮次">⭐ 仅看精选</button>
              <button id="toggleDeleteMode" class="btn-mode-toggle" title="${i18n.get('btnPreciseDeleteDesc')}">${i18n.get('btnPreciseDelete')}</button>
              <button class="btn-md" id="downloadMdBtn">📜 Markdown</button>
              <button class="btn-obsidian" id="downloadObsidianBtn">💎 ${i18n.get('btnExportObsidian') || 'Obsidian'}</button>
              ${showCanvasBtn ? `<button class="btn-canvas" id="downloadCanvasBtn">🧠 ${i18n.get('btnExportCanvas') || 'Canvas'}</button>` : ''}
              <button class="btn-word" id="downloadWordBtn">📄 Word</button>
              <button class="btn-add-source" id="addSourceBtn" title="直接作为新文档添加到当前笔记本来源">📥 ${i18n.get('btnAddSource') || '添加到来源'}</button>
              <button class="btn-pdf" id="downloadPdfBtn">🖨️ PDF</button>
            </div>
          </div>
          <div class="preview-container">
            <h1 id="editableTitle" contenteditable="true">${title}</h1>
            <div class="meta">${i18n.get('exportTime', [new Date().toLocaleString()])}</div>
            ${sourcesHtml || ''}
            <div id="messages-container">${contentHtml}</div>
          </div>
        </body>
      </html>
    `;
  }

  /**
   * 绑定精准删除与 LaTeX 复制交互
   */
  function bindInteractions(win, doc) {
    const mask = doc.createElement('div');
    mask.className = 'nlm-delete-mask';
    doc.body.appendChild(mask);

    const label = doc.createElement('div');
    label.className = 'nlm-delete-label';
    label.innerHTML = `${i18n.get('btnDeleteMessage') || '点击删除'}`;
    doc.body.appendChild(label);

    let isDeleteMode = false;
    let currentTarget = null;

    const toggleBtn = doc.getElementById('toggleDeleteMode');
    if (toggleBtn) {
      toggleBtn.onclick = () => {
        isDeleteMode = !isDeleteMode;
        toggleBtn.classList.toggle('active', isDeleteMode);
        doc.body.style.cursor = isDeleteMode ? 'crosshair' : 'default';
        if (!isDeleteMode) { mask.style.display = 'none'; label.style.display = 'none'; }
      };
    }

    doc.addEventListener('mouseover', (e) => {
      if (!isDeleteMode) return;
      const target = e.target;
      const isInside = target.closest('#messages-container') || target.closest('.preview-container h1');
      if (isInside && target.id !== 'messages-container' && !target.classList.contains('content')) {
        if (currentTarget) currentTarget.classList.remove('nlm-delete-target-hover');
        currentTarget = target;
        currentTarget.classList.add('nlm-delete-target-hover');
        const rect = target.getBoundingClientRect();
        mask.style.display = 'block';
        mask.style.top = (rect.top + win.scrollY) + 'px';
        mask.style.left = (rect.left + win.scrollX) + 'px';
        mask.style.width = rect.width + 'px';
        mask.style.height = rect.height + 'px';
        label.style.display = 'flex';
      }
    });

    doc.addEventListener('mousemove', (e) => {
      if (isDeleteMode && currentTarget) {
        label.style.left = (e.clientX + 15) + 'px';
        label.style.top = (e.clientY + 15) + 'px';
      }
    });

    doc.addEventListener('click', (e) => {
      if (isDeleteMode && currentTarget) {
        e.preventDefault();
        e.stopPropagation();
        currentTarget.remove();
        mask.style.display = 'none';
        label.style.display = 'none';
        currentTarget = null;
      }
    }, true);

    bindCopyLatex(win, doc);
    bindFilterToggles(doc);
  }

  function showPreviewToast(doc, message, type = 'info') {
    const existing = doc.querySelector('.nlm-preview-toast');
    if (existing) existing.remove();

    const toast = doc.createElement('div');
    toast.className = `nlm-preview-toast ${type}`;
    toast.innerHTML = `
      <span class="nlm-toast-icon">${type === 'warn' ? '⚠️' : 'ℹ️'}</span>
      <span class="nlm-toast-text">${message.replace(/\n/g, '<br/>')}</span>
      <button type="button" class="nlm-toast-close" title="关闭">✕</button>
    `;
    doc.body.appendChild(toast);

    toast.querySelector('.nlm-toast-close').onclick = () => toast.remove();
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translate(-50%, -10px)';
      setTimeout(() => toast.remove(), 250);
    }, 4500);
  }

  /**
   * 绑定角标清洗、仅看回答、仅看精选等过滤器按钮
   */
  function bindFilterToggles(doc) {
    const cleanBtn = doc.getElementById('toggleCleanCitations');
    const answerBtn = doc.getElementById('toggleAnswerOnly');
    const curatedBtn = doc.getElementById('toggleCuratedOnly');

    if (cleanBtn) {
      cleanBtn.onclick = () => {
        const active = cleanBtn.classList.toggle('active');
        doc.body.classList.toggle('nlm-clean-citations', active);
      };
    }
    if (answerBtn) {
      answerBtn.onclick = () => {
        const active = answerBtn.classList.toggle('active');
        doc.body.classList.toggle('nlm-answer-only', active);
      };
    }
    if (curatedBtn) {
      curatedBtn.onclick = () => {
        const hasCurated = doc.querySelector('.msg-pair[data-curated="true"]');
        if (!hasCurated) {
          showPreviewToast(doc, '当前导出内容中未检测到标记为有用的问答轮次。\n可在 NotebookLM 界面聊天气泡右上角点击【标记为有用】后再筛选导出。', 'warn');
          return;
        }
        const active = curatedBtn.classList.toggle('active');
        doc.body.classList.toggle('nlm-curated-only', active);
      };
    }
  }

  /**
   * 获取按当前预览过滤器清洗后的消息 DOM 克隆
   */
  function getFilteredExportClone(doc) {
    const orig = doc.getElementById('messages-container');
    if (!orig) return null;
    const clone = orig.cloneNode(true);

    if (doc.body.classList.contains('nlm-curated-only')) {
      clone.querySelectorAll('.msg-pair:not([data-curated="true"])').forEach(el => el.remove());
    }
    if (doc.body.classList.contains('nlm-answer-only')) {
      clone.querySelectorAll('.msg.user').forEach(el => el.remove());
    }
    if (doc.body.classList.contains('nlm-clean-citations')) {
      clone.querySelectorAll('.citation-marker, .source-annotation, sup, [data-citation], .citation').forEach(el => el.remove());
      clone.querySelectorAll('p, li, div.content, span').forEach(p => {
        p.innerHTML = p.innerHTML.replace(/\s*\[(?:\d+(?:\s*,\s*\d+)*|\d+-\d+)\]/g, '');
      });
    }
    clone.querySelectorAll('.delete-btn, .nlm-delete-mask, .nlm-delete-label').forEach(el => el.remove());
    return clone;
  }

  function bindCopyLatex(win, doc) {
    doc.addEventListener('copy', (event) => {
      const sel = win.getSelection();
      if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;
      const fragment = sel.getRangeAt(0).cloneContents();
      if (!fragment.querySelector('.katex, [data-nlm-latex]')) return;

      event.preventDefault();
      const div = doc.createElement('div');
      div.appendChild(fragment);

      div.querySelectorAll('[data-nlm-latex]').forEach(el => {
        const latex = el.getAttribute('data-nlm-latex');
        if (latex) {
          const isBlock = el.closest('.katex-display') !== null || el.classList.contains('katex-display');
          el.replaceWith(doc.createTextNode(isBlock ? `\n\\[ ${latex} \\]\n` : `$${latex}$`));
        } else {
          el.remove();
        }
      });

      const text = (div.innerText || div.textContent || '').replace(/[\u00B0\u2022\u2219\u25CF]/g, '').trim();
      event.clipboardData.setData('text/plain', text);
      event.clipboardData.setData('text/html', div.innerHTML);
    });
  }

  /**
   * 绑定工具栏下载动作
   */
  function bindToolbarActions(win, doc, defaultTitle, isChat = true) {
    doc.getElementById('downloadPdfBtn')?.addEventListener('click', () => win.print());

    doc.getElementById('downloadWordBtn')?.addEventListener('click', () => {
      const title = doc.getElementById('editableTitle')?.innerText?.trim() || defaultTitle;
      const clone = getFilteredExportClone(doc) || doc.getElementById('messages-container').cloneNode(true);
      parser.convertFormulasForWord(clone, doc);
      const metaText = doc.querySelector('.meta')?.innerText || '';
      const html = parser.buildWordHtml(title, metaText, '', clone.innerHTML);
      const safeName = parser.sanitizeFilename(title);
      parser.downloadBlob(html, `${safeName}_${new Date().toISOString().slice(0, 10)}.doc`, 'application/msword;charset=utf-8');
    });

    doc.getElementById('downloadMdBtn')?.addEventListener('click', () => {
      const title = doc.getElementById('editableTitle')?.innerText?.trim() || defaultTitle;
      const contentEl = getFilteredExportClone(doc) || doc.getElementById('messages-container');
      const md = parser.htmlToMarkdown(contentEl);
      const safeName = parser.sanitizeFilename(title);
      parser.downloadBlob(`# ${title}\n\n${md}`, `${safeName}_${new Date().toISOString().slice(0, 10)}.md`, 'text/markdown;charset=utf-8');
    });

    doc.getElementById('downloadObsidianBtn')?.addEventListener('click', () => {
      NLM.ObsidianExporter.downloadObsidianMarkdown(doc, defaultTitle);
    });

    doc.getElementById('downloadCanvasBtn')?.addEventListener('click', () => {
      NLM.ObsidianExporter.downloadObsidianCanvas(doc, defaultTitle);
    });

    bindAddSourceAction(doc, defaultTitle);
  }

  function bindAddSourceAction(doc, defaultTitle) {
    const addSourceBtn = doc.getElementById('addSourceBtn');
    if (!addSourceBtn) return;

    addSourceBtn.addEventListener('click', async () => {
      addSourceBtn.disabled = true;
      const originalText = addSourceBtn.innerText;
      addSourceBtn.innerText = '⌛ ' + (i18n.get('btnUploading') || '正在上传...');
      const title = doc.getElementById('editableTitle')?.innerText?.trim() || defaultTitle;
      const contentEl = getFilteredExportClone(doc) || doc.getElementById('messages-container');
      const md = parser.htmlToMarkdown(contentEl);

      const parentWin = window.opener || window;
      const currentMatch = parentWin.location.pathname.match(/\/notebook\/([a-zA-Z0-9_-]+)/);
      const currentNotebookId = currentMatch ? currentMatch[1] : null;

      if (currentNotebookId && NLM.Rpc?.addTextSource) {
        try {
          await NLM.Rpc.addTextSource(currentNotebookId, title, md);
          addSourceBtn.innerText = '✓ ' + (i18n.get('btnUploaded') || '已添加');
          if (NLM.DOM?.showToast) NLM.DOM.showToast('✓ ' + (i18n.get('toastUploadSuccess') || '已成功添加到来源'), window.innerWidth / 2, 100, true);
          return;
        } catch (rpcErr) {
          console.warn(LOG, 'RPC 直存来源异常，回退至 DOM 模拟:', rpcErr);
        }
      }

      if (NLM.SourceImporter && typeof NLM.SourceImporter.addSinglePastedText === 'function') {
        try {
          const success = await NLM.SourceImporter.addSinglePastedText(title, md);
          if (success) {
            addSourceBtn.innerText = '✓ ' + (i18n.get('btnUploaded') || '已添加');
            if (NLM.DOM?.showToast) NLM.DOM.showToast('✓ ' + (i18n.get('toastUploadSuccess') || '已成功添加到来源'), window.innerWidth / 2, 100, true);
          } else {
            throw new Error('Upload returned false');
          }
        } catch (err) {
          console.error(LOG, 'Add to sources error:', err);
          if (NLM.DOM?.showToast) NLM.DOM.showToast('❌ 添加到来源失败，请重试', window.innerWidth / 2, 100, false);
          addSourceBtn.disabled = false;
          addSourceBtn.innerText = originalText;
        }
      } else {
        if (NLM.DOM?.showToast) NLM.DOM.showToast('❌ 未激活来源导入模块，无法自动上传', window.innerWidth / 2, 100, false);
        addSourceBtn.disabled = false;
        addSourceBtn.innerText = originalText;
      }
    });
  }

  /**
   * 打开通用预览窗口
   */
  function openPreviewWindow(options) {
    const win = window.open('', '_blank');
    if (!win) {
      NLM.DOM.showToast(i18n.get('toastPopupBlocked'), window.innerWidth / 2, 100, false);
      return;
    }

    const html = buildPreviewHtml(options);
    win.document.write(html.trim());
    win.document.close();

    bindInteractions(win, win.document);
    bindToolbarActions(win, win.document, options.defaultTitle, options.isChat);
  }

  /**
   * 打开当前可见对话导出
   */
  function openExportPreview() {
    const messages = NLM.DOM.findAllMessages();
    if (!messages || messages.length === 0) {
      NLM.DOM.showToast(i18n.get('toastNoConversation') || '当前暂无可导出的对话内容', window.innerWidth / 2, 100, false);
      return;
    }

    const defaultTitle = `（GNB对话）${parser.getCleanNotebookTitle()}`;
    const sources = extractSourcesForExport();
    const sourcesHtml = buildSourcesHtml(sources);
    const contentHtml = formatTurnsToHtml(messages);

    openPreviewWindow({
      title: defaultTitle,
      defaultTitle,
      toolbarTitle: i18n.get('btnExportCurrent') || '对话导出',
      sourcesHtml,
      contentHtml,
      showCanvasBtn: false,
      isChat: true
    });
  }

  /**
   * 打开暂存车导出预览
   */
  function openStashPreview(stashItems) {
    if (!stashItems || stashItems.length === 0) return;
    const defaultTitle = `（GNB暂存）${parser.getCleanNotebookTitle()}`;

    let contentHtml = '';
    stashItems.forEach((item, index) => {
      const cleanUser = item.userMarkdown ? parser.htmlToMarkdown(item.userMarkdown) : '';
      const rawModel = item.modelMarkdown ? parser.htmlToMarkdown(item.modelMarkdown) : item.markdown || '';
      const cleanModel = wrapCitationMarkers(rawModel);
      contentHtml += `
        <div class="msg-pair">
          <div class="msg user"><div class="role">${i18n.get('mdRoleUser')}</div><div class="content">${cleanUser}</div></div>
          <div class="msg model"><div class="role">${i18n.get('mdRoleModel')}</div><div class="content">${cleanModel}</div></div>
        </div>`;
    });

    openPreviewWindow({
      title: defaultTitle,
      defaultTitle,
      toolbarTitle: i18n.get('promptVaultTitle') || '暂存内容导出',
      sourcesHtml: '',
      contentHtml,
      showCanvasBtn: false,
      isChat: true
    });
  }

  function wrapCitationMarkers(htmlText) {
    if (!htmlText) return '';
    return htmlText.replace(/(?:\[(\d+(?:\s*,\s*\d+)*|\d+-\d+)\])/g, (match, p1) => {
      return `<span class="citation-marker" data-citation="${p1}">${match}</span>`;
    });
  }

  function isItemCurated(item) {
    if (!item) return false;
    if (item.isCurated || item.curated) return true;
    if (item.element) {
      if (item.element.classList.contains('curated') || item.element.classList.contains('pinned')) return true;
      if (item.element.querySelector('[aria-label*="Pin"], [aria-label*="pin"], [aria-label*="有用"], [aria-label*="精选"], .pinned, .curated')) return true;
    }
    return false;
  }

  function formatTurnsToHtml(history) {
    let html = '';
    for (let i = 0; i < history.length; i++) {
      const item = history[i];
      const isCurated = isItemCurated(item);
      if (item.role === 'user' || item.type === 'user') {
        const next = history[i + 1];
        const nextIsModel = next && (next.role === 'assistant' || next.type === 'model');
        const userText = parser.escapeHtml ? parser.escapeHtml(item.text) : item.text;
        const rawModelText = nextIsModel ? (parser.escapeHtml ? parser.escapeHtml(next.text) : next.text) : '';
        const modelText = wrapCitationMarkers(rawModelText.replace(/\n/g, '<br/>'));
        const pairCurated = isCurated || isItemCurated(next);
        html += `
          <div class="msg-pair" data-curated="${pairCurated}">
            <div class="msg user"><div class="role">${i18n.get('mdRoleUser') || 'USER'}</div><div class="content"><p>${userText.replace(/\n/g, '<br/>')}</p></div></div>
            ${nextIsModel ? `<div class="msg model"><div class="role">${i18n.get('mdRoleModel') || 'MODEL'}</div><div class="content"><p>${modelText}</p></div></div>` : ''}
          </div>`;
        if (nextIsModel) i++;
      } else {
        const rawModelText = parser.escapeHtml ? parser.escapeHtml(item.text) : item.text;
        const modelText = wrapCitationMarkers(rawModelText.replace(/\n/g, '<br/>'));
        html += `
          <div class="msg-pair" data-curated="${isCurated}">
            <div class="msg model"><div class="role">${i18n.get('mdRoleModel') || 'MODEL'}</div><div class="content"><p>${modelText}</p></div></div>
          </div>`;
      }
    }
    return html;
  }

  /**
   * 全量回溯加载并导出 (RPC 优先，降级自动回滚 DOM 探测)
   */
  async function openFullExportWithPreload() {
    const currentMatch = window.location.pathname.match(/\/notebook\/([a-zA-Z0-9_-]+)/);
    const currentNotebookId = currentMatch ? currentMatch[1] : null;

    if (currentNotebookId && NLM.Rpc?.getChatHistory) {
      try {
        if (NLM.DOM?.showToast) {
          NLM.DOM.showToast('正在导出对话记录...', window.innerWidth / 2, 100, true);
        }
        const history = await NLM.Rpc.getChatHistory(currentNotebookId);
        if (history && history.length > 0) {
          const defaultTitle = `（GNB全量对话）${parser.getCleanNotebookTitle()}`;
          const sources = extractSourcesForExport();
          const sourcesHtml = buildSourcesHtml(sources);
          const contentHtml = formatTurnsToHtml(history);

          openPreviewWindow({
            title: defaultTitle,
            defaultTitle,
            toolbarTitle: i18n.get('btnExportAll') || '全量对话导出',
            sourcesHtml,
            contentHtml,
            showCanvasBtn: false,
            isChat: true
          });
          return;
        }
      } catch (rpcErr) {
        console.warn(LOG, 'RPC 拉取全量对话异常，回退至滚动探测:', rpcErr);
      }
    }

    await fallbackScrollPreloadExport();
  }

  async function fallbackScrollPreloadExport() {
    const initialMessages = NLM.DOM.findAllMessages();
    if (initialMessages.length === 0) {
      NLM.DOM.showToast(i18n.get('toastNoConversation'), window.innerWidth / 2, 100, false);
      return;
    }
    if (window.__NLM_IS_FULLY_LOADED) {
      openExportPreview();
      return;
    }

    const scrollContainer = NLM.DOM.findChatScrollContainer();
    if (!scrollContainer) {
      openExportPreview();
      return;
    }

    const overlay = document.createElement('div');
    overlay.className = 'nlm-export-preloader-overlay';
    overlay.innerHTML = `
      <div class="nlm-export-preloader-modal">
        <div class="nlm-export-preloader-spinner"></div>
        <div class="nlm-export-preloader-title">${i18n.get('exportPreloadTitle') || '正在回溯加载全部历史对话...'}</div>
        <div class="nlm-export-preloader-count">${i18n.get('exportPreloadCount', [initialMessages.length.toString()])}</div>
        <div class="nlm-export-preloader-actions">
          <button class="nlm-export-preloader-btn-stop" type="button">${i18n.get('exportPreloadStopAndExport') || '停止并导出'}</button>
          <button class="nlm-export-preloader-btn-cancel" type="button">${i18n.get('exportPreloadCancel') || '取消'}</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);

    let isAborted = false;
    let forceStop = false;
    overlay.querySelector('.nlm-export-preloader-btn-cancel').onclick = () => { isAborted = true; overlay.remove(); };
    overlay.querySelector('.nlm-export-preloader-btn-stop').onclick = () => { forceStop = true; };

    let prevCount = initialMessages.length;
    let stagnantRounds = 0;
    while (!isAborted && !forceStop && stagnantRounds < 3) {
      scrollContainer.scrollTop = 0;
      scrollContainer.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true }));
      scrollContainer.dispatchEvent(new Event('scroll', { bubbles: true }));
      await new Promise(r => setTimeout(r, 650));
      if (isAborted) return;
      const count = NLM.DOM.findAllMessages().length;
      if (count > prevCount) {
        prevCount = count;
        stagnantRounds = 0;
        const countEl = overlay.querySelector('.nlm-export-preloader-count');
        if (countEl) countEl.textContent = i18n.get('exportPreloadCount', [count.toString()]);
      } else {
        stagnantRounds++;
      }
    }

    overlay.remove();
    if (!isAborted) {
      window.__NLM_IS_FULLY_LOADED = true;
      openExportPreview();
    }
  }

  return {
    openExportPreview,
    openFullExportWithPreload,
    openStashPreview,
    openPreviewWindow,
    extractSourcesForExport,
    getFilteredExportClone
  };
})();
