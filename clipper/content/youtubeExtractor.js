/**
 * GN Clipper - YouTube Extractor
 * 职责：专用于 YouTube 视频页面，提取纯净链接、视频标题、作者频道、描述与字幕 Transcript
 */

(() => {
  function isYouTubeVideo() {
    return window.location.hostname.includes('youtube.com') && window.location.pathname.startsWith('/watch');
  }

  function getCleanVideoUrl() {
    try {
      const parsed = new URL(window.location.href);
      const v = parsed.searchParams.get('v');
      return v ? `https://www.youtube.com/watch?v=${v}` : window.location.href;
    } catch {
      return window.location.href;
    }
  }

  function extractYouTubeData() {
    if (!isYouTubeVideo()) return null;

    const titleEl = document.querySelector('h1.ytd-watch-metadata yt-formatted-string, #title h1');
    const title = titleEl ? titleEl.innerText.trim() : document.title.replace(' - YouTube', '');

    const channelEl = document.querySelector('#channel-name a, ytd-channel-name a');
    const channel = channelEl ? channelEl.innerText.trim() : '';

    const descEl = document.querySelector('#description-inline-expander, ytd-text-inline-expander#description');
    const desc = descEl ? descEl.innerText.trim().slice(0, 1500) : '';

    const cleanUrl = getCleanVideoUrl();

    // 尝试提取字幕段落
    const transcriptSegments = document.querySelectorAll('ytd-transcript-segment-renderer');
    let transcriptText = '';
    if (transcriptSegments.length > 0) {
      const lines = [];
      transcriptSegments.forEach(seg => {
        const time = seg.querySelector('.segment-timestamp')?.innerText?.trim() || '';
        const txt = seg.querySelector('.segment-text')?.innerText?.trim() || '';
        if (txt) lines.push(`[${time}] ${txt}`);
      });
      transcriptText = lines.join('\n');
    }

    const date = new Date().toISOString().slice(0, 10);
    const md = [
      `# YouTube: ${title}`,
      `- **频道**: ${channel}`,
      `- **纯净链接**: [${cleanUrl}](${cleanUrl})`,
      `- **提取日期**: ${date}`,
      '',
      '## 视频概述',
      desc || '无描述',
      '',
      transcriptText ? '## 视频字幕与旁白速记\n' + transcriptText : ''
    ].join('\n');

    return {
      title: `[YouTube] ${title}`,
      url: cleanUrl,
      markdown: md,
      isYouTube: true,
      hasTranscript: transcriptSegments.length > 0
    };
  }

  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'GN_EXTRACT_YOUTUBE') {
      try {
        const data = extractYouTubeData();
        sendResponse({ success: !!data, data });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    }
    return true;
  });
})();
