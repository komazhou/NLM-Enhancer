/**
 * NLM Enhancer - Google 原生云端合集/标签 RPC 扩展 (NLM.RpcCollections)
 * 职责：封装 I3xc3c / agX4Bc / le8sX / GyzE7e 并挂载至 NLM.Rpc
 * 遵循 SRP / DRY 规范，单文件 < 120 行
 */

var NLM = (typeof self !== 'undefined' ? self : window).NLM || {};
if (typeof self !== 'undefined') self.NLM = NLM;
if (typeof window !== 'undefined') window.NLM = NLM;

(() => {
  const core = NLM.RpcCore;
  if (!core) return;

  const { isServiceWorker, executeDirectRpc, dispatchToBackground } = core;
  const CLIENT_CTX = [2, null, null, [1, null, null, null, null, null, null, null, null, null, [1]]];
  const COLLECTION_TYPE = 3;

  function parseCollectionItem(item) {
    if (!Array.isArray(item) || typeof item[2] !== 'string' || !item[2]) return null;
    return {
      id: item[2],
      name: typeof item[0] === 'string' ? item[0] : '',
      emoji: typeof item[3] === 'string' ? item[3] : '',
      notebookIds: Array.isArray(item[1]) ? item[1].filter(id => typeof id === 'string') : []
    };
  }

  function extractCollections(raw, index) {
    const list = raw?.[index];
    if (!Array.isArray(list)) return [];
    return list.map(parseCollectionItem).filter(Boolean);
  }

  async function listCollections() {
    if (!isServiceWorker) return dispatchToBackground('listCollections', []);
    const res = await executeDirectRpc('I3xc3c', [CLIENT_CTX, null, COLLECTION_TYPE], '/');
    return extractCollections(res, 1);
  }

  async function createCollection(name, notebookIds = []) {
    if (!isServiceWorker) return dispatchToBackground('createCollection', [name, notebookIds]);
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('合集名称不能为空');
    const payload = [CLIENT_CTX, null, null, null, null, [[cleanName], null, notebookIds], COLLECTION_TYPE];
    const res = await executeDirectRpc('agX4Bc', payload, '/');
    const list = extractCollections(res, 2);
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].name === cleanName) return list[i];
    }
    return list[list.length - 1] || null;
  }

  async function updateCollection(collectionId, options = {}) {
    if (!isServiceWorker) return dispatchToBackground('updateCollection', [collectionId, options]);
    const ops = [];
    if (Array.isArray(options.addNotebookIds) && options.addNotebookIds.length > 0) {
      ops.push([null, null, null, options.addNotebookIds.map(id => [id])]);
    }
    if (Array.isArray(options.removeNotebookIds) && options.removeNotebookIds.length > 0) {
      ops.push([null, null, null, null, options.removeNotebookIds.map(id => [id])]);
    }
    if (options.name !== undefined) {
      ops.push([[String(options.name).trim()]]);
    }
    if (options.emoji !== undefined) {
      ops.push([[null, String(options.emoji)]]);
    }
    if (ops.length === 0) return true;
    await executeDirectRpc('le8sX', [CLIENT_CTX, null, collectionId, ops, COLLECTION_TYPE], '/');
    return true;
  }

  async function deleteCollection(collectionId) {
    if (!isServiceWorker) return dispatchToBackground('deleteCollection', [collectionId]);
    await executeDirectRpc('GyzE7e', [CLIENT_CTX, null, [collectionId], COLLECTION_TYPE], '/');
    return true;
  }

  NLM.Rpc = Object.assign(NLM.Rpc || {}, {
    listCollections,
    createCollection,
    updateCollection,
    deleteCollection
  });
})();
