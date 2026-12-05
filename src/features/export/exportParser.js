/**
 * NLM Enhancer 导出解析器 (Export Parser)
 * 职责：负责 DOM 到 Markdown、HTML 清洗、MathML/Word 格式转换及底层文件下载辅助
 * 遵守 SRP 原则，纯计算与转换逻辑，无全局状态与 DOM 事件绑定
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.ExportParser = (() => {
  const LOG = '[NLM ExportParser]';

  /**
   * 通用文件下载辅助函数
   */
  function downloadBlob(content, filename, type = 'text/plain;charset=utf-8') {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 0);
  }

  /**
   * 净化文件名
   */
  function sanitizeFilename(name, maxLen = 80) {
    if (!name) return 'export';
    return name
      .replace(/[^a-zA-Z0-9\u4e00-\u9fff-_（）()\[\]【】]/g, '_')
      .slice(0, maxLen);
  }

  /**
   * 获取并净化笔记本标题
   */
  function getCleanNotebookTitle(defaultTitle) {
    let notebookTitle = document.title;
    const nameEl = document.querySelector('.notebook-name, [aria-label="Notebook name"], .title-label-inner, input.title-input, .title-label');
    if (nameEl) {
      notebookTitle = (nameEl.tagName === 'INPUT' ? nameEl.value : nameEl.innerText) || notebookTitle;
    }
    const stripSuffixes = [' - NotebookLM', ' - Gemini notebook', ' - Gemini Notebook'];
    for (const suffix of stripSuffixes) {
      if (notebookTitle.includes(suffix)) {
        notebookTitle = notebookTitle.replace(suffix, '');
      }
    }
    return (notebookTitle.trim() || defaultTitle || '未命名笔记本').trim();
  }

  /**
   * 递归遍历 DOM 节点并转为 Markdown
   */
  function htmlToMarkdown(element) {
    function walk(node, listDepth = 0) {
      if (node.nodeType === Node.TEXT_NODE) return node.textContent;
      if (node.nodeType !== Node.ELEMENT_NODE) return '';

      // 拦截并处理 LaTeX 公式
      if (node.hasAttribute('data-nlm-latex')) {
        const latex = node.getAttribute('data-nlm-latex');
        const isBlock = node.closest('.katex-display') !== null || node.classList.contains('katex-display');
        return isBlock ? `\n$$\n${latex}\n$$\n` : `$${latex}$`;
      }

      const tag = node.tagName.toLowerCase();

      // 列表处理
      if (tag === 'ul' || tag === 'ol') {
        let listOut = '';
        let liIndex = 1;
        for (const child of node.childNodes) {
          if (child.nodeType === Node.ELEMENT_NODE && child.tagName.toLowerCase() === 'li') {
            const indent = '  '.repeat(listDepth);
            const bullet = tag === 'ol' ? `${liIndex++}. ` : '* ';
            const itemContent = walk(child, listDepth + 1).trim();
            const cleanedContent = itemContent.replace(/\n+/g, '\n' + indent + '  ');
            listOut += `\n${indent}${bullet}${cleanedContent}`;
          } else if (child.nodeType === Node.ELEMENT_NODE || (child.nodeType === Node.TEXT_NODE && child.textContent.trim())) {
            listOut += walk(child, listDepth);
          }
        }
        return `\n${listOut}\n`;
      }

      // 常规元素遍历
      let childContent = '';
      for (const child of node.childNodes) {
        childContent += walk(child, listDepth);
      }

      // 标签翻译
      if (tag === 'strong' || tag === 'b') return childContent.trim() ? `**${childContent}**` : '';
      if (tag === 'em' || tag === 'i') return childContent.trim() ? `*${childContent}*` : '';
      if (tag === 'code' && !node.closest('pre')) return `\`${childContent}\``;
      if (tag === 'p' || tag === 'div') return `\n\n${childContent}\n\n`;
      if (tag === 'br') return '\n';
      if (tag === 'pre') return `\n\`\`\`\n${childContent.trim()}\n\`\`\`\n`;
      if (tag.match(/^h[1-6]$/)) return `\n\n${'#'.repeat(parseInt(tag[1], 10))} ${childContent.trim()}\n\n`;

      return childContent;
    }

    return walk(element).replace(/\n{3,}/g, '\n\n').trim();
  }

  /**
   * 清洗 DOM 节点，移除多余交互按钮与角标，并为数学公式打上 data-nlm-latex 标记
   */
  function extractCleanHtml(element) {
    const clone = element.cloneNode(true);
    const removeTexts = [
      "keep_pin", "保存到笔记", "copy_all", "thumb_up", "thumb_down", "content_copy", 
      "good_response", "bad_response", "more_horiz", "expand_more", "expand_less", 
      "check", "landscape_2", "photo_spark", "keep", "more_vert",
      "expand_content", "collapse_content", "file_download", "edit"
    ];
    
    clone.querySelectorAll('.artifact-header, .artifact-subtitle, .artifact-feedback-container').forEach(el => el.remove());
    
    clone.querySelectorAll("mat-icon, .mat-icon, button, a, .citation-marker, .source-annotation, .suggestions-container, .mat-mdc-card-actions").forEach(el => {
      const txt = el.textContent.trim();
      if (removeTexts.includes(txt) || /^[\d,\s·]+$/.test(txt) || 
          el.classList.contains("citation-marker") || el.classList.contains("source-annotation") ||
          el.classList.contains("suggestions-container") || el.classList.contains("mat-mdc-card-actions")) {
        (el.closest("button") || el.closest(".citation-marker") || el.closest(".source-annotation") || 
         el.closest(".suggestions-container") || el.closest(".mat-mdc-card-actions") || el).remove();
      }
    });

    clone.querySelectorAll("sup, [data-citation], .citation").forEach(el => el.remove());

    if (NLM.FormulaCopy && NLM.FormulaCopy.extractLatex) {
      clone.querySelectorAll('.katex, [data-math], mjx-container, .MathJax, math').forEach(el => {
        const latex = NLM.FormulaCopy.extractLatex(el);
        if (latex) el.setAttribute('data-nlm-latex', latex);
      });
    }

    return clone.innerHTML;
  }

  /**
   * 转换单个数学公式节点为 MathML 节点
   */
  function convertSingleMathEl(el, doc) {
    const isBlock = el.closest('.katex-display') !== null || el.classList.contains('katex-display') || el.classList.contains('math-block');
    let latex = el.getAttribute('data-nlm-latex');
    if (!latex && NLM.FormulaCopy && NLM.FormulaCopy.extractLatex) {
      latex = NLM.FormulaCopy.extractLatex(el);
    }
    if (!latex) latex = el.getAttribute('data-math') || el.getAttribute('data-latex');

    const targetToReplace = (isBlock && el.closest('.katex-display')) ? el.closest('.katex-display') : el;

    if (!latex) {
      const text = el.textContent?.trim();
      if (text) targetToReplace.replaceWith(doc.createTextNode(text));
      else targetToReplace.remove();
      return;
    }

    const cleanLatex = latex.trim().replace(/^(\$\$?|\\\[|\\\()\s*|\s*(\$\$?|\\\]|\\\))$/g, '').trim();
    const temmlObj = typeof temml !== 'undefined' ? temml : window.temml;
    let mml = null;
    if (temmlObj && typeof temmlObj.renderToString === 'function') {
      try {
        mml = temmlObj.renderToString(cleanLatex, { displayMode: isBlock, xml: true, annotate: false });
      } catch (e) {
        console.warn(LOG, 'temml MathML error:', e);
      }
    }

    if (mml) {
      if (!mml.includes('xmlns=')) {
        mml = mml.replace('<math', '<math xmlns="http://www.w3.org/1998/Math/MathML"');
      }
      const wrapper = doc.createElement('div');
      wrapper.innerHTML = mml.trim();
      const mathEl = wrapper.firstElementChild;
      if (isBlock) {
        const p = doc.createElement('p');
        p.style.textAlign = 'center';
        p.style.margin = '8pt 0';
        if (mathEl) p.appendChild(mathEl); else p.innerHTML = mml;
        targetToReplace.replaceWith(p);
      } else {
        targetToReplace.replaceWith(mathEl || doc.createTextNode(cleanLatex));
      }
    } else {
      const fallbackText = isBlock ? `\n$$ ${cleanLatex} $$\n` : ` $${cleanLatex}$ `;
      targetToReplace.replaceWith(doc.createTextNode(fallbackText));
    }
  }

  /**
   * 将容器中的数学公式转换为 Word 兼容的标准 MathML 格式
   */
  function convertFormulasForWord(container, doc = document) {
    if (!container) return;
    const mathSels = '.katex, [data-nlm-latex], [data-math], mjx-container, .MathJax, math, .math-inline, .math-block';
    const mathEls = container.querySelectorAll(mathSels);

    mathEls.forEach(el => {
      if (el.parentElement && el.parentElement.closest(mathSels)) return;
      convertSingleMathEl(el, doc);
    });
  }

  /**
   * 构建包含 OMML 命名空间的 Word 兼容 HTML 模板
   */
  function buildWordHtml(title, metaText, sourcesHtml, contentHtml) {
    return `
      <html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns:m='http://schemas.microsoft.com/office/2004/12/omml' xmlns='http://www.w3.org/TR/REC-html40'>
      <head>
        <meta charset='utf-8'>
        <title>${title}</title>
        <!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom></w:WordDocument></xml><![endif]-->
        <style>
          body { font-family: 'Segoe UI', Arial, sans-serif; line-height: 1.5; color: #1f1f1f; }
          h1 { text-align: center; color: #1a73e8; font-size: 22pt; margin-bottom: 5pt; }
          .meta { text-align: center; color: #70757a; font-size: 10pt; margin-bottom: 30pt; }
          .nlm-export-sources-container { background-color: #f8f9fa; border: 1pt solid #dadce0; padding: 10pt; margin-bottom: 15pt; border-radius: 4pt; }
          .nlm-export-sources-title { font-weight: bold; color: #3c4043; font-size: 11pt; margin-bottom: 8pt; margin-top: 0; }
          .nlm-export-sources-container ul { margin-left: 20pt; margin-top: 0; margin-bottom: 0; }
          .nlm-export-sources-container li { font-size: 10pt; color: #3c4043; }
          .msg-pair { margin-bottom: 15pt; border-bottom: 0.5pt solid #dadce0; padding-bottom: 10pt; }
          .role { font-weight: bold; color: #5f6368; font-size: 9pt; text-transform: uppercase; margin-bottom: 4pt; }
          .user { background-color: #f8f9fa; padding: 10pt; border-left: 3pt solid #1a73e8; }
          .model { background-color: #ffffff; padding: 10pt; }
          .content { font-size: 11pt; }
          pre { background-color: #f1f3f4; padding: 8pt; border-radius: 4pt; font-family: 'Consolas', 'Courier New', monospace; font-size: 10pt; }
          code { background-color: #f1f3f4; font-family: 'Consolas', 'Courier New', monospace; }
          ul, ol { margin-left: 20pt; }
        </style>
      </head>
      <body>
        <h1>${title}</h1>
        ${metaText ? `<div class="meta">${metaText}</div>` : ''}
        ${sourcesHtml || ''}
        <div id="messages-container">${contentHtml}</div>
      </body>
      </html>
    `;
  }

  return {
    downloadBlob,
    sanitizeFilename,
    getCleanNotebookTitle,
    htmlToMarkdown,
    extractCleanHtml,
    convertFormulasForWord,
    buildWordHtml
  };
})();
