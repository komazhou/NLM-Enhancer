/**
 * GN Clipper - YouTube DOM Sniffer
 * 职责：纯粹的 YouTube 视频嗅探与元数据提取引擎（支持播放列表、频道所有视频与通用备用爬虫）
 */

var GNYoutubeSniffer = (() => {
  function cleanVideoUrl(href) {
    if (!href) return '';
    try {
      const parsed = new URL(href, window.location.origin);
      let videoId = parsed.searchParams.get('v');
      if (!videoId) {
        const match = parsed.pathname.match(/\/(?:embed|shorts|v)\/([a-zA-Z0-9_-]{11})/);
        if (match) videoId = match[1];
      }
      return videoId ? `https://www.youtube.com/watch?v=${videoId}` : '';
    } catch {
      return '';
    }
  }

  function extractVideoId(url) {
    const match = url.match(/[?&]v=([a-zA-Z0-9_-]{11})/);
    if (match) return match[1];
    const shortMatch = url.match(/\/shorts\/([a-zA-Z0-9_-]{11})/);
    return shortMatch ? shortMatch[1] : '';
  }

  function parseRelativeTime(text) {
    if (!text) return Date.now();
    const str = text.trim().toLowerCase();
    const now = Date.now();
    const numMatch = str.match(/\d+/);
    const n = numMatch ? parseInt(numMatch[0], 10) : 1;

    if (str.includes('秒') || str.includes('second')) return now - n * 1000;
    if (str.includes('分') || str.includes('minute')) return now - n * 60 * 1000;
    if (str.includes('小时') || str.includes('hour')) return now - n * 3600 * 1000;
    if (str.includes('天') || str.includes('day')) return now - n * 86400 * 1000;
    if (str.includes('周') || str.includes('星期') || str.includes('week')) return now - n * 7 * 86400 * 1000;
    if (str.includes('月') || str.includes('month')) return now - n * 30 * 86400 * 1000;
    if (str.includes('年') || str.includes('year')) return now - n * 365 * 86400 * 1000;
    return now;
  }

  function findVideoLinkInCard(card) {
    if (!card) return '';
    const titleA = card.querySelector('a#video-title-link, a#video-title, a.yt-lockup-metadata-view-model-wiz__title, h3 a');
    if (titleA?.getAttribute('href')) return titleA.getAttribute('href');
    const thumbA = card.querySelector('a#thumbnail, a[href*="/watch?v="], a[href*="/shorts/"]');
    if (thumbA?.getAttribute('href')) return thumbA.getAttribute('href');
    const anyA = card.querySelector('a[href*="watch"]');
    return anyA?.getAttribute('href') || '';
  }

  function findVideoTitleInCard(card, fallback = '') {
    if (!card) return fallback;
    const titleEl = card.querySelector('#video-title, #video-title-link, h3, .yt-lockup-metadata-view-model-wiz__title, [class*="title"]');
    if (titleEl) {
      const attrTitle = titleEl.getAttribute('title') || titleEl.getAttribute('aria-label');
      if (attrTitle?.trim()) return attrTitle.trim();
      if (titleEl.textContent?.trim()) return titleEl.textContent.trim();
    }
    const linkWithTitle = card.querySelector('a[title], a[aria-label]');
    if (linkWithTitle) {
      const t = linkWithTitle.getAttribute('title') || linkWithTitle.getAttribute('aria-label');
      if (t?.trim()) return t.trim();
    }
    return fallback;
  }

  function sniffPlaylistVideos() {
    const items = document.querySelectorAll('ytd-playlist-video-renderer');
    const results = [];

    items.forEach((item, idx) => {
      const href = findVideoLinkInCard(item);
      const cleanUrl = cleanVideoUrl(href);
      if (!cleanUrl) return;

      const videoId = extractVideoId(cleanUrl);
      const title = findVideoTitleInCard(item, `视频 #${idx + 1}`);
      const timeEl = item.querySelector('ytd-thumbnail-overlay-time-status-renderer span#text, span.ytd-thumbnail-overlay-time-status-renderer');
      const duration = timeEl ? timeEl.textContent.trim() : '';

      results.push({
        id: videoId,
        url: cleanUrl,
        title: title.replace(/\s+/g, ' '),
        author: '',
        duration,
        relativeTime: '',
        timestamp: Date.now() - idx * 10000,
        thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        index: idx + 1
      });
    });

    return results;
  }

  function sniffChannelVideos() {
    const items = document.querySelectorAll(
      'ytd-rich-item-renderer, ytd-grid-video-renderer, yt-lockup-view-model, .yt-lockup-view-model-wiz'
    );
    const results = [];

    items.forEach((item, idx) => {
      const href = findVideoLinkInCard(item);
      const cleanUrl = cleanVideoUrl(href);
      if (!cleanUrl) return;

      const videoId = extractVideoId(cleanUrl);
      const title = findVideoTitleInCard(item, `视频 #${idx + 1}`);
      const durationEl = item.querySelector('ytd-thumbnail-overlay-time-status-renderer span#text, span.ytd-thumbnail-overlay-time-status-renderer, [class*="time-status"]');
      const duration = durationEl ? durationEl.textContent.trim() : '';

      const metaSpans = item.querySelectorAll('#metadata-line span, .yt-content-metadata-view-model-wiz span, [class*="metadata"] span');
      let relativeTime = '';
      metaSpans.forEach(s => {
        const txt = s.textContent.trim();
        if (txt.includes('前') || txt.includes('ago')) relativeTime = txt;
      });

      results.push({
        id: videoId,
        url: cleanUrl,
        title: title.replace(/\s+/g, ' '),
        author: '',
        duration,
        relativeTime,
        timestamp: parseRelativeTime(relativeTime) - idx,
        thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        index: idx + 1
      });
    });

    return results;
  }

  function sniffUniversalFallback() {
    const links = document.querySelectorAll('a[href*="/watch?v="], a[href*="/shorts/"]');
    const results = [];
    const seen = new Set();

    links.forEach((a) => {
      const href = a.getAttribute('href');
      const cleanUrl = cleanVideoUrl(href);
      if (!cleanUrl) return;
      const videoId = extractVideoId(cleanUrl);
      if (!videoId || seen.has(videoId)) return;

      if (window.location.pathname.startsWith('/watch')) {
        const curId = new URLSearchParams(window.location.search).get('v');
        if (curId && curId === videoId) return;
      }

      seen.add(videoId);
      const card = a.closest(
        'ytd-rich-item-renderer, ytd-playlist-video-renderer, ytd-grid-video-renderer, ' +
        'ytd-compact-video-renderer, yt-lockup-view-model, ytd-video-renderer, [role="listitem"]'
      ) || a.parentElement;

      const title = findVideoTitleInCard(card, a.textContent.trim() || a.getAttribute('title') || `视频 #${results.length + 1}`);
      const timeEl = card?.querySelector('[class*="time-status"], [class*="badge"], ytd-thumbnail-overlay-time-status-renderer');
      const duration = timeEl ? timeEl.textContent.trim() : '';

      const metaSpans = card ? card.querySelectorAll('#metadata-line span, [class*="metadata"] span') : [];
      let relativeTime = '';
      metaSpans.forEach(s => {
        const txt = s.textContent.trim();
        if (txt.includes('前') || txt.includes('ago')) relativeTime = txt;
      });

      results.push({
        id: videoId,
        url: cleanUrl,
        title: title.replace(/\s+/g, ' ').slice(0, 150),
        author: '',
        duration,
        relativeTime,
        timestamp: parseRelativeTime(relativeTime) - results.length,
        thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        index: results.length + 1
      });
    });

    return results;
  }

  function sniffAllVideos() {
    const list1 = sniffPlaylistVideos();
    const list2 = sniffChannelVideos();
    let combined = [...list1, ...list2];

    // 如果语义卡片未抓到足够视频，触发全页面兜底链接爬虫
    if (combined.length < 2) {
      const fallbackList = sniffUniversalFallback();
      combined = [...combined, ...fallbackList];
    }

    const seen = new Set();
    const unique = [];
    for (const v of combined) {
      if (!seen.has(v.id)) {
        seen.add(v.id);
        unique.push(v);
      }
    }
    return unique;
  }

  async function autoScrollToLoad(targetCount = 50, onProgress = null) {
    let currentVideos = sniffAllVideos();
    if (currentVideos.length >= targetCount) return currentVideos;

    let retries = 0;
    const maxRetries = 15;
    let prevHeight = 0;

    while (currentVideos.length < targetCount && retries < maxRetries) {
      const scrollHeight = document.documentElement.scrollHeight;
      window.scrollTo({ top: scrollHeight, behavior: 'smooth' });

      await new Promise(r => setTimeout(r, 900));
      currentVideos = sniffAllVideos();

      if (typeof onProgress === 'function') {
        onProgress(currentVideos.length, targetCount);
      }

      if (document.documentElement.scrollHeight === prevHeight) {
        retries++;
      } else {
        retries = 0;
        prevHeight = document.documentElement.scrollHeight;
      }
    }

    return currentVideos;
  }

  function getPageContextTitle() {
    const titleEl = document.querySelector(
      'ytd-playlist-header-renderer yt-formatted-string.title, ' +
      '#channel-header #text, ' +
      'ytd-channel-name yt-formatted-string, ' +
      'h1.ytd-watch-metadata yt-formatted-string'
    );
    return titleEl ? titleEl.textContent.trim() : document.title.replace(' - YouTube', '');
  }

  return {
    cleanVideoUrl,
    extractVideoId,
    sniffAllVideos,
    autoScrollToLoad,
    getPageContextTitle
  };
})();

if (typeof window !== 'undefined') {
  window.GNYoutubeSniffer = GNYoutubeSniffer;
}
