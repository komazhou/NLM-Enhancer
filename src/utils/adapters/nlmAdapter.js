/**
 * NLM Enhancer - NotebookLM 站点语义适配器 (NLM.Adapters.NotebookLM)
 * 职责：封装 notebooklm.google.com 的语义化 DOM 探测，向 NLM.Site 提供统一接口。
 */

var NLM = window.NLM || {};
window.NLM = NLM;
NLM.Adapters = NLM.Adapters || {};

NLM.Adapters.NotebookLM = (() => {
  function isMatch() {
    const host = window.location.hostname;
    return host.includes('notebooklm.google.com') || host.includes('notebook.google.com');
  }

  function getConversationId() {
    const match = window.location.pathname.match(/\/notebook\/([a-zA-Z0-9_-]+)/);
    return match ? match[1] : null;
  }

  function extractCleanText(el) {
    if (!el) return '';
    const contentEl = el.querySelector('.message-text-content, .message-content, .mat-mdc-card-content') || el;
    const clone = contentEl.cloneNode(true);
    clone.querySelectorAll(
      'button, mat-icon, .mat-mdc-card-actions, .suggestions-container, svg, .citation, .citation-marker'
    ).forEach((n) => n.remove());
    return (clone.innerText || clone.textContent || '').trim();
  }

  function findTurns() {
    const turns = [];
    const pairs = Array.from(document.querySelectorAll('.chat-message-pair'));
    if (pairs.length > 0) {
      pairs.forEach((pair, index) => {
        const qEl = pair.querySelector('.from-user-container, mat-mdc-card.from-user-message-card-content, .from-user-message-inner-content');
        const aEl = pair.querySelector('.to-user-container, mat-mdc-card.to-user-message-card-content, .to-user-message-inner-content');
        if (!qEl) return;
        const text = extractCleanText(qEl);
        if (text) turns.push({ index, element: pair, questionEl: qEl, answerEl: aEl || pair, text });
      });
      return turns;
    }

    const userCards = Array.from(document.querySelectorAll('mat-mdc-card.from-user-message-card-content, .from-user-container'));
    userCards.forEach((qEl, index) => {
      const text = extractCleanText(qEl);
      if (text) {
        turns.push({
          index,
          element: qEl.parentElement || qEl,
          questionEl: qEl,
          answerEl: qEl.nextElementSibling || qEl,
          text
        });
      }
    });
    return turns;
  }

  function isAIGenerating() {
    const selectors = [
      'button[aria-label*="Stop"]',
      'button[aria-label*="stop"]',
      'button[aria-label*="停止"]',
      '.loading-indicator',
      '.generating-indicator',
      '[data-generating="true"]',
      '.streaming'
    ];
    for (const sel of selectors) {
      try {
        const el = document.querySelector(sel);
        if (el && el.offsetParent !== null) return true;
      } catch (_) {}
    }
    return false;
  }

  return {
    name: 'notebooklm',
    isMatch,
    getConversationId,
    findTurns,
    isAIGenerating
  };
})();
