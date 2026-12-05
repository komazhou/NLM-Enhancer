/**
 * NLM Enhancer Anki 导出器 (Anki Exporter)
 * 职责：负责 Flashcards（闪卡）与 Quiz（测验）导出为 Anki (.tsv/.txt)、CSV 表格与 Markdown
 * 支持 Anki 标准 HTML 与 LaTeX 兼容语法、题目乱序与交互提示
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.AnkiExporter = (() => {
  const LOG = '[NLM AnkiExporter]';
  const i18n = NLM.i18n;

  /**
   * 将 LaTeX 公式标记替换为 Anki 原生兼容的 MathJax 语法 \( ... \)
   */
  function processLatexForAnki(text) {
    if (!text || typeof text !== 'string') return text || '';
    return text
      .replace(/\$\$([^\$]+)\$\$/g, '\\[$1\\]')
      .replace(/\$([^\$]+)\$/g, '\\($1\\)');
  }

  /**
   * 生成测验在 Anki 中所需的选项与解析交互脚本
   */
  function buildQuizScripts(opts, isMulti) {
    const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
    const commonScript = `
      function nlmShuffle(containerId) {
        var container = document.getElementById(containerId);
        if (!container) return;
        var isBack = containerId === 'quiz-results';
        var seed = isBack ? sessionStorage.getItem('nlm_seed') : Date.now();
        if (!isBack) sessionStorage.setItem('nlm_seed', seed);
        var n = parseInt(seed);
        function seededRandom() { var x = Math.sin(n++) * 10000; return x - Math.floor(x); }
        var items = Array.from(container.children);
        items.sort(function() { return seededRandom() - 0.5; });
        items.forEach(function(item, i) {
          container.appendChild(item);
          var letterSpan = item.querySelector('.nlm-anki-letter');
          if (letterSpan) letterSpan.innerText = String.fromCharCode(65 + i) + '.';
        });
      }
    `;

    const frontOptions = `<div class="nlm-anki-options" id="quiz-options">` +
      opts.map((opt, i) => `
        <div class="nlm-anki-opt-item" data-orig-index="${i}" onclick="selectNlmOption(${i}, ${isMulti})">
          <span class="nlm-anki-letter"></span>
          <span class="nlm-anki-text">${processLatexForAnki(opt.text)}</span>
        </div>`).join('') + `</div>
        <script>
          ${commonScript}
          function selectNlmOption(idx, multi) {
            var current = JSON.parse(sessionStorage.getItem('nlm_choices') || '[]');
            if (multi) {
              var pos = current.indexOf(idx);
              if (pos > -1) current.splice(pos, 1); else current.push(idx);
            } else { current = [idx]; }
            sessionStorage.setItem('nlm_choices', JSON.stringify(current));
            document.querySelectorAll('.nlm-anki-opt-item').forEach(el => {
              var itemIdx = parseInt(el.getAttribute('data-orig-index'));
              el.style.borderColor = current.includes(itemIdx) ? '#1a73e8' : '';
              el.style.background = current.includes(itemIdx) ? '#e8f0fe' : '';
            });
          }
          nlmShuffle('quiz-options');
          sessionStorage.removeItem('nlm_choices');
        </script>`;

    const backRationale = `<div class="nlm-anki-results" id="quiz-results">` +
      opts.map((opt, i) => `
        <div class="nlm-anki-res-item ${opt.isCorrect ? 'is-correct' : ''}" data-orig-index="${i}">
          <div class="nlm-anki-res-header">
            <span class="nlm-anki-letter"></span>
            <span class="nlm-anki-text">${processLatexForAnki(opt.text)}</span>
            ${opt.isCorrect ? '<span class="nlm-anki-badge">正确答案</span>' : ''}
            <span class="user-badge" style="display:none; margin-left:8px; font-size:12px; color:#d93025; font-weight:bold;">(你的选择)</span>
          </div>
          ${opt.rationale ? `<div class="nlm-anki-rationale">${processLatexForAnki(opt.rationale)}</div>` : ''}
        </div>`).join('') + `</div>
        <script>
          ${commonScript}
          (function() {
            nlmShuffle('quiz-results');
            var choices = JSON.parse(sessionStorage.getItem('nlm_choices') || '[]');
            choices.forEach(function(choice) {
              var item = document.querySelector('.nlm-anki-res-item[data-orig-index="' + choice + '"]');
              if (item) {
                if (!item.classList.contains('is-correct')) {
                  item.style.borderColor = '#d93025';
                  item.style.background = '#fce8e6';
                }
                var badge = item.querySelector('.user-badge');
                if (badge) badge.style.display = 'inline';
              }
            });
          })();
        </script>`;

    return { frontOptions, backRationale };
  }

  /**
   * 将原始卡片数组加工为适合 Anki 格式的数据
   */
  function formatCardsForAnki(cards, type) {
    return cards.map(c => {
      const newItem = {};
      for (const key in c) {
        newItem[key] = (typeof c[key] === 'string') ? processLatexForAnki(c[key]) : c[key];
      }

      if (type === 'quiz' && c.rawOptions && Array.isArray(c.rawOptions)) {
        const isMulti = c.rawOptions.filter(o => o.isCorrect).length > 1;
        const { frontOptions, backRationale } = buildQuizScripts(c.rawOptions, isMulti);
        newItem.options = frontOptions;
        newItem.rationale = backRationale;
      }

      if (newItem.hint) {
        const hText = newItem.hint;
        newItem.hint = `
          <div class="nlm-anki-hint-wrap" style="margin-top:10px; font-size:14px;">
            <span style="color:#1a73e8; cursor:pointer; font-weight:500;" onclick="this.style.display='none'; this.nextElementSibling.style.display='inline';">💡 提示</span>
            <span style="display:none; color:#5f6368;">💡 提示：${hText}</span>
          </div>`;
      }
      return newItem;
    });
  }

  /**
   * 生成并下载 Anki/CSV/Markdown 格式的卡片文件
   */
  function generateAndDownloadCards(data, format, title, type) {
    const date = new Date().toISOString().slice(0, 10);
    const safeTitle = (title || 'Card_Export').replace(/[^a-zA-Z0-9\u4e00-\u9fff]/g, '_');

    if (format === 'anki' || format === 'csv') {
      const separator = format === 'anki' ? '\t' : ',';
      const extension = format === 'anki' ? 'txt' : 'csv';
      const rows = [];

      // Anki 官方指令头部（自动识别 tab 分割与 HTML 内容）
      if (format === 'anki') {
        rows.push('#separator:tab');
        rows.push('#html:true');
        rows.push('#tags:NotebookLM');
      } else {
        if (type === 'flashcard') rows.push(['正面', '背面'].join(separator));
        else rows.push(['问题', '选项', '正确答案', '提示', '解析'].join(separator));
      }

      data.forEach(item => {
        if (type === 'flashcard') {
          rows.push([
            `"${(item.front || '').replace(/"/g, '""')}"`,
            `"${(item.back || '').replace(/"/g, '""')}"`
          ].join(separator));
        } else {
          rows.push([
            `"${(item.question || '').replace(/"/g, '""')}"`,
            `"${(item.options || '').replace(/"/g, '""')}"`,
            `"${(item.answer || '').replace(/"/g, '""')}"`,
            `"${(item.hint || '').replace(/"/g, '""')}"`,
            `"${(item.rationale || '').replace(/"/g, '""')}"`
          ].join(separator));
        }
      });

      const content = (format === 'csv' ? '\ufeff' : '') + rows.join('\n');
      const mime = format === 'csv' ? 'text/csv;charset=utf-8' : 'text/tab-separated-values;charset=utf-8';
      NLM.ExportParser.downloadBlob(content, `${safeTitle}_${date}.${extension}`, mime);
      return;
    }

    if (format === 'md') {
      const lines = [`# ${title}`, `> 导出日期: ${date}`, ''];
      data.forEach((item, index) => {
        lines.push(`## ${type === 'flashcard' ? '卡片' : '题目'} ${index + 1}`);
        if (type === 'flashcard') {
          lines.push(`**正面**: ${item.front}\n\n**背面**: ${item.back}`);
        } else {
          lines.push(`**问题**: ${item.question}`);
          if (item.options) lines.push(`**选项**: ${item.options}`);
          lines.push(`**正确答案**: ${item.answer}`);
          if (item.hint) lines.push(`**提示**: ${item.hint}`);
          if (item.rationale) lines.push(`**解析**: ${item.rationale}`);
        }
        lines.push('\n---\n');
      });
      NLM.ExportParser.downloadBlob(lines.join('\n'), `${safeTitle}_${date}.md`, 'text/markdown;charset=utf-8');
    }
  }

  /**
   * 构建并展示卡片/测验选择弹窗
   */
  function showCardExportModal(container, type, cardData) {
    const titleInput = container ? container.querySelector('input.artifact-title') : null;
    const sourceTitle = titleInput ? titleInput.value.trim() : (type === 'flashcard' ? '闪卡' : '测验');
    const cards = cardData || [];
    const cardCount = cards.length;

    const overlay = document.createElement('div');
    overlay.className = 'nlm-modal-overlay';
    overlay.innerHTML = `
      <div class="nlm-modal">
        <div class="nlm-modal-header">
          <div class="nlm-modal-title">
            <span style="font-size: 18px;">${type === 'flashcard' ? '🎴' : '📝'}</span>
            <span>${type === 'flashcard' ? i18n.get('modalExportCards') : i18n.get('modalExportQuiz')}</span>
          </div>
          <div class="nlm-modal-close">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path d="M1 1L13 13M1 13L13 1" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
            </svg>
          </div>
        </div>
        <div class="nlm-modal-body">
          <div class="nlm-source-info">
            <span class="nlm-source-label">${i18n.get('modalSourceLabel')}</span>
            <div style="display: flex; justify-content: space-between; align-items: center;">
              <span class="nlm-source-name">${sourceTitle}</span>
              <span style="font-size: 12px; color: #6366f1; font-weight: 600;">${i18n.get('modalGroupCount', [cardCount || '--'])}</span>
            </div>
          </div>
          <div style="font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 12px; color: #64748b;">${i18n.get('modalSelectFormat')}</div>
          <div class="nlm-format-list">
            <div class="nlm-format-item selected" data-format="anki">
              <span class="nlm-format-icon">🧠</span>
              <div class="nlm-format-info">
                <span class="nlm-format-name">${i18n.get('modalFormatAnkiName')}</span>
                <span class="nlm-format-desc">${i18n.get('modalFormatAnkiDesc')}</span>
              </div>
            </div>
            <div class="nlm-format-item" data-format="csv">
              <span class="nlm-format-icon">📊</span>
              <div class="nlm-format-info">
                <span class="nlm-format-name">${i18n.get('modalFormatCsvName')}</span>
                <span class="nlm-format-desc">${i18n.get('modalFormatCsvDesc')}</span>
              </div>
            </div>
            <div class="nlm-format-item" data-format="md">
              <span class="nlm-format-icon">📜</span>
              <div class="nlm-format-info">
                <span class="nlm-format-name">${i18n.get('modalFormatMdName')}</span>
                <span class="nlm-format-desc">${i18n.get('modalFormatMdDesc')}</span>
              </div>
            </div>
          </div>
          <div class="nlm-anki-template-tip" id="anki-template-tip" style="display: flex;">
            <span class="nlm-tip-badge">RECOMMENDED</span>
            <span class="nlm-tip-text">${i18n.get('modalRecommendedTip')}</span>
            <a href="https://github.com/komazhou/NLM-Enhancer/raw/main/assets/NLM_Anki_Template.apkg" target="_blank" class="nlm-template-link">${i18n.get('modalGetTemplate')}</a>
          </div>
          <div class="nlm-export-action">
            <button class="nlm-export-confirm-btn">${i18n.get('modalBtnStartExport')}</button>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);
    bindModalEvents(overlay, sourceTitle, type, cards);
  }

  function bindModalEvents(overlay, sourceTitle, type, cards) {
    const closeBtn = overlay.querySelector('.nlm-modal-close');
    closeBtn.onclick = () => overlay.remove();
    overlay.onclick = (e) => { if (e.target === overlay) overlay.remove(); };

    let selectedFormat = 'anki';
    const items = overlay.querySelectorAll('.nlm-format-item');
    const templateTip = overlay.querySelector('#anki-template-tip');

    items.forEach(item => {
      item.onclick = () => {
        items.forEach(o => o.classList.remove('selected'));
        item.classList.add('selected');
        selectedFormat = item.dataset.format;
        if (templateTip) {
          templateTip.style.display = (selectedFormat === 'anki') ? 'flex' : 'none';
        }
      };
    });

    const confirmBtn = overlay.querySelector('.nlm-export-confirm-btn');
    confirmBtn.onclick = () => {
      if (!cards || cards.length === 0) {
        NLM.DOM.showToast('尚未提取到卡片数据，请稍候或刷新后重试', window.innerWidth / 2, 100, false);
        return;
      }
      const finalData = (selectedFormat === 'anki') ? formatCardsForAnki(cards, type) : cards;
      generateAndDownloadCards(finalData, selectedFormat, sourceTitle, type);
      overlay.remove();
    };
  }

  return {
    formatCardsForAnki,
    generateAndDownloadCards,
    showCardExportModal
  };
})();
