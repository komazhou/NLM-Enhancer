/**
 * NLM Enhancer 公式点击复制模块
 * 点击页面中渲染 of 数学公式，按用户选择的格式复制到剪贴板
 * 支持格式：LaTeX ($...$)、MathML (Word)、纯文本 (无$)、Notion ($$...$$)
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.FormulaCopy = (() => {
  const LOG = '[NLM Enhancer FormulaCopy]';

  // Iframe 安全门
  if (window.self !== window.top) {
    return { 
      init() {}, 
      destroy() {}, 
      handleCopyFromElement() {}, 
      extractLatex() { return ''; }, 
      replaceFormulasWithLatex() {}, 
      convertMathmlToLatex() { return ''; }, 
      extractVisibleMathText() { return ''; } 
    };
  }

  let currentFormat = 'latex';
  let isInitialized = false;

  const I18N = {
    get copied() { return NLM.i18n.get('toastFormulaCopied'); },
    get failed() { return NLM.i18n.get('toastCopyFailed'); },
    get noLatex() { return NLM.i18n.get('toastNoLatex'); },
  };

  function findMathElement(target) {
    const selectors = ['.katex', '.katex-display', '[data-math]', 'mjx-container', '.MathJax', '.math-inline', '.math-block'];
    for (const sel of selectors) {
      const found = target.closest(sel);
      if (found) return found;
    }
    return null;
  }

  function extractVisibleMathText(katexHtmlEl) {
    const parts = [];

    function walk(node) {
      if (!node) return;

      if (node.nodeType === Node.TEXT_NODE) {
        let text = node.textContent;
        if (text && text.trim()) {
          const symbolMap = {
            '\u2212': '-', '−': '-', '\u22c5': '\\cdot ', '⋅': '\\cdot ',
            '\u2217': '*', '∗': '*', '\u00d7': '\\times ', '×': '\\times ',
            '\u00f7': '\\div ', '÷': '\\div ', '\u00b1': '\\pm ', '±': '\\pm ',
            '\u2264': '\\leq ', '≤': '\\leq ', '\u2265': '\\geq ', '≥': '\\geq ',
            '\u2260': '\\neq ', '≠': '\\neq ', '\u2248': '\\approx ', '≈': '\\approx ',
            '\u221e': '\\infty ', '∞': '\\infty ', '\u2202': '\\partial ', '∂': '\\partial ',
            '\u2206': '\\Delta ', 'Δ': '\\Delta ', '\u03b1': '\\alpha ', 'α': '\\alpha ',
            '\u03b2': '\\beta ', 'β': '\\beta ', '\u03b3': '\\gamma ', 'γ': '\\gamma ',
            '\u03c0': '\\pi ', 'π': '\\pi ', '\u03c3': '\\sigma ', 'σ': '\\sigma ',
            '\u03bc': '\\mu ', 'μ': '\\mu ', '\u03c9': '\\omega ', 'ω': '\\omega ',
            '\u03a9': '\\Omega ', 'Ω': '\\Omega ', '\u2192': '\\rightarrow ', '→': '\\rightarrow ',
            '\u222b': '\\int ', '∫': '\\int ', '\u2211': '\\sum ', '∑': '\\sum ',
            '\u220f': '\\prod ', '∏': '\\prod ',
            '\u222a': '\\cup ', '∪': '\\cup ', '\u2229': '\\cap ', '∩': '\\cap ',
            '\u2208': '\\in ', '∈': '\\in ', '\u2209': '\\notin ', '∉': '\\notin '
          };
          let p = '';
          for (let c of text) p += symbolMap[c] || c;
          parts.push(p);
        }
        return;
      }

      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const el = node;
      
      const cls = (typeof el.className === 'string') ? el.className : (el.getAttribute('class') || '');

      let isHidden = false;
      if (el.isConnected) {
        isHidden = window.getComputedStyle(el).display === 'none';
      } else {
        isHidden = cls.includes('hide-tail') || el.style.display === 'none';
      }
      if (isHidden || cls.includes('strut') || cls.includes('pstrut') || cls.includes('vlist-s') || cls.includes('frac-line')) {
        return;
      }

      if (cls.includes('minner') || (cls.includes('mtable') && !el.closest('.minner'))) {
        const mtable = cls.includes('mtable') ? el : el.querySelector(':scope > .mord > .mtable, :scope > .mtable');
        if (mtable) {
          let env = 'matrix';
          if (cls.includes('minner')) {
            const mopen = el.querySelector(':scope > .mopen')?.textContent.trim() || '';
            const mclose = el.querySelector(':scope > .mclose')?.textContent.trim() || '';
            if (mopen === '[' && mclose === ']') env = 'bmatrix';
            else if (mopen === '(' && mclose === ')') env = 'pmatrix';
            else if (mopen === '{' && !mclose) env = 'cases';
            else if (mopen === '|' && mclose === '|') env = 'vmatrix';
            else if (mopen === '{' && mclose === '}') env = 'Bmatrix';
          }

          parts.push(`\\begin{${env}} `);
          const cols = Array.from(mtable.querySelectorAll(':scope > .col-align-c, :scope > .col-align-l, :scope > .col-align-r'));
          if (cols.length > 0) {
            let grid = [];
            cols.forEach((col, colIdx) => {
              const vlist = col.querySelector('.vlist');
              if (!vlist) return;
              const rows = Array.from(vlist.children).filter(c => c.tagName === 'SPAN' && c.style.top);
              rows.forEach(r => {
                const top = parseFloat(r.style.top || '0');
                let rowObj = grid.find(g => Math.abs(g.top - top) < 0.2);
                if (!rowObj) { rowObj = { top: top, cols: [] }; grid.push(rowObj); }
                let currentLen = parts.length;
                walk(r);
                rowObj.cols[colIdx] = parts.splice(currentLen).join('');
              });
            });
            grid.sort((a, b) => a.top - b.top);
            grid.forEach((row, i) => {
              let rowCols = [];
              for (let c = 0; c < cols.length; c++) rowCols.push(row.cols[c] || ' ');
              parts.push(rowCols.join(' & '));
              if (i < grid.length - 1) parts.push(' \\\\ ');
            });
          }
          parts.push(` \\end{${env}}`);
          return;
        }
      }

      if (cls.includes('mfrac')) {
        const vlist = el.querySelector('.vlist');
        if (vlist) {
          const rows = Array.from(vlist.children).filter(c => c.tagName === 'SPAN' && c.style.top && !c.className.includes('frac-line') && !c.querySelector('.frac-line'));
          if (rows.length >= 2) {
            rows.sort((a, b) => parseFloat(a.style.top) - parseFloat(b.style.top));
            parts.push('\\frac{'); walk(rows[0]); parts.push('}{'); walk(rows[rows.length - 1]); parts.push('}');
            return;
          }
        }
      }

      if (cls.includes('op-limits')) {
        const vlist = el.querySelector('.vlist');
        if (vlist) {
          const rows = Array.from(vlist.children).filter(c => c.tagName === 'SPAN' && c.style.top);
          let baseOp = null, upper = null, lower = null;
          rows.forEach(r => {
            if (r.querySelector('.mop') || r.querySelector('.large-op') || r.textContent?.match(/[∑∫∏]/) || r.textContent?.match(/lim/)) {
              baseOp = r;
            }
          });
          if (!baseOp && rows.length > 0) baseOp = rows[1] || rows[0]; 
          if (baseOp) {
            const baseTop = parseFloat(baseOp.style.top || '0');
            rows.forEach(r => {
              if (r !== baseOp) {
                const t = parseFloat(r.style.top || '0');
                if (t < baseTop - 0.4) upper = r;
                else if (t > baseTop + 0.4) lower = r;
              }
            });
            walk(baseOp);
            if (lower) { parts.push('_{'); walk(lower); parts.push('}'); }
            if (upper) { parts.push('^{'); walk(upper); parts.push('}'); }
            return;
          }
        }
      }

      if (cls.includes('msupsub') || cls.includes('msup') || cls.includes('msub')) {
        const vlist = el.querySelector('.vlist');
        if (vlist) {
          const rows = Array.from(vlist.children).filter(c => c.tagName === 'SPAN' && c.style.top);
          if (rows.length > 0) {
            rows.sort((a, b) => parseFloat(a.style.top) - parseFloat(b.style.top));
            rows.forEach(row => {
              const top = parseFloat(row.style.top || '0');
              const rowText = row.textContent?.trim() || '';
              if (!rowText) return;
              if (top < -2.8) {
                parts.push('^{'); walk(row); parts.push('}');
              } else {
                parts.push('_{'); walk(row); parts.push('}');
              }
            });
            return;
          }
        }
      }

      if (cls.includes('sqrt')) {
        const body = el.querySelector('.mord');
        const rootIndex = el.querySelector('.root');
        if (rootIndex) {
          parts.push('\\sqrt['); walk(rootIndex); parts.push(']{');
        } else {
          parts.push('\\sqrt{');
        }
        if (body) walk(body);
        parts.push('}');
        return;
      }

      if (cls.includes('mop')) {
        const text = el.textContent.trim();
        if (['lim', 'max', 'min', 'sin', 'cos', 'tan', 'log', 'ln', 'exp'].includes(text)) {
          parts.push('\\' + text + ' ');
          return;
        }
      }

      if (cls.includes('accent')) {
        const vlist = el.querySelector('.vlist');
        if (vlist) {
          const rows = Array.from(vlist.children).filter(c => c.tagName === 'SPAN' && c.style.top);
          let accentRow = rows.find(r => r.querySelector('.accent-body'));
          let baseRow = rows.find(r => r !== accentRow);
          
          let accentChar = accentRow ? accentRow.textContent.trim() : '';
          let cmd = '\\bar';
          if (accentChar === '˙' || accentChar === '\u02D9') cmd = '\\dot';
          else if (accentChar === '¨' || accentChar === '\u00A8') cmd = '\\ddot';
          else if (accentChar === '^' || accentChar === '\u005E') cmd = '\\hat';
          else if (accentChar === '~' || accentChar === '\u02DC') cmd = '\\tilde';
          else if (accentChar === 'ˉ' || accentChar === '\u02C9' || accentChar === '\u0304') cmd = '\\bar';
          else if (accentChar === '\u2192' || accentChar === '→') cmd = '\\vec';
          
          parts.push(cmd + '{');
          if (baseRow) walk(baseRow);
          parts.push('}');
          return;
        }
      }

      if (cls.includes('mopen') || cls.includes('mclose')) {
        // 只提取当前节点的直接文本内容（括号本身），不包含子节点
        let bracketText = "";
        for (const child of el.childNodes) {
          if (child.nodeType === Node.TEXT_NODE) {
            bracketText += child.textContent.trim();
          }
        }
        if (bracketText) parts.push(bracketText);
        
        // 递归处理子节点（特别是可能嵌套在内部的 msupsub）
        for (const child of el.childNodes) {
          if (child.nodeType === Node.ELEMENT_NODE) {
            walk(child);
          }
        }
        return;
      }

      for (const child of el.childNodes) walk(child);
    }

    walk(katexHtmlEl);
    return parts.join('').replace(/\s+/g, ' ').trim() || null;
  }

  function convertMathmlToLatex(node) {
    if (!node) return '';
    if (node.nodeType === Node.TEXT_NODE) return node.textContent;
    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    
    const tag = (node.localName || node.tagName).toLowerCase().replace(/^.*:/, '');
    const children = Array.from(node.children);
    const parse = (n) => n ? convertMathmlToLatex(n) : '';

    switch (tag) {
      case 'math': case 'mrow': case 'mstyle': case 'semantics':
        return children.map(parse).join('');
      case 'mi': 
      case 'mn': 
        return node.textContent.trim();
      case 'mo': 
        const text = node.textContent.trim();
        const moMap = {
          '∑': '\\sum ', '∫': '\\int ', '∏': '\\prod ',
          'lim': '\\lim ', 'max': '\\max ', 'min': '\\min ',
          '→': '\\to ', '∞': '\\infty ', '≈': '\\approx ', '≠': '\\neq ',
          '≤': '\\leq ', '≥': '\\geq ', '×': '\\times ', '÷': '\\div ',
          '±': '\\pm ', '⋅': '\\cdot ', '∪': '\\cup ', '∩': '\\cap ',
          '∈': '\\in ', '∉': '\\notin ', '⊂': '\\subset ', '⊃': '\\supset '
        };
        return moMap[text] || text;
      case 'msub': 
        return `${parse(children[0])}_{${parse(children[1])}}`;
      case 'msup': 
        return `${parse(children[0])}^{${parse(children[1])}}`;
      case 'msubsup': 
      case 'munderover':
        return `${parse(children[0])}_{${parse(children[1])}}^{${parse(children[2])}}`;
      case 'munder':
        return `${parse(children[0])}_{${parse(children[1])}}`;
      case 'mover': 
        return `${parse(children[0])}^{${parse(children[1])}}`;
      case 'mfrac': 
        return `\\frac{${parse(children[0])}}{${parse(children[1])}}`;
      case 'msqrt':
        return `\\sqrt{${children.map(parse).join('')}}`;
      case 'mroot': 
        return `\\sqrt[${parse(children[1])}]{${parse(children[0])}}`;
      case 'mtable':
        return `\\begin{bmatrix} ${children.map(parse).join(' \\\\ ')} \\end{bmatrix}`;
      case 'mtr':
        return children.map(parse).join(' & ');
      case 'mtd':
        return children.map(parse).join('');
      case 'mfenced':
        const open = node.getAttribute('open') || '(';
        const close = node.getAttribute('close') || ')';
        return `\\left${open} ${children.map(parse).join('')} \\right${close}`;
      case 'mspace':
        return ' ';
      case 'mtext':
        return `\\text{${node.textContent}}`;
      default: 
        return children.map(parse).join('');
    }
  }

  function formatMultiLineLatex(latex) {
    if (!latex) return '';
    let s = latex.trim();
    if (s.startsWith('\\[') && s.endsWith('\\]')) {
      s = s.slice(2, -2).trim();
    } else if (s.startsWith('[') && s.endsWith('\\]')) {
      s = s.slice(1, -2).trim();
    } else if (s.startsWith('\\[') && s.endsWith(']')) {
      s = s.slice(2, -1).trim();
    }
    if (/\\begin\{(align|alignat|cases|dcases|gather|split|equation)/.test(s)) {
      s = s.replace(/(\\begin\{[^}]+\}(?:\{[^}]*\})?)\s*/g, '$1\n')
           .replace(/\s*(\\\\+|\\(?=\s))\s*/g, ' \\\\\n')
           .replace(/\s*(\\end\{[^}]+\})/g, '\n$1')
           .replace(/(\\end\{[^}]+\})\s*(\\quad)/g, '$1\n$2')
           .replace(/(\\quad)\s*(\\begin\{)/g, '$1\n$2');
    }
    return s;
  }

  function extractLatex(element) {
    if (!element) return null;

    if (element.hasAttribute('data-nlm-latex')) {
      return element.getAttribute('data-nlm-latex');
    }

    const container = element.closest('.katex, .katex-error, .MathJax, mjx-container, [data-math], [data-tex], math, .math-inline, .math-block') || element;

    // 1. 优先提取显式 LaTeX 属性
    const attrLatex = container.getAttribute('data-math') || container.getAttribute('data-latex') || container.getAttribute('data-tex') ||
                     container.querySelector('[data-math]')?.getAttribute('data-math') ||
                     container.querySelector('[data-latex]')?.getAttribute('data-latex') ||
                     container.querySelector('[data-tex]')?.getAttribute('data-tex');
    if (attrLatex) return attrLatex;

    // 1.1 关键核心：KaTeX 渲染错误回退提取（常见于 \begin{align} 等顶层多行环境嵌套在 \[ \] 中导致的 KaTeX 报错）
    const errorEl = container.classList?.contains('katex-error') ? container : container.querySelector?.('.katex-error');
    if (errorEl && errorEl.textContent) {
      const errText = errorEl.textContent.trim();
      if (errText) return formatMultiLineLatex(errText);
    }

    // 2. 关键核心：优先提取 KaTeX/MathML 的原生 <annotation> 标签（100% 原始完整 LaTeX）
    try {
      const annotations = Array.from(container.querySelectorAll('*')).filter(n => n.localName === 'annotation');
      for (const ann of annotations) {
        const text = ann.textContent?.trim();
        if (text) {
          const encoding = ann.getAttribute('encoding') || '';
          if (encoding.includes('tex') || encoding.includes('latex') || !encoding) return text;
        }
      }
    } catch (e) {}

    // 3. MathJax 的 script 标签提取
    if (container.localName === 'mjx-container' || container.querySelector('mjx-container')) {
      const mjx = container.localName === 'mjx-container' ? container : container.querySelector('mjx-container');
      const script = mjx.querySelector('script[type^="math/tex"]');
      if (script?.textContent) return script.textContent.trim();
    }

    // 4. MathML 标签转译
    const mathml = Array.from(container.querySelectorAll('*')).find(n => n.localName === 'math') || 
                   (container.localName === 'math' ? container : null);
    if (mathml) {
      try {
        const parsed = convertMathmlToLatex(mathml);
        if (parsed && parsed.length > 1) return parsed;
      } catch (e) {}
    }

    // 5. 兜底辅助属性（aria-label）
    const ariaLabel = container.getAttribute('aria-label') || container.querySelector('[aria-label]')?.getAttribute('aria-label');
    if (ariaLabel && (ariaLabel.includes('\\') || ariaLabel.includes('^') || ariaLabel.includes('_'))) {
      return ariaLabel.trim();
    }

    // 6. 视觉 DOM 逆向解析（最后防线）
    const katexHtml = container.querySelector('.katex-html');
    if (katexHtml) {
      try {
        const visibleText = extractVisibleMathText(katexHtml);
        if (visibleText) return visibleText;
      } catch (e) {}
    }

    return null;
  }

  const MATHML_NS = 'http://www.w3.org/1998/Math/MathML';

  function latexToMathML(latex, isBlock) {
    const temmlObj = typeof temml !== 'undefined' ? temml : window.temml;
    if (!temmlObj) return null;
    try {
      return temmlObj.renderToString(latex, { displayMode: isBlock, xml: true, annotate: false, throwOnError: true });
    } catch (e) { return null; }
  }

  function toWordMathML(mathml) {
    try {
      mathml = mathml.replace(/[\u2061\u2062\u2063\u2064\u200B]/g, '');

      const parsed = new DOMParser().parseFromString(mathml, 'application/xml');
      if (parsed.getElementsByTagName('parsererror').length > 0) return mathml;
      const root = parsed.documentElement;
      
      const annotations = Array.from(root.querySelectorAll('annotation, annotation-xml'));
      annotations.forEach(a => a.parentNode?.removeChild(a));
      
      const semantics = Array.from(root.querySelectorAll('semantics'));
      semantics.forEach(s => {
        const pres = s.firstElementChild;
        if (pres) s.replaceWith(pres);
        else s.parentNode?.removeChild(s);
      });

      const output = document.implementation.createDocument(MATHML_NS, 'mml:math', null);
      const outRoot = output.documentElement;
      
      for (const attr of Array.from(root.attributes)) {
        if (!attr.name.startsWith('xmlns') && attr.name !== 'class' && attr.name !== 'style') {
          outRoot.setAttribute(attr.name, attr.value);
        }
      }
      
      for (const child of Array.from(root.childNodes)) {
        const cloned = cloneNodeWithMmlPrefix(output, child);
        if (cloned) outRoot.appendChild(cloned);
      }
      
      const serialized = new XMLSerializer().serializeToString(outRoot);
      // 增加清洗步骤：使用正则全局替换，将 ± 替换为安全的 XML 实体，并替换排版级减号
      return serialized
        .replace(/±/g, '&#x00B1;')
        .replace(/\u2212/g, '-');
    } catch (e) {
      return mathml;
    }
  }

  function cloneNodeWithMmlPrefix(doc, node) {
    if (node.nodeType === Node.TEXT_NODE) return doc.createTextNode(node.nodeValue ?? '');
    if (node.nodeType !== Node.ELEMENT_NODE) return null;
    
    const el = doc.createElementNS(MATHML_NS, `mml:${node.localName}`);
    for (const attr of Array.from(node.attributes)) {
      if (!attr.name.startsWith('xmlns') && attr.name !== 'class' && attr.name !== 'style') {
        el.setAttribute(attr.name, attr.value);
      }
    }
    
    for (const child of Array.from(node.childNodes)) {
      const cloned = cloneNodeWithMmlPrefix(doc, child);
      if (cloned) el.appendChild(cloned);
    }
    return el;
  }

  function wrapMathMLForWordHtml(html) {
    if (!html) return '';
    // 关键防御：如果已经包含完整 html 文档或 doctype 声明，严禁二次包装导致 Word 剪贴板语法崩坏与降级
    if (html.includes('<html') || html.includes('<!DOCTYPE') || html.includes('<!doctype')) {
      return html;
    }
    return `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:w="urn:schemas-microsoft-com:office:word"
      xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"
      xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta charset="utf-8">
  <meta name="ProgId" content="Word.Document">
  <meta name="Generator" content="Microsoft Word 15">
</head>
<body>
${html}
</body>
</html>`;
  }

  /**
   * 将 MathML 字符串转换为 Word OMML (Office Math Markup Language) 格式
   * 使粘贴到 Word 时直接创建可被 MathType 识别的 OMML 方程对象
   */
  function convertMathMLToOMML(mathmlStr) {
    try {
      // 先解码实体编码
      const decoded = mathmlStr.replace(/&#x([0-9A-Fa-f]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
      const doc = new DOMParser().parseFromString(decoded, 'application/xml');
      if (doc.querySelector('parsererror')) return null;

      const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      const run = (t, italic) => t ? `<m:r>${italic ? '<m:rPr><m:sty m:val="i"/></m:rPr>' : ''}<m:t>${esc(t)}</m:t></m:r>` : '';
      const kids = n => Array.from(n.children);

      function cvtAll(n) {
        return Array.from(n.childNodes).map(c =>
          c.nodeType === 1 ? cvt(c) : (c.nodeType === 3 && c.textContent.trim() ? run(c.textContent, false) : '')
        ).join('');
      }

      function cvt(el) {
        if (!el || el.nodeType !== 1) return '';
        const tag = el.localName.toLowerCase();
        const ch = kids(el);

        switch (tag) {
          case 'math': case 'mrow': case 'semantics': case 'mstyle': case 'mpadded':
            return cvtAll(el);

          case 'mi': {
            const t = el.textContent.trim();
            return run(t, el.getAttribute('mathvariant') !== 'normal' && t.length === 1);
          }
          case 'mn': return run(el.textContent.trim(), false);
          case 'mo': {
            const t = el.textContent.trim();
            if ('\u2061\u2062\u2063\u2064'.includes(t)) return ''; // 不可见运算符
            return run(t, false);
          }
          case 'mtext': return run(el.textContent, false);
          case 'mspace': case 'annotation': case 'annotation-xml': return '';

          case 'msub':
            return `<m:sSub><m:sSubPr><m:ctrlPr/></m:sSubPr><m:e>${cvt(ch[0])}</m:e><m:sub>${cvt(ch[1])}</m:sub></m:sSub>`;
          case 'msup':
            return `<m:sSup><m:sSupPr><m:ctrlPr/></m:sSupPr><m:e>${cvt(ch[0])}</m:e><m:sup>${cvt(ch[1])}</m:sup></m:sSup>`;
          case 'msubsup':
            return `<m:sSubSup><m:sSubSupPr><m:ctrlPr/></m:sSubSupPr><m:e>${cvt(ch[0])}</m:e><m:sub>${cvt(ch[1])}</m:sub><m:sup>${cvt(ch[2])}</m:sup></m:sSubSup>`;

          case 'mfrac':
            return `<m:f><m:fPr><m:ctrlPr/></m:fPr><m:num>${cvt(ch[0])}</m:num><m:den>${cvt(ch[1])}</m:den></m:f>`;
          case 'msqrt':
            return `<m:rad><m:radPr><m:degHide m:val="1"/><m:ctrlPr/></m:radPr><m:deg/><m:e>${cvtAll(el)}</m:e></m:rad>`;
          case 'mroot':
            return `<m:rad><m:radPr><m:ctrlPr/></m:radPr><m:deg>${cvt(ch[1])}</m:deg><m:e>${cvt(ch[0])}</m:e></m:rad>`;

          case 'mover': {
            const ot = ch[1]?.textContent?.trim() || '';
            if (ot.length <= 2 && '\u0302\u0303\u0304\u0305\u0307\u0308\u20D7\u2192\u00AF\u02C6\u02DC\u02D9\u00A8\u0060\u02C7\u0305\u0332'.indexOf(ot) >= 0) {
              return `<m:acc><m:accPr><m:chr m:val="${esc(ot)}"/><m:ctrlPr/></m:accPr><m:e>${cvt(ch[0])}</m:e></m:acc>`;
            }
            return `<m:limUpp><m:limUppPr><m:ctrlPr/></m:limUppPr><m:e>${cvt(ch[0])}</m:e><m:lim>${cvt(ch[1])}</m:lim></m:limUpp>`;
          }
          case 'munder': {
            const bt = ch[0]?.textContent?.trim() || '';
            if ('lim min max inf sup'.split(' ').includes(bt)) {
              return `<m:func><m:funcPr><m:ctrlPr/></m:funcPr><m:fName><m:limLow><m:limLowPr><m:ctrlPr/></m:limLowPr><m:e>${cvt(ch[0])}</m:e><m:lim>${cvt(ch[1])}</m:lim></m:limLow></m:fName><m:e/></m:func>`;
            }
            return `<m:limLow><m:limLowPr><m:ctrlPr/></m:limLowPr><m:e>${cvt(ch[0])}</m:e><m:lim>${cvt(ch[1])}</m:lim></m:limLow>`;
          }
          case 'munderover': {
            const bTxt = ch[0]?.textContent?.trim() || '';
            if ('\u2211\u222B\u220F\u222E\u22C3\u22C2'.includes(bTxt)) {
              return `<m:nary><m:naryPr><m:chr m:val="${esc(bTxt)}"/><m:limLoc m:val="undOvr"/><m:ctrlPr/></m:naryPr><m:sub>${cvt(ch[1])}</m:sub><m:sup>${cvt(ch[2])}</m:sup><m:e/></m:nary>`;
            }
            return `<m:limUpp><m:limUppPr><m:ctrlPr/></m:limUppPr><m:e><m:limLow><m:limLowPr><m:ctrlPr/></m:limLowPr><m:e>${cvt(ch[0])}</m:e><m:lim>${cvt(ch[1])}</m:lim></m:limLow></m:e><m:lim>${cvt(ch[2])}</m:lim></m:limUpp>`;
          }

          case 'mtable': {
            const rows = kids(el).filter(c => c.localName === 'mtr');
            const nCols = rows[0] ? kids(rows[0]).length : 1;
            const mr = rows.map(r =>
              `<m:mr>${kids(r).filter(c => c.localName === 'mtd').map(c => `<m:e>${cvtAll(c)}</m:e>`).join('')}</m:mr>`
            ).join('');
            return `<m:m><m:mPr><m:mcs><m:mc><m:mcPr><m:count m:val="${nCols}"/><m:mcJc m:val="center"/></m:mcPr></m:mc></m:mcs><m:ctrlPr/></m:mPr>${mr}</m:m>`;
          }

          case 'mfenced': {
            const open = el.getAttribute('open') || '(';
            const close = el.getAttribute('close') || ')';
            return `<m:d><m:dPr><m:begChr m:val="${esc(open)}"/><m:endChr m:val="${esc(close)}"/><m:ctrlPr/></m:dPr><m:e>${cvtAll(el)}</m:e></m:d>`;
          }

          default:
            return cvtAll(el);
        }
      }

      const root = doc.documentElement;
      const isBlock = root.getAttribute('display') === 'block';
      const body = cvt(root);
      if (!body) return null;
      return isBlock ? `<m:oMathPara><m:oMath>${body}</m:oMath></m:oMathPara>` : `<m:oMath>${body}</m:oMath>`;
    } catch (e) {
      console.warn(LOG, 'OMML 转换失败:', e);
      return null;
    }
  }

  function isDisplayMode(el) {
    if (!el) return false;
    if (el.getAttribute?.('data-nlm-display') === 'block') return true;
    if (el.classList?.contains('katex-display') || el.classList?.contains('math-block')) return true;
    if (el.tagName?.toLowerCase() === 'math' && el.getAttribute('display') === 'block') return true;
    try {
      if (el.closest('.katex-display') || el.closest('.math-block') || el.closest('[display="block"]') || el.closest('[data-nlm-display="block"]')) return true;
    } catch (e) {}
    if (el.querySelector?.('.katex-display, math[display="block"], [data-nlm-display="block"]')) return true;
    const p = el.parentElement;
    if (p && (p.classList?.contains('katex-display') || p.getAttribute('display') === 'block' || p.getAttribute?.('data-nlm-display') === 'block')) return true;
    
    // KaTeX 渲染错误或多行环境检测（若包含多行方程、分段函数或标号，坚决归为块级显示）
    if (el.matches?.('.katex-error') || el.closest?.('.katex-error') || el.querySelector?.('.katex-error')) {
      const text = el.textContent || '';
      if (/\\begin\{(align|alignat|cases|dcases|gather|matrix|pmatrix|bmatrix|vmatrix|Vmatrix|split|equation)\}/.test(text) || /\\tag\*?\{/.test(text)) {
        return true;
      }
    }
    return false;
  }

  function extractBalancedBraces(str, openChar, closeChar, startIndex) {
    let depth = 0;
    for (let i = startIndex; i < str.length; i++) {
      if (str[i] === '\\') { i++; continue; }
      if (str[i] === openChar) depth++;
      else if (str[i] === closeChar) {
        depth--;
        if (depth === 0) return { content: str.slice(startIndex + 1, i), endIndex: i };
      }
    }
    return null;
  }

  function normalizeUnicodeAndFonts(text) {
    let s = text;
    const mathMap = {
      'ε': '\\varepsilon ', 'ϵ': '\\varepsilon ', 'μ': '\\mu ', 'σ': '\\sigma ', 'α': '\\alpha ', 'β': '\\beta ', 'γ': '\\gamma ',
      'δ': '\\delta ', 'θ': '\\theta ', 'λ': '\\lambda ', 'π': '\\pi ', 'ω': '\\omega ', 'Δ': '\\Delta ', '∆': '\\Delta ',
      '×': '\\times ', '±': '\\pm ', '÷': '\\div ', '∞': '\\infty ', '≈': '\\approx ', '≠': '\\neq ',
      '≤': '\\leq ', '≥': '\\geq ', '∫': '\\int ', '∑': '\\sum ', '∏': '\\prod ', '∂': '\\partial ',
      '⋅': '\\cdot ', '…': '\\dots ', '∇': '\\nabla ', '∀': '\\forall ', '∃': '\\exists ', '∈': '\\in ',
      '∪': '\\cup ', '∩': '\\cap ', '∉': '\\notin ', '⊂': '\\subset ', '⊃': '\\supset ', '⊆': '\\subseteq ', '⊇': '\\supseteq ',
      '∅': '\\emptyset ', '¬': '\\neg ', '∨': '\\vee ', '∧': '\\wedge '
    };
    for (const [uni, tex] of Object.entries(mathMap)) {
      if (s.includes(uni)) s = s.split(uni).join(tex);
    }
    s = s.replace(/\\epsilon\b/g, '\\varepsilon ');
    s = s.replace(/\\bm\{([^}]+)\}/g, '\\mathbf{$1}');
    s = s.replace(/\\boldsymbol\{([^}]+)\}/g, '\\mathbf{$1}');
    s = s.replace(/\\boldsymbol\s*([a-zA-Z0-9\\]+)/g, '\\mathbf{$1}');
    s = s.replace(/\\bold\b/g, '\\mathbf');
    s = s.replace(/\\mathtt\{([^}]+)\}/g, '\\mathrm{$1}');
    s = s.replace(/\.{3}/g, '\\dots ');

    s = s.replace(/\\sum(?!\s*\\limits)(_\S+|\^|\s*_)/g, '\\sum\\limits$1');
    s = s.replace(/\\prod(?!\s*\\limits)(_\S+|\^|\s*_)/g, '\\prod\\limits$1');
    s = s.replace(/\\lim(?!\s*\\limits)(_\S+|\^|\s*_)/g, '\\lim\\limits$1');

    s = s.replace(/[′’]/g, "'").replace(/\^{'}/g, "'");
    s = s.replace(/\^\{\^\{(['′]+)\}\}/g, "$1").replace(/\^\{(['′]+)\}/g, "$1");
    s = s.replace(/([a-zA-Z])\^\{?(['′]+)\}?/g, "$1$2");

    s = s.replace(/‖/g, '\\|');
    s = s.replace(/\\\|([^\|\n]+)\\\|_\{([^}]+)\}\^\{([^}]+)\}/g, "{\\left\\\\| $1 \\right\\\\|}_{$2}^{$3}");
    s = s.replace(/\\\|([^\|\n]+)\\\|_\{([^}]+)\}/g, "{\\left\\\\| $1 \\right\\\\|}_{$2}");
    s = s.replace(/\\\|([^\|\n]+)\\\|\^\{([^}]+)\}/g, "{\\left\\\\| $1 \\right\\\\|}^{$2}");
    // Plain TeX \choose -> \binom
    s = s.replace(/\{([^{}]+)\s+\\choose\s+([^{}]+)\}/g, '\\binom{$1}{$2}');

    // MathType 不支持的希腊字母变体降维
    s = s.replace(/\\varkappa\b/g, '\\kappa')
         .replace(/\\varpi\b/g, '\\pi')
         .replace(/\\varDelta\b/g, '\\Delta')
         .replace(/\\varTheta\b/g, '\\Theta')
         .replace(/\\varLambda\b/g, '\\Lambda')
         .replace(/\\varXi\b/g, '\\Xi')
         .replace(/\\varPi\b/g, '\\Pi')
         .replace(/\\varSigma\b/g, '\\Sigma')
         .replace(/\\varUpsilon\b/g, '\\Upsilon')
         .replace(/\\varPhi\b/g, '\\Phi')
         .replace(/\\varPsi\b/g, '\\Psi')
         .replace(/\\varOmega\b/g, '\\Omega');

    // 仅将全角或 Unicode 竖线转为标准绝对值或竖线，避免破坏 \left| 和 \right| 定界符
    s = s.replace(/[∣｜]([^∣｜\n]+)[∣｜]/g, "\\left| $1 \\right|");
    return s;
  }

  function normalizeAmsEnvironments(text) {
    let s = text;
    s = s.replace(/\\mathclap\{([^}]+)\}/g, '{$1}');
    s = s.replace(/\\dotsi\b/g, '\\cdots');
    s = s.replace(/\\middle\s*\\\|/g, '\\mid ').replace(/\\middle\s*\|/g, '\\mid ');

    s = s.replace(/\{([^{}]+)\s+\\brace\s+([^{}]+)\}/g, '\\left\\{ \\begin{matrix} $1 \\\\ $2 \\end{matrix} \\right\\}');
    s = s.replace(/\{([^{}]+)\s+\\brack\s+([^{}]+)\}/g, '\\left[ \\begin{matrix} $1 \\\\ $2 \\end{matrix} \\right]');

    s = s.replace(/\\begin\{pmatrix\*\}\[[^\]]*\]/g, '\\begin{pmatrix}')
         .replace(/\\end\{pmatrix\*\}/g, '\\end{pmatrix}');

    s = s.replace(/\\begin\{align\*?\}/g, '\\begin{matrix}')
         .replace(/\\end\{align\*?\}/g, '\\end{matrix}');
    s = s.replace(/\\begin\{alignat\*?\}\{[^}]*\}/g, '\\begin{matrix}')
         .replace(/\\end\{alignat\*?\}/g, '\\end{matrix}');
    s = s.replace(/\\begin\{gather\*?\}/g, '\\begin{matrix}')
         .replace(/\\end\{gather\*?\}/g, '\\end{matrix}');
    s = s.replace(/\\begin\{split\*?\}/g, '\\begin{matrix}')
         .replace(/\\end\{split\*?\}/g, '\\end{matrix}');
    s = s.replace(/\\begin\{equation\*?\}/g, '')
         .replace(/\\end\{equation\*?\}/g, '');
    s = s.replace(/\\begin\{dcases\*?\}/g, '\\begin{cases}')
         .replace(/\\end\{dcases\*?\}/g, '\\end{cases}');
    return s;
  }

  function normalizeDiracAndArrows(text) {
    let s = text;
    let bIdx = s.indexOf('\\Braket{');
    while (bIdx !== -1) {
      const brace = extractBalancedBraces(s, '{', '}', bIdx + 7);
      if (brace) {
        const inner = brace.content.replace(/\\middle\s*\\\|/g, '\\mid ').replace(/\\middle\s*\|/g, '\\mid ');
        s = s.slice(0, bIdx) + '\\left\\langle ' + inner + ' \\right\\rangle' + s.slice(brace.endIndex + 1);
        bIdx = s.indexOf('\\Braket{');
      } else break;
    }
    bIdx = s.indexOf('\\braket{');
    while (bIdx !== -1) {
      const brace = extractBalancedBraces(s, '{', '}', bIdx + 7);
      if (brace) {
        const inner = brace.content.replace(/\\middle\s*\\\|/g, '\\mid ').replace(/\\middle\s*\|/g, '\\mid ');
        s = s.slice(0, bIdx) + '\\left\\langle ' + inner + ' \\right\\rangle' + s.slice(brace.endIndex + 1);
        bIdx = s.indexOf('\\braket{');
      } else break;
    }
    s = s.replace(/\\Bra\b\s*\{([^}]+)\}/g, '\\left\\langle $1 \\right|')
         .replace(/\\Ket\b\s*\{([^}]+)\}/g, '\\left| $1 \\right\\rangle')
         .replace(/\\Bra\b\s*([a-zA-Z\\]+)/g, '\\left\\langle $1 \\right|')
         .replace(/\\Ket\b\s*([a-zA-Z\\]+)/g, '\\left| $1 \\right\\rangle');

    s = s.replace(/\\xleftarrow\[([^\]]*)\]\{([^}]+)\}/g, '\\underset{$1}{\\overset{$2}{\\leftarrow}}');
    s = s.replace(/\\xleftarrow\{([^}]+)\}/g, '\\stackrel{$1}{\\leftarrow}');
    s = s.replace(/\\xrightarrow\[([^\]]*)\]\{([^}]+)\}/g, '\\underset{$1}{\\overset{$2}{\\rightarrow}}');
    s = s.replace(/\\xrightarrow\{([^}]+)\}/g, '\\stackrel{$1}{\\rightarrow}');
    s = s.replace(/\\xLeftarrow\{([^}]+)\}/g, '\\stackrel{$1}{\\Leftarrow}');
    s = s.replace(/\\xRightarrow\{([^}]+)\}/g, '\\stackrel{$1}{\\Rightarrow}');
    s = s.replace(/\\xHookleftarrow\{([^}]+)\}/g, '\\stackrel{$1}{\\leftarrow}');
    s = s.replace(/\\xhookrightarrow\{([^}]+)\}/g, '\\stackrel{$1}{\\rightarrow}');
    s = s.replace(/\\hookleftarrow\b/g, '\\leftarrow');
    s = s.replace(/\\hookrightarrow\b/g, '\\rightarrow');
    s = s.replace(/\\impliedby\b/g, '\\Longleftarrow');
    s = s.replace(/\\implies\b/g, '\\Longrightarrow');
    s = s.replace(/\\iff\b/g, '\\Longleftrightarrow');
    return s;
  }

  function normalizeDecorationsAndColors(text) {
    let s = text;
    s = s.replace(/\\widetilde\{([^}]+)\}/g, '\\tilde{$1}');
    s = s.replace(/\\[dtc]frac\b/g, '\\frac');
    s = s.replace(/\\[dt]binom\b/g, '\\binom');

    s = s.replace(/\\x?b?cancel\{([^}]+)\}/g, '{$1}');
    s = s.replace(/\\boxed\{([^}]+)\}/g, '{$1}');
    s = s.replace(/\\fbox\{([^}]+)\}/g, '{$1}');
    s = s.replace(/\\overbracket\b/g, '\\overbrace').replace(/\\underbracket\b/g, '\\underbrace');

    s = s.replace(/\\fcolorbox\{[^}]*\}\{[^}]*\}\{([^}]+)\}/g, '{$1}');
    s = s.replace(/\\colorbox\{[^}]*\}\{([^}]+)\}/g, '{$1}');
    s = s.replace(/\\textcolor\{[^}]*\}\{([^}]+)\}/g, '{$1}');
    s = s.replace(/\\color\{[^}]*\}\{([^}]+)\}/g, '{$1}');
    s = s.replace(/\\color\{[^}]*\}/g, '');

    // MathType 不支持的间距指令：降维为标准 \quad
    s = s.replace(/\\hskip\s*[^a-zA-Z\s\\]*(?:em|ex|pt|cm|mm|in)?/g, '\\quad ');
    s = s.replace(/\\hspace\*?\{[^}]*\}/g, '\\quad ');

    s = s.replace(/\\tag\*?\{([^}]+)\}/g, '\\quad ($1)');
    s = s.replace(/\\left\\\[/g, '\\left[').replace(/\\right\\\]/g, '\\right]');
    return s;
  }

  const FormulaNormalizer = {
    clean: (rawLatex) => {
      if (!rawLatex) return null;
      let clean = rawLatex.trim()
        .replace(/^(\$\$?|\\+\[|\\+\()[\s\n]*/, '')
        .replace(/[\s\n]*(\$\$?|\\+\]|\\+\))$/, '')
        .trim();
      if (clean.startsWith('[') && clean.endsWith('\\]')) clean = clean.slice(1, -2).trim();
      clean = clean.replace(/\\\\\((.*?)\\\\\)/g, '$1').replace(/\\\((.*?)\\\)/g, '$1');
      clean = (NLM.FormulaCopy?.formatMultiLineLatex || formatMultiLineLatex)(clean);

      clean = normalizeUnicodeAndFonts(clean);
      clean = normalizeAmsEnvironments(clean);
      clean = normalizeDiracAndArrows(clean);
      clean = normalizeDecorationsAndColors(clean);

      return clean.trim() || null;
    }
  };

  function wrapFormula(formula, isBlock) {
    const raw = FormulaNormalizer.clean(formula);
    if (!raw) return { text: '', html: '' };

    const result = { text: '', html: '' };
    const wrappedBlock = `\\[${raw}\\]`;
    
    switch (currentFormat) {
      case 'notion':
        result.text = `$$${raw}$$`;
        break;
      case 'no-dollar':
        result.text = raw;
        break;
      case 'mathml':
        const mml = latexToMathML(raw, isBlock);
        if (mml) {
          const wordMml = toWordMathML(mml);
          result.text = wordMml; 
          let standardMml = mml
            .replace(/[\u2061\u2062\u2063\u2064\u200B]/g, '')
            .replace(/<math\b([^>]*)>/i, (match, attrs) => {
              let newAttrs = attrs
                .replace(/\s*class="[^"]*"/gi, '')
                .replace(/\s*style="[^"]*"/gi, '');
              if (!newAttrs.includes('xmlns=')) {
                newAttrs = ` xmlns="${MATHML_NS}"` + newAttrs;
              }
              if (isBlock && !newAttrs.includes('display=')) {
                newAttrs = ` display="block"` + newAttrs;
              }
              return `<math${newAttrs}>`;
            })
            .replace(/\s*class="tml-[^"]*"/gi, '')
            .replace(/\s*style="[^"]*"/gi, '')
            .replace(/±/g, '&#x00B1;')
            .replace(/\u2212/g, '-');
          result.html = standardMml;
        } else {
          result.text = isBlock ? wrappedBlock : `$${raw}$`;
        }
        break;
      case 'latex':
      default:
        result.text = isBlock ? wrappedBlock : `$${raw}$`;
        break;
    }
    return result;
  }

  /**
   * 稳健的剪贴板写入函数
   * 三级渐进兜底：
   * 1. Modern ClipboardItem (富文本 HTML + 纯文本)
   * 2. Modern Clipboard writeText (纯文本异步，穿透权限与焦点限制)
   * 3. 经典 document.execCommand('copy') 兜底
   */
  async function copyToClipboard(text, html) {
    if (!text) return false;
    
    // 阶段 1：尝试现代异步剪贴板 API 写入富文本
    if (navigator.clipboard && window.ClipboardItem) {
      try {
        const data = {
          'text/plain': new Blob([text], { type: 'text/plain' })
        };
        if (html) {
          const finalHtml = wrapMathMLForWordHtml(html);
          data['text/html'] = new Blob([finalHtml], { type: 'text/html' });
        }
        await navigator.clipboard.write([new ClipboardItem(data)]);
        return true;
      } catch (e) {
        console.warn(LOG, 'Modern ClipboardItem write failed, trying writeText fallback:', e);
      }
    }

    // 阶段 2：尝试现代异步纯文本 API (稳定性极佳，不易被 MIME 或跨域焦点打断)
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (e2) {
        console.warn(LOG, 'writeText failed, trying execCommand fallback:', e2);
      }
    }

    // 阶段 3：传统 execCommand 兜底方案 (Sync Fallback)
    try {
      const textArea = document.createElement('textarea');
      textArea.value = text;
      textArea.style.position = 'fixed';
      textArea.style.left = '-9999px';
      textArea.style.top = '0';
      document.body.appendChild(textArea);
      textArea.focus();
      textArea.select();
      const success = document.execCommand('copy');
      document.body.removeChild(textArea);
      return success;
    } catch (err) {
      console.error(LOG, 'Clipboard fallback failed:', err);
      return false;
    }
  }

  async function handleClick(event) {
    const mathEl = findMathElement(event.target);
    if (!mathEl) return;
    event.preventDefault(); event.stopPropagation();
    
    const isBlock = isDisplayMode(mathEl);
    let text = '', html = '';

    let format = currentFormat;
    if (format === 'word-hybrid') format = 'mathml';

    // 双轨并行：如果开启了 V2 引擎，则走新流水线
    if (NLM.FormulaV2 && NLM.FormulaV2.Engine.isActive()) {
      const wrapped = NLM.FormulaV2.Engine.process(mathEl, format, isBlock);
      if (!wrapped) { NLM.DOM.showToast(I18N.noLatex, event.clientX, event.clientY, false); return; }
      text = wrapped.text;
      html = wrapped.html;
    } else {
      // V1 原有逻辑
      const latex = extractLatex(mathEl);
      if (!latex) { NLM.DOM.showToast(I18N.noLatex, event.clientX, event.clientY, false); return; }
      const oldFmt = currentFormat;
      currentFormat = format;
      const wrapped = wrapFormula(latex, isBlock);
      currentFormat = oldFmt;
      text = wrapped.text;
      html = wrapped.html;
    }
    
    const success = await copyToClipboard(text, html);
    
    if (success) { 
      mathEl.classList.add('nlm-formula-clicked'); 
      setTimeout(() => mathEl.classList.remove('nlm-formula-clicked'), 600); 
    }
    NLM.DOM.showToast(success ? I18N.copied : I18N.failed, event.clientX, event.clientY, success);
  }

  function cleanUiGarbage(container) {
    if (!container || !container.querySelectorAll) return;
    const garbageSelectors = [
      'mat-icon', '.mat-icon', '.google-symbols', '.material-icons', '.material-symbols-outlined',
      '.mat-mdc-button-touch-target', '.mat-mdc-button-persistent-ripple',
      '.mat-mdc-card-actions', '.suggestions-container', '.action-button', '.pin-button',
      '.nlm-quote-btn', '.nlm-selection-item',
      '.thought-container', '.thinking-container', '.model-thought', '[class*="thought"]', '[class*="thinking"]',
      'mat-expansion-panel', '.mat-expansion-panel'
    ];
    garbageSelectors.forEach(sel => {
      try {
        container.querySelectorAll(sel).forEach(el => el.remove());
      } catch (e) {}
    });

    // 智能精细清洗：仅当按钮、角标内容为纯数字引用编号、思考标题或操作图标时才物理删除，坚决保护用户正文与公式
    try {
      container.querySelectorAll('.citation-marker, sup, button, a, [data-citation], summary, span').forEach(el => {
        const text = (el.textContent || '').trim();
        // 匹配思考过程容器标题
        if (['thoughts', 'thinking', '思考过程', '思考'].includes(text.toLowerCase())) {
          el.remove();
          return;
        }
        // 匹配引用角标纯数字符号，如 [1], 1, 1-3, [1, 2]
        if (/^\[?\s*(\d+[\s,\-–—·]*)+\s*\]?$/.test(text) || /^[\d,\s·]+$/.test(text)) {
          el.remove();
          return;
        }
        // 匹配各类 Material 操作图标
        const iconTexts = ['more_horiz', 'expand_more', 'expand_less', 'content_copy', 'keep_pin', 'chat_bubble', 'more_vert', 'thumb_up', 'thumb_down', 'check'];
        if (iconTexts.includes(text)) {
          el.remove();
          return;
        }
        // 若为普通元素附带了 data-citation 属性，仅剥离属性，坚决保留内部节点
        if (el.hasAttribute('data-citation')) {
          el.removeAttribute('data-citation');
        }
      });
    } catch (e) {}
  }

  function replaceFormulasWithLatex(container, options = {}) {
    const forceLatex = typeof options === 'boolean' ? options : !!options.forceLatex;
    const isHtmlClipboard = !!options.isHtmlClipboard;

    cleanUiGarbage(container);

    const mathSels = '.katex, .katex-error, [data-math], mjx-container, .MathJax, math, .math-inline, .math-block';
    const placeholders = {};
    let counter = 0;

    const allMath = Array.from(container.querySelectorAll(mathSels));
    // 关键修复 1：严格阻断嵌套，防止父子重复替换切碎多重根式
    const topMath = allMath.filter(el => {
      let p = el.parentElement;
      while (p && p !== container) {
        if (p.matches && p.matches(mathSels)) return false;
        p = p.parentElement;
      }
      return true;
    });

    topMath.forEach(el => {
      let isBlock = isDisplayMode(el);
      let wrapped = null;
      const oldFmt = currentFormat;
      if (forceLatex) currentFormat = 'latex';

      if (NLM.FormulaV2 && NLM.FormulaV2.Engine.isActive()) {
        wrapped = NLM.FormulaV2.Engine.process(el, currentFormat, isBlock);
      } else {
        const latex = extractLatex(el);
        if (latex) {
          if (!isBlock && (/\\begin\{(align|alignat|cases|dcases|gather|matrix|pmatrix|bmatrix|vmatrix|Vmatrix|split|equation)\}/.test(latex) || /\\tag\*?\{/.test(latex))) {
            isBlock = true;
          }
          wrapped = wrapFormula(latex, isBlock);
        }
      }
      
      currentFormat = oldFmt;

      if (wrapped) {
        if (wrapped.text && wrapped.text.trim().startsWith('\\[')) {
          isBlock = true;
        }
        if (isHtmlClipboard && wrapped.html && currentFormat === 'mathml') {
          const ph = `___MATHML_PLACEHOLDER_${counter++}___`;
          placeholders[ph] = { text: wrapped.text, html: wrapped.html };
          
          if (isBlock) {
            const p = document.createElement('p');
            p.style.textAlign = 'center'; 
            p.textContent = ph;
            el.replaceWith(p);
          } else {
            el.replaceWith(document.createTextNode(ph));
          }
        } else {
          // 独立大公式前后强制双换行，行内公式带空格防与前后文字粘连
          const replacementText = isBlock ? `\n\n${wrapped.text.trim()}\n\n` : ` ${wrapped.text.trim()} `;
          const span = document.createElement('span');
          span.setAttribute('data-nlm-math-replaced', 'true');
          span.textContent = replacementText;
          el.replaceWith(span);
        }
      } else {
        const txt = el.textContent.trim();
        if (txt.length > 0 && !/^[\s·°]+$/.test(txt)) el.replaceWith(document.createTextNode(txt)); else el.remove();
      }
    });
    return placeholders;
  }

  function cleanExtractedText(text) {
    let s = text
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n[ \t]+/g, '\n')
      .replace(/\n{3,}/g, '\n\n');

    // 0. 保护代码块与行内代码（反引号区域），防止代码内部的 $、$$、\[ 等字符被误当做数学公式清洗
    const codeBlocks = [];
    s = s.replace(/(```[\s\S]*?```|`[^`\r\n]+`)/g, (match) => {
      let safeContent = match;
      if (match.startsWith('`') && !match.startsWith('```')) {
        // 如果是行内代码，例如 `$...$` 或 `$$...$$`，将内部非转义的 $ 转为 \$ 规避 Word 中 MathType 误识别
        safeContent = match.replace(/(^|[^\\])\$/g, '$1\\$');
      }
      const ph = `___NLM_CODE_PH_${codeBlocks.length}___`;
      codeBlocks.push({ ph, content: safeContent });
      return ph;
    });

    // 1. 修复被切碎的多重嵌套根式/公式：如 \sqrt$$$${y} 或 $$formula1$$$$formula2$$
    s = s.replace(/([^\$])\$\$\s*\$\$([^\$])/g, '$1$2');
    s = s.replace(/([^\$])\$\$\s*\$\$([^\$])/g, '$1$2');

    // 1.1 预先修复被误伤的 \left[ 与 \right]：恢复为标准 LaTeX 中括号定界符，防止干扰后续块级公式匹配
    s = s.replace(/\\left\\\[/g, '\\left[').replace(/\\right\\\]/g, '\\right]');

    // 2. 修复缺失反斜杠的多行环境：如 [ \begin{matrix} ... \] 转换为 \[ \begin{matrix} ... \]
    // 注意：必须排除 \left[ 和 \right] 等合法 LaTeX 定界符！
    s = s.replace(/(^|[^\w\\])\[\s*(\\begin\{(?:align|alignat|cases|dcases|gather|split|matrix|pmatrix|bmatrix|vmatrix|Vmatrix|equation)\*?[\s\S]*?\\end\{[^}]+\})\s*\\*\]/g, '$1\\[$2\\]');

    // 3. 修复多行环境中丢失的反斜杠换行：如 \ d + e 恢复为 \\ d + e
    s = s.replace(/(\\begin\{(?:align|alignat|cases|dcases|gather|split|matrix|pmatrix|bmatrix|vmatrix|Vmatrix)\*?[\s\S]*?\\end\{[^}]+\})/g, (env) => {
      return env.replace(/([^\\])\\\s+(?=[a-zA-Z0-9&+\-\\(\[{])/g, '$1 \\\\\n');
    });

    const displayWrap = (inner) => {
      if (currentFormat === 'notion') return `$$${inner}$$`;
      if (currentFormat === 'no-dollar') return inner;
      return `\\[${inner}\\]`;
    };

    // 4. 对文本中所有 $$...$$ 公式进行归一化清洗（防止未被 KaTeX 渲染的原始公式逃逸）
    s = s.replace(/\$\$([\s\S]+?)\$\$/g, (match, formula) => {
      const cleaned = FormulaNormalizer ? FormulaNormalizer.clean(formula) : formula;
      return cleaned ? displayWrap(cleaned) : '';
    });

    // 5. 对文本中所有 \[...\] 公式进行归一化清洗
    s = s.replace(/\\\[([\s\S]+?)\\\]/g, (match, formula) => {
      const cleaned = FormulaNormalizer ? FormulaNormalizer.clean(formula) : formula;
      return cleaned ? displayWrap(cleaned) : '';
    });

    // 6. 对文本中所有行内 $...$ 公式进行归一化清洗（严格排除汉字干扰）
    s = s.replace(/(^|[^\$])\$([^\$\r\n]+?)\$(?!\$)/g, (match, prefix, formula) => {
      if (!formula || /[\u4e00-\u9fa5]/.test(formula)) return match;
      const cleaned = FormulaNormalizer ? FormulaNormalizer.clean(formula) : formula;
      return cleaned ? `${prefix}$${cleaned}$` : prefix;
    });

    // 7. 消除冒号标签与紧随其后的独立块级公式之间的冗余空行（保留紧凑的单换行，防止在 Word 中出现空行）
    s = s.replace(/([：:])\r?\n\s*\r?\n+(\\+\[|\\begin|\[\\begin)/g, '$1\n$2');

    // 8. 消除 Markdown 标题（# 系列）与紧随其后的首个列表项（* 或 1.）之间的冗余空行
    s = s.replace(/(^|\n)(#{1,6}\s+[^\n]+)\r?\n\s*\r?\n+([*0-9\-])/g, '$1$2\n$3');

    // 9. 消除独立块级公式与紧随其后的列表项之间的多余空行
    s = s.replace(/(\\+\]|\$\$)\r?\n\s*\r?\n+([*0-9\-])/g, '$1\n$2');

    // 10. 消除列表项与紧随其后的独立公式之间的冗余空行
    s = s.replace(/(\*|\d+\.)([^\n]+?)\r?\n\s*\r?\n+(\\+\[)/g, '$1$2\n$3');

    // 11. 安全兜底：再次确保不存在任何残留的 \left\[ 或 \right\]
    s = s.replace(/\\left\\\[/g, '\\left[').replace(/\\right\\\]/g, '\\right]');

    // 12. 恢复代码块与行内代码
    for (const b of codeBlocks) {
      s = s.replace(b.ph, () => b.content);
    }

    return s.trim();
  }

  /**
   * 核心转译逻辑：将包含公式的 DOM 节点转译为适合剪贴板的 text 和 html
   */
  function handleListSerialization(el, tag, listContext) {
    let out = '\n';
    let childLiIdx = 0;
    const isOrdered = tag === 'ol' || el.getAttribute?.('role') === 'list';
    for (const child of el.childNodes) {
      if (child.nodeType === Node.ELEMENT_NODE) {
        const childTag = child.tagName.toLowerCase();
        const childRole = child.getAttribute?.('role');
        if (childTag === 'li' || childRole === 'listitem') {
          out += serializeNodeToMarkdown(child, {
            type: isOrdered ? 'ol' : 'ul',
            index: ++childLiIdx,
            depth: listContext.depth + (listContext.type ? 1 : 0)
          });
        } else {
          // 穿透 Angular 包装层 (如 div.ng-star-inserted)
          out += serializeNodeToMarkdown(child, listContext);
        }
      } else if (child.nodeType === Node.TEXT_NODE && child.textContent.trim()) {
        out += child.textContent;
      }
    }
    return out + '\n';
  }

  function serializeNodeToMarkdown(node, listContext = { type: null, index: 0, depth: 0 }) {
    if (!node) return '';
    if (node.nodeType === Node.TEXT_NODE) return node.textContent;
    if (node.nodeType === Node.DOCUMENT_FRAGMENT_NODE) {
      let res = '';
      for (const child of node.childNodes) res += serializeNodeToMarkdown(child, listContext);
      return res;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return '';

    const el = node;
    const tag = el.tagName.toLowerCase();

    // 严禁包含 [data-citation] 或 .citation，防止误删正文内容
    const ignoreSelectors = [
      'mat-icon', '.mat-icon', '.google-symbols', '.material-icons', '.material-symbols-outlined',
      '.mat-mdc-button-touch-target', '.mat-mdc-button-persistent-ripple',
      '.mat-mdc-card-actions', '.suggestions-container', '.action-button', '.pin-button',
      '.nlm-quote-btn', '.nlm-selection-item'
    ];
    if (ignoreSelectors.some(sel => el.matches?.(sel))) {
      return '';
    }

    // 仅过滤角标按钮与操作图标文本
    if (el.matches?.('.citation-marker, sup, button')) {
      const text = (el.textContent || '').trim();
      if (/^\[?\s*(\d+[\s,\-–—·]*)+\s*\]?$/.test(text) || /^[\d,\s·]+$/.test(text)) {
        return '';
      }
      if (['more_horiz', 'expand_more', 'expand_less', 'content_copy', 'keep_pin', 'chat_bubble', 'thumb_up', 'thumb_down'].includes(text)) {
        return '';
      }
    }

    if (el.hasAttribute?.('data-nlm-math-replaced')) return el.textContent;

    function getChildren(ctx = listContext) {
      let res = '';
      for (const child of el.childNodes) res += serializeNodeToMarkdown(child, ctx);
      return res;
    }

    // 标题检测：同时支持 h1-h6 与带有 role="heading" / aria-level 的语义化节点
    const role = el.getAttribute?.('role');
    const ariaLevel = el.getAttribute?.('aria-level');
    if (tag.match(/^h[1-6]$/) || role === 'heading' || (el.className && typeof el.className === 'string' && el.className.includes('heading') && !el.className.includes('header'))) {
      const level = parseInt(ariaLevel || (tag.match(/^h[1-6]$/) ? tag[1] : '3'), 10) || 3;
      const hashes = '#'.repeat(Math.min(6, Math.max(1, level)));
      return `\n\n${hashes} ${getChildren().trim()}\n\n`;
    }

    // 列表容器检测
    if (tag === 'ul' || tag === 'ol' || role === 'list') {
      return handleListSerialization(el, tag === 'ol' ? 'ol' : 'ul', listContext);
    }

    // 列表项检测
    if (tag === 'li' || role === 'listitem') {
      const indent = '  '.repeat(listContext.depth || 0);
      const bullet = listContext.type === 'ol' ? `${listContext.index || 1}. ` : '* ';
      const inner = getChildren({ ...listContext, type: null }).trim();
      return `${indent}${bullet}${inner}\n`;
    }

    switch (tag) {
      case 'p':
      case 'div': {
        const inner = getChildren().trim();
        return inner ? `\n\n${inner}\n\n` : '';
      }
      case 'br': return '\n';
      case 'hr': return '\n\n---\n\n';
      case 'strong': case 'b': {
        const inner = getChildren();
        const trimmed = inner.trim();
        if (!trimmed) return inner;
        const leading = inner.match(/^\s*/)[0];
        const trailing = inner.match(/\s*$/)[0];
        return `${leading}**${trimmed}**${trailing}`;
      }
      case 'em': case 'i': {
        const inner = getChildren();
        const trimmed = inner.trim();
        if (!trimmed) return inner;
        const leading = inner.match(/^\s*/)[0];
        const trailing = inner.match(/\s*$/)[0];
        return `${leading}*${trimmed}*${trailing}`;
      }
      case 'code':
        return el.closest('pre') ? getChildren() : `\`${getChildren()}\``;
      case 'pre':
        return `\n\n\`\`\`\n${getChildren().trim()}\n\`\`\`\n\n`;
      case 'blockquote': {
        const lines = getChildren().trim().split('\n').map(l => `> ${l}`).join('\n');
        return `\n\n${lines}\n\n`;
      }
      case 'a': {
        const href = el.getAttribute('href');
        const inner = getChildren().trim();
        return href ? `[${inner}](${href})` : inner;
      }
      default:
        return getChildren();
    }
  }

  /**
   * 核心转译逻辑：将包含公式与排版的 DOM 节点转译为适合剪贴板的 Markdown 和 html
   */
  function transformElementForClipboard(rootElement) {
    // 步骤 1：克隆母树并执行一次性全局深度去噪（省去重复克隆与重复遍历）
    const baseCleanFrag = rootElement.cloneNode(true);
    cleanUiGarbage(baseCleanFrag);

    // 步骤 2：由干净母树分叉为富文本 HTML 轨与纯文本 Markdown 轨
    const htmlFrag = baseCleanFrag.cloneNode(true);
    const textFrag = baseCleanFrag;

    let effectiveFormat = currentFormat;
    if (effectiveFormat === 'no-dollar') effectiveFormat = 'latex';
    if (effectiveFormat === 'word-hybrid') effectiveFormat = 'latex';

    const originalFormat = currentFormat;
    currentFormat = effectiveFormat;
    let htmlPlaceholders = {};

    // 步骤 3：统一由现代 replaceFormulasWithLatex 调度双轨公式转译（彻底消除历史遗留旧函数）
    if (effectiveFormat === 'mathml') {
      htmlPlaceholders = replaceFormulasWithLatex(htmlFrag, { isHtmlClipboard: true });
      replaceFormulasWithLatex(textFrag, { forceLatex: true });
    } else {
      replaceFormulasWithLatex(htmlFrag, { forceLatex: effectiveFormat === 'latex' });
      replaceFormulasWithLatex(textFrag, { forceLatex: effectiveFormat === 'latex' });
    }
    currentFormat = originalFormat;

    const htmlWrapper = document.createElement('div');
    htmlWrapper.setAttribute('xmlns:mml', MATHML_NS);
    htmlWrapper.appendChild(htmlFrag);
    if (effectiveFormat === 'latex') {
      htmlWrapper.querySelectorAll('sup, [data-citation], .citation, .source-annotation').forEach(el => el.remove());
    }

    let htmlContent = htmlWrapper.innerHTML;
    
    // 如果是 MathML (Word) 格式，处理 Markdown 语法
    if (effectiveFormat === 'mathml') {
      htmlContent = htmlContent
        .replace(/[·\s]*\*\*([步S][骤t][ep]?\s?\d+[:：][^*]*)\*\*/g, '<br><b>$1</b> ')
        .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
    }

    for (const [ph, mmlObj] of Object.entries(htmlPlaceholders)) {
      let val;
      if (typeof mmlObj === 'object') {
        val = mmlObj.html || mmlObj.text;
        if (typeof val === 'string') {
          val = val.replace(/&#x([0-9A-Fa-f]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
        }
      } else {
        val = mmlObj;
      }
      htmlContent = htmlContent.replace(ph, () => val);
    }

    if (effectiveFormat === 'mathml') {
      htmlContent = wrapMathMLForWordHtml(htmlContent);
    }

    // 步骤 4：核心转换：使用结构化序列化器提取 Markdown，确保标题、加粗、列表、分割线完好无损
    let text = serializeNodeToMarkdown(textFrag);

    for (const [ph, mmlObj] of Object.entries(htmlPlaceholders)) {
      const val = (typeof mmlObj === 'object') ? (mmlObj.text || mmlObj.html) : mmlObj;
      text = text.replace(ph, () => val);
    }

    // 步骤 5：收敛空白字符与规范换行
    text = cleanExtractedText(text);

    return { text, html: htmlContent };
  }

  function transformRangeForClipboard(range) {
    if (!range) return { text: '', html: '' };

    const container = range.commonAncestorContainer;
    const parent = container.nodeType === Node.ELEMENT_NODE ? container : container.parentElement;
    const markedElements = [];
    if (parent) {
      parent.querySelectorAll('.katex, .katex-error, [data-math], mjx-container, .MathJax, math').forEach(el => {
        if (range.intersectsNode(el)) {
          const latex = extractLatex(el);
          if (latex) {
            el.setAttribute('data-nlm-latex', latex);
            markedElements.push({ el, attr: 'data-nlm-latex' });
          }
          if (isDisplayMode(el)) {
            el.setAttribute('data-nlm-display', 'block');
            markedElements.push({ el, attr: 'data-nlm-display' });
          }
        }
      });
    }

    const fragment = range.cloneContents();

    // 立即无痕擦除真实 DOM 上的临时标记，避免对 SPA/Angular 造成任何副作用
    if (markedElements.length > 0) {
      for (const item of markedElements) {
        try { item.el.removeAttribute(item.attr); } catch (e) {}
      }
    }

    return transformElementForClipboard(fragment);
  }

  async function handleCopyFromRange(range) {
    try {
      const { text, html } = transformRangeForClipboard(range);
      return await copyToClipboard(text, html);
    } catch (e) {
      console.error('[NLM] 选区复制失败:', e);
      return false;
    }
  }

  function extractMarkdownFromRange(range) {
    try {
      const { text } = transformRangeForClipboard(range);
      return text || '';
    } catch (e) {
      console.error('[NLM] 提取选区 Markdown 失败:', e);
      return range ? range.toString() : '';
    }
  }

  async function handleCopyFromElement(element) {
    try {
      const { text, html } = transformElementForClipboard(element);
      return await copyToClipboard(text, html);
    } catch (e) {
      console.error('[NLM] 复制失败:', e);
      return false;
    }
  }

  function handleCopy(event) {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;

    const active = document.activeElement;
    if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable)) {
      return;
    }

    const range = sel.getRangeAt(0);
    const { text, html } = transformRangeForClipboard(range);
    if (!text && !html) return;

    event.preventDefault();
    event.stopPropagation();

    if (event.clipboardData) {
      if (text) event.clipboardData.setData('text/plain', text);
      if (html) {
        const finalHtml = wrapMathMLForWordHtml(html);
        event.clipboardData.setData('text/html', finalHtml);
      }
    }
  }

  async function init() {
    if (isInitialized) return;
    
    const savedFormat = await NLM.Storage.get('formulaCopyFormat');
    if (savedFormat) {
      currentFormat = savedFormat;
    }
    
    NLM.Storage.onChange((changes, area) => { 
      if (area === 'sync' && changes.formulaCopyFormat) {
        currentFormat = changes.formulaCopyFormat.newValue || 'latex';
      } 
    });

    document.addEventListener('click', handleClick, true);
    document.addEventListener('copy', handleCopy, true);
    isInitialized = true;
  }

  function destroy() {
    document.removeEventListener('click', handleClick, true);
    document.removeEventListener('copy', handleCopy, true);
    isInitialized = false;
  }

  return { 
    init, 
    destroy,
    handleCopyFromElement,
    handleCopyFromRange,
    extractMarkdownFromRange,
    transformRangeForClipboard,
    transformElementForClipboard,
    extractLatex, 
    formatMultiLineLatex,
    replaceFormulasWithLatex,
    convertMathmlToLatex,
    extractVisibleMathText,
    FormulaNormalizer,
    cleanExtractedText
  };
})();

