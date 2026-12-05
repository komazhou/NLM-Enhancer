/**
 * GN Clipper - YouTube In-Page Button Injector (对标 NotebookClipper 原生嵌入体验)
 * 职责：依据官方交互模式，在 4 种 YouTube 页面中精准嵌入对应操作按钮：
 * 1. 视频播放页 (/watch)：位于“喜欢 (Like)”和“分享 (Share)”之间
 * 2. Shorts 短视频页 (/shorts)：位于 Short 旁操作栏顶部，在“赞 (Like)”上方
 * 3. 频道页面 (/@channel)：位于频道标题中的“订阅 (Subscribe)”之后
 * 4. 播放列表页 (/playlist)：位于“全部播放”、“保存”和“分享”旁边
 */

(() => {
  if (window.top !== window.self) return;

  const LOG = '[GN Clipper YouTube]';

  function showActionToast(text, duration = 3000, onClick = null) {
    const oldToast = document.getElementById('gn-yt-action-toast');
    if (oldToast) oldToast.remove();

    const toast = document.createElement('div');
    toast.id = 'gn-yt-action-toast';
    toast.style.cssText = `
      position: fixed;
      top: 64px;
      left: 50%;
      transform: translateX(-50%);
      background: #0f0f0f;
      color: #ffffff;
      border: 1px solid rgba(255, 255, 255, 0.2);
      border-radius: 20px;
      padding: 9px 20px;
      font-size: 13px;
      font-weight: 500;
      box-shadow: 0 8px 30px rgba(0, 0, 0, 0.5);
      z-index: 99999999;
      font-family: Roboto, -apple-system, sans-serif;
      cursor: ${onClick ? 'pointer' : 'default'};
      display: flex;
      align-items: center;
      gap: 8px;
      transition: all 0.2s ease;
    `;
    toast.innerText = text;
    if (onClick) toast.onclick = onClick;
    document.body.appendChild(toast);
    setTimeout(() => { if (toast.isConnected) toast.remove(); }, duration);
  }

  async function handleSingleVideoAdd() {
    const rawUrl = window.location.href;
    const cleanUrl = typeof GNYoutubeSniffer !== 'undefined'
      ? GNYoutubeSniffer.cleanVideoUrl(rawUrl)
      : rawUrl;
    const title = typeof GNYoutubeSniffer !== 'undefined'
      ? GNYoutubeSniffer.getPageContextTitle()
      : document.title.replace(' - YouTube', '');

    if (typeof GNNotebookSelectorModal !== 'undefined') {
      GNNotebookSelectorModal.open({
        type: 'youtube_video',
        title: title || 'YouTube 视频',
        url: cleanUrl,
        isYouTube: true
      });
    } else {
      showActionToast('正在初始化笔记本选择器...');
    }
  }

  async function handleChannelBatchOpen() {
    if (typeof GNYoutubeSniffer === 'undefined') return;
    showActionToast('⌛ 正在获取频道视频列表...');

    const videos = GNYoutubeSniffer.sniffAllVideos();
    const title = GNYoutubeSniffer.getPageContextTitle();

    if (typeof GNNotebookSelectorModal !== 'undefined') {
      GNNotebookSelectorModal.open({
        type: 'youtube_batch',
        items: videos,
        contextTitle: title
      });
    } else if (typeof GNYoutubeBatchModal !== 'undefined') {
      GNYoutubeBatchModal.open(videos, title);
    }
  }

  function handleBatchOpen() {
    handleChannelBatchOpen();
  }

  function createPillBtn(text, iconText, onClick) {
    const btn = document.createElement('button');
    btn.className = 'gn-yt-injected-btn';
    btn.innerHTML = `<span style="font-size:15px;line-height:1;">${iconText}</span> <span>${text}</span>`;
    btn.style.cssText = `
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 36px;
      padding: 0 14px;
      margin: 0 4px;
      font-size: 13px;
      font-weight: 500;
      color: var(--yt-spec-text-primary, #0f0f0f);
      background: var(--yt-spec-badge-chip-background, rgba(0, 0, 0, 0.05));
      border: 1px solid rgba(0, 0, 0, 0.08);
      border-radius: 18px;
      cursor: pointer;
      transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);
      font-family: Roboto, -apple-system, sans-serif;
      vertical-align: middle;
      z-index: 100;
      user-select: none;
      white-space: nowrap;
    `;
    btn.onmouseenter = () => {
      btn.style.background = 'var(--yt-spec-button-chip-background-hover, rgba(0, 0, 0, 0.12))';
      btn.style.transform = 'scale(1.02)';
    };
    btn.onmouseleave = () => {
      btn.style.background = 'var(--yt-spec-badge-chip-background, rgba(0, 0, 0, 0.05))';
      btn.style.transform = 'scale(1)';
    };
    btn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      onClick();
    };
    return btn;
  }

  function createShortsCircleBtn(iconText, titleText, onClick) {
    const wrap = document.createElement('div');
    wrap.className = 'gn-yt-shorts-btn-wrap';
    wrap.style.cssText = `
      display: flex;
      flex-direction: column;
      align-items: center;
      margin-bottom: 12px;
      cursor: pointer;
      user-select: none;
    `;

    const btn = document.createElement('button');
    btn.className = 'gn-yt-shorts-btn';
    btn.title = titleText;
    btn.innerHTML = `<span style="font-size: 20px;">${iconText}</span>`;
    btn.style.cssText = `
      width: 48px;
      height: 48px;
      border-radius: 50%;
      border: none;
      background: rgba(255, 255, 255, 0.2);
      color: #fff;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      backdrop-filter: blur(8px);
      transition: all 0.2s ease;
    `;
    btn.onmouseenter = () => { btn.style.background = 'rgba(255, 255, 255, 0.35)'; btn.style.transform = 'scale(1.08)'; };
    btn.onmouseleave = () => { btn.style.background = 'rgba(255, 255, 255, 0.2)'; btn.style.transform = 'scale(1)'; };

    const label = document.createElement('span');
    label.innerText = 'NotebookLM';
    label.style.cssText = 'color:#fff;font-size:10px;margin-top:4px;text-shadow:0 1px 2px rgba(0,0,0,0.8);';

    wrap.appendChild(btn);
    wrap.appendChild(label);
    wrap.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      onClick();
    };
    return wrap;
  }

  // 1. 视频播放页 (/watch)：插入在“喜欢 (Like)”和“分享 (Share)”之间
  function injectVideoPageButton() {
    if (!window.location.pathname.startsWith('/watch')) return;
    if (document.getElementById('gn-yt-btn-video')) return;

    const likeBtn = document.querySelector(
      'ytd-watch-metadata ytd-segmented-like-dislike-button-renderer, ' +
      '#top-level-buttons-computed ytd-segmented-like-dislike-button-renderer, ' +
      '#top-level-buttons-computed segmented-like-dislike-button-view-model, ' +
      '#segmented-like-button'
    );

    const targetContainer = document.querySelector(
      'ytd-watch-metadata #top-level-buttons-computed, ' +
      '#top-level-buttons-computed, ' +
      'ytd-menu-renderer #top-level-buttons-computed'
    );

    const btn = createPillBtn('添加到 NotebookLM', '📓', handleSingleVideoAdd);
    btn.id = 'gn-yt-btn-video';

    if (likeBtn && likeBtn.parentElement) {
      likeBtn.insertAdjacentElement('afterend', btn);
    } else if (targetContainer) {
      targetContainer.appendChild(btn);
    }
  }

  // 2. Shorts 页面 (/shorts)：位于 Short 旁操作栏顶部，在“赞”上方
  function injectShortsPageButton() {
    if (!window.location.pathname.startsWith('/shorts')) return;
    if (document.getElementById('gn-yt-btn-shorts')) return;

    const activeReel = document.querySelector('ytd-reel-video-renderer[is-active]') || document;
    const likeBtn = activeReel.querySelector('#like-button, [aria-label*="赞"], [aria-label*="Like"]');
    const actionsContainer = activeReel.querySelector('#actions.ytd-reel-video-renderer, ytd-shorts #actions');

    const btn = createShortsCircleBtn('📓', '添加到 NotebookLM', handleSingleVideoAdd);
    btn.id = 'gn-yt-btn-shorts';

    if (likeBtn && likeBtn.parentElement) {
      likeBtn.insertAdjacentElement('beforebegin', btn);
    } else if (actionsContainer) {
      actionsContainer.prepend(btn);
    }
  }

  // 3. 频道页面 (/@channel 或 /channel/)：位于频道标题中的“订阅”之后
  function injectChannelButton() {
    const isChannel = window.location.pathname.includes('/@') || window.location.pathname.includes('/channel/');
    if (!isChannel) return;
    if (document.getElementById('gn-yt-btn-channel')) return;

    const subscribeBtn = document.querySelector(
      '#subscribe-button, ' +
      'ytd-subscribe-button-renderer, ' +
      'ytd-tabbed-page-header #subscribe-button, ' +
      '#channel-header #subscribe-button'
    );

    const headerContainer = document.querySelector(
      'ytd-tabbed-page-header #buttons, ' +
      '#inner-header-container, ' +
      'ytd-c4-tabbed-header-renderer #buttons, ' +
      '#sub-menu ytd-feed-filter-chip-bar-renderer #chips'
    );

    const btn = createPillBtn('Add to Gemini Notebook', '▶️', handleChannelBatchOpen);
    btn.id = 'gn-yt-btn-channel';
    btn.style.marginLeft = '8px';

    if (subscribeBtn && subscribeBtn.parentElement) {
      subscribeBtn.insertAdjacentElement('afterend', btn);
    } else if (headerContainer) {
      headerContainer.appendChild(btn);
    }
  }

  // 4. 播放列表页 (/playlist)：位于“全部播放”、“保存”和“分享”旁边
  function injectPlaylistButton() {
    if (!window.location.pathname.startsWith('/playlist')) return;
    if (document.getElementById('gn-yt-btn-playlist')) return;

    const actionsGroup = document.querySelector(
      'ytd-playlist-header-renderer #top-level-buttons-computed, ' +
      'ytd-playlist-header-renderer #actions, ' +
      'ytd-playlist-header-renderer .metadata-action-bar, ' +
      'ytd-playlist-header-renderer .action-buttons-container, ' +
      'ytd-playlist-header-renderer ytd-menu-renderer, ' +
      'ytd-browse[page-subtype="playlist"] #actions-container'
    );

    if (!actionsGroup) return;

    const btn = createPillBtn('Add to Gemini Notebook', '▶️', handleChannelBatchOpen);
    btn.id = 'gn-yt-btn-playlist';
    actionsGroup.appendChild(btn);
  }

  // 5. 播放页右侧播放列表侧栏
  function injectWatchPagePlaylistButton() {
    if (!window.location.pathname.startsWith('/watch')) return;
    if (document.getElementById('gn-yt-btn-watch-playlist')) return;

    const panelHeader = document.querySelector(
      'ytd-playlist-panel-renderer #header-contents, ' +
      'ytd-playlist-panel-renderer .header'
    );
    if (!panelHeader) return;

    const btn = createPillBtn('批量嗅探列表', '📓', handleBatchOpen);
    btn.id = 'gn-yt-btn-watch-playlist';
    panelHeader.appendChild(btn);
  }

  // 6. 全局右下角常驻悬浮胶囊（在播放列表和频道页面显示）
  function ensureFloatingCapsule() {
    const isBatchPage = window.location.pathname.startsWith('/playlist') ||
      window.location.pathname.includes('/@') ||
      window.location.pathname.includes('/channel/') ||
      window.location.search.includes('list=');

    let capsule = document.getElementById('gn-yt-floating-capsule');
    if (!isBatchPage) {
      if (capsule) capsule.style.display = 'none';
      return;
    }

    if (!capsule) {
      capsule = document.createElement('div');
      capsule.id = 'gn-yt-floating-capsule';
      capsule.title = 'GN Clipper: 嗅探当前页面所有视频并批量导入 NotebookLM';
      capsule.style.cssText = `
        position: fixed;
        bottom: 28px;
        right: 28px;
        z-index: 999999;
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 9px 16px;
        background: #0f0f0f;
        color: #ffffff;
        border: 1px solid rgba(255, 255, 255, 0.2);
        border-radius: 24px;
        box-shadow: 0 4px 18px rgba(0, 0, 0, 0.35);
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);
        user-select: none;
      `;
      capsule.innerHTML = `
        <span style="font-size:16px;">📓</span>
        <span class="capsule-text">批量嗅探视频</span>
        <span class="capsule-count" style="background:#2563eb;color:#fff;border-radius:10px;padding:1px 7px;font-size:11px;display:none;">0</span>
      `;

      capsule.onmouseenter = () => {
        capsule.style.transform = 'translateY(-2px) scale(1.03)';
        capsule.style.background = '#272727';
      };
      capsule.onmouseleave = () => {
        capsule.style.transform = 'translateY(0) scale(1)';
        capsule.style.background = '#0f0f0f';
      };
      capsule.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        handleBatchOpen();
      };
      document.body.appendChild(capsule);
    } else {
      capsule.style.display = 'flex';
    }

    if (typeof GNYoutubeSniffer !== 'undefined') {
      const count = GNYoutubeSniffer.sniffAllVideos().length;
      const countBadge = capsule.querySelector('.capsule-count');
      if (countBadge) {
        if (count > 0) {
          countBadge.innerText = count;
          countBadge.style.display = 'inline-block';
        } else {
          countBadge.style.display = 'none';
        }
      }
    }
  }

  function injectAll() {
    try {
      injectVideoPageButton();
      injectShortsPageButton();
      injectChannelButton();
      injectPlaylistButton();
      injectWatchPagePlaylistButton();
      ensureFloatingCapsule();
    } catch (err) {
      console.warn(LOG, 'Button injection error:', err);
    }
  }

  window.addEventListener('yt-navigate-finish', () => {
    setTimeout(injectAll, 1000);
  });

  let debounceTimer = null;
  const observer = new MutationObserver(() => {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(injectAll, 800);
  });

  observer.observe(document.body, { childList: true, subtree: true });
  setTimeout(injectAll, 1200);

  chrome.runtime.onMessage.addListener((req, sender, sendResponse) => {
    if (req.action === 'GN_OPEN_YOUTUBE_BATCH_MODAL') {
      handleBatchOpen();
      sendResponse({ success: true });
    }
  });
})();
