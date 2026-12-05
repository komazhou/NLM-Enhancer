/**
 * NLM Enhancer - Gemini 来源直达跳转模块
 * 自动识别来源列表中属于 Gemini 对话或外部网页的来源卡片，
 * 在卡片右侧（复选框前）直接插入“在新标签页中打开”按钮，绕过点开抽屉的原生繁琐流程。
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.GeminiSourceJump = (() => {
  const LOG = '[NLM GeminiSourceJump]';

  if (window.self !== window.top) {
    return { init() {}, destroy() {} };
  }

  const OPEN_ICON_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 19H5V5h7V3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7h-2v7zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7z"/></svg>';
  const CACHE_TTL_MS = 60000;

  let isInitialized = false;
  let observer = null;
  let debounceTimer = null;
  let urlCheckTimer = null;
  let currentNotebookId = null;
  let cachedSources = [];
  let lastFetchTime = 0;
  let isFetching = false;

  function getNotebookIdFromUrl() {
    const match = window.location.pathname.match(/\/notebook\/([a-zA-Z0-9_-]+)/);
    return match ? match[1] : null;
  }

  function normalizeTitle(title) {
    if (!title) return '';
    let t = title.trim();
    if (NLM.SourceTagManager && typeof NLM.SourceTagManager.stripAllTagsFromTitle === 'function') {
      t = NLM.SourceTagManager.stripAllTagsFromTitle(t);
    } else {
      t = t.replace(/^((?:\s*(?:\[[^\]]+\]|【[^】]+】|#[^\s_]+)\s*)+)/, '').trim();
    }
    return t.toLowerCase().replace(/\s+/g, ' ');
  }

  async function fetchSources(notebookId, force = false) {
    if (!notebookId || isFetching) return cachedSources;
    const now = Date.now();
    if (!force && currentNotebookId === notebookId && cachedSources.length > 0 && (now - lastFetchTime < CACHE_TTL_MS)) {
      return cachedSources;
    }

    isFetching = true;
    try {
      if (NLM.Rpc && typeof NLM.Rpc.getNotebookSources === 'function') {
        const list = await NLM.Rpc.getNotebookSources(notebookId);
        if (Array.isArray(list)) {
          cachedSources = list;
          currentNotebookId = notebookId;
          lastFetchTime = now;
        }
      }
    } catch (e) {
      console.warn(LOG, '拉取笔记本来源元数据失败:', e);
    } finally {
      isFetching = false;
    }
    return cachedSources;
  }

  function findMatchingSource(cardTitle, sources) {
    if (!cardTitle || !Array.isArray(sources) || sources.length === 0) return null;
    const cleanCard = normalizeTitle(cardTitle);
    const rawCard = cardTitle.trim().toLowerCase();

    // 1. 完全一致匹配
    let match = sources.find(s => (s.title || '').trim().toLowerCase() === rawCard);
    if (match) return match;

    // 2. 去除标签后的标准标题匹配
    match = sources.find(s => normalizeTitle(s.title) === cleanCard);
    if (match) return match;

    // 3. 截断或省略号前缀模糊匹配
    const prefix = cleanCard.replace(/\.{2,}$/, '').replace(/…$/, '').trim();
    if (prefix.length >= 4) {
      match = sources.find(s => {
        const norm = normalizeTitle(s.title);
        return norm.startsWith(prefix) || prefix.startsWith(norm);
      });
      if (match) return match;
    }

    return null;
  }

  function createJumpButton(targetUrl, isGemini) {
    const btn = document.createElement('a');
    btn.className = 'nlm-gemini-source-jump';
    btn.href = targetUrl;
    btn.target = '_blank';
    btn.rel = 'noopener noreferrer';

    const defaultTitle = isGemini ? '在 Gemini 中打开对话' : '在新标签页中打开原始链接';
    const i18nKey = isGemini ? 'geminiOpenSourceChat' : 'geminiOpenExternalLink';
    const tooltipText = (NLM.i18n && typeof NLM.i18n.get === 'function') ? (NLM.i18n.get(i18nKey) || defaultTitle) : defaultTitle;

    btn.title = tooltipText;
    btn.setAttribute('aria-label', tooltipText);
    btn.innerHTML = OPEN_ICON_SVG;

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      e.stopImmediatePropagation();
    });

    return btn;
  }

  function mountButtonOnCard(card, source) {
    const targetUrl = source.geminiUrl || (source.isGeminiChat && source.geminiConvId ? `https://gemini.google.com/app/${source.geminiConvId}` : null) || source.webUrl;
    if (!targetUrl) return;

    const existingBtn = card.querySelector('.nlm-gemini-source-jump');
    if (existingBtn) {
      if (card.dataset.nlmJumpUrl === targetUrl) return;
      existingBtn.remove();
    }

    const btn = createJumpButton(targetUrl, source.isGeminiChat || Boolean(source.geminiUrl));
    card.dataset.nlmJumpUrl = targetUrl;

    const checkbox = card.querySelector('mat-checkbox');
    if (checkbox && checkbox.parentElement) {
      checkbox.parentElement.insertBefore(btn, checkbox);
    } else {
      const titleEl = card.querySelector('.source-title, [class*="source-title"], [class*="title"]');
      if (titleEl && titleEl.parentElement) {
        titleEl.parentElement.appendChild(btn);
      } else {
        card.appendChild(btn);
      }
    }
  }

  async function scanAndDecorateCards() {
    const nbId = getNotebookIdFromUrl();
    if (!nbId) return;

    if (nbId !== currentNotebookId) {
      cachedSources = [];
      currentNotebookId = nbId;
      lastFetchTime = 0;
    }

    const panel = NLM.SourceDOM?.findPanelContainer ? NLM.SourceDOM.findPanelContainer() : document.querySelector('aside, .source-panel');
    if (!panel) return;

    const cards = NLM.SourceDOM?.findSourceItems ? NLM.SourceDOM.findSourceItems(panel) : Array.from(panel.querySelectorAll('.single-source-container, mat-list-item'));
    if (cards.length === 0) return;

    const sources = await fetchSources(nbId);
    if (!sources || sources.length === 0) return;

    cards.forEach(card => {
      const cardTitle = NLM.SourceDOM?.extractSourceTitle ? NLM.SourceDOM.extractSourceTitle(card) : (card.textContent || '').trim();
      const matched = findMatchingSource(cardTitle, sources);
      if (matched && (matched.isGeminiChat || matched.geminiUrl || matched.webUrl)) {
        mountButtonOnCard(card, matched);
      }
    });
  }

  function scheduleScan(delay = 150) {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      if (isInitialized) scanAndDecorateCards();
    }, delay);
  }

  function init() {
    if (isInitialized) return;
    isInitialized = true;

    scheduleScan(300);

    observer = new MutationObserver(() => {
      scheduleScan(150);
    });
    observer.observe(document.body, { childList: true, subtree: true });

    let lastPath = window.location.pathname;
    urlCheckTimer = setInterval(() => {
      if (window.location.pathname !== lastPath) {
        lastPath = window.location.pathname;
        currentNotebookId = null;
        cachedSources = [];
        scheduleScan(300);
      }
    }, 1000);
  }

  function destroy() {
    isInitialized = false;
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (urlCheckTimer) {
      clearInterval(urlCheckTimer);
      urlCheckTimer = null;
    }
    document.querySelectorAll('.nlm-gemini-source-jump').forEach(el => el.remove());
    document.querySelectorAll('[data-nlm-jump-url]').forEach(el => {
      delete el.dataset.nlmJumpUrl;
    });
  }

  return {
    init,
    destroy,
    scanAndDecorateCards,
    fetchSources
  };
})();
