/**
 * NLM Enhancer - Gemini 新对话「🔗 接续」检索弹窗 (NLM.GeminiContinueModal)
 * 职责：
 * 1. 优先检索本地交接锚点缓存（chrome.storage.local），选中直接预填输入框（不自动发送）；
 * 2. 未命中或无缓存时，兜底检索侧边栏历史对话，选中跳转并 Toast 引导先走归档总结。
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.GeminiContinueModal = (() => {
  if (window.self !== window.top) {
    return { open() {}, close() {} };
  }

  let overlayEl = null;
  let currentShowToast = null;

  function escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function close() {
    if (overlayEl) {
      overlayEl.remove();
      overlayEl = null;
    }
    currentShowToast = null;
  }

  function prefillHandoff(item) {
    const text = String(item?.handoffText || '').trim();
    if (!text) return;
    const toast = currentShowToast;
    close();

    const input = NLM.DOM?.findChatInput?.();
    if (input) {
      NLM.DOM.appendToInput(input, text, '\n\n');
      input.focus?.();
      toast?.('已预填交接锚点到输入框，确认后发送即可接续');
    } else {
      navigator.clipboard?.writeText(text).catch(() => {});
      toast?.('未定位到输入框，已复制交接锚点到剪贴板');
    }
  }

  function jumpToHistoryConversation(item) {
    const toast = currentShowToast;
    close();
    if (item.element && document.body.contains(item.element)) {
      item.element.click();
    } else if (item.url) {
      window.location.href = item.url;
    }
    setTimeout(() => {
      toast?.('已跳转历史对话，建议先点击「📦 归档 → 生成收尾交接」后再接续');
    }, 350);
  }

  function renderHandoffItems(items) {
    const store = NLM.GeminiHandoffStore;
    return items.map((it) => {
      const snippet = it.handoffText.replace(/\s+/g, ' ').slice(0, 96);
      const badgeParts = [it.moduleTag, it.projectTag, it.notebookTitle].filter(Boolean);
      const badges = badgeParts.slice(0, 3)
        .map((b) => `<span class="nlm-cont-tag">${escapeHtml(b)}</span>`)
        .join('');
      const timeStr = store?.formatShortTime?.(it.savedAt) || '';
      return `
        <div class="nlm-cont-item" data-handoff-id="${escapeHtml(it.id)}">
          <div class="nlm-cont-item-main">
            <div class="nlm-cont-item-top">
              <strong class="nlm-cont-item-title">${escapeHtml(it.title)}</strong>
              <span class="nlm-cont-item-time">${escapeHtml(timeStr)}</span>
            </div>
            ${badges ? `<div class="nlm-cont-item-tags">${badges}</div>` : ''}
            <div class="nlm-cont-item-snippet">${escapeHtml(snippet)}</div>
          </div>
          <button type="button" class="nlm-cont-item-del" data-del-id="${escapeHtml(it.id)}" title="移除此缓存">×</button>
        </div>
      `;
    }).join('');
  }

  function renderSidebarItems(items) {
    return items.map((it, idx) => `
      <button type="button" class="nlm-cont-sidebar-item" data-sb-idx="${idx}">
        <span class="nlm-cont-sb-icon">💬</span>
        <span class="nlm-cont-sb-title" title="${escapeHtml(it.title)}">${escapeHtml(it.title)}</span>
        <span class="nlm-cont-sb-hint">跳转去归档 →</span>
      </button>
    `).join('');
  }

  async function renderResults(query = '') {
    if (!overlayEl) return;
    const bodyEl = overlayEl.querySelector('.nlm-cont-results');
    if (!bodyEl) return;

    const store = NLM.GeminiHandoffStore;
    const handoffs = store?.searchHandoffs ? await store.searchHandoffs(query) : [];
    const sidebarMatches = store?.searchSidebarConversations ? store.searchSidebarConversations(query) : [];

    const sections = [];
    if (handoffs.length > 0) {
      sections.push(`
        <div class="nlm-cont-section">
          <div class="nlm-cont-section-title">📌 本地交接缓存（${handoffs.length} 条 · 点击预填不自动发送）</div>
          <div class="nlm-cont-list">${renderHandoffItems(handoffs)}</div>
        </div>
      `);
    } else {
      sections.push(`
        <div class="nlm-cont-empty">
          ${query.trim() ? `未在本地交接缓存中命中「${escapeHtml(query.trim())}」` : '暂无本地交接缓存（在旧对话点击「📦 归档」后会自动写入）'}
        </div>
      `);
    }

    if (handoffs.length === 0 || query.trim()) {
      sections.push(`
        <div class="nlm-cont-section">
          <div class="nlm-cont-section-title">🕘 侧边栏历史对话兜底（${sidebarMatches.length} 条 · 点击跳转并引导归档）</div>
          ${sidebarMatches.length > 0
            ? `<div class="nlm-cont-sb-list">${renderSidebarItems(sidebarMatches)}</div>`
            : '<div class="nlm-cont-empty is-subtle">侧边栏未匹配到历史对话（可先展开左侧边栏再搜）</div>'}
        </div>
      `);
    }

    bodyEl.innerHTML = sections.join('');

    bodyEl.querySelectorAll('[data-handoff-id]').forEach((row) => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('[data-del-id]')) return;
        const hit = handoffs.find((h) => h.id === row.dataset.handoffId);
        if (hit) prefillHandoff(hit);
      });
    });

    bodyEl.querySelectorAll('[data-del-id]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        await store?.removeHandoff?.(btn.dataset.delId);
        const q = overlayEl?.querySelector('.nlm-cont-search')?.value || '';
        renderResults(q);
      });
    });

    bodyEl.querySelectorAll('[data-sb-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const hit = sidebarMatches[Number(btn.dataset.sbIdx)];
        if (hit) jumpToHistoryConversation(hit);
      });
    });
  }

  function open({ showToast = null } = {}) {
    close();
    currentShowToast = showToast;

    overlayEl = document.createElement('div');
    overlayEl.className = 'nlm-arch-overlay nlm-continue-overlay';
    overlayEl.innerHTML = `
      <div class="nlm-cont-dialog" role="dialog" aria-modal="true" aria-labelledby="nlm-cont-heading">
        <div class="nlm-cont-header">
          <div>
            <h3 class="nlm-arch-title" id="nlm-cont-heading">🔗 接续历史对话</h3>
            <div class="nlm-arch-subtitle">优先搜本地交接锚点直接预填；未命中时兜底搜侧边栏历史对话</div>
          </div>
          <button type="button" class="nlm-arch-close nlm-cont-close" aria-label="关闭">×</button>
        </div>
        <div class="nlm-cont-search-wrap">
          <input type="text" class="nlm-arch-input nlm-cont-search" placeholder="输入项目名、模块、笔记本或关键词筛选..." />
        </div>
        <div class="nlm-cont-results"></div>
      </div>
    `;

    document.body.appendChild(overlayEl);
    overlayEl.addEventListener('click', (e) => { if (e.target === overlayEl) close(); });
    overlayEl.querySelector('.nlm-cont-close')?.addEventListener('click', close);

    const searchInput = overlayEl.querySelector('.nlm-cont-search');
    searchInput?.addEventListener('input', (e) => renderResults(e.target.value));
    searchInput?.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    searchInput?.focus();

    renderResults('');
  }

  return { open, close };
})();
