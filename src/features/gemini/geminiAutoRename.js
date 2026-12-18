/**
 * NLM Enhancer - Gemini 对话自动规范重命名引擎 (NLM.GeminiAutoRename)
 * 职责：
 * 1. 面向无须归档的对话，一键生成并应用约定格式标题：[状态图标] [模块]|[对象]-[核心主题]
 * 2. 优先从最近 AI 回复零成本提取规范标题；若无或需更新，则自动发送极简指令并监听生成完毕后自动调用 MUAZcd 改名
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.GeminiAutoRename = (() => {
  if (window.self !== window.top) {
    return { triggerAutoRename() {}, destroy() {} };
  }

  const WATCH_INTERVAL_MS = 600;
  const MAX_WATCH_TICKS = 100; // 60s 超时自动清理
  const DEFAULT_MODULES = ['专利', '事务', '开发', '自媒体', '配置', '日常'];
  const STANDARD_LINE_RE = /^(🔥|🚧|⏳|✅)\s*([\u4e00-\u9fa5A-Za-z0-9_]{1,10})\s*[|｜]\s*(.+)$/;
  const MODULE_ONLY_RE = /^([\u4e00-\u9fa5A-Za-z0-9_]{1,10})\s*[|｜]\s*(.+)$/;
  const PLACEHOLDER_RE = /<模块>|<项目|<核心主题>|\[模块\]|\[对象\]|\[状态图标\]/;

  let watchTimer = null;

  function cancelWatch() {
    if (watchTimer) {
      clearTimeout(watchTimer);
      watchTimer = null;
    }
  }

  function stripDecorators(line) {
    return String(line || '')
      .trim()
      .replace(/^[-*•>\d.]+\s*/, '')
      .replace(/^[`*_"'“”‘’]+|[`*_"'“”‘’]+$/g, '')
      .replace(/^(?:推荐标题|规范标题|建议标题|对话标题)\s*[:：]\s*/i, '')
      .trim();
  }

  function normalizeTitleCandidate(raw, allowModuleOnly = false) {
    const clean = stripDecorators(raw);
    if (!clean || clean.length > 120 || PLACEHOLDER_RE.test(clean)) return null;

    const m = clean.match(STANDARD_LINE_RE);
    if (m) {
      const rest = m[3].replace(/（[^）]*）$/, '').trim();
      return rest ? `${m[1]} ${m[2]}|${rest}` : null;
    }

    if (allowModuleOnly) {
      const m2 = clean.match(MODULE_ONLY_RE);
      if (m2) {
        const rest = m2[2].replace(/（[^）]*）$/, '').trim();
        return rest ? `✅ ${m2[1]}|${rest}` : null;
      }
    }
    return null;
  }

  function extractStandardTitleFromText(text, allowModuleOnly = false) {
    if (!text) return null;
    const rec = NLM.GeminiChatExporter?.extractRecommendedTitle?.(text);
    const fromRec = normalizeTitleCandidate(rec, true);
    if (fromRec) return fromRec;

    const lines = String(text).split(/\r?\n/).reverse();
    for (const line of lines) {
      const found = normalizeTitleCandidate(line, allowModuleOnly);
      if (found) return found;
    }
    return null;
  }

  function normalizeForCompare(title) {
    return String(title || '')
      .replace(/^(?:【归档】|\[归档\])\s*/, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function getModelMessages() {
    const msgs = NLM.Adapters?.Gemini?.findAllMessages?.() || [];
    return msgs.filter((m) => m.type !== 'user');
  }

  function getMessagePlainText(msg) {
    if (!msg) return '';
    const el = msg.element;
    if (!el) return String(msg.text || '').trim();
    const contentEl = el.querySelector('.markdown-main-panel, .markdown, message-content, .model-response-text') || el;
    return String(contentEl.innerText || contentEl.textContent || msg.text || '').trim();
  }

  function findExistingCandidate(currentTitle) {
    const models = getModelMessages();
    const curNorm = normalizeForCompare(currentTitle);
    const startIdx = Math.max(0, models.length - 3);

    for (let i = models.length - 1; i >= startIdx; i -= 1) {
      const candidate = extractStandardTitleFromText(getMessagePlainText(models[i]), false);
      if (candidate && normalizeForCompare(candidate) !== curNorm) {
        return candidate;
      }
    }
    return null;
  }

  function buildRenamePrompt() {
    const mods = NLM.GeminiSidebarFolders?.getQuickModules?.();
    const moduleList = Array.isArray(mods) && mods.length > 0
      ? Array.from(new Set([...DEFAULT_MODULES, ...mods])).slice(0, 8)
      : DEFAULT_MODULES;

    return [
      '请根据本对话的核心内容，严格按以下约定格式生成一行规范对话标题并直接输出（不要解释、不要代码块、不要多余内容）：',
      '[状态图标] [模块]|[对象]-[核心主题]',
      '- 状态图标仅选其一：🔥(紧急) / 🚧(进行中) / ⏳(待反馈) / ✅(完成)',
      `- 模块仅选其一：${moduleList.join(' / ')}`,
      '- 对象用简短项目或主题关键词，核心主题控制在 18 字以内'
    ].join('\n');
  }

  async function applyRename(newTitle, showToast, opts = {}) {
    if (!NLM.GeminiChatTitle?.renameCurrentConversation) {
      showToast?.('重命名组件未就绪，请刷新页面后重试');
      return false;
    }
    const ok = await NLM.GeminiChatTitle.renameCurrentConversation(newTitle, { silent: true });
    if (!ok) {
      showToast?.('云端重命名失败，请稍后重试');
      return false;
    }
    const prefix = opts.prefix || '已自动重命名';
    showToast?.(`${prefix}：${newTitle}`, {
      actionLabel: opts.actionLabel || '微调',
      duration: 5000,
      onAction: opts.onAction || (() => NLM.GeminiChatTitle?.openRenameModal?.())
    });
    return true;
  }

  function watchAndApplyRename(targetConvId, beforeModelCount, showToast) {
    cancelWatch();
    let ticks = 0;
    let sawProgress = false;
    let lastText = '';
    let stableTicks = 0;

    const poll = async () => {
      ticks += 1;
      const curConvId = NLM.Adapters?.Gemini?.getConversationId?.();
      if (curConvId !== targetConvId) { cancelWatch(); return; }

      const generating = Boolean(NLM.Adapters?.Gemini?.isAIGenerating?.());
      const models = getModelMessages();
      const hasNewReply = models.length > beforeModelCount;
      if (generating || hasNewReply) sawProgress = true;

      if (sawProgress && !generating && hasNewReply) {
        const latestText = getMessagePlainText(models[models.length - 1]);
        if (latestText && latestText === lastText) {
          stableTicks += 1;
        } else {
          lastText = latestText;
          stableTicks = 0;
        }
        if (stableTicks >= 1) {
          cancelWatch();
          const title = extractStandardTitleFromText(latestText, true);
          if (title) {
            await applyRename(title, showToast, { prefix: '已自动生成并重命名' });
          } else {
            showToast?.('未解析到规范格式标题，可手动微调', {
              actionLabel: '手动修改',
              duration: 5000,
              onAction: () => NLM.GeminiChatTitle?.openRenameModal?.()
            });
          }
          return;
        }
      }

      if (ticks >= MAX_WATCH_TICKS) {
        cancelWatch();
        showToast?.('等待生成标题超时，生成完成后可再次点击重命名');
        return;
      }
      watchTimer = setTimeout(poll, WATCH_INTERVAL_MS);
    };

    watchTimer = setTimeout(poll, WATCH_INTERVAL_MS);
  }

  function sendPromptAndWatch(convId, showToast) {
    if (NLM.Adapters?.Gemini?.isAIGenerating?.()) {
      showToast?.('AI 正在回复中，请等待本轮完成后再自动重命名');
      return false;
    }
    const input = NLM.DOM?.findChatInput?.();
    if (!input) {
      showToast?.('未找到对话输入框，请确认当前处于对话页面');
      return false;
    }

    const beforeModelCount = getModelMessages().length;
    NLM.DOM.appendToInput(input, buildRenamePrompt(), '\n\n');

    let attempts = 0;
    const trySend = () => {
      const btn = NLM.DOM?.findSendButton?.();
      if (btn && !btn.disabled && btn.getAttribute('aria-disabled') !== 'true') {
        btn.click();
        showToast?.('正在生成规范标题，完成后将自动重命名...');
        watchAndApplyRename(convId, beforeModelCount, showToast);
        return;
      }
      attempts += 1;
      if (attempts < 10) setTimeout(trySend, 100);
      else showToast?.('已填入命名指令，请按回车发送');
    };
    setTimeout(trySend, 120);
    return true;
  }

  async function triggerAutoRename(rawTitle, showToast, { forceGenerate = false } = {}) {
    const convId = NLM.Adapters?.Gemini?.getConversationId?.();
    if (!convId) {
      showToast?.('当前尚无已保存对话，请先发送消息后再重命名');
      return false;
    }

    if (!forceGenerate) {
      const candidate = findExistingCandidate(rawTitle);
      if (candidate) {
        return applyRename(candidate, showToast, {
          prefix: '已提取并重命名',
          actionLabel: '重新生成',
          onAction: () => sendPromptAndWatch(convId, showToast)
        });
      }
    }

    return sendPromptAndWatch(convId, showToast);
  }

  function destroy() {
    cancelWatch();
  }

  return {
    triggerAutoRename,
    extractStandardTitleFromText,
    destroy
  };
})();
