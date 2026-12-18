/**
 * NLM Enhancer - Gemini 交接锚点本地缓存与侧边栏历史检索 (NLM.GeminiHandoffStore)
 * 职责：
 * 1. 将归档/收尾交接锚点持久化到 chrome.storage.local，支持按项目/标题/内容快速检索；
 * 2. 提供侧边栏历史对话兜底检索（未命中本地交接缓存时，定位历史对话并支持无刷新跳转）。
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.GeminiHandoffStore = (() => {
  if (window.self !== window.top) {
    return {};
  }

  const STORAGE_KEY = 'nlm_handoff_cache_v1';
  const MAX_ITEMS = 60;

  async function listHandoffs() {
    try {
      const res = await chrome.storage.local.get(STORAGE_KEY);
      const list = Array.isArray(res?.[STORAGE_KEY]) ? res[STORAGE_KEY] : [];
      return list.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
    } catch (_) {
      return [];
    }
  }

  async function saveHandoff(entry) {
    const cleanText = String(entry?.handoffText || '').trim();
    if (!cleanText) return false;

    const record = {
      id: entry.convId ? `conv_${entry.convId}` : `h_${Date.now()}`,
      convId: String(entry.convId || '').replace(/^c_/, '').trim(),
      title: String(entry.title || '未命名交接').trim(),
      projectTag: String(entry.projectTag || '').trim(),
      moduleTag: String(entry.moduleTag || '').trim(),
      notebookId: String(entry.notebookId || '').trim(),
      notebookTitle: String(entry.notebookTitle || '').trim(),
      mode: entry.mode === 'markdown' ? 'markdown' : 'native',
      handoffText: cleanText,
      url: String(entry.url || window.location.href),
      savedAt: Date.now()
    };

    try {
      const existing = await listHandoffs();
      const filtered = existing.filter((it) => {
        if (record.convId && it.convId && it.convId === record.convId) return false;
        if (!record.convId && it.title === record.title && it.projectTag === record.projectTag) return false;
        return true;
      });
      filtered.unshift(record);
      await chrome.storage.local.set({ [STORAGE_KEY]: filtered.slice(0, MAX_ITEMS) });
      return true;
    } catch (_) {
      return false;
    }
  }

  async function removeHandoff(id) {
    if (!id) return false;
    try {
      const existing = await listHandoffs();
      const next = existing.filter((it) => it.id !== id);
      await chrome.storage.local.set({ [STORAGE_KEY]: next });
      return true;
    } catch (_) {
      return false;
    }
  }

  async function searchHandoffs(query = '') {
    const all = await listHandoffs();
    const q = String(query || '').trim().toLowerCase();
    if (!q) return all;

    const tokens = q.split(/\s+/).filter(Boolean);
    return all.filter((it) => {
      const hay = [it.title, it.projectTag, it.moduleTag, it.notebookTitle, it.handoffText]
        .join(' ')
        .toLowerCase();
      return tokens.every((t) => hay.includes(t));
    });
  }

  function cleanSidebarTitle(raw) {
    return String(raw || '')
      .replace(/\b(more_vert|push_pin|pin|keep)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function searchSidebarConversations(query = '') {
    const q = String(query || '').trim().toLowerCase();
    const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
    const links = document.querySelectorAll('a[href*="/app/"]');
    const seen = new Set();
    const results = [];

    for (const el of links) {
      if (el.closest('.nlm-gemini-title-bar, .nlm-arch-overlay, .nlm-continue-overlay')) continue;
      const href = el.getAttribute('href') || '';
      const m = href.match(/\/app\/([a-zA-Z0-9_-]+)/);
      if (!m) continue;
      const convId = m[1];
      if (seen.has(convId)) continue;
      seen.add(convId);

      const title = cleanSidebarTitle(el.getAttribute('title') || el.textContent || '');
      if (!title || title.length < 2) continue;

      if (tokens.length > 0 && !tokens.every((t) => title.toLowerCase().includes(t))) {
        continue;
      }

      results.push({
        convId,
        title,
        url: el.href || `${location.origin}/app/${convId}`,
        element: el
      });
      if (results.length >= 30) break;
    }

    return results;
  }

  function formatShortTime(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return `${mm}-${dd} ${hh}:${mi}`;
  }

  return {
    listHandoffs,
    saveHandoff,
    removeHandoff,
    searchHandoffs,
    searchSidebarConversations,
    formatShortTime
  };
})();
