/**
 * NLM Enhancer - Gemini 对话导出与收尾交接引擎 (NLM.GeminiChatExporter)
 * 职责：
 * 1. 解析 Gemini 对话标题为「类型 + 项目」建议标签，并从目标笔记本提取历史标签
 * 2. 将当前 Gemini（含任务模式）对话清洗为高保真 Markdown（保留代码块/表格/公式，剔除思考链与工具噪音）
 * 3. 一键注入并发送「收尾交接」指令，生成带顺序锚点的交接摘要
 * 4. 管理「新开对话并预填交接文本」的跨页接力状态
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.GeminiChatExporter = (() => {
  if (window.self !== window.top) {
    return {};
  }

  const PENDING_HANDOFF_KEY = 'nlm_pending_handoff_v1';
  const PENDING_TTL_MS = 3 * 60 * 1000;
  const NOISE_SELECTORS = [
    'button', 'mat-icon', 'svg', '.citation-marker',
    '.nlm-quote-btn', '.nlm-gemini-quote-btn',
    '.response-footer', '.message-actions',
    'model-thoughts', '.thoughts-container', '[data-test-id*="thought"]',
    'tool-call-card', '.tool-call-container', '.table-footer',
    '.export-sheets-button', '.code-block-decoration .buttons'
  ].join(', ');

  function formatDateYMD(date = new Date()) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function formatDateMMDD(date = new Date()) {
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${m}${d}`;
  }

  function formatDateTime(date = new Date()) {
    const hh = String(date.getHours()).padStart(2, '0');
    const mm = String(date.getMinutes()).padStart(2, '0');
    return `${formatDateYMD(date)} ${hh}:${mm}`;
  }

  /**
   * 解析标准对话标题：[【归档】] [状态图标] [模块]|[目标]-[核心主题]
   * 兼容含连字符的项目名（如 NLM-Enhancer、Case-Process、达鸿兴-磁辊过滤机#02-改稿）
   */
  function splitProjectAndTopic(rest) {
    if (!rest) return { projectTag: '', coreTopic: '' };

    // 1. 优先匹配显式续篇编号：如 NLM-Enhancer#02-任务对话验证
    const seqMatch = rest.match(/^(.+?)#\d+\s*[-—–:：]\s*(.+)$/);
    if (seqMatch && seqMatch[1].trim().length <= 32 && seqMatch[2].trim()) {
      return { projectTag: seqMatch[1].trim(), coreTopic: seqMatch[2].trim() };
    }

    // 2. 匹配英文/连字符项目名 + 分隔符 + 版本号或中文主题：如 NLM-Enhancer-v1.9.9.4原生关联
    const asciiProjMatch = rest.match(/^([A-Za-z][A-Za-z0-9_.-]{1,31}?)\s*[-—–:：]\s*((?:v\d|[\u4e00-\u9fa5]).+)$/i);
    if (asciiProjMatch && asciiProjMatch[2].trim()) {
      return {
        projectTag: asciiProjMatch[1].replace(/#\d+$/, '').trim(),
        coreTopic: asciiProjMatch[2].trim()
      };
    }

    // 3. 通用兜底：取左侧长度 <= 28 的最后一个分隔符，避免把连字符项目名在首个 - 处截断
    let bestIdx = -1;
    const re = /[-—–:：]/g;
    let match;
    while ((match = re.exec(rest)) !== null) {
      if (match.index > 0 && match.index <= 28) bestIdx = match.index;
    }
    if (bestIdx > 0) {
      const candidate = rest.slice(0, bestIdx).replace(/#\d+$/, '').trim();
      const trailing = rest.slice(bestIdx + 1).trim();
      if (candidate && trailing) return { projectTag: candidate, coreTopic: trailing };
    }
    return { projectTag: '', coreTopic: rest };
  }

  function parseTitleMetadata(rawTitle) {
    const clean = String(rawTitle || '')
      .trim()
      .replace(/^(?:【归档】|\[归档\])\s*/g, '')
      .trim();
    const m = clean.match(/^(?:(?:🔥|🚧|⏳|✅)\s*)?(?:([\u4e00-\u9fa5A-Za-z0-9_]{1,10})\|)?(.*)$/);
    const moduleTag = (m?.[1] || '').trim();
    const rest = (m?.[2] || clean).trim();

    const { projectTag, coreTopic } = splitProjectAndTopic(rest);

    const suggestedTags = [];
    if (moduleTag) suggestedTags.push(moduleTag);
    if (projectTag && !suggestedTags.includes(projectTag)) {
      suggestedTags.push(projectTag);
    }

    return {
      moduleTag,
      projectTag,
      coreTopic: coreTopic || rest || 'Gemini 对话记录',
      suggestedTags,
      isStandard: Boolean(moduleTag || projectTag)
    };
  }

  /**
   * 清洗交接文本：剔除任务模式首行 check_circle 等卡片 UI 噪音，命中【交接锚点直接截断
   */
  function cleanHandoffText(rawText) {
    const raw = String(rawText || '').trim();
    if (!raw) return '';
    const anchorIdx = raw.indexOf('【交接锚点');
    if (anchorIdx >= 0) {
      return raw.slice(anchorIdx).trim();
    }
    const noiseLineRe = /^(?:check_circle|task_alt|done|done_all|pending|schedule|error|info|expand_more|expand_less|keyboard_arrow_down|keyboard_arrow_up|auto_awesome|chevron_right)\b.*$/i;
    const lines = raw.split('\n');
    while (lines.length > 0 && (!lines[0].trim() || noiseLineRe.test(lines[0].trim()))) {
      lines.shift();
    }
    return lines.join('\n').trim();
  }

  /**
   * 从最后一条 AI 回复（交接摘要）中提取 AI 推荐的标准标题
   */
  function extractRecommendedTitle(markdownText) {
    if (!markdownText) return null;
    const match = String(markdownText).match(/(?:^|\n)\s*(?:[-*]\s*)?(?:\*\*)?推荐标题(?:\*\*)?\s*[:：]\s*(.+)/);
    if (!match) return null;
    const cleaned = match[1]
      .replace(/^[`*_\s]+|[`*_\s]+$/g, '')
      .replace(/（[^）]*）$/, '')
      .trim();
    return cleaned || null;
  }

  /**
   * 组装 Gemini 端归档同步标题（带【归档】标记，便于区分已完结对话）
   */
  function buildGeminiArchivedTitle({ tags = [], titleBody = '', statusIcon = '✅' }) {
    const base = String(titleBody || '').trim() || 'Gemini 对话记录';
    const cleanTags = tags.filter((t) => t && t !== '归档');
    let body = base;
    if (cleanTags.length >= 2) {
      body = `${cleanTags[0]}|${cleanTags[1]}-${base}`;
    } else if (cleanTags.length === 1) {
      body = `${cleanTags[0]}|${base}`;
    }
    return `【归档】${statusIcon ? `${statusIcon} ` : ''}${body}`;
  }

  /**
   * 从目标笔记本已有来源标题中提取全部前缀标签（按出现频次降序）
   */
  function extractTagsFromSourceTitles(sourceTitles) {
    const counts = new Map();
    if (!Array.isArray(sourceTitles)) return [];

    for (const raw of sourceTitles) {
      const clean = String(raw || '').trim();
      const prefixMatch = clean.match(/^((?:\s*(?:\[[^\]]+\]|【[^】]+】|#[^\s_]+)\s*)+)/);
      if (!prefixMatch) continue;
      const regex = /\[([^\]]+)\]|【([^】]+)】|#([^\s_]+)/g;
      let match;
      while ((match = regex.exec(prefixMatch[1])) !== null) {
        const tag = (match[1] || match[2] || match[3] || '').trim();
        if (tag) counts.set(tag, (counts.get(tag) || 0) + 1);
      }
    }

    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([tag, count]) => ({ tag, count }));
  }

  function convertTableToMarkdown(tableEl) {
    const rows = Array.from(tableEl.querySelectorAll('tr'));
    if (rows.length === 0) return '';
    const matrix = rows.map((tr) =>
      Array.from(tr.querySelectorAll('th, td')).map((cell) =>
        (cell.innerText || cell.textContent || '').trim().replace(/\s+/g, ' ').replace(/\|/g, '\\|')
      )
    ).filter((r) => r.length > 0);
    if (matrix.length === 0) return '';

    const cols = Math.max(...matrix.map((r) => r.length));
    const padRow = (r) => {
      const copy = r.slice();
      while (copy.length < cols) copy.push('');
      return `| ${copy.join(' | ')} |`;
    };
    const sep = `| ${Array(cols).fill('---').join(' | ')} |`;
    const body = matrix.slice(1).map(padRow);
    return `\n\n${padRow(matrix[0])}\n${sep}\n${body.join('\n')}\n\n`;
  }

  function convertNodeToMarkdown(node, depth = 0) {
    if (!node) return '';
    if (node.nodeType === Node.TEXT_NODE) {
      return node.nodeValue || '';
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return '';

    const tag = node.tagName.toLowerCase();
    if (tag === 'script' || tag === 'style' || tag === 'noscript') return '';

    // 优先还原 KaTeX / MathML 中的 LaTeX 源码
    if (node.classList?.contains('katex') || node.classList?.contains('math-inline') || node.classList?.contains('math-block')) {
      const tex = node.querySelector('annotation[encoding="application/x-tex"]')?.textContent?.trim();
      if (tex) {
        const isBlock = node.classList.contains('katex-display') || node.classList.contains('math-block') || Boolean(node.closest('.katex-display'));
        return isBlock ? `\n\n$$\n${tex}\n$$\n\n` : `$${tex}$`;
      }
    }

    if (tag === 'pre') {
      const codeEl = node.querySelector('code');
      const cls = codeEl?.className || '';
      const langMatch = cls.match(/language-([a-zA-Z0-9_+-]+)/);
      const lang = langMatch ? langMatch[1] : '';
      const codeText = (codeEl ? codeEl.textContent : node.textContent || '').replace(/\n+$/, '');
      return `\n\n\`\`\`${lang}\n${codeText}\n\`\`\`\n\n`;
    }
    if (tag === 'table') return convertTableToMarkdown(node);
    if (tag === 'br') return '\n';
    if (tag === 'hr') return '\n\n---\n\n';

    const childrenMd = () => Array.from(node.childNodes).map((c) => convertNodeToMarkdown(c, depth)).join('');

    if (/^h[1-6]$/.test(tag)) {
      const level = Number(tag[1]);
      const inner = childrenMd().trim();
      return inner ? `\n\n${'#'.repeat(level)} ${inner}\n\n` : '';
    }
    if (tag === 'p') {
      const inner = childrenMd().trim();
      return inner ? `\n\n${inner}\n\n` : '';
    }
    if (tag === 'strong' || tag === 'b') {
      const inner = childrenMd().trim();
      return inner ? `**${inner}**` : '';
    }
    if (tag === 'em' || tag === 'i') {
      const inner = childrenMd().trim();
      return inner ? `*${inner}*` : '';
    }
    if (tag === 'code') {
      const text = (node.textContent || '').trim();
      return text ? `\`${text}\`` : '';
    }
    if (tag === 'a') {
      const href = node.getAttribute('href') || '';
      const inner = childrenMd().trim() || href;
      return href && /^https?:\/\//i.test(href) ? `[${inner}](${href})` : inner;
    }
    if (tag === 'blockquote') {
      const inner = childrenMd().trim();
      return inner ? `\n\n${inner.split('\n').map((l) => `> ${l}`).join('\n')}\n\n` : '';
    }
    if (tag === 'ul' || tag === 'ol') {
      const items = Array.from(node.children).filter((c) => c.tagName?.toLowerCase() === 'li');
      const indent = '  '.repeat(depth);
      const lines = items.map((li, idx) => {
        const prefix = tag === 'ol' ? `${idx + 1}. ` : '- ';
        const body = Array.from(li.childNodes).map((c) => convertNodeToMarkdown(c, depth + 1)).join('').trim();
        return `${indent}${prefix}${body.replace(/\n{2,}/g, '\n' + indent + '  ')}`;
      });
      return `\n\n${lines.join('\n')}\n\n`;
    }

    return childrenMd();
  }

  function extractMessageMarkdown(msg) {
    if (!msg?.element) return (msg?.text || '').trim();
    const isUser = msg.type === 'user';
    const contentSel = isUser
      ? '[data-testid="user-prompt-content"], .query-text, .user-query-bubble-with-background, .query-content'
      : '.markdown-main-panel, .markdown, message-content, .model-response-text';
    const target = msg.element.querySelector(contentSel) || msg.element;
    const clone = target.cloneNode(true);
    clone.querySelectorAll(NOISE_SELECTORS).forEach((n) => n.remove());

    if (isUser) {
      return (clone.innerText || clone.textContent || msg.text || '').trim();
    }
    const md = convertNodeToMarkdown(clone).replace(/\n{3,}/g, '\n\n').trim();
    return md || (clone.innerText || clone.textContent || msg.text || '').trim();
  }

  /**
   * 抽取当前 Gemini 页面全部可见对话并构建结构化 Markdown
   */
  function extractConversation(rawTitle) {
    const msgs = NLM.Adapters?.Gemini?.findAllMessages ? NLM.Adapters.Gemini.findAllMessages() : [];
    const turns = [];
    let lastModelMarkdown = '';

    for (const m of msgs) {
      const content = extractMessageMarkdown(m);
      if (!content) continue;
      turns.push({ role: m.type === 'user' ? 'user' : 'model', content });
      if (m.type !== 'user') lastModelMarkdown = content;
    }

    const userCount = turns.filter((t) => t.role === 'user').length;
    const turnsCount = Math.max(userCount, Math.ceil(turns.length / 2));

    return {
      rawTitle: String(rawTitle || '').trim(),
      url: window.location.href,
      turns,
      turnsCount,
      lastModelMarkdown,
      handoffText: cleanHandoffText(lastModelMarkdown)
    };
  }

  function buildArchiveMarkdown(convData, { finalTitle, tags }) {
    const lines = [
      `# ${finalTitle}`,
      `- **归档时间**：${formatDateTime()}`,
      `- **原始对话**：${convData.url}`,
      `- **对话轮数**：${convData.turnsCount} 轮`,
      `- **标签**：${tags.join(', ')}`,
      '',
      '---',
      ''
    ];

    let round = 0;
    for (const t of convData.turns) {
      if (t.role === 'user') {
        round += 1;
        lines.push(`## 第 ${round} 轮`, '', '### 👤 用户', '', t.content, '');
      } else {
        if (round === 0) {
          round = 1;
          lines.push('## 第 1 轮', '');
        }
        lines.push('### 🤖 Gemini', '', t.content, '', '---', '');
      }
    }

    return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
  }

  function buildHandoffPrompt(rawTitle) {
    const meta = parseTitleMetadata(rawTitle);
    const anchorHint = meta.projectTag || meta.moduleTag || '项目简称';
    const today = formatDateYMD();
    return [
      '请为本次对话生成一份结构化、高信息密度的「收尾交接摘要」，用于直接粘贴到新对话作为起点，并作为归档进 NotebookLM 后的时间顺序锚点。',
      '请严格按以下格式直接输出，不要多余寒暄：',
      '',
      '推荐标题：✅ <模块>|<项目名>-<核心主题>',
      '（请根据全对话内容提炼最准确的名称：模块从 专利 / 事务 / 开发 / 自媒体 / 配置 / 日常 中选一个；项目名用简短关键词如 TotalCMD、CaseProcess、NLM-Enhancer）',
      `【交接锚点 | ${anchorHint} | ${today} | 承接本轮 → 下轮起点】`,
      '',
      '### 一、基础信息（常量区｜后续对话长期沿用）',
      '- 项目目标、核心路径或运行环境：',
      '- 已确立的长期红线、架构约定或关键参数：',
      '',
      '### 二、本轮进展（变量区｜随本轮对话更新）',
      '- 本轮已完成的核心结论 / 代码或方案改动：',
      '- 未完成事项与下一轮对话的第一步行动：'
    ].join('\n');
  }

  /**
   * 一键注入并自动发送「收尾交接」提示词
   */
  function triggerHandoffSend(rawTitle, showToast) {
    if (NLM.Adapters?.Gemini?.isAIGenerating?.()) {
      showToast?.('AI 正在回复中，请等待本轮生成完成后再触发交接');
      return false;
    }

    const input = NLM.DOM?.findChatInput?.();
    if (!input) {
      showToast?.('未找到对话输入框，请确认当前处于对话页面');
      return false;
    }

    const prompt = buildHandoffPrompt(rawTitle);
    NLM.DOM.appendToInput(input, prompt, '\n\n');

    let attempts = 0;
    const tryClickSend = () => {
      const btn = NLM.DOM?.findSendButton?.();
      if (btn && !btn.disabled && btn.getAttribute('aria-disabled') !== 'true') {
        btn.click();
        showToast?.('已发送「收尾交接」指令，生成完毕后点击归档即可闭环');
        return;
      }
      attempts += 1;
      if (attempts < 10) {
        setTimeout(tryClickSend, 100);
      } else {
        showToast?.('已填入交接指令，请按回车发送');
      }
    };
    setTimeout(tryClickSend, 120);
    return true;
  }

  function buildNewGeminiChatUrl() {
    const prefix = (window.location.pathname.match(/^\/u\/\d+/) || [''])[0];
    return `${window.location.origin}${prefix}/app`;
  }

  /**
   * 预约在新对话页面自动预填交接文本，并打开新对话标签页
   */
  async function openNewChatWithHandoff(handoffText) {
    const clean = cleanHandoffText(handoffText);
    if (clean) {
      try {
        await chrome.storage.local.set({
          [PENDING_HANDOFF_KEY]: { text: clean, createdAt: Date.now() }
        });
      } catch (_) {}
    }
    window.open(buildNewGeminiChatUrl(), '_blank', 'noopener,noreferrer');
  }

  /**
   * 在新建对话页自动消费并预填上一轮交接文本
   */
  async function consumePendingPrefill(showToast) {
    const convId = NLM.Adapters?.Gemini?.getConversationId?.();
    if (convId) return;
    try {
      const res = await chrome.storage.local.get(PENDING_HANDOFF_KEY);
      const pending = res?.[PENDING_HANDOFF_KEY];
      if (!pending || !pending.text) return;
      await chrome.storage.local.remove(PENDING_HANDOFF_KEY);
      if (Date.now() - (pending.createdAt || 0) > PENDING_TTL_MS) return;

      let tries = 0;
      const fill = () => {
        const input = NLM.DOM?.findChatInput?.();
        if (input) {
          NLM.DOM.appendToInput(input, pending.text, '\n\n');
          showToast?.('已自动预填上一轮交接文本，确认后发送即可接续');
          return;
        }
        tries += 1;
        if (tries < 20) setTimeout(fill, 250);
      };
      setTimeout(fill, 350);
    } catch (_) {}
  }

  return {
    formatDateMMDD,
    parseTitleMetadata,
    cleanHandoffText,
    extractRecommendedTitle,
    buildGeminiArchivedTitle,
    extractTagsFromSourceTitles,
    extractConversation,
    buildArchiveMarkdown,
    buildHandoffPrompt,
    triggerHandoffSend,
    openNewChatWithHandoff,
    consumePendingPrefill
  };
})();
