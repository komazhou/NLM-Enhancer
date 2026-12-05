/**
 * NLM Enhancer - Studio 产物与联网研究 RPC 扩展 (NLM.RpcStudio)
 * 职责：封装 gArtLc / v9rmvd / rc3d8d / V5N4be / Ljjv0c / QA9ei / e3bVqc / LBwxtb
 * 遵循 SRP / DRY 规范，单文件 < 185 行，单函数 < 55 行
 */

var NLM = (typeof self !== 'undefined' ? self : window).NLM || {};
if (typeof self !== 'undefined') self.NLM = NLM;
if (typeof window !== 'undefined') window.NLM = NLM;

(() => {
  const core = NLM.RpcCore;
  if (!core) return;

  const { isServiceWorker, executeDirectRpc, dispatchToBackground } = core;
  const TYPE_MAP = { 1: 'audio_overview', 2: 'report', 3: 'video_overview', 4: 'flashcard', 5: 'mind_map', 7: 'infographic', 8: 'slide_deck', 9: 'data_table' };
  const SUBTYPE_MAP = { 1: 'flashcard', 2: 'quiz', 4: 'mind_map' };
  const DEEP_CTX = [2, null, [1], [1, null, null, null, null, null, null, null, null, null, [1, 3]]];
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  function findFirstHttpUrl(node, depth = 6) {
    if (depth <= 0 || !node) return '';
    if (typeof node === 'string' && /^https?:\/\//i.test(node)) return node;
    if (Array.isArray(node)) {
      for (const item of node) {
        const hit = findFirstHttpUrl(item, depth - 1);
        if (hit) return hit;
      }
    }
    return '';
  }

  function parseArtifactRecord(item) {
    if (!Array.isArray(item) || typeof item[0] !== 'string' || typeof item[1] !== 'string') return null;
    const code = item[2];
    let type = TYPE_MAP[code] || 'unknown';
    if (code === 4 && Array.isArray(item[9])) {
      type = SUBTYPE_MAP[item[9]?.[1]?.[0]] || 'flashcard';
    }
    let audioUrl = '';
    if (type === 'audio_overview' && Array.isArray(item[6])) {
      const streams = Array.isArray(item[6][5]) ? item[6][5] : [];
      const dl = streams.find(s => Array.isArray(s) && s[1] === 4) || streams.find(s => Array.isArray(s) && s[1] === 1);
      audioUrl = (dl && typeof dl[0] === 'string' && dl[0]) || findFirstHttpUrl(item[6]);
    }
    const ts = Array.isArray(item[10]) && typeof item[10][0] === 'number' ? new Date(item[10][0] * 1000).toISOString() : '';
    return { id: item[0], title: item[1], type, audioUrl, createdAt: ts };
  }

  function decodeHtmlEntities(str) {
    return String(str || '').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  }

  function parseAppData(html) {
    const m = String(html || '').match(/data-app-data=["']([^"']+)["']/i);
    if (!m) return null;
    try { return JSON.parse(decodeHtmlEntities(m[1])); } catch (_) { return null; }
  }

  function extractFlashcardText(block) {
    if (typeof block === 'string') return block.trim();
    const parts = block?.flashcardContentBlock;
    if (!Array.isArray(parts)) return '';
    return parts.map(p => (p.type === 'text' ? (p.content || '').trim() : (p.alt ? `[Image: ${p.alt}]` : '[Image]'))).filter(Boolean).join('\n');
  }

  async function listArtifacts(notebookId) {
    if (!isServiceWorker) return dispatchToBackground('listArtifacts', [notebookId]);
    const res = await executeDirectRpc('gArtLc', [[2], notebookId, 'NOT artifact.status = "ARTIFACT_STATUS_SUGGESTED"'], `/notebook/${notebookId}`);
    const list = Array.isArray(res?.[0]) ? res[0] : (Array.isArray(res) ? res : []);
    return list.map(parseArtifactRecord).filter(Boolean);
  }

  async function getArtifactDetails(notebookId, artifactId) {
    if (!isServiceWorker) return dispatchToBackground('getArtifactDetails', [notebookId, artifactId]);
    const res = await executeDirectRpc('v9rmvd', [artifactId], `/notebook/${notebookId}`);
    const raw = res?.[0];
    const parsed = typeof raw?.[2] === 'string' ? JSON.parse(raw[2]) : raw;
    const item = Array.isArray(parsed?.[0]) ? parsed[0] : parsed;
    const html = Array.isArray(item?.[9]) ? item[9][0] : '';
    const appData = parseAppData(html) || {};
    const flashcards = Array.isArray(appData.flashcards)
      ? appData.flashcards.map(c => ({ front: extractFlashcardText(c.f), back: extractFlashcardText(c.b) }))
      : [];
    const questions = Array.isArray(appData.quiz)
      ? appData.quiz.map(q => ({
          question: q.question || '',
          options: Array.isArray(q.answerOptions) ? q.answerOptions : [],
          answer: (Array.isArray(q.answerOptions) ? q.answerOptions.find(o => o.isCorrect)?.text : '') || '',
          explanation: q.explanation || ''
        }))
      : [];
    return { id: item?.[0] || artifactId, title: item?.[1] || 'Studio Artifact', flashcards, questions };
  }

  async function renameArtifact(notebookId, artifactId, newTitle) {
    if (!isServiceWorker) return dispatchToBackground('renameArtifact', [notebookId, artifactId, newTitle]);
    await executeDirectRpc('rc3d8d', [[artifactId, String(newTitle || '').trim()], [['title']]], `/notebook/${notebookId}`);
    return true;
  }

  async function deleteArtifact(notebookId, artifactId) {
    if (!isServiceWorker) return dispatchToBackground('deleteArtifact', [notebookId, artifactId]);
    await executeDirectRpc('V5N4be', [[2], artifactId], `/notebook/${notebookId}`);
    return true;
  }

  async function startResearch(notebookId, query, mode = 'fast', source = 'web') {
    if (!isServiceWorker) return dispatchToBackground('startResearch', [notebookId, query, mode, source]);
    const srcCode = source === 'drive' ? 2 : 1;
    const q = String(query || '').trim();
    const isDeep = mode === 'deep';
    const payload = isDeep
      ? [DEEP_CTX, null, [q, srcCode], 5, notebookId]
      : [[q, srcCode], null, 1, notebookId];
    const res = await executeDirectRpc(isDeep ? 'QA9ei' : 'Ljjv0c', payload, `/notebook/${notebookId}`);
    const taskId = Array.isArray(res) ? (res.find(x => typeof x === 'string' && UUID_RE.test(x)) || (typeof res[0] === 'string' ? res[0] : '')) : '';
    if (!taskId) throw new Error('未能获取研究任务 ID');
    return { taskId };
  }

  async function pollResearch(notebookId) {
    if (!isServiceWorker) return dispatchToBackground('pollResearch', [notebookId]);
    const res = await executeDirectRpc('e3bVqc', [null, null, notebookId], `/notebook/${notebookId}`);
    const rows = Array.isArray(res) && res.length === 1 && Array.isArray(res[0]) && (res[0].length === 0 || Array.isArray(res[0][0])) ? res[0] : (Array.isArray(res) ? res : []);
    return rows.filter(r => Array.isArray(r) && typeof r[0] === 'string' && Array.isArray(r[1])).map(r => {
      const info = r[1];
      const rawList = Array.isArray(info[3]?.[0]) ? info[3][0] : [];
      const sources = rawList.filter(s => Array.isArray(s) && (s[0] || s[1])).map(s => ({
        url: typeof s[0] === 'string' ? s[0] : '',
        title: typeof s[1] === 'string' ? s[1] : ''
      })).filter(s => /^https?:\/\//i.test(s.url));
      return { taskId: r[0], sources };
    });
  }

  async function importResearchSources(notebookId, taskId, sources) {
    if (!isServiceWorker) return dispatchToBackground('importResearchSources', [notebookId, taskId, sources]);
    const items = (sources || []).map(s => [null, null, [String(s.url || ''), String(s.title || '')], null, null, null, null, null, null, null, 2]);
    if (!items.length) throw new Error('未选择任何来源');
    await executeDirectRpc('LBwxtb', [null, [1], String(taskId), notebookId, items], `/notebook/${notebookId}`);
    return { imported: items.length };
  }

  NLM.Rpc = Object.assign(NLM.Rpc || {}, {
    listArtifacts,
    getArtifactDetails,
    renameArtifact,
    deleteArtifact,
    startResearch,
    pollResearch,
    importResearchSources
  });
})();
