/**
 * NLM Enhancer Background Script (v1.9.9)
 */

try {
  importScripts('src/utils/nlmRpcCore.js', 'src/utils/nlmRpc.js', 'src/utils/nlmRpcCollections.js', 'src/utils/nlmRpcStudio.js', 'src/utils/nlmRpcGemini.js');
} catch (e) {
  console.warn('[NLM BG] Failed to import nlmRpc:', e);
}

// NotebookLM CSP 解除：移除 CSP 头以允许扩展脚本安全运行离线渲染
chrome.declarativeNetRequest.updateDynamicRules({
  removeRuleIds: [1, 2, 3],
  addRules: [
    {
      id: 2,
      priority: 1,
      action: {
        type: "modifyHeaders",
        responseHeaders: [
          { header: "Content-Security-Policy", operation: "remove" },
          { header: "X-Content-Security-Policy", operation: "remove" }
        ]
      },
      condition: {
        urlFilter: "||notebooklm.google.com/*",
        resourceTypes: ["main_frame", "sub_frame"]
      }
    },
    {
      id: 3,
      priority: 1,
      action: {
        type: "modifyHeaders",
        responseHeaders: [
          { header: "Content-Security-Policy", operation: "remove" },
          { header: "X-Content-Security-Policy", operation: "remove" }
        ]
      },
      condition: {
        urlFilter: "||notebook.google.com/*",
        resourceTypes: ["main_frame", "sub_frame"]
      }
    }
  ]
});

function setupContextMenus() {
  if (!chrome.contextMenus) return;
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'nlm-send-page', title: '发送当前网页到 NotebookLM', contexts: ['page'] });
    chrome.contextMenus.create({ id: 'nlm-send-link', title: '发送此链接到 NotebookLM', contexts: ['link'] });
    chrome.contextMenus.create({ id: 'nlm-send-selection', title: '发送选中文本到 NotebookLM', contexts: ['selection'] });
  });
}

let pickerWindowId = null;

async function openClipPicker(info, tab) {
  const mode = info.menuItemId === 'nlm-send-selection'
    ? 'selection'
    : (info.menuItemId === 'nlm-send-link' ? 'link' : 'page');
  const url = mode === 'link' ? info.linkUrl : (info.pageUrl || tab?.url || '');
  const payload = {
    mode,
    url,
    title: (tab?.title || '').trim(),
    selectionText: info.selectionText || '',
    createdAt: Date.now()
  };

  const storeApi = chrome.storage.session || chrome.storage.local;
  await storeApi.set({ nlm_pending_clip_v1: payload });

  if (pickerWindowId !== null) {
    await chrome.windows.remove(pickerWindowId).catch(() => {});
    pickerWindowId = null;
  }

  const width = 480;
  const height = 620;
  const opts = {
    url: chrome.runtime.getURL('picker/index.html'),
    type: 'popup',
    width,
    height,
    focused: true
  };
  try {
    if (tab?.windowId) {
      const parentWin = await chrome.windows.get(tab.windowId);
      if (typeof parentWin.left === 'number' && typeof parentWin.width === 'number') {
        opts.left = Math.max(0, Math.round(parentWin.left + (parentWin.width - width) / 2));
        opts.top = Math.max(0, Math.round((parentWin.top || 0) + ((parentWin.height || height) - height) / 2));
      }
    }
  } catch (_) {}

  const win = await chrome.windows.create(opts);
  pickerWindowId = win?.id ?? null;
}

if (chrome.contextMenus?.onClicked) {
  chrome.contextMenus.onClicked.addListener((info, tab) => {
    openClipPicker(info, tab).catch((err) => {
      console.error('[NLM BG] 打开剪藏选择器失败:', err);
    });
  });
}

chrome.runtime.onStartup.addListener(() => {
  setupContextMenus();
});

