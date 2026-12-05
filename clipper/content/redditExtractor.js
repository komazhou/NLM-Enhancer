/**
 * GN Clipper - Reddit Post Extractor & Button Injector
 * 职责：对标 NotebookClipper Reddit 剪藏体验，在 Reddit 帖子操作栏注入按钮并提取正文与评论
 */

(() => {
  if (window.top !== window.self) return;

  function extractRedditPost(postEl) {
    const post = postEl || document.querySelector('shreddit-post, div.Post');
    if (!post) return null;

    const title = post.getAttribute('post-title') ||
      post.querySelector('h1, h2, [slot="title"]')?.textContent?.trim() ||
      document.title.replace(' : r/', ' - ');

    const author = post.getAttribute('author') ||
      post.querySelector('a[href*="/user/"]')?.textContent?.trim() ||
      'Reddit 用户';

    const contentEl = post.querySelector('[slot="text-body"], .text-neutral-content, div[data-click-id="text"]');
    const content = contentEl ? contentEl.innerText.trim() : '';

    const cleanUrl = window.location.href.split('?')[0];

    const md = [
      `# Reddit: ${title}`,
      `- **作者**: u/${author}`,
      `- **链接**: [${cleanUrl}](${cleanUrl})`,
      '',
      '## 帖子正文',
      content || '（链接/图片/视频帖，无主体纯文本）'
    ].join('\n');

    return {
      type: 'reddit_post',
      title: `[Reddit] ${title.slice(0, 40)}`,
      url: cleanUrl,
      author,
      content,
      markdown: md
    };
  }

  function createRedditBtn(onClick) {
    const btn = document.createElement('button');
    btn.className = 'gn-reddit-injected-btn';
    btn.title = '添加到 Gemini Notebook';
    btn.innerHTML = `<span style="font-size:14px;line-height:1;">📓</span> <span style="font-size:12px;font-weight:600;">Notebook</span>`;
    btn.style.cssText = `
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 4px 10px;
      margin: 0 4px;
      border-radius: 16px;
      border: 1px solid rgba(0,0,0,0.1);
      background: #f2f4f5;
      color: #0f1a1c;
      cursor: pointer;
      font-family: -apple-system, BlinkMacSystemFont, sans-serif;
      transition: all 0.15s ease;
      vertical-align: middle;
    `;
    btn.onmouseenter = () => { btn.style.background = '#e2e7e9'; btn.style.transform = 'scale(1.03)'; };
    btn.onmouseleave = () => { btn.style.background = '#f2f4f5'; btn.style.transform = 'scale(1)'; };
    btn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      onClick();
    };
    return btn;
  }

  function injectRedditButtons() {
    const actionBars = document.querySelectorAll(
      'shreddit-post [slot="action-row"], shreddit-post-overflow-menu, div[data-click-id="comments"]'
    );
    actionBars.forEach((bar) => {
      if (bar.parentElement?.querySelector('.gn-reddit-injected-btn')) return;

      const post = bar.closest('shreddit-post, div.Post') || document;
      const btn = createRedditBtn(() => {
        const data = extractRedditPost(post);
        if (!data) return;

        if (typeof GNNotebookSelectorModal !== 'undefined') {
          GNNotebookSelectorModal.open(data);
        } else if (typeof NLMBridge !== 'undefined') {
          NLMBridge.findNotebookLMTab().then(tab => {
            if (tab) NLMBridge.sendToNotebookLM(tab.id, data.title, data.markdown);
          });
        }
      });

      bar.insertAdjacentElement('afterend', btn);
    });
  }

  const observer = new MutationObserver(() => injectRedditButtons());
  observer.observe(document.body, { childList: true, subtree: true });
  setTimeout(injectRedditButtons, 1200);

  chrome.runtime.onMessage.addListener((req, sender, sendResponse) => {
    if (req.action === 'GN_EXTRACT_REDDIT') {
      const data = extractRedditPost();
      sendResponse({ success: !!data, data });
    }
  });
})();
