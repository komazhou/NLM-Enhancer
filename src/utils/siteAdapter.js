/**
 * NLM Enhancer - 统一站点适配门面 (NLM.Site)
 * 职责：根据当前域名自动路由至 Gemini 或 NotebookLM 适配器，
 * 为所有跨平台功能模块提供零分支、语义化的统一接口。
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.Site = (() => {
  function isGemini() {
    return window.location.hostname.includes('gemini.google.com');
  }

  function isNotebookLM() {
    const host = window.location.hostname;
    return host.includes('notebooklm.google.com') || host.includes('notebook.google.com');
  }

  function getPlatform() {
    if (isGemini()) return 'gemini';
    if (isNotebookLM()) return 'notebooklm';
    return 'unknown';
  }

  function getAdapter() {
    if (isGemini() && NLM.Adapters?.Gemini) return NLM.Adapters.Gemini;
    if (isNotebookLM() && NLM.Adapters?.NotebookLM) return NLM.Adapters.NotebookLM;
    return null;
  }

  function getConversationId() {
    return getAdapter()?.getConversationId?.() || null;
  }

  function findChatInput() {
    const adapter = getAdapter();
    if (adapter && typeof adapter.findChatInput === 'function') {
      return adapter.findChatInput();
    }
    return NLM.DOM?.findChatInput?.() || null;
  }

  function findChatInputContainer() {
    const adapter = getAdapter();
    if (adapter && typeof adapter.findChatInputContainer === 'function') {
      return adapter.findChatInputContainer();
    }
    return NLM.DOM?.findChatInputContainer?.() || null;
  }

  function findSendButton() {
    const adapter = getAdapter();
    if (adapter && typeof adapter.findSendButton === 'function') {
      return adapter.findSendButton();
    }
    return NLM.DOM?.findSendButton?.() || null;
  }

  function findAllMessages() {
    const adapter = getAdapter();
    if (adapter && typeof adapter.findAllMessages === 'function') {
      return adapter.findAllMessages();
    }
    return NLM.DOM?.findAllMessages?.() || [];
  }

  function findTurns() {
    const adapter = getAdapter();
    if (adapter && typeof adapter.findTurns === 'function') {
      return adapter.findTurns();
    }
    return [];
  }

  function findChatScrollContainer() {
    const adapter = getAdapter();
    if (adapter && typeof adapter.findChatScrollContainer === 'function') {
      return adapter.findChatScrollContainer();
    }
    return NLM.DOM?.findChatScrollContainer?.() || document.documentElement;
  }

  function isAIGenerating() {
    const adapter = getAdapter();
    if (adapter && typeof adapter.isAIGenerating === 'function') {
      return adapter.isAIGenerating();
    }
    return false;
  }

  return {
    isGemini,
    isNotebookLM,
    getPlatform,
    getAdapter,
    getConversationId,
    findChatInput,
    findChatInputContainer,
    findSendButton,
    findAllMessages,
    findTurns,
    findChatScrollContainer,
    isAIGenerating
  };
})();