NLM.FormulaNormalizer = NLM.FormulaCopy.FormulaNormalizer;

/**
 * ==========================================
 * NLM Enhancer 公式处理核心 v2.0 (双轨重构中)
 * 采用 流水线架构：DOM -> 适配器 -> Clean LaTeX (IR) -> 归一化 -> 转换器 -> 输出
 * ==========================================
 */
NLM.FormulaV2 = (() => {
  const LOG = '[NLM Enhancer FormulaV2]';
  const USE_V2_ENGINE = true; // 灰度发布开关：已开启实盘测试

  // 1. 适配器层 (Input Adapters)
  const Adapters = {
    metadata: {
      canHandle: (node) => {
        if (node.hasAttribute('data-nlm-latex')) return true;
        const container = node.closest('.katex, .katex-error, .MathJax, mjx-container, [data-math], math, .math-inline, .math-block') || node;
        return !!(container.getAttribute('data-math') || container.getAttribute('data-latex') ||
                 container.querySelector('[data-math]') || container.querySelector('[data-latex]') ||
                 container.classList?.contains('katex-error') || container.querySelector('.katex-error') ||
                 Array.from(container.querySelectorAll('*')).some(n => n.localName === 'annotation'));
      },
      extract: (node) => {
        if (node.hasAttribute('data-nlm-latex')) return node.getAttribute('data-nlm-latex');
        const container = node.closest('.katex, .katex-error, .MathJax, mjx-container, [data-math], math, .math-inline, .math-block') || node;
        const attrLatex = container.getAttribute('data-math') || container.getAttribute('data-latex') ||
                          container.querySelector('[data-math]')?.getAttribute('data-math') ||
                          container.querySelector('[data-latex]')?.getAttribute('data-latex');
        if (attrLatex) return attrLatex;
        const errEl = container.classList?.contains('katex-error') ? container : container.querySelector?.('.katex-error');
        if (errEl && errEl.textContent) {
          return errEl.textContent.trim();
        }
        const ann = Array.from(container.querySelectorAll('*')).find(n => {
          if (n.localName !== 'annotation') return false;
          const enc = n.getAttribute('encoding') || '';
          return enc.includes('tex') || enc.includes('latex') || !enc;
        });
        return ann ? ann.textContent?.trim() : null;
      }
    },
    mathjax: {
      canHandle: (node) => {
        const container = node.closest('mjx-container') || (node.localName === 'mjx-container' ? node : node.querySelector('mjx-container'));
        return !!container;
      },
      extract: (node) => {
        const container = node.closest('mjx-container') || (node.localName === 'mjx-container' ? node : node.querySelector('mjx-container'));
        const script = container.querySelector('script[type^="math/tex"]');
        if (script?.textContent) return script.textContent.trim();
        const assist = container.querySelector('[aria-label]');
        if (assist) {
          const label = assist.getAttribute('aria-label');
          if (label && (label.includes('\\') || label.includes('^'))) return label;
        }
        return null;
      }
    },
    mathml: {
      canHandle: (node) => {
        const container = node.closest('math') || (node.localName === 'math' ? node : node.querySelector('math'));
        return !!container;
      },
      extract: (node) => {
        const container = node.closest('math') || (node.localName === 'math' ? node : node.querySelector('math'));
        if (!container) return null;
        // 借用 V1 的 convertMathmlToLatex 函数
        try {
          const parsed = NLM.FormulaCopy.convertMathmlToLatex ? NLM.FormulaCopy.convertMathmlToLatex(container) : null;
          return (parsed && parsed.length > 1) ? parsed : null;
        } catch (e) { return null; }
      }
    },
    katex: {
      canHandle: (node) => {
        const container = node.closest('.katex-html') || node.querySelector('.katex-html') || node.closest('.katex');
        return !!container;
      },
      extract: (node) => {
        const container = node.closest('.katex-html') || node.querySelector('.katex-html');
        if (!container) return null;
        try {
          const visibleText = NLM.FormulaCopy.extractVisibleMathText ? NLM.FormulaCopy.extractVisibleMathText(container) : null;
          return visibleText || null;
        } catch (e) { return null; }
      }
    }
  };

  // 2. 归一化层 (Normalizer) - 复用 FormulaNormalizer 单一事实源 (DRY 核心原则)
  const Normalizer = NLM.FormulaCopy?.FormulaNormalizer || NLM.FormulaNormalizer || {
    clean: (rawLatex) => rawLatex
  };

  // 3. 转换器层 (Output Transformers)
  const MATHML_NS = 'http://www.w3.org/1998/Math/MathML';

  const Transformers = {
    latex: (cleanLatex, isBlock) => {
      let block = isBlock;
      if (!block && (/\\begin\{(align|alignat|cases|dcases|gather|matrix|pmatrix|bmatrix|vmatrix|Vmatrix|split|equation)\}/.test(cleanLatex) || /\\tag\*?\{/.test(cleanLatex))) {
        block = true;
      }
      const wrappedBlock = `\\[${cleanLatex}\\]`;
      return { text: block ? wrappedBlock : `$${cleanLatex}$`, html: null };
    },
    notion: (cleanLatex, isBlock) => {
      return { text: `$$${cleanLatex}$$`, html: null };
    },
    'no-dollar': (cleanLatex, isBlock) => {
      return { text: cleanLatex, html: null };
    },
    mathml: (cleanLatex, isBlock) => {
      // 使用 TeMML 将 LaTeX 转换为原生 MathML
      const temmlObj = typeof temml !== 'undefined' ? temml : window.temml;
      if (!temmlObj) return Transformers.latex(cleanLatex, isBlock); // 降级

      let mml = null;
      try {
        mml = temmlObj.renderToString(cleanLatex, { displayMode: isBlock, xml: true, annotate: false, throwOnError: true });
      } catch (e) {
        return Transformers.latex(cleanLatex, isBlock); // 渲染失败时降级
      }

      if (!mml) return Transformers.latex(cleanLatex, isBlock);

      // 处理 Word 兼容的 MathML
      let wordMml = mml;
      try {
        // 清洗零宽字符
        wordMml = wordMml.replace(/[\u2061\u2062\u2063\u2064\u200B]/g, '');
        const parsed = new DOMParser().parseFromString(wordMml, 'application/xml');
        if (parsed.getElementsByTagName('parsererror').length === 0) {
          const root = parsed.documentElement;
          
          // 深度清洗冗余包装
          Array.from(root.querySelectorAll('annotation, annotation-xml')).forEach(a => a.parentNode?.removeChild(a));
          const redundantTags = ['semantics', 'mpadded', 'mstyle', 'mrow'];
          redundantTags.forEach(tagName => {
            Array.from(root.querySelectorAll(tagName)).forEach(node => {
              if (tagName === 'mrow' && node.childNodes.length !== 1) return;
              const fragment = document.createDocumentFragment();
              Array.from(node.childNodes).forEach(c => fragment.appendChild(c));
              node.replaceWith(fragment);
            });
          });

          // 构建带 mml: 前缀的 Word 标准格式
          const output = document.implementation.createDocument(MATHML_NS, 'mml:math', null);
          const outRoot = output.documentElement;
          for (const attr of Array.from(root.attributes)) {
            if (!['class', 'style', 'xmlns'].includes(attr.name)) outRoot.setAttribute(attr.name, attr.value);
          }

          function cloneWithPrefix(doc, node) {
            if (node.nodeType === 3) return doc.createTextNode(node.textContent);
            if (node.nodeType !== 1) return null;
            
            const el = doc.createElementNS(MATHML_NS, 'mml:' + node.localName);
            if (node.localName === 'mover') el.setAttribute('accent', 'true');
            
            for (const attr of Array.from(node.attributes)) {
              if (['class', 'style', 'stretchy', 'mathvariant', 'lspace', 'rspace', 'voffset', 'movablelimits'].includes(attr.name)) continue;
              if (attr.name.startsWith('xmlns')) continue;
              el.setAttribute(attr.name, attr.value);
            }

            for (const child of Array.from(node.childNodes)) {
              const cloned = cloneWithPrefix(doc, child);
              if (cloned) el.appendChild(cloned);
            }
            return el;
          }

          for (const child of Array.from(root.childNodes)) {
            const cloned = cloneWithPrefix(output, child);
            if (cloned) outRoot.appendChild(cloned);
          }

          // 4. 最终序列化与字符纠偏 (保留横杠修复)
          wordMml = new XMLSerializer().serializeToString(outRoot)
            .replace(/[\u0080-\uFFFF]/g, m => '&#x' + m.charCodeAt(0).toString(16).padStart(4, '0').toUpperCase() + ';')
            .replace(/(&#x203E;|&#x0304;|&#x0305;)/g, '&#x00AF;')
            .replace(/(&#x200B;|&#x2061;|&#x2062;|&#x2063;|&#x2064;|&#xFEFF;)/g, ''); 
        }
      } catch (e) {
        // 解析失败保留原始 mml
      }

      // 标准 HTML 剪贴板格式：必须为干净的标准 MathML（<math xmlns="...">），去除 Temml 渲染 class 与 style
      let standardMml = mml
        .replace(/[\u2061\u2062\u2063\u2064\u200B]/g, '')
        .replace(/<math\b([^>]*)>/i, (match, attrs) => {
          let newAttrs = attrs
            .replace(/\s*class="[^"]*"/gi, '')
            .replace(/\s*style="[^"]*"/gi, '');
          if (!newAttrs.includes('xmlns=')) {
            newAttrs = ` xmlns="${MATHML_NS}"` + newAttrs;
          }
          if (isBlock && !newAttrs.includes('display=')) {
            newAttrs = ` display="block"` + newAttrs;
          }
          return `<math${newAttrs}>`;
        })
        .replace(/\s*class="tml-[^"]*"/gi, '')
        .replace(/\s*style="[^"]*"/gi, '')
        .replace(/±/g, '&#x00B1;')
        .replace(/\u2212/g, '-');

      return { text: wordMml, html: standardMml };
    }
  };

  // 4. 引擎控制中枢 (Engine)
  const Engine = {
    isActive: () => USE_V2_ENGINE,
    
    process: (domNode, format, isBlock) => {
      // 遍历寻找能处理该 DOM 的适配器
      let rawLatex = null;
      for (const key in Adapters) {
        if (Adapters[key].canHandle(domNode)) {
          rawLatex = Adapters[key].extract(domNode);
          if (rawLatex) break;
        }
      }

      if (!rawLatex) return null;

      // 归一化为干净的 LaTeX (IR)
      const cleanLatex = Normalizer.clean(rawLatex);
      if (!cleanLatex) return null;

      // 转换为目标格式
      const transformer = Transformers[format] || Transformers.latex;
      return transformer(cleanLatex, isBlock);
    }
  };

  return {
    Engine,
    Adapters,
    Normalizer,
    Transformers
  };
})();

