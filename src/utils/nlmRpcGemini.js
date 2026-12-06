/**
 * NLM Enhancer - Gemini 原生 RPC 扩展 (NLM.RpcGemini)
 * 职责：封装 MaZiqc（获取指定笔记本下的过往对话列表）并挂载至 NLM.Rpc
 * 遵循 SRP / DRY 规范，单文件 < 120 行
 */

var NLM = (typeof self !== 'undefined' ? self : window).NLM || {};
if (typeof self !== 'undefined') self.NLM = NLM;
if (typeof window !== 'undefined') window.NLM = NLM;

(() => {
  const core = NLM.RpcCore;
  if (!core) return;

  const { isServiceWorker, executeGeminiRpc, dispatchToBackground } = core;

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

  NLM.Rpc = Object.assign(NLM.Rpc || {}, {
    listGeminiNotebookConversations
  });
})();
