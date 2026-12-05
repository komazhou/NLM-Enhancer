/**
 * GN Clipper - NotebookLM Bridge
 * 负责探测当前浏览器中已打开的 NotebookLM 标签页并触发双轨制（协同/独立）自动入库协议
 */

const NLMBridge = (() => {
  const hasTabsApi = typeof chrome !== 'undefined' && chrome.tabs && typeof chrome.tabs.query === 'function';

  /**
   * 寻找用户当前处于打开状态的 NotebookLM 标签页
   */
  async function findNotebookLMTab() {
    if (hasTabsApi) {
      const tabs = await chrome.tabs.query({
        url: [
          'https://notebooklm.google.com/*',
          'https://notebook.google.com/*'
        ]
      });
      if (tabs && tabs.length > 0) {
        const active = tabs.find(t => t.active);
        return active || tabs[0];
      }
      return null;
    }

    return new Promise((resolve) => {
      chrome.runtime.sendMessage({ action: 'GN_FIND_NLM_TAB' }, (res) => {
        if (chrome.runtime.lastError || !res || !res.tab) {
          resolve(null);
        } else {
          resolve(res.tab);
        }
      });
    });
  }

  /**
   * 协同模式：查询 NotebookLM 标签页中当前已有来源（用于智能查重与过滤）
   */
  async function getExistingSources(tabId) {
    if (hasTabsApi) {
      return new Promise((resolve) => {
        chrome.tabs.sendMessage(tabId, { action: 'NLM_GET_SOURCES' }, (res) => {
          if (chrome.runtime.lastError || !res || !res.sources) {
            resolve([]);
          } else {
            resolve(res.sources);
          }
        });
      });
    }

    return new Promise((resolve) => {
      chrome.runtime.sendMessage({ action: 'GN_GET_SOURCES', tabId }, (res) => {
        if (chrome.runtime.lastError || !res || !res.sources) {
          resolve([]);
        } else {
          resolve(res.sources);
        }
      });
    });
  }

  /**
   * 向 NotebookLM 发送文本剪藏来源
   */
  async function sendToNotebookLM(tabId, title, content) {
    if (hasTabsApi) {
      return new Promise((resolve) => {
        chrome.tabs.sendMessage(tabId, {
          action: 'NLM_ADD_SOURCE',
          title,
          content
        }, (response) => {
          if (chrome.runtime.lastError || !response?.success) {
            resolve({ success: false, fallback: true });
          } else {
            resolve(response);
          }
        });
      });
    }

    return new Promise((resolve) => {
      chrome.runtime.sendMessage({
        action: 'GN_PUSH_SOURCE',
        tabId,
        title,
        content
      }, (res) => {
        if (chrome.runtime.lastError || !res || !res.success) {
          resolve({ success: false, fallback: true });
        } else {
          resolve(res);
        }
      });
    });
  }

  /**
   * 双轨制批量导入 YouTube 视频链接到 NotebookLM
   */
  async function sendBatchYouTubeToNotebookLM(tabId, items) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage({
        action: 'GN_PUSH_BATCH_YOUTUBE',
        tabId,
        items
      }, (res) => {
        if (chrome.runtime.lastError) {
          resolve({ success: false, error: chrome.runtime.lastError.message });
        } else {
          resolve(res || { success: true });
        }
      });
    });
  }

  return {
    findNotebookLMTab,
    getExistingSources,
    sendToNotebookLM,
    sendBatchYouTubeToNotebookLM
  };
})();

if (typeof window !== 'undefined') {
  window.NLMBridge = NLMBridge;
}
