/**
 * NLM Enhancer - Gemini 原生 RPC 与 GraphQL 扩展 (NLM.RpcGemini)
 * 职责：
 * 1. 封装 MaZiqc（获取指定笔记本下的过往对话列表）
 * 2. 封装原生 GraphQL executeQuery（添加/移至笔记本、从笔记本中移除，通吃普通与任务模式）
 * 3. 同步维护本地绑定缓存 nlm_gemini_notebook_bindings
 */

var NLM = (typeof self !== 'undefined' ? self : window).NLM || {};
if (typeof self !== 'undefined') self.NLM = NLM;
if (typeof window !== 'undefined') window.NLM = NLM;

(() => {
  const core = NLM.RpcCore;
  if (!core) return;

  const { isServiceWorker, executeGeminiRpc, getGeminiTokens, dispatchToBackground } = core;

  const GEMINI_GQL_URL = 'https://gemini.google.com/_/BardChatUi/graphql/schemas/GEMINI_WEB_GRAPHQL/executeQuery';
  const GQL_SIG_LINK_NOTEBOOK = '2/8vAE0v+ESD+L4GZL05FDoYUlyynfba1FH4x9xsQaGhs=';
  const GQL_SIG_UNLINK_NOTEBOOK = '2/I0tbFIT0u7G6u+jM+P/ZVDvOeGrzjMJFplwTyOWTy9M=';
  const GQL_EXT_525001261 = 'CAE6BXpoLUNOSgwECCYGIRMyKRYQFAWKASQ0QkVBN0UxMC0wOUNELTQ2NzctQTM4Qi05Q0E0OUQzQ0Y5M0KSASwKJmJvcV9nZW1pbmktd2ViLXVpc2VydmVyXzIwMjYxMjE2LjE1X3AwKgIIA+IBDUFzaWEvU2hhbmdoYWnqAQQIASgB';
  const BINDINGS_STORAGE_KEY = 'nlm_gemini_notebook_bindings';

  function parseConversationRow(row) {
    if (!Array.isArray(row) || typeof row[0] !== 'string' || !row[0]) return null;
    const rawId = row[0];
    const id = rawId.replace(/^c_/, '');
    const title = (typeof row[1] === 'string' && row[1].trim()) ? row[1].trim() : '未命名对话';
    const updatedAt = (Array.isArray(row[5]) && typeof row[5][0] === 'number') ? row[5][0] * 1000 : 0;
    const notebookRef = typeof row[7] === 'string' ? row[7] : null;
    return { id, rawId, title, updatedAt, notebookRef };
  }

  function extractNextCursor(res) {
    if (typeof res?.[1] === 'string' && res[1]) return res[1];
    if (Array.isArray(res?.[1]) && typeof res[1][0] === 'string' && res[1][0]) return res[1][0];
    return null;
  }

  async function listGeminiNotebookConversations(notebookId, tokenHints = null) {
    if (!isServiceWorker) {
      return dispatchToBackground('listGeminiNotebookConversations', [notebookId, tokenHints]);
    }
    const cleanId = String(notebookId || '').replace(/^notebooks\//, '').trim();
    if (!cleanId) return [];

    const items = [];
    const seen = new Set();
    let cursor = null;

    for (let page = 0; page < 5; page++) {
      const payload = [30, cursor, [null, null, 1, `notebooks/${cleanId}`, 1]];
      const res = await executeGeminiRpc('MaZiqc', payload, `/notebook/${cleanId}`, tokenHints);
      const rows = Array.isArray(res?.[2]) ? res[2] : [];
      let added = 0;

      for (const row of rows) {
        const parsed = parseConversationRow(row);
        if (parsed && !seen.has(parsed.id)) {
          seen.add(parsed.id);
          items.push(parsed);
          added++;
        }
      }

      const nextCursor = extractNextCursor(res);
      if (!nextCursor || added === 0) break;
      cursor = nextCursor;
    }

    return items;
  }

  async function resolveXsrfToken(tokenHints = null) {
    if (tokenHints?.authToken) return tokenHints.authToken;
    if (!isServiceWorker && typeof document !== 'undefined') {
      try {
        for (const s of document.querySelectorAll('script')) {
          const text = s.textContent || '';
          if (text.includes('SNlM0e')) {
            const m = /"SNlM0e"\s*:\s*"([^"]+)"/.exec(text);
            if (m?.[1]) return m[1];
          }
        }
      } catch (_) {}
    }
    if (typeof getGeminiTokens === 'function') {
      const tokens = await getGeminiTokens(tokenHints);
      if (tokens?.authToken) return tokens.authToken;
    }
    return null;
  }

  async function executeGeminiGraphql(querySignature, variables, tokenHints = null) {
    const xsrfToken = await resolveXsrfToken(tokenHints);
    if (!xsrfToken) {
      throw new Error('未获取到 Gemini 会话凭据 (SNlM0e)');
    }

    const res = await fetch(GEMINI_GQL_URL, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'accept': 'application/json',
        'content-type': 'application/json',
        'x-framework-xsrf-token': xsrfToken,
        'x-goog-ext-525001261-bin': GQL_EXT_525001261
      },
      body: JSON.stringify({ querySignature, variables })
    });

    const text = await res.text();
    if (!res.ok) {
      throw new Error(`Gemini GraphQL HTTP ${res.status}: ${text.slice(0, 120)}`);
    }

    let json = null;
    try {
      json = JSON.parse(text);
    } catch (_) {
      throw new Error(`Gemini GraphQL 响应解析失败: ${text.slice(0, 120)}`);
    }

    if (Array.isArray(json?.errors) && json.errors.length > 0) {
      const errMsg = json.errors[0]?.message || JSON.stringify(json.errors[0]);
      throw new Error(`Gemini GraphQL 错误: ${errMsg}`);
    }
    return json;
  }

  async function saveLocalBinding(cleanConvId, notebookId, notebookTitle) {
    try {
      const res = await chrome.storage.local.get(BINDINGS_STORAGE_KEY);
      const map = res?.[BINDINGS_STORAGE_KEY] || {};
      if (notebookId) {
        map[cleanConvId] = {
          notebookId,
          notebookTitle: notebookTitle || map[cleanConvId]?.notebookTitle || '已关联笔记本',
          updatedAt: Date.now()
        };
      } else {
        delete map[cleanConvId];
        delete map[`c_${cleanConvId}`];
      }
      await chrome.storage.local.set({ [BINDINGS_STORAGE_KEY]: map });
    } catch (_) {}
  }

  async function linkGeminiConversationToNotebook(convId, notebookId, notebookTitle = '', tokenHints = null) {
    const cleanConvId = String(convId || '').replace(/^c_/, '').trim();
    const cleanNbId = String(notebookId || '').replace(/^notebooks\//, '').trim();
    if (!cleanConvId || !cleanNbId) {
      throw new Error('缺少对话 ID 或目标笔记本 ID');
    }

    if (!isServiceWorker && !tokenHints?.authToken && !(await resolveXsrfToken(tokenHints))) {
      return dispatchToBackground('linkGeminiConversationToNotebook', [cleanConvId, cleanNbId, notebookTitle, tokenHints]);
    }

    const json = await executeGeminiGraphql(
      GQL_SIG_LINK_NOTEBOOK,
      { conversationId: `c_${cleanConvId}`, notebookId: `notebooks/${cleanNbId}` },
      tokenHints
    );

    const projectType = json?.data?.updateConversation?.clientConversation?.botProjectMetadata?.botProjectType;
    if (projectType && projectType !== 'BOT_PROJECT_TYPE_NOTEBOOK') {
      throw new Error(`原生关联返回异常类型: ${projectType}`);
    }

    await saveLocalBinding(cleanConvId, cleanNbId, notebookTitle);
    return {
      success: true,
      convId: cleanConvId,
      notebookId: cleanNbId,
      notebookTitle: notebookTitle || '已关联笔记本',
      projectType: projectType || 'BOT_PROJECT_TYPE_NOTEBOOK'
    };
  }

  async function unlinkGeminiConversationFromNotebook(convId, tokenHints = null) {
    const cleanConvId = String(convId || '').replace(/^c_/, '').trim();
    if (!cleanConvId) throw new Error('缺少对话 ID');

    if (!isServiceWorker && !tokenHints?.authToken && !(await resolveXsrfToken(tokenHints))) {
      return dispatchToBackground('unlinkGeminiConversationFromNotebook', [cleanConvId, tokenHints]);
    }

    await executeGeminiGraphql(
      GQL_SIG_UNLINK_NOTEBOOK,
      { conversationId: `c_${cleanConvId}` },
      tokenHints
    );

    await saveLocalBinding(cleanConvId, null, null);
    return { success: true, convId: cleanConvId };
  }

  NLM.Rpc = Object.assign(NLM.Rpc || {}, {
    listGeminiNotebookConversations,
    linkGeminiConversationToNotebook,
    unlinkGeminiConversationFromNotebook
  });
})();
