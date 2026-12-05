/**
 * GN Clipper - AI Chat Extractor
 * 职责：专用于主流大模型网页界面（ChatGPT / Claude / DeepSeek / Perplexity），抓取问答对作为研究来源
 */

(() => {
  function detectAIPlatform() {
    const host = window.location.hostname;
    if (host.includes('chatgpt.com') || host.includes('openai.com')) return 'ChatGPT';
    if (host.includes('claude.ai')) return 'Claude';
    if (host.includes('deepseek.com')) return 'DeepSeek';
    if (host.includes('perplexity.ai')) return 'Perplexity';
    return null;
  }

  function extractAIChat() {
    const platform = detectAIPlatform();
    if (!platform) return null;

    let turns = [];

    if (platform === 'ChatGPT') {
      const messages = document.querySelectorAll('[data-message-author-role]');
      messages.forEach(m => {
        const role = m.getAttribute('data-message-author-role');
        const content = m.innerText.trim();
        turns.push({ role: role === 'user' ? '提问 (User)' : '回答 (ChatGPT)', content });
      });
    } else if (platform === 'Claude') {
      const userMsgs = document.querySelectorAll('.font-user-message');
      const claudeMsgs = document.querySelectorAll('.font-claude-message');
      const maxLen = Math.max(userMsgs.length, claudeMsgs.length);
      for (let i = 0; i < maxLen; i++) {
        if (userMsgs[i]) turns.push({ role: '提问 (User)', content: userMsgs[i].innerText.trim() });
        if (claudeMsgs[i]) turns.push({ role: '回答 (Claude)', content: claudeMsgs[i].innerText.trim() });
      }
    } else if (platform === 'DeepSeek') {
      const msgs = document.querySelectorAll('.chat-message, .ds-message');
      msgs.forEach(m => {
        const isUser = m.classList.contains('user-message') || m.querySelector('.user-avatar');
        turns.push({ role: isUser ? '提问 (User)' : '回答 (DeepSeek)', content: m.innerText.trim() });
      });
    }

    if (turns.length === 0) return null;

    const title = `[${platform}对话] ${document.title || 'AI 研究讨论'}`;
    const date = new Date().toISOString().slice(0, 10);
    const mdLines = [
      `# ${title}`,
      `- **平台**: ${platform}`,
      `- **时间**: ${date}`,
      `- **链接**: [${window.location.href}](${window.location.href})`,
      '',
      '---',
      ''
    ];

    turns.forEach((t, i) => {
      mdLines.push(`### 💬 ${t.role}\n\n${t.content}\n\n---\n`);
    });

    return {
      title,
      url: window.location.href,
      markdown: mdLines.join('\n'),
      turnsCount: turns.length,
      platform
    };
  }

  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'GN_EXTRACT_AI') {
      try {
        const data = extractAIChat();
        sendResponse({ success: !!data, data });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    }
    return true;
  });
})();
