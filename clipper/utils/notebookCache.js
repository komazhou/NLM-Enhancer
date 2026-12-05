/**
 * GN Clipper - Notebook Cache & Synchronization Manager
 * 职责：管理与同步 Google NotebookLM 笔记本列表、来源数量配额与本地缓存
 */

var GNNotebookCache = (() => {
  const STORAGE_KEY = 'nlm_user_notebooks';

  /**
   * 获取本地缓存的所有笔记本列表（严禁伪造假数据，无数据则返回空数组）
   */
  async function getNotebooks() {
    return new Promise((resolve) => {
      chrome.storage.local.get([STORAGE_KEY], (res) => {
        const list = res[STORAGE_KEY];
        if (Array.isArray(list) && list.length > 0) {
          resolve(list);
        } else {
          resolve([]);
        }
      });
    });
  }

  /**
   * 保存更新笔记本列表到本地缓存
   */
  async function saveNotebooks(notebooks) {
    return new Promise((resolve) => {
      chrome.storage.local.set({ [STORAGE_KEY]: notebooks }, () => {
        resolve(true);
      });
    });
  }

  /**
   * 更新单个笔记本的来源计数
   */
  async function incrementSourceCount(notebookId, addedCount = 1) {
    const list = await getNotebooks();
    const target = list.find(nb => nb.id === notebookId);
    if (target) {
      target.sourceCount = Math.min(50, (target.sourceCount || 0) + addedCount);
      await saveNotebooks(list);
    }
  }

  /**
   * 新建一个笔记本并追加到缓存列表顶部
   */
  async function addNotebook(title, icon = '📓') {
    const list = await getNotebooks();
    const newNb = {
      id: 'nb-' + Date.now(),
      title: title.trim(),
      icon,
      sourceCount: 0,
      maxSources: 50,
      createdAt: Date.now()
    };
    list.unshift(newNb);
    await saveNotebooks(list);
    return newNb;
  }

  /**
   * 通过后台通信获取用户真实的 NotebookLM 笔记本列表
   */
  async function fetchRemoteNotebooks() {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage({ action: 'GN_FETCH_NOTEBOOKS' }, async (res) => {
        if (!chrome.runtime.lastError && res && Array.isArray(res.notebooks) && res.notebooks.length > 0) {
          await saveNotebooks(res.notebooks);
          resolve(res.notebooks);
        } else {
          resolve([]);
        }
      });
    });
  }

  return {
    getNotebooks,
    saveNotebooks,
    incrementSourceCount,
    addNotebook,
    fetchRemoteNotebooks
  };
})();

if (typeof window !== 'undefined') {
  window.GNNotebookCache = GNNotebookCache;
}
