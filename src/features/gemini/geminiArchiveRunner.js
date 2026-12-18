/**
 * NLM Enhancer - Gemini 双轨归档执行引擎 (NLM.GeminiArchiveRunner)
 * 职责：
 * 1. 主轨：优先调用原生 GraphQL 关联对话到目标笔记本（通吃普通与任务模式）
 * 2. 兜底轨：原生接口失败/签名轮换时自动降级 izAoDd 推送清洗后的 Markdown
 * 3. 执行 Gemini 端 MUAZcd 改名、写入本地交接缓存、更新笔记本绑定记忆与可选导出
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.GeminiArchiveRunner = (() => {
  if (window.self !== window.top) {
    return {};
  }

  const STORAGE_LAST_NB_KEY = 'nlm_archive_last_nb_v1';
  const STORAGE_PROJ_MAP_KEY = 'nlm_archive_proj_nb_map_v1';

  function triggerLocalMarkdownDownload(filename, content) {
    const safeName = filename.replace(/[\\/:*?"<>|]/g, '_').slice(0, 120) + '.md';
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = safeName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function saveNotebookMemory(notebookId, projectTag) {
    try {
      const updates = { [STORAGE_LAST_NB_KEY]: notebookId };
      if (projectTag) {
        const res = await chrome.storage.local.get(STORAGE_PROJ_MAP_KEY);
        const map = res?.[STORAGE_PROJ_MAP_KEY] || {};
        map[projectTag.toLowerCase()] = notebookId;
        updates[STORAGE_PROJ_MAP_KEY] = map;
      }
      await chrome.storage.local.set(updates);
    } catch (_) {}
  }

  async function restorePreferredNotebookId(notebooks, projectTag) {
    if (!Array.isArray(notebooks) || notebooks.length === 0) return null;
    try {
      const saved = await chrome.storage.local.get([STORAGE_LAST_NB_KEY, STORAGE_PROJ_MAP_KEY]);
      const projMap = saved?.[STORAGE_PROJ_MAP_KEY] || {};
      const preferredId = (projectTag && projMap[projectTag.toLowerCase()]) || saved?.[STORAGE_LAST_NB_KEY];
      if (preferredId && notebooks.some((n) => n.id === preferredId)) {
        return preferredId;
      }
    } catch (_) {}
    return notebooks[0].id;
  }

  function notifyNotebookUpdated(convId, nb) {
    if (!convId || !nb?.id) return;
    NLM.GeminiNotebookHistory?.invalidateCache?.();
    window.dispatchEvent(new CustomEvent('nlm-gemini-notebook-updated', {
      detail: { convId, notebookId: nb.id, notebookTitle: nb.title }
    }));
  }

  async function executeArchive(params) {
    const {
      convId,
      nb,
      convData,
      tags,
      moduleTag = '',
      projectTag = '',
      finalTitle,
      geminiRenameTitle,
      syncRenameGemini,
      downloadBackup,
      copyHandoff,
      tokenHints = null
    } = params;

    const exporter = NLM.GeminiChatExporter;
    const markdown = exporter.buildArchiveMarkdown(convData, { finalTitle, tags });
    const handoffText = convData.handoffText || exporter.cleanHandoffText?.(convData.lastModelMarkdown) || '';

    let mode = 'native';
    let fallbackReason = '';

    // 1. 优先尝试原生 GraphQL 关联（通吃普通对话与任务模式）
    if (convId && typeof NLM.Rpc?.linkGeminiConversationToNotebook === 'function') {
      try {
        await NLM.Rpc.linkGeminiConversationToNotebook(convId, nb.id, nb.title, tokenHints);
        notifyNotebookUpdated(convId, nb);
      } catch (nativeErr) {
        console.warn('[NLM Archive] 原生 GraphQL 关联失败，自动降级 Markdown 推送:', nativeErr);
        mode = 'markdown';
        fallbackReason = nativeErr?.message || '原生接口不可用';
        await NLM.Rpc.addTextSource(nb.id, finalTitle, markdown);
      }
    } else {
      mode = 'markdown';
      fallbackReason = convId ? '原生接口未就绪' : '未识别会话 ID';
      await NLM.Rpc.addTextSource(nb.id, finalTitle, markdown);
    }

    await saveNotebookMemory(nb.id, projectTag);

    // 2. 同步重命名 Gemini 对话 (MUAZcd)
    let renamedGeminiTitle = '';
    if (syncRenameGemini && geminiRenameTitle && NLM.GeminiChatTitle?.renameCurrentConversation) {
      const ok = await NLM.GeminiChatTitle.renameCurrentConversation(geminiRenameTitle, { silent: true });
      if (ok) renamedGeminiTitle = geminiRenameTitle;
    }

    // 3. 双轨均写入本地交接缓存，供新对话「🔗 接续」秒搜预填
    if (handoffText && NLM.GeminiHandoffStore?.saveHandoff) {
      await NLM.GeminiHandoffStore.saveHandoff({
        convId,
        title: renamedGeminiTitle || finalTitle,
        projectTag,
        moduleTag,
        notebookId: nb.id,
        notebookTitle: nb.title,
        mode,
        handoffText,
        url: convData.url || window.location.href
      });
    }

    // 4. 可选本地备份与剪贴板复制
    if (downloadBackup) {
      triggerLocalMarkdownDownload(finalTitle, markdown);
    }

    let copiedHandoff = false;
    if (copyHandoff && handoffText) {
      try {
        await navigator.clipboard.writeText(handoffText);
        copiedHandoff = true;
      } catch (_) {}
    }

    return {
      mode,
      fallbackReason,
      nb,
      finalTitle,
      renamedGeminiTitle,
      copiedHandoff,
      handoffText
    };
  }

  return {
    executeArchive,
    restorePreferredNotebookId,
    saveNotebookMemory,
    triggerLocalMarkdownDownload
  };
})();