chrome.runtime.onInstalled.addListener((details) => {
  setupContextMenus();
  if (details.reason === 'update') {
    const currentVersion = chrome.runtime.getManifest().version;
    chrome.storage.local.set({ nlmPendingUpdate: currentVersion });
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action === 'OPEN_MERMAID_TAB') {
    const url = msg.code
      ? chrome.runtime.getURL('studio/mermaid.html?code=' + encodeURIComponent(msg.code))
      : chrome.runtime.getURL('studio/mermaid.html');
    chrome.tabs.create({ url });
    sendResponse({ success: true });
    return true;
  }

  if (msg.action === 'GN_OPEN_TAB') {
    chrome.tabs.create({ url: msg.url || 'https://notebooklm.google.com/' });
    sendResponse({ success: true });
    return true;
  }

  if (msg.action === 'GN_FIND_NLM_TAB') {
    chrome.tabs.query({ url: ['https://notebooklm.google.com/*', 'https://notebook.google.com/*'] }).then(tabs => {
      if (tabs && tabs.length > 0) {
        const active = tabs.find(t => t.active) || tabs[0];
        sendResponse({ tab: { id: active.id, title: active.title, url: active.url } });
      } else {
        sendResponse({ tab: null });
      }
    }).catch(err => {
      sendResponse({ tab: null, error: err.message });
    });
    return true;
  }

  if (msg.action === 'GN_GET_SOURCES') {
    if (!msg.tabId) {
      sendResponse({ sources: [] });
      return true;
    }
    chrome.tabs.sendMessage(msg.tabId, { action: 'NLM_GET_SOURCES' }, (res) => {
      sendResponse({ sources: res?.sources || [] });
    });
    return true;
  }

  if (msg.action === 'NLM_EXEC_RPC') {
    (async () => {
      try {
        console.log('[NLM BG] Executing RPC:', msg.method, msg.args);
        const fn = NLM.Rpc && NLM.Rpc[msg.method];
        if (typeof fn !== 'function') throw new Error(`Unknown RPC method: ${msg.method}`);
        const result = await fn(...(msg.args || []));
        console.log('[NLM BG] RPC success:', msg.method, Array.isArray(result) ? `(${result.length} items)` : typeof result);
        sendResponse({ success: true, data: result });
      } catch (err) {
        console.error('[NLM BG] RPC execution failed:', msg.method, err);
        sendResponse({ success: false, error: err.message || String(err) });
      }
    })();
    return true;
  }

  if (msg.action === 'GN_PUSH_SOURCE') {
    (async () => {
      try {
        if (msg.notebookId && NLM.Rpc && typeof NLM.Rpc.addTextSource === 'function') {
          await NLM.Rpc.addTextSource(msg.notebookId, msg.title, msg.content);
          sendResponse({ success: true, silent: true });
          return;
        }

        let tabs = await chrome.tabs.query({ url: ['https://notebooklm.google.com/*', 'https://notebook.google.com/*'] });
        let targetTab = msg.tabId ? tabs.find(t => t.id === msg.tabId) : (tabs[0] || null);
        if (!targetTab) {
          targetTab = await chrome.tabs.create({ url: 'https://notebooklm.google.com/' });
          await new Promise(r => setTimeout(r, 3500));
        }
        chrome.tabs.sendMessage(targetTab.id, {
          action: 'NLM_ADD_SOURCE',
          title: msg.title,
          content: msg.content
        }, (res) => {
          sendResponse(res || { success: true });
        });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  if (msg.action === 'GN_PUSH_BATCH_YOUTUBE') {
    (async () => {
      try {
        if (msg.notebookId && NLM.Rpc && typeof NLM.Rpc.addUrls === 'function') {
          await NLM.Rpc.addUrls(msg.notebookId, msg.items);
          sendResponse({ success: true, count: msg.items.length, silent: true });
          return;
        }

        let tabs = await chrome.tabs.query({ url: ['https://notebooklm.google.com/*', 'https://notebook.google.com/*'] });
        let targetTab = tabs && tabs.length > 0 ? tabs[0] : null;
        if (!targetTab) {
          targetTab = await chrome.tabs.create({ url: 'https://notebooklm.google.com/' });
          await new Promise(r => setTimeout(r, 3500));
        }
        chrome.tabs.sendMessage(targetTab.id, {
          action: 'NLM_ADD_YOUTUBE_BATCH',
          items: msg.items
        }, (res) => {
          sendResponse(res || { success: true });
        });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  if (msg.action === 'NLM_LIST_OPEN_TABS') {
    (async () => {
      try {
        const granted = await chrome.permissions.contains({ permissions: ['tabs'] });
        if (!granted) {
          sendResponse({ success: true, needsPermission: true, tabs: [] });
          return;
        }
        const allTabs = await chrome.tabs.query({ currentWindow: true });
        const filtered = allTabs
          .filter(t => /^https?:\/\//i.test(t.url || '') && !/notebook(lm)?\.google\.com/i.test(t.url))
          .map(t => ({ id: t.id, title: t.title || t.url, url: t.url }));
        sendResponse({ success: true, needsPermission: false, tabs: filtered });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  if (msg.action === 'NLM_OPEN_TABS_GRANT') {
    chrome.tabs.create({ url: chrome.runtime.getURL('popup/index.html?grant=tabs') });
    sendResponse({ success: true });
    return true;
  }

  if (msg.action === 'NLM_FETCH_SITEMAP') {
    (async () => {
      try {
        const resp = await fetch(msg.url);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const xml = await resp.text();
        const matches = Array.from(xml.matchAll(/<loc>\s*(https?:\/\/[^<\s]+)\s*<\/loc>/gi));
        const urls = Array.from(new Set(matches.map(m => m[1]))).slice(0, 100);
        sendResponse({ success: true, urls });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  if (msg.action === 'NLM_SYNC_GEMINI_USAGE') {
    (async () => {
      try {
        if (globalThis.__nlmGeminiUsageSyncTabId) {
          sendResponse({ success: true, alreadyRunning: true });
          return;
        }
        const prefix = typeof msg.accountPrefix === 'string' && /^\/u\/\d+$/.test(msg.accountPrefix)
          ? msg.accountPrefix : '';
        const tab = await chrome.tabs.create({
          url: `https://gemini.google.com${prefix}/usage`,
          active: false
        });
        globalThis.__nlmGeminiUsageSyncTabId = tab.id;
        globalThis.__nlmGeminiUsageSyncTimer = setTimeout(() => {
          const tid = globalThis.__nlmGeminiUsageSyncTabId;
          globalThis.__nlmGeminiUsageSyncTabId = null;
          if (tid) chrome.tabs.remove(tid).catch(() => {});
        }, 15000);
        sendResponse({ success: true, tabId: tab.id });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  if (msg.action === 'NLM_GEMINI_USAGE_SYNCED') {
    const tid = globalThis.__nlmGeminiUsageSyncTabId;
    if (tid && sender?.tab?.id === tid) {
      clearTimeout(globalThis.__nlmGeminiUsageSyncTimer);
      globalThis.__nlmGeminiUsageSyncTabId = null;
      chrome.tabs.remove(tid).catch(() => {});
    }
    sendResponse({ success: true });
    return true;
  }

  if (msg.action === 'GN_FETCH_NOTEBOOKS') {
    (async () => {
      try {
        if (NLM.Rpc && typeof NLM.Rpc.listNotebooks === 'function') {
          const list = await NLM.Rpc.listNotebooks();
          if (list && list.length > 0) {
            chrome.storage.local.set({ nlm_user_notebooks: list });
            sendResponse({ success: true, notebooks: list });
            return;
          }
        }

        chrome.storage.local.get(['nlm_user_notebooks'], (storeRes) => {
          sendResponse({ success: true, notebooks: storeRes.nlm_user_notebooks || [] });
        });
      } catch (err) {
        chrome.storage.local.get(['nlm_user_notebooks'], (storeRes) => {
          sendResponse({ success: true, notebooks: storeRes.nlm_user_notebooks || [] });
        });
      }
    })();
    return true;
  }
});

