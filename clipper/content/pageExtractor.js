/**
 * GN Clipper - Page Extractor
 * 职责：运行在被剪藏页面中，抽取选中文本或整篇网页的核心正文并净化为 Markdown 格式
 */

(() => {
  function getSelectedText() {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return '';
    return sel.toString().trim();
  }

  function getCleanPageTitle() {
    let title = document.title || '';
    const h1 = document.querySelector('h1');
    if (h1 && h1.innerText.trim().length > 3) {
      title = h1.innerText.trim();
    }
    return title.replace(/[-_|–—]\s*[^-_|–—]+$/, '').trim() || document.title;
  }

  function findArticleRoot() {
    const selectors = [
      'article',
      '[role="main"]',
      'main',
      '.post-content',
      '.article-content',
      '.entry-content',
      '.markdown-body',
      '#content',
      '.content'
    ];

    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el && el.innerText.trim().length > 150) {
        return el;
      }
    }
    return document.body;
  }

  function domToCleanMarkdown(rootEl) {
    const clone = rootEl.cloneNode(true);
    const ignoreSelectors = [
      'nav', 'header', 'footer', 'aside', 'script', 'style', 'noscript',
      'iframe', 'svg', 'button', 'form', '.ad', '.ads', '.advertisement',
      '.sidebar', '.comments', '.comment-section', '.share-box', '.social-share'
    ];
    clone.querySelectorAll(ignoreSelectors.join(',')).forEach(el => el.remove());

    function walk(node) {
      if (node.nodeType === Node.TEXT_NODE) return node.textContent;
      if (node.nodeType !== Node.ELEMENT_NODE) return '';

      const tag = node.tagName.toLowerCase();
      let childText = '';
      for (const child of node.childNodes) {
        childText += walk(child);
      }

      if (tag === 'p' || tag === 'div') return `\n\n${childText.trim()}\n\n`;
      if (tag === 'br') return '\n';
      if (tag.match(/^h[1-6]$/)) return `\n\n${'#'.repeat(parseInt(tag[1]))} ${childText.trim()}\n\n`;
      if (tag === 'strong' || tag === 'b') return `**${childText.trim()}**`;
      if (tag === 'em' || tag === 'i') return `*${childText.trim()}*`;
      if (tag === 'code') return ` \`${childText.trim()}\` `;
      if (tag === 'pre') return `\n\`\`\`\n${childText.trim()}\n\`\`\`\n`;
      if (tag === 'li') return `\n* ${childText.trim()}`;
      if (tag === 'a') {
        const href = node.getAttribute('href');
        return href && href.startsWith('http') ? `[${childText.trim()}](${href})` : childText;
      }

      return childText;
    }

    return walk(clone).replace(/\n{3,}/g, '\n\n').trim();
  }

  function extract() {
    const selected = getSelectedText();
    const title = getCleanPageTitle();
    const url = window.location.href;
    const isSelection = selected.length > 0;

    let bodyContent = isSelection ? selected : domToCleanMarkdown(findArticleRoot());
    const date = new Date().toISOString().slice(0, 10);

    const fullMarkdown = [
      `# ${title}`,
      `> 来源: [${url}](${url})`,
      `> 剪藏日期: ${date}`,
      `> 模式: ${isSelection ? '选中文本' : '全文剪藏'}`,
      '',
      '---',
      '',
      bodyContent
    ].join('\n');

    return {
      title,
      url,
      markdown: fullMarkdown,
      isSelection,
      charCount: bodyContent.length
    };
  }

  // 接收指令
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'GN_EXTRACT_PAGE') {
      try {
        const result = extract();
        sendResponse({ success: true, data: result });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
      return true;
    }

    if (request.action === 'GN_TRIGGER_CLIP') {
      try {
        const result = extract();
        if (typeof GNNotebookSelectorModal !== 'undefined') {
          GNNotebookSelectorModal.open(result);
        }
        sendResponse({ success: true, data: result });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
      return true;
    }
    return true;
  });
})();
