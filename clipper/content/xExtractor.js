/**
 * GN Clipper - X (Twitter) Post & Thread Extractor & Button Injector
 * 职责：对标 NotebookClipper X 插件体验，在推文操作栏注入“添加到 Gemini Notebook”，提取推文正文与推文串
 */

(() => {
  if (window.top !== window.self) return;

  const LOG = '[GN Clipper X]';

  function extractTweetData(tweetArticle) {
    if (!tweetArticle) return null;

    const authorEl = tweetArticle.querySelector('[data-testid="User-Name"]');
    const author = authorEl ? authorEl.textContent.trim().replace(/\s+/g, ' ') : 'X 用户';

    const textEl = tweetArticle.querySelector('[data-testid="tweetText"]');
    const text = textEl ? textEl.innerText.trim() : '';

    const timeEl = tweetArticle.querySelector('time');
    const time = timeEl ? timeEl.getAttribute('datetime') || timeEl.textContent.trim() : '';

    const linkEl = tweetArticle.querySelector('a[href*="/status/"]');
    const href = linkEl ? linkEl.getAttribute('href') : '';
    const cleanUrl = href ? `https://x.com${href.split('?')[0]}` : window.location.href;

    const md = [
      `# X (Twitter) 推文`,
      `- **作者**: ${author}`,
      `- **链接**: [${cleanUrl}](${cleanUrl})`,
      `- **发布时间**: ${time}`,
      '',
      '## 推文正文',
      text || '（无纯文本）'
    ].join('\n');

    return {
      type: 'x_post',
      title: `[X 推文] ${author.slice(0, 20)}: ${text.slice(0, 30)}...`,
      url: cleanUrl,
      author,
      content: text,
      markdown: md
    };
  }

  function createTweetBtn(onClick) {
    const btn = document.createElement('button');
    btn.className = 'gn-x-injected-btn';
    btn.title = '添加到 Gemini Notebook';
    btn.innerHTML = `<span style="font-size:14px;line-height:1;">📓</span>`;
    btn.style.cssText = `
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 32px;
      height: 32px;
      border-radius: 50%;
      border: none;
      background: transparent;
      cursor: pointer;
      color: #71767b;
      transition: all 0.2s ease;
      vertical-align: middle;
    `;
    btn.onmouseenter = () => {
      btn.style.background = 'rgba(29, 155, 240, 0.1)';
      btn.style.color = '#1d9bf0';
      btn.style.transform = 'scale(1.1)';
    };
    btn.onmouseleave = () => {
      btn.style.background = 'transparent';
      btn.style.color = '#71767b';
      btn.style.transform = 'scale(1)';
    };
    btn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      onClick();
    };
    return btn;
  }

  function injectTweetButtons() {
    const tweets = document.querySelectorAll('article[data-testid="tweet"]');
    tweets.forEach((article) => {
      if (article.querySelector('.gn-x-injected-btn')) return;

      const actionBar = article.querySelector('[role="group"]');
      if (!actionBar) return;

      const btn = createTweetBtn(() => {
        const data = extractTweetData(article);
        if (!data) return;

        if (typeof GNNotebookSelectorModal !== 'undefined') {
          GNNotebookSelectorModal.open(data);
        } else if (typeof NLMBridge !== 'undefined') {
          NLMBridge.findNotebookLMTab().then(tab => {
            if (tab) NLMBridge.sendToNotebookLM(tab.id, data.title, data.markdown);
          });
        }
      });

      actionBar.appendChild(btn);
    });
  }

  // 监听 X SPA 动态加载推文流
  const observer = new MutationObserver(() => {
    injectTweetButtons();
  });

  observer.observe(document.body, { childList: true, subtree: true });
  setTimeout(injectTweetButtons, 1200);

  chrome.runtime.onMessage.addListener((req, sender, sendResponse) => {
    if (req.action === 'GN_EXTRACT_X') {
      const activeTweet = document.querySelector('article[data-testid="tweet"]');
      const data = extractTweetData(activeTweet);
      sendResponse({ success: !!data, data });
    }
  });
})();
