/**
 * Gemini Markdown Bold Fix (修复 Gemini 偶发 **加粗** 未渲染问题)
 * 职责：防抖扫描 model-response 文本节点，将遗漏的 **text** 替换为 <strong>，
 * 严格跳过代码块、公式区与输入框，零副作用且支持完整 destroy()。
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.GeminiMarkdownFix = (() => {
  if (window.self !== window.top) {
    return { init() {}, destroy() {} };
  }

  const BOLD_REGEX = /\*\*([^*\n]+?)\*\*/g;
  const SKIP_ANCESTORS = 'code, pre, rich-textarea, textarea, input, .katex, mjx-container, script, style, .nlm-md-fixed';
  let observer = null;
  let debounceTimer = null;
  let isInitialized = false;

  function patchTextNode(textNode) {
    const raw = textNode.nodeValue;
    if (!raw || !raw.includes('**')) return;
    const parent = textNode.parentElement;
    if (!parent || parent.closest(SKIP_ANCESTORS)) return;

    BOLD_REGEX.lastIndex = 0;
    if (!BOLD_REGEX.test(raw)) return;

    const frag = document.createDocumentFragment();
    let lastIndex = 0;
    BOLD_REGEX.lastIndex = 0;
    let match;

    while ((match = BOLD_REGEX.exec(raw)) !== null) {
      if (match.index > lastIndex) {
        frag.appendChild(document.createTextNode(raw.slice(lastIndex, match.index)));
      }
      const strong = document.createElement('strong');
      strong.className = 'nlm-md-fixed';
      strong.textContent = match[1];
      frag.appendChild(strong);
      lastIndex = match.index + match[0].length;
    }

    if (lastIndex < raw.length) {
      frag.appendChild(document.createTextNode(raw.slice(lastIndex)));
    }
    parent.replaceChild(frag, textNode);
  }

  function scanResponses() {
    const panels = document.querySelectorAll('model-response .markdown, model-response message-content, .model-response .markdown');
    for (const panel of panels) {
      const walker = document.createTreeWalker(panel, NodeFilter.SHOW_TEXT);
      const targets = [];
      let node;
      while ((node = walker.nextNode())) {
        if (node.nodeValue && node.nodeValue.includes('**')) {
          targets.push(node);
        }
      }
      targets.forEach(patchTextNode);
    }
  }

  function scheduleScan() {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(scanResponses, 350);
  }

  function init() {
    if (isInitialized) return;
    scheduleScan();
    observer = new MutationObserver(scheduleScan);
    const root = document.querySelector('chat-window, main') || document.body;
    observer.observe(root, { childList: true, subtree: true });
    isInitialized = true;
  }

  function destroy() {
    if (debounceTimer) clearTimeout(debounceTimer);
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    debounceTimer = null;
    isInitialized = false;
  }

  return { init, destroy };
})();
