/**
 * GN Clipper Background Service Worker
 * 负责右键菜单注册、跨标签页通信协调、批量导入调度与双轨制入库桥接
 */

try {
  importScripts('utils/bridge.js');
} catch (e) {
  console.warn('[GNClipper BG] Failed to import bridge.js:', e);
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: 'gn-clip-selection',
    title: '✂️ 剪藏选中内容到 NotebookLM',
    contexts: ['selection']
  });

  chrome.contextMenus.create({
    id: 'gn-clip-page',
    title: '📑 剪藏整篇网页到 NotebookLM',
    contexts: ['page']
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!tab || !tab.id) return;

  if (info.menuItemId === 'gn-clip-selection' && info.selectionText) {
    const item = {
      title: tab.title || '选中文档片段',
      url: tab.url,
      content: info.selectionText,
      mode: 'selection',
      timestamp: Date.now()
    };
    await saveToClipperQueue(item);
  } else if (info.menuItemId === 'gn-clip-page') {
    chrome.action.openPopup();
  }
});

async function saveToClipperQueue(item) {
  const result = await chrome.storage.local.get(['gn_clipper_queue']);
  const queue = result.gn_clipper_queue || [];
  queue.unshift(item);
  await chrome.storage.local.set({ gn_clipper_queue: queue.slice(0, 50) });
}

chrome.runtime.onMessage.addListener((req, sender, sendResponse) => {
  if (req.action === 'GN_PUSH_BATCH_YOUTUBE') {
    (async () => {
      try {
        let targetTab = await NLMBridge.findNotebookLMTab();
        if (!targetTab) {
          targetTab = await chrome.tabs.create({ url: 'https://notebooklm.google.com/' });
          await new Promise(r => setTimeout(r, 3500));
        }
        const res = await NLMBridge.sendBatchYouTubeToNotebookLM(targetTab.id, req.items);
        sendResponse(res);
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }
});
