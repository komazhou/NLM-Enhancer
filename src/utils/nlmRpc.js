/**
 * NLM Enhancer - Google NotebookLM & Gemini 业务 RPC 客户端 (NLM.Rpc)
 * 职责：
 * 1. 基于 NLM.RpcCore 提供语义化业务接口（笔记本、来源、对话、Drive 同步、语言设置、Gemini 协同）
 * 2. 严格遵守 SRP 与 DRY 原则，单文件 < 500 行，单函数 < 60 行
 */

var NLM = (typeof window !== 'undefined' ? window.NLM : (typeof globalThis !== 'undefined' ? globalThis.NLM : {})) || {};
if (typeof window !== 'undefined') window.NLM = NLM;
if (typeof globalThis !== 'undefined') globalThis.NLM = NLM;

NLM.Rpc = (() => {
  const LOG = '[NLM Rpc]';
  const Core = NLM.RpcCore;
  const {
    isServiceWorker,
    RPC_BAG,
    RPC_PAGE_SIZE,
    executeDirectRpc,
    executeGeminiRpc,
    dispatchToBackground
  } = Core;

  let cachedNotebookDict = null;
  let notebookDictTimestamp = 0;

  /**
   * 1. 获取用户所有真实笔记本列表 (RPC: wXbhsf)
   */
  async function listNotebooks() {
    if (!isServiceWorker) return dispatchToBackground('listNotebooks', []);
    const data = await executeDirectRpc('wXbhsf', [null, 1, null, [2]], '/');
    const rawList = data?.[0];
    if (!Array.isArray(rawList)) return [];
    return rawList.filter(item => Array.isArray(item) && item.length >= 3).map((item, idx) => {
      const title = (typeof item[0] === 'string' && item[0]) ? item[0].trim() : '未命名笔记本';
      const id = (typeof item[2] === 'string' && item[2]) ? item[2] : (`nb-${idx}`);
      const icon = (typeof item[3] === 'string' && item[3]) ? item[3] : '📓';
      const sourcesArray = Array.isArray(item[1]) ? item[1] : [];
      const sourceTitles = sourcesArray
        .filter(s => Array.isArray(s) && typeof s[1] === 'string' && s[1].trim())
        .map(s => s[1].trim());
      return { id, title, icon, sourceCount: sourcesArray.length, sourceTitles, maxSources: 50 };
    });
  }

  /**
   * 2. 获取指定笔记本中的全量来源信息 (RPC: rLM1Ne)
   */
  async function getNotebookSources(notebookId) {
    if (!isServiceWorker) return dispatchToBackground('getNotebookSources', [notebookId]);
    const data = await executeDirectRpc('rLM1Ne', [notebookId, null, [2]], `/notebook/${notebookId}`);
    const rawList = data?.[0]?.[1];
    if (!Array.isArray(rawList)) return [];
    return rawList.filter(s => Array.isArray(s) && s.length > 0).map((s, idx) => {
      const id = Array.isArray(s[0]) && s[0].length > 0 ? String(s[0][0]) : `source_${idx}`;
      const title = typeof s[1] === 'string' && s[1] ? s[1] : 'Untitled';
      const typeCode = Array.isArray(s[2]) ? s[2][4] : 4;
      const rawConvId = Array.isArray(s[2]?.[13]) ? s[2][13][0] : null;
      const geminiConvId = (typeof rawConvId === 'string' && rawConvId) ? rawConvId.replace(/^c_/, '') : null;
      const geminiUrl = geminiConvId ? `https://gemini.google.com/app/${geminiConvId}` : null;
      const webUrl = Array.isArray(s[2]?.[7]) && typeof s[2][7][0] === 'string' ? s[2][7][0] : null;
      const isGeminiChat = typeCode === 18 || Boolean(geminiUrl);
      return { id, title, typeCode, isGeminiChat, geminiConvId, geminiUrl, webUrl };
    });
  }

  /**
   * 3. 批量删除指定来源 (RPC: tGMBJ)
   */
  async function deleteSources(sourceIds, notebookId = '/') {
    if (!isServiceWorker) return dispatchToBackground('deleteSources', [sourceIds, notebookId]);
    if (!sourceIds || sourceIds.length === 0) return true;
    const path = notebookId.startsWith('/notebook/') ? notebookId : (notebookId !== '/' ? `/notebook/${notebookId}` : '/');
    await executeDirectRpc('tGMBJ', [sourceIds.map(id => [id]), [2]], path);
    return true;
  }

  /**
   * 3.1 单个重命名指定来源 (RPC: b7Wfje)
   */
  async function renameSource(notebookId, sourceId, newTitle) {
    if (!isServiceWorker) return dispatchToBackground('renameSource', [notebookId, sourceId, newTitle]);
    if (!sourceId || !newTitle) return { success: false, error: '缺少来源ID或新标题' };
    const cleanTitle = newTitle.trim();
    const payload = [
      null,
      [sourceId],
      [[[cleanTitle]]],
      [2, null, [1], [1, null, null, null, null, null, null, null, null, null, [1, 3]]]
    ];
    const data = await executeDirectRpc('b7Wfje', payload, `/notebook/${notebookId}`);
    if (!data) {
      throw new Error('Google 服务器未确认该来源重命名 (RPC b7Wfje 无回执)');
    }
    const confirmedSource = Array.isArray(data?.[0]) ? data[0] : null;
    const confirmedTitle = typeof confirmedSource?.[1] === 'string' && confirmedSource[1] ? confirmedSource[1] : cleanTitle;
    return { success: true, sourceId, title: confirmedTitle };
  }

  /**
   * 4. 向指定笔记本追加文本/Markdown来源 (RPC: izAoDd)
   */
  async function addTextSource(notebookId, title, content) {
    if (!isServiceWorker) return dispatchToBackground('addTextSource', [notebookId, title, content]);
    const textItem = [null, [title || 'Pasted Text', content], null, 2, null, null, null, null, null, null, 1];
    const payload = [[textItem], notebookId, [2], [1, null, null, null, null, null, null, null, null, null, [1]]];
    await executeDirectRpc('izAoDd', payload, `/notebook/${notebookId}`);
    return true;
  }

  /**
   * 5. 批量添加 URL / YouTube 来源 (RPC: izAoDd)
   */
  async function addUrls(notebookId, urls) {
    if (!isServiceWorker) return dispatchToBackground('addUrls', [notebookId, urls]);
    const items = urls.map(u => {
      const url = typeof u === 'string' ? u : u.url;
      return (url.includes('youtube.com') || url.includes('youtu.be'))
        ? [null, null, null, null, null, null, null, [url]]
        : [null, null, [url]];
    });
    await executeDirectRpc('izAoDd', [items, notebookId], `/notebook/${notebookId}`);
    return true;
  }

  function extractAllText(data, maxDepth = 100) {
    if (maxDepth <= 0 || !data) return [];
    const texts = [];
    if (typeof data === 'string') {
      const trimmed = data.trim();
      if (trimmed) texts.push(trimmed);
      return texts;
    }
    if (Array.isArray(data)) {
      for (const item of data) {
        if (typeof item === 'string') {
          const trimmed = item.trim();
          if (trimmed) texts.push(trimmed);
        } else if (Array.isArray(item)) {
          texts.push(...extractAllText(item, maxDepth - 1));
        }
      }
    }
    return texts;
  }

  /**
   * 6. 静默拉取单个来源的完整正文内容 (RPC: hizoJc)
   */
  async function getSourceContent(notebookId, sourceId) {
    if (!isServiceWorker) return dispatchToBackground('getSourceContent', [notebookId, sourceId]);
    const data = await executeDirectRpc('hizoJc', [[sourceId], [2], [2]], `/notebook/${notebookId}`);
    const title = data?.[0]?.[1] || '';
    const body = data?.[3]?.[0] || data?.[3] || [];
    return { title, content: extractAllText(body).join('\n\n') };
  }

  /**
   * 私有辅助：解析笔记本当前活跃会话 ID (RPC: hPTbtc)
   */
  async function resolveConversationId(notebookId) {
    const convData = await executeDirectRpc('hPTbtc', [[2, null, null, RPC_BAG], null, notebookId, RPC_PAGE_SIZE], `/notebook/${notebookId}`);
    if (!Array.isArray(convData)) return null;
    const first = convData[0];
    if (Array.isArray(first)) {
      const item = first[0];
      return Array.isArray(item) ? item[0] : (typeof item === 'string' ? item : null);
    }
    return typeof first === 'string' ? first : null;
  }

  /**
   * 7. 导出全量完整对话记录 (RPC: hPTbtc + khqZz)
   */
  async function getChatHistory(notebookId) {
    if (!isServiceWorker) return dispatchToBackground('getChatHistory', [notebookId]);
    try {
      const convId = await resolveConversationId(notebookId);
      if (!convId || typeof convId !== 'string') {
        console.warn(LOG, `未能获取笔记本 [${notebookId}] 的会话 ID`);
        return [];
      }
      const msgData = await executeDirectRpc('khqZz', [[2, null, null, RPC_BAG], null, null, convId, RPC_PAGE_SIZE], `/notebook/${notebookId}`);
      const rawMsgs = msgData?.[0] || [];
      if (!Array.isArray(rawMsgs)) return [];

      const messages = [];
      for (let i = rawMsgs.length - 1; i >= 0; i--) {
        const m = rawMsgs[i];
        if (!Array.isArray(m)) continue;
        const id = m[0];
        if (m[2] === 1) {
          messages.push({ id, role: 'user', text: typeof m[3] === 'string' ? m[3] : '' });
        } else if (m[2] === 2) {
          const textArr = Array.isArray(m[4]) ? m[4][0] : null;
          const text = Array.isArray(textArr) && typeof textArr[0] === 'string' ? textArr[0] : (typeof m[4] === 'string' ? m[4] : '');
          messages.push({ id, role: 'assistant', text: text || '' });
        }
      }
      return messages;
    } catch (err) {
      console.error(LOG, `getChatHistory 异常:`, err);
      return [];
    }
  }

  /**
   * 7.1 一键静默清空对话历史 (RPC: hPTbtc + J7Gthc)
   */
  async function deleteChatHistory(notebookId) {
    if (!isServiceWorker) return dispatchToBackground('deleteChatHistory', [notebookId]);
    if (!notebookId) throw new Error('缺少 notebookId');
    const convId = await resolveConversationId(notebookId);
    if (!convId || typeof convId !== 'string') {
      return { success: true, empty: true };
    }
    await executeDirectRpc('J7Gthc', [[], String(convId), null, 1], `/notebook/${notebookId}`);
    return { success: true, convId };
  }

  /**
   * 8. 获取账户配额上限 (RPC: ZwVcOc)
   */
  async function getAccountLimits() {
    if (!isServiceWorker) return dispatchToBackground('getAccountLimits', []);
    const data = await executeDirectRpc('ZwVcOc', [], '/');
    const rawLimits = data?.[0]?.[1];
    return {
      maxNotebooks: rawLimits?.[1] || 100,
      maxSourcesPerNotebook: rawLimits?.[2] || 50,
      maxCharsPerSource: rawLimits?.[3] || 500000
    };
  }

  /**
   * 9. 触发 Google Drive 关联文档静默同步 (RPC: FLmJqe)
   */
  async function syncDriveSources(notebookId, sourceIds) {
    if (!isServiceWorker) return dispatchToBackground('syncDriveSources', [notebookId, sourceIds]);
    if (!sourceIds || sourceIds.length === 0) return { success: true, count: 0 };
    let syncedCount = 0;
    for (const id of sourceIds) {
      try {
        await executeDirectRpc('FLmJqe', [null, [id], [2]], `/notebook/${notebookId}`);
        syncedCount++;
      } catch (e) {
        console.warn(LOG, `Drive 同步来源 [${id}] 失败:`, e);
      }
    }
    return { success: true, count: syncedCount };
  }

  /**
   * 9.1 检测 Google Drive 来源是否过期 (RPC: yR9Yof)
   */
  async function checkDriveStaleness(notebookId, sourceIds) {
    if (!isServiceWorker) return dispatchToBackground('checkDriveStaleness', [notebookId, sourceIds]);
    const ids = Array.isArray(sourceIds) ? sourceIds.filter(Boolean) : [];
    const staleIds = [];
    const freshIds = [];
    const unknownIds = [];
    const BATCH_SIZE = 6;
    for (let i = 0; i < ids.length; i += BATCH_SIZE) {
      const chunk = ids.slice(i, i + BATCH_SIZE);
      await Promise.all(chunk.map(async (id) => {
        try {
          const data = await executeDirectRpc('yR9Yof', [null, [id], [2]], `/notebook/${notebookId}`);
          if (data?.[0]?.[1] === false) staleIds.push(id);
          else if (data?.[0]?.[1] === true) freshIds.push(id);
          else unknownIds.push(id);
        } catch (e) {
          unknownIds.push(id);
        }
      }));
    }
    return { staleIds, freshIds, unknownIds };
  }

  /**
   * 10. 批量导出当前笔记本的全部来源正文 (RPC: rLM1Ne + hizoJc)
   */
  async function exportAllSources(notebookId) {
    if (!isServiceWorker) return dispatchToBackground('exportAllSources', [notebookId]);
    const sources = await getNotebookSources(notebookId);
    if (!sources || sources.length === 0) return [];
    const results = [];
    for (const s of sources) {
      try {
        const data = await getSourceContent(notebookId, s.id);
        results.push({ id: s.id, title: s.title || data.title, content: data.content || '', typeCode: s.typeCode });
      } catch (err) {
        results.push({ id: s.id, title: s.title, content: '(无法读取正文内容)', typeCode: s.typeCode });
      }
    }
    return results;
  }

  /**
   * 11. 创建新笔记本 (RPC: CCqFvf)
   */
  async function createNotebook(title) {
    if (!isServiceWorker) return dispatchToBackground('createNotebook', [title]);
    const cleanTitle = (title || '未命名笔记本').trim();
    const data = await executeDirectRpc('CCqFvf', [cleanTitle], '/');
    const matched = JSON.stringify(data).match(/\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b/);
    if (!matched) throw new Error('创建笔记本失败: 未能获取新笔记本 ID');
    return matched[0];
  }

  /**
   * 11.1 重命名笔记本 (RPC: s0tc2d)
   */
  async function renameNotebook(notebookId, newTitle) {
    if (!isServiceWorker) return dispatchToBackground('renameNotebook', [notebookId, newTitle]);
    if (!notebookId || !newTitle || !newTitle.trim()) throw new Error('缺少笔记本 ID 或新标题');
    const cleanTitle = newTitle.trim();
    const payload = [notebookId, [[null, null, null, [null, cleanTitle]]]];
    await executeDirectRpc('s0tc2d', payload, `/notebook/${notebookId}`);
    return { success: true, notebookId, title: cleanTitle };
  }

  /**
   * 12. 云端克隆/复制笔记本 (RPC: te3DCe)
   */
  async function cloneNotebook(notebookId, newTitle) {
    if (!isServiceWorker) return dispatchToBackground('cloneNotebook', [notebookId, newTitle]);
    const cleanTitle = (newTitle || '笔记本副本').trim();
    const data = await executeDirectRpc('te3DCe', [null, notebookId, cleanTitle], '/');
    const allMatches = JSON.stringify(data).match(/\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b/g) || [];
    const newId = allMatches.find(id => id.toLowerCase() !== notebookId.toLowerCase());
    if (!newId) throw new Error('复制笔记本失败: 服务端未返回新笔记本 ID');
    return { newNotebookId: newId, newNotebookTitle: cleanTitle };
  }

  /**
   * 13. 删除笔记本 (RPC: WWINqb)
   */
  async function deleteNotebook(notebookId) {
    if (!isServiceWorker) return dispatchToBackground('deleteNotebook', [notebookId]);
    await executeDirectRpc('WWINqb', [[notebookId], [2]], '/');
    return { success: true };
  }

  /**
   * 14. 聚合合并多个笔记本为一个全新知识库
   */
  async function mergeNotebooks(sourceNotebookIds, targetTitle) {
    if (!isServiceWorker) return dispatchToBackground('mergeNotebooks', [sourceNotebookIds, targetTitle]);
    if (!sourceNotebookIds || sourceNotebookIds.length === 0) throw new Error('未指定需要合并的笔记本');
    const targetNotebookId = await createNotebook(targetTitle);
    let totalMoved = 0;
    const errors = [];
    for (const nbId of sourceNotebookIds) {
      try {
        const sources = await getNotebookSources(nbId);
        for (const s of sources) {
          try {
            const detail = await getSourceContent(nbId, s.id);
            if (detail && detail.content) {
              await addTextSource(targetNotebookId, s.title || detail.title, detail.content);
              totalMoved++;
            }
          } catch (srcErr) {
            errors.push(`${s.title}: ${srcErr.message}`);
          }
        }
      } catch (nbErr) {
        errors.push(`笔记本 ${nbId}: ${nbErr.message}`);
      }
    }
    return { success: true, targetNotebookId, totalMoved, errors };
  }

  /**
   * 15. 切换 NotebookLM AI 输出语言 (RPC: hT54vc)
   */
  async function changeOutputLanguage(langCode) {
    if (!isServiceWorker) return dispatchToBackground('changeOutputLanguage', [langCode]);
    const code = typeof langCode === 'string' ? langCode.trim() : '';
    const langNode = code ? [code] : [];
    await executeDirectRpc('hT54vc', [[[null, [[null, null, null, null, langNode]]]]], '/');
    return { success: true, langCode: code };
  }

  /**
   * 16. Gemini 对话云端原生重命名 (RPC: MUAZcd & ESY5D)
   */
  async function renameGeminiConversation(convId, newTitle, tokenHints = null) {
    if (!isServiceWorker) return dispatchToBackground('renameGeminiConversation', [convId, newTitle, tokenHints]);
    if (!convId || !newTitle) throw new Error('缺少会话ID或新标题');
    const cleanTitle = newTitle.trim();
    executeGeminiRpc('ESY5D', [null, [5]], `/app/${convId}`, tokenHints).catch(() => {});
    const res = await executeGeminiRpc('MUAZcd', [null, [['title']], [`c_${convId}`, cleanTitle]], `/app/${convId}`, tokenHints);
    return { success: true, convId, title: cleanTitle, raw: res };
  }

  async function getGeminiNotebookDictionary(tokenHints = null) {
    const now = Date.now();
    if (cachedNotebookDict && (now - notebookDictTimestamp < 300000)) return cachedNotebookDict;
    const dict = new Map();
    try {
      const res = await executeGeminiRpc('CNgdBe', [2, ['zh-CN'], 0, null, [2]], '/app', tokenHints);
      const items = res?.[2];
      if (Array.isArray(items)) {
        items.forEach(it => {
          if (Array.isArray(it) && it[0]) {
            const resId = String(it[0]);
            const uuid = resId.replace(/^notebooks\//, '');
            const title = it[1]?.[0] || '笔记本';
            dict.set(uuid, title);
            dict.set(resId, title);
          }
        });
      }
      cachedNotebookDict = dict;
      notebookDictTimestamp = now;
    } catch (err) {
      console.warn(LOG, '拉取 Gemini 笔记本字典失败:', err);
    }
    return dict;
  }

  /**
   * 17. 获取 Gemini 当前对话绑定的笔记本信息 (RPC: hNvQHb + CNgdBe 字典反查)
   */
  async function getGeminiConversationNotebook(convId, tokenHints = null) {
    if (!isServiceWorker) return dispatchToBackground('getGeminiConversationNotebook', [convId, tokenHints]);
    if (!convId) return null;
    const cleanId = convId.replace(/^c_/, '');
    let localTitle = null;
    try {
      const stored = await chrome.storage.local.get('nlm_gemini_notebook_bindings');
      const bindings = stored?.nlm_gemini_notebook_bindings || {};
      const localBinding = bindings[cleanId] || bindings[`c_${cleanId}`];
      if (localBinding?.notebookId) {
        return { success: true, convId: cleanId, notebookId: localBinding.notebookId, notebookTitle: localBinding.notebookTitle || null };
      }
      localTitle = localBinding?.notebookTitle || null;
    } catch (_) {}

    if (localTitle) {
      const dict = await getGeminiNotebookDictionary(tokenHints);
      for (const [k, v] of dict.entries()) {
        if (!k.startsWith('notebooks/') && v === localTitle) {
          return { success: true, convId: cleanId, notebookId: k, notebookTitle: localTitle };
        }
      }
    }

    try {
      const res = await executeGeminiRpc('hNvQHb', [`c_${cleanId}`, 10, null, 1, [1], [4], null, 1], `/app/${cleanId}`, tokenHints);
      const str = typeof res === 'string' ? res : JSON.stringify(res || {});
      const match = str.match(/notebooks\/([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})/);
      if (!match) return { success: true, convId: cleanId, notebookId: null, notebookTitle: localTitle };

      const notebookId = match[1];
      const dict = await getGeminiNotebookDictionary(tokenHints);
      let notebookTitle = dict.get(notebookId);
      if (!notebookTitle) {
        try {
          const hit = (await listNotebooks()).find(n => n.id === notebookId);
          if (hit) notebookTitle = hit.title;
        } catch (_) {}
      }
      return { success: true, convId: cleanId, notebookId, notebookTitle: notebookTitle || '已关联笔记本' };
    } catch (e) {
      console.warn(LOG, `获取 Gemini 对话 [${cleanId}] 归属笔记本失败:`, e);
      return { success: false, convId: cleanId, error: e.message };
    }
  }

  return {
    listNotebooks,
    getNotebookSources,
    deleteSources,
    renameSource,
    renameNotebook,
    renameGeminiConversation,
    getGeminiConversationNotebook,
    addTextSource,
    addUrls,
    getSourceContent,
    getChatHistory,
    deleteChatHistory,
    getAccountLimits,
    syncDriveSources,
    checkDriveStaleness,
    exportAllSources,
    createNotebook,
    cloneNotebook,
    deleteNotebook,
    mergeNotebooks,
    changeOutputLanguage
  };
})();
