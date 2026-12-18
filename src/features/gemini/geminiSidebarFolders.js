/**
 * Gemini Sidebar Folders & Auto-Grouping (轻量侧边栏自动分组 + 本地文件夹)
 * 职责：
 * 1. 非侵入式注入 Gemini 侧边栏（绝不移动/篡改原生 Angular 会话节点，零跳转冲突）；
 * 2. 按标题前缀自动归组（专利/事务/开发/自媒体/配置/日常）并按状态图标排序（🔥>🚧>⏳>普通>✅）；
 * 3. 支持自定义本地文件夹（新建/配色/一键归入当前对话/重命名/移除/JSON 备份还原），按账号路径隔离。
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.GeminiSidebarFolders = (() => {
  if (window.self !== window.top) {
    return { init() {}, destroy() {} };
  }

  const ROOT_ID = 'nlm-gemini-folders-root';
  const MAX_CACHED_CHATS = 500;
  const COLORS = ['#1a73e8', '#0f9d58', '#f59e0b', '#e91e63', '#8b5cf6', '#06b6d4'];

  const DEFAULT_AUTO_GROUPS = [
    { key: '工作', label: '工作', icon: '💼', color: '#1a73e8' },
    { key: '学习', label: '学习', icon: '📚', color: '#8b5cf6' },
    { key: '开发', label: '开发', icon: '💻', color: '#0f9d58' },
    { key: '创作', label: '创作', icon: '✍️', color: '#e91e63' },
    { key: '生活', label: '生活', icon: '🏠', color: '#06b6d4' }
  ];

  const EXTRA_ICON_MAP = {
    '专利': '⚖️',
    '事务': '📋',
    '自媒体': '🎬',
    '配置': '⚙️',
    '日常': '🏠'
  };

  const LEGACY_KEY_MAP = {
    patent: '专利',
    admin: '事务',
    dev: '开发',
    media: '自媒体',
    config: '配置',
    daily: '日常'
  };

  const LIMIT_PRESETS = [3, 5, 8, 0]; // 0 表示全部显示

  let rootEl = null;
  let observer = null;
  let syncTimer = null;
  let layoutTimer = null;
  let isInitialized = false;
  let searchKeyword = '';
  let showCreator = false;
  let showAllGroups = false;
  let selectedColor = COLORS[0];
  let lastPathname = '';

  let state = {
    panelCollapsed: false,
    visibleGroupLimit: 5,
    collapsedGroups: {},
    manualGroupOverrides: {}, // { [convId]: autoGroupKey }
    folders: [], // [{ id, name, color, chatIds: [] }]
    chats: {}    // { [convId]: { id, title, href, lastSeen } }
  };

  function getAccountKey() {
    const m = window.location.pathname.match(/^\/u\/(\d+)/);
    return `nlm_gemini_folders_u${m ? m[1] : '0'}`;
  }

  function getCurrentConvId() {
    const m = window.location.pathname.match(/\/(?:app|gem\/[^/]+)\/([a-zA-Z0-9_-]+)/);
    return m ? m[1] : null;
  }

  function getStatusRank(title) {
    if (!title) return 3;
    if (title.includes('🔥')) return 0;
    if (title.includes('🚧')) return 1;
    if (title.includes('⏳')) return 2;
    if (title.includes('✅')) return 4;
    return 3;
  }

  function normalizeGroupKey(raw) {
    if (!raw) return null;
    return LEGACY_KEY_MAP[raw] || raw;
  }

  function matchAutoGroupKey(title) {
    if (!title) return null;
    const m = title.match(/^(?:[🔥🚧⏳✅📌⭐🔹🔸]\s*)?([\u4e00-\u9fa5A-Za-z0-9_]{1,8})\s*[|｜]/);
    return m ? m[1].trim() : null;
  }

  function getGroupMeta(label) {
    const preset = DEFAULT_AUTO_GROUPS.find((g) => g.label === label);
    if (preset) return preset;
    return { key: label, label, icon: EXTRA_ICON_MAP[label] || '🏷️', color: '#1a73e8' };
  }

  function getQuickModules() {
    const discovered = new Set();
    Object.values(state.chats || {}).forEach((c) => {
      const k = normalizeGroupKey(state.manualGroupOverrides?.[c.id]) || matchAutoGroupKey(c.title);
      if (k) discovered.add(k);
    });
    const merged = [...discovered];
    DEFAULT_AUTO_GROUPS.forEach((g) => {
      if (!discovered.has(g.label)) merged.push(g.label);
    });
    return merged.slice(0, 8);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  async function loadState() {
    const key = getAccountKey();
    const res = await chrome.storage.local.get([key]);
    if (res?.[key] && typeof res[key] === 'object') {
      state = Object.assign(
        { panelCollapsed: false, visibleGroupLimit: 5, collapsedGroups: {}, manualGroupOverrides: {}, folders: [], chats: {} },
        res[key]
      );
      if (!state.manualGroupOverrides) state.manualGroupOverrides = {};
      if (typeof state.visibleGroupLimit !== 'number') state.visibleGroupLimit = 5;
    }
  }

  function saveState() {
    // 裁剪超过上限的最旧缓存（保留仍在自定义文件夹中的会话）
    const pinnedSet = new Set(Object.keys(state.manualGroupOverrides || {}));
    state.folders.forEach((f) => (f.chatIds || []).forEach((id) => pinnedSet.add(id)));
    const ids = Object.keys(state.chats);
    if (ids.length > MAX_CACHED_CHATS) {
      ids
        .filter((id) => !pinnedSet.has(id))
        .sort((a, b) => (state.chats[a].lastSeen || 0) - (state.chats[b].lastSeen || 0))
        .slice(0, ids.length - MAX_CACHED_CHATS)
        .forEach((id) => delete state.chats[id]);
    }
    if (!chrome.runtime?.id) return;
    try {
      chrome.storage.local.set({ [getAccountKey()]: state });
    } catch (_) {}
  }

  function findSidebarContainer() {
    const navSels = [
      'side-navigation-v2', 'bard-side-nav', 'side-navigation',
      'mat-sidenav', 'mat-drawer', 'aside', '[role="navigation"]'
    ];
    for (const sel of navSels) {
      const els = document.querySelectorAll(sel);
      for (const el of els) {
        const r = el.getBoundingClientRect();
        if (r.left <= 40 && r.width >= 150 && r.width <= 500 && r.height > window.innerHeight * 0.4) {
          return el;
        }
      }
    }
    // 几何兜底：适配新版 Gemini 侧边栏（以左侧聊天项或「全部/Notebooks」所在纵向容器定位）
    const anchorEl = Array.from(document.querySelectorAll('a[href*="/app/"], [data-test-id="conversation"], [role="listitem"], button, a'))
      .find((el) => {
        if (el.closest(`#${ROOT_ID}`)) return false;
        const r = el.getBoundingClientRect();
        return r.left <= 50 && r.width >= 140 && r.width <= 440 && r.height >= 24 && r.height <= 80;
      });
    if (anchorEl) {
      let cur = anchorEl.parentElement;
      let best = null;
      while (cur && cur !== document.body) {
        const r = cur.getBoundingClientRect();
        if (r.left <= 30 && r.width >= 160 && r.width <= 500 && r.height >= window.innerHeight * 0.45) {
          best = cur;
        }
        cur = cur.parentElement;
      }
      if (best) return best;
    }
    return null;
  }

  function findInsertionAnchor(sidebar) {
    if (!sidebar) return null;
    // 1. 优先匹配新版侧边栏「全部 / 最近 / Recent / Chats」分区标题行，插在其正上方（Notebooks 与 全部 之间）
    const headerCandidates = sidebar.querySelectorAll('h1, h2, h3, h4, span, div, p');
    for (const el of headerCandidates) {
      if (el.closest(`#${ROOT_ID}`) || el.children.length > 2) continue;
      const txt = (el.textContent || '').trim();
      if (/^(?:全部|最近|Recent|All|Chats|对话)$/i.test(txt)) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && r.left <= 120) {
          let row = el;
          while (row.parentElement && row.parentElement !== sidebar) {
            const pr = row.parentElement.getBoundingClientRect();
            if (pr.height > 56) break;
            row = row.parentElement;
          }
          if (row.parentElement) return row;
        }
      }
    }

    // 2. 传统 conversations-list 容器
    const listSel = [
      'conversations-list',
      '.conversations-container',
      '[data-test-id="conversations-list"]'
    ];
    for (const sel of listSel) {
      const el = sidebar.querySelector(sel);
      if (el && el.parentElement) return el;
    }

    // 3. 兜底：找第一条会话链接或列表项所在块
    const firstRow = sidebar.querySelector('a[href*="/app/"], [data-test-id="conversation"]');
    if (firstRow && !firstRow.closest(`#${ROOT_ID}`)) {
      let cur = firstRow.parentElement;
      while (cur && cur !== sidebar && cur.parentElement !== sidebar) {
        if (cur.querySelectorAll('a[href*="/app/"], [data-test-id="conversation"]').length >= 2) return cur;
        cur = cur.parentElement;
      }
      if (firstRow.parentElement) return firstRow.parentElement;
    }

    // 4. 最终兜底：插在侧边栏内第一个可滚动容器顶部
    const scrollBox = Array.from(sidebar.querySelectorAll('div, section')).find((el) => {
      const style = window.getComputedStyle(el);
      return /(auto|scroll|overlay)/.test(style.overflowY) && el.getBoundingClientRect().height > 200;
    });
    return scrollBox?.firstElementChild || sidebar.firstElementChild || null;
  }

  function scanSidebarChats() {
    const sidebar = findSidebarContainer();
    if (!sidebar) return false;
    const links = sidebar.querySelectorAll('a[href*="/app/"], a[href*="/gem/"], [data-test-id="conversation"]');
    let changed = false;
    const now = Date.now();

    links.forEach((node) => {
      if (node.closest(`#${ROOT_ID}`)) return;
      const a = node.tagName === 'A' ? node : node.querySelector('a[href*="/app/"], a[href*="/gem/"]');
      const href = a?.getAttribute('href') || '';
      const m = href.match(/\/(?:app|gem\/[^/]+)\/([a-zA-Z0-9_-]+)/);
      const rawTitle = (node.innerText || node.textContent || '').replace(/\s+/g, ' ').trim();
      if (!rawTitle) return;
      const id = m ? m[1] : `dom_${rawTitle.slice(0, 32)}`;
      const prev = state.chats[id];
      if (!prev || prev.title !== rawTitle || (href && prev.href !== href)) {
        state.chats[id] = { id, title: rawTitle, href: href || prev?.href || '', lastSeen: now };
        changed = true;
      }
    });

    // 同时记录当前激活对话（兼容尚未滚动到的较旧对话）
    const curId = getCurrentConvId();
    if (curId && !state.chats[curId]) {
      const docTitle = (document.title || '')
        .replace(/^(Google\s+)?Gemini\s*[-–—:|·]\s*/i, '')
        .replace(/\s*[-–—:|·]\s*(Google\s+)?Gemini$/i, '')
        .trim();
      if (docTitle && docTitle.toLowerCase() !== 'gemini') {
        state.chats[curId] = { id: curId, title: docTitle, href: window.location.pathname, lastSeen: now };
        changed = true;
      }
    }

    if (changed) saveState();
    return changed;
  }

  function buildFallbackHref(chat) {
    if (chat.href) {
      return chat.href.startsWith('http') ? chat.href : `${window.location.origin}${chat.href}`;
    }
    if (chat.id && !chat.id.startsWith('dom_')) {
      const m = window.location.pathname.match(/^\/u\/\d+/);
      const prefix = m ? m[0] : '';
      return `${window.location.origin}${prefix}/app/${chat.id}`;
    }
    return '';
  }

  function findNativeChatElement(chat) {
    const scope = findSidebarContainer() || document;
    const selector = 'a[href*="/app/"], a[href*="/gem/"], [data-test-id="conversation"], [role="listitem"]';
    const candidates = Array.from(scope.querySelectorAll(selector)).filter((el) => !el.closest(`#${ROOT_ID}`));
    const clean = (s) => String(s || '').replace(/\b(more_vert|push_pin|keep|pin)\b/gi, '').replace(/\s+/g, ' ').trim();
    const targetTitle = clean(chat.title);

    if (chat.id && !chat.id.startsWith('dom_')) {
      const byId = candidates.find((el) => {
        const href = el.getAttribute('href') || el.querySelector('a')?.getAttribute('href') || '';
        return href.includes(chat.id);
      });
      if (byId) return byId;
    }

    return candidates.find((el) => {
      const txt = clean(el.innerText || el.textContent);
      return txt && (txt === targetTitle || (targetTitle.length >= 4 && txt.includes(targetTitle)));
    }) || null;
  }

  function navigateToChat(chat, openInNewTab = false) {
    if (!chat) return;
    const targetUrl = buildFallbackHref(chat);
    if (openInNewTab && targetUrl) {
      window.open(targetUrl, '_blank', 'noopener');
      return;
    }

    const beforePath = window.location.pathname;
    const nativeEl = findNativeChatElement(chat);
    if (nativeEl) {
      const clickTarget = nativeEl.matches('a[href], button, [role="link"], [role="button"]')
        ? nativeEl
        : (nativeEl.querySelector('a[href], button, [role="link"], [role="button"]') || nativeEl);
      clickTarget.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
      if (typeof clickTarget.click === 'function') clickTarget.click();
      if (targetUrl) {
        setTimeout(() => {
          if (window.location.pathname === beforePath && (!chat.id || !beforePath.includes(chat.id))) {
            window.location.href = targetUrl;
          }
        }, 220);
      }
      return;
    }

    if (targetUrl) {
      window.location.href = targetUrl;
    }
  }

  function addCurrentChatToFolder(folderId) {
    const curId = getCurrentConvId();
    if (!curId) return;
    scanSidebarChats();
    if (!state.chats[curId]) {
      state.chats[curId] = {
        id: curId,
        title: document.title || '当前对话',
        href: window.location.pathname,
        lastSeen: Date.now()
      };
    }
    const folder = state.folders.find((f) => f.id === folderId);
    if (!folder) return;
    if (!folder.chatIds.includes(curId)) {
      folder.chatIds.unshift(curId);
      state.collapsedGroups[`folder_${folderId}`] = false;
      saveState();
      render();
    }
  }

  function exportBackup() {
    const payload = JSON.stringify({
      version: 1,
      exportedAt: new Date().toISOString(),
      folders: state.folders,
      manualGroupOverrides: state.manualGroupOverrides,
      chats: state.chats
    }, null, 2);
    const url = URL.createObjectURL(new Blob([payload], { type: 'application/json' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `gemini-folders-backup-${new Date().toISOString().slice(0, 10)}.json` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function importBackup() {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.json,application/json' });
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result || '{}'));
          if (Array.isArray(parsed.folders)) state.folders = parsed.folders;
          if (parsed.manualGroupOverrides && typeof parsed.manualGroupOverrides === 'object') {
            Object.assign(state.manualGroupOverrides, parsed.manualGroupOverrides);
          }
          if (parsed.chats && typeof parsed.chats === 'object') Object.assign(state.chats, parsed.chats);
          saveState();
          render();
        } catch (_) {}
      };
      reader.readAsText(file);
    };
    input.click();
  }

  function buildChatRowHtml(chat, curId, opts = {}) {
    const active = chat.id === curId ? 'is-active' : '';
    const srcFolderAttr = opts.customFolderId ? `data-src-folder="${opts.customFolderId}"` : '';
    const removeBtn = opts.customFolderId
      ? `<button type="button" class="nlm-gf-item-del" data-folder-id="${opts.customFolderId}" data-chat-id="${chat.id}" title="从文件夹移除">×</button>`
      : (opts.isManualOverride
        ? `<button type="button" class="nlm-gf-item-unoverride" data-chat-id="${chat.id}" title="取消手动归组">×</button>`
        : '');
    return `
      <div class="nlm-gf-chat ${active}" draggable="true" data-chat-id="${chat.id}" ${srcFolderAttr} title="${escapeHtml(chat.title)}（可拖拽到其他分组）">
        <span class="nlm-gf-chat-title">${escapeHtml(chat.title)}</span>
        ${removeBtn}
      </div>
    `;
  }

  function buildGroupHtml(opts) {
    const collapsed = (state.collapsedGroups[opts.groupKey] ?? (opts.chats.length === 0)) && !searchKeyword;
    const itemsHtml = collapsed ? '' : (
      opts.chats.length > 0
        ? `<div class="nlm-gf-items">${opts.chats.map((c) => buildChatRowHtml(c, opts.curId, {
            customFolderId: opts.customFolderId,
            isManualOverride: !opts.customFolderId && state.manualGroupOverrides?.[c.id] === opts.autoKey
          })).join('')}</div>`
        : `<div class="nlm-gf-empty-folder">${opts.customFolderId ? '拖拽对话到此，或点右侧 ＋ 归入当前对话' : '拖拽左侧任意对话到此归组'}</div>`
    );
    const actionsHtml = opts.customFolderId ? `
      <span class="nlm-gf-group-actions">
        <button type="button" class="nlm-gf-mini-act nlm-gf-act-add" data-fid="${opts.customFolderId}" title="将当前对话归入此文件夹">＋</button>
        <button type="button" class="nlm-gf-mini-act nlm-gf-act-del" data-fid="${opts.customFolderId}" title="删除此文件夹（不影响原对话）">×</button>
      </span>
    ` : '';
    return `
      <div class="nlm-gf-group ${collapsed ? 'is-collapsed' : ''}" data-group-key="${opts.groupKey}">
        <div class="nlm-gf-group-head">
          <span class="nlm-gf-arrow">${collapsed ? '▸' : '▾'}</span>
          ${opts.colorDot ? `<span class="nlm-gf-dot" style="background:${opts.colorDot}"></span>` : `<span class="nlm-gf-gicon">${opts.icon}</span>`}
          <span class="nlm-gf-gname">${escapeHtml(opts.label)}</span>
          <span class="nlm-gf-count">${opts.chats.length}</span>
          ${actionsHtml}
        </div>
        ${itemsHtml}
      </div>
    `;
  }

  function render() {
    if (!rootEl) return;
    const curId = getCurrentConvId();
    const q = searchKeyword.trim().toLowerCase();
    const allChats = Object.values(state.chats);

    // 1. 构建自定义文件夹
    const groupNodes = [];
    state.folders.forEach((folder) => {
      const folderChats = (folder.chatIds || [])
        .map((id) => state.chats[id])
        .filter((c) => c && (!q || c.title.toLowerCase().includes(q)));
      if (q && folderChats.length === 0) return;
      groupNodes.push(buildGroupHtml({
        groupKey: `folder_${folder.id}`,
        label: folder.name,
        colorDot: folder.color || COLORS[0],
        chats: folderChats,
        curId,
        customFolderId: folder.id
      }));
    });

    // 2. 动态收集默认模块 + 标题前缀自动发现的自定义模块（支持手动拖拽覆盖）
    const autoBuckets = new Map();
    DEFAULT_AUTO_GROUPS.forEach((g) => autoBuckets.set(g.label, []));
    allChats.forEach((c) => {
      if (q && !c.title.toLowerCase().includes(q)) return;
      const gKey = normalizeGroupKey(state.manualGroupOverrides?.[c.id]) || matchAutoGroupKey(c.title);
      if (!gKey) return;
      if (!autoBuckets.has(gKey)) autoBuckets.set(gKey, []);
      autoBuckets.get(gKey).push(c);
    });

    const orderedAutoKeys = Array.from(autoBuckets.keys()).sort((a, b) => {
      const aHas = autoBuckets.get(a).length > 0 ? 1 : 0;
      const bHas = autoBuckets.get(b).length > 0 ? 1 : 0;
      return bHas - aHas;
    });

    orderedAutoKeys.forEach((key) => {
      const list = autoBuckets.get(key);
      if (q && list.length === 0) return;
      list.sort((a, b) => {
        const diff = getStatusRank(a.title) - getStatusRank(b.title);
        return diff !== 0 ? diff : (b.lastSeen || 0) - (a.lastSeen || 0);
      });
      const meta = getGroupMeta(key);
      groupNodes.push(buildGroupHtml({
        groupKey: `auto_${meta.key}`,
        autoKey: meta.key,
        label: meta.label,
        icon: meta.icon,
        chats: list,
        curId
      }));
    });

    // 3. 按用户设置的默认显示数量收缩多余分组（搜索时全量展示）
    const limit = typeof state.visibleGroupLimit === 'number' ? state.visibleGroupLimit : 5;
    const canTruncate = !q && limit > 0 && groupNodes.length > limit;
    const visibleHtml = (canTruncate && !showAllGroups ? groupNodes.slice(0, limit) : groupNodes).join('');
    const hiddenCount = canTruncate ? groupNodes.length - limit : 0;
    const moreBtnHtml = canTruncate
      ? `<button type="button" class="nlm-gf-more-btn">${showAllGroups ? '▴ 收起多余分组' : `▾ 展开其余 ${hiddenCount} 个分组`}</button>`
      : '';

    const creatorHtml = showCreator ? `
      <div class="nlm-gf-creator">
        <input type="text" class="nlm-gf-new-input" placeholder="输入文件夹名称..." maxlength="24">
        <div class="nlm-gf-creator-row">
          <div class="nlm-gf-colors">
            ${COLORS.map((c) => `<span class="nlm-gf-color-dot ${c === selectedColor ? 'is-selected' : ''}" data-color="${c}" style="background:${c}"></span>`).join('')}
          </div>
          <button type="button" class="nlm-gf-save-btn">确定</button>
        </div>
      </div>
    ` : '';

    const limitLabel = limit > 0 ? `显${limit}` : '全部';
    const bodyHtml = state.panelCollapsed ? '' : `
      <div class="nlm-gf-body">
        <input type="search" class="nlm-gf-search" value="${escapeHtml(searchKeyword)}" placeholder="筛选已分组对话...">
        ${creatorHtml}
        <div class="nlm-gf-tree">
          ${visibleHtml}
          ${moreBtnHtml}
          ${groupNodes.length === 0 ? '<div class="nlm-gf-hint">按「模块|对象-主题」命名将自动归组，或点右上角 ＋ 新建文件夹</div>' : ''}
        </div>
      </div>
    `;

    rootEl.innerHTML = `
      <div class="nlm-gf-header">
        <button type="button" class="nlm-gf-toggle-btn" title="折叠/展开对话分组">
          <span class="nlm-gf-arrow">${state.panelCollapsed ? '▸' : '▾'}</span>
          <span>📂 对话分组</span>
        </button>
        <div class="nlm-gf-head-actions">
          <button type="button" class="nlm-gf-limit-btn" title="点击切换默认显示分组数量（3 / 5 / 8 / 全部）">${limitLabel}</button>
          <button type="button" class="nlm-gf-icon-btn nlm-gf-btn-new" title="新建本地文件夹">＋</button>
          <button type="button" class="nlm-gf-icon-btn nlm-gf-btn-export" title="导出文件夹备份 (JSON)">↓</button>
          <button type="button" class="nlm-gf-icon-btn nlm-gf-btn-import" title="导入文件夹备份 (JSON)">↑</button>
        </div>
      </div>
      ${bodyHtml}
    `;

    bindEvents();
  }

  function bindEvents() {
    if (!rootEl) return;
    const on = (sel, evt, fn) => rootEl.querySelector(sel)?.addEventListener(evt, fn);
    on('.nlm-gf-toggle-btn', 'click', () => { state.panelCollapsed = !state.panelCollapsed; saveState(); render(); });
    on('.nlm-gf-limit-btn', 'click', () => {
      const idx = LIMIT_PRESETS.indexOf(state.visibleGroupLimit);
      state.visibleGroupLimit = LIMIT_PRESETS[(idx + 1) % LIMIT_PRESETS.length];
      showAllGroups = false;
      saveState();
      render();
    });
    on('.nlm-gf-more-btn', 'click', () => { showAllGroups = !showAllGroups; render(); });
    on('.nlm-gf-btn-new', 'click', () => { state.panelCollapsed = false; showCreator = !showCreator; render(); rootEl.querySelector('.nlm-gf-new-input')?.focus(); });
    on('.nlm-gf-btn-export', 'click', exportBackup);
    on('.nlm-gf-btn-import', 'click', importBackup);

    const searchInput = rootEl.querySelector('.nlm-gf-search');
    searchInput?.addEventListener('input', () => {
      searchKeyword = searchInput.value;
      const pos = searchInput.selectionStart;
      render();
      const next = rootEl.querySelector('.nlm-gf-search');
      if (next) { next.focus(); next.setSelectionRange(pos, pos); }
    });

    rootEl.querySelectorAll('.nlm-gf-color-dot').forEach((dot) => dot.addEventListener('click', () => {
      selectedColor = dot.dataset.color;
      rootEl.querySelectorAll('.nlm-gf-color-dot').forEach((d) => d.classList.toggle('is-selected', d === dot));
    }));

    const saveNewFolder = () => {
      const name = rootEl.querySelector('.nlm-gf-new-input')?.value?.trim();
      if (!name) return;
      state.folders.unshift({ id: `f_${Date.now().toString(36)}`, name, color: selectedColor, chatIds: [] });
      showCreator = false;
      saveState();
      render();
    };
    on('.nlm-gf-save-btn', 'click', saveNewFolder);
    on('.nlm-gf-new-input', 'keydown', (e) => {
      if (e.key === 'Enter') saveNewFolder();
      if (e.key === 'Escape') { showCreator = false; render(); }
    });

    rootEl.querySelectorAll('.nlm-gf-group-head').forEach((head) => head.addEventListener('click', (e) => {
      if (e.target.closest('.nlm-gf-mini-act')) return;
      const gKey = head.closest('.nlm-gf-group').dataset.groupKey;
      state.collapsedGroups[gKey] = !state.collapsedGroups[gKey];
      saveState();
      render();
    }));

    rootEl.querySelectorAll('.nlm-gf-act-add').forEach((btn) => btn.addEventListener('click', (e) => {
      e.stopPropagation();
      addCurrentChatToFolder(btn.dataset.fid);
    }));

    rootEl.querySelectorAll('.nlm-gf-act-del').forEach((btn) => btn.addEventListener('click', (e) => {
      e.stopPropagation();
      state.folders = state.folders.filter((f) => f.id !== btn.dataset.fid);
      saveState();
      render();
    }));

    rootEl.querySelectorAll('.nlm-gf-item-del').forEach((btn) => btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const f = state.folders.find((item) => item.id === btn.dataset.folderId);
      if (f) { f.chatIds = f.chatIds.filter((id) => id !== btn.dataset.chatId); saveState(); render(); }
    }));

    rootEl.querySelectorAll('.nlm-gf-item-unoverride').forEach((btn) => btn.addEventListener('click', (e) => {
      e.stopPropagation();
      delete state.manualGroupOverrides[btn.dataset.chatId];
      saveState();
      render();
    }));

    rootEl.querySelectorAll('.nlm-gf-chat').forEach((row) => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('.nlm-gf-item-del, .nlm-gf-item-unoverride')) return;
        e.stopPropagation();
        navigateToChat(state.chats[row.dataset.chatId], e.ctrlKey || e.metaKey);
      });
      row.addEventListener('dragstart', (e) => {
        const chatId = row.dataset.chatId;
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('application/x-nlm-chat-id', chatId);
        if (row.dataset.srcFolder) e.dataTransfer.setData('application/x-nlm-src-folder', row.dataset.srcFolder);
        const chat = state.chats[chatId];
        if (chat?.href) e.dataTransfer.setData('text/plain', chat.href);
        row.classList.add('is-dragging');
      });
      row.addEventListener('dragend', () => row.classList.remove('is-dragging'));
    });

    rootEl.querySelectorAll('.nlm-gf-group').forEach((grp) => {
      grp.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        grp.classList.add('is-drag-over');
      });
      grp.addEventListener('dragleave', (e) => {
        if (!grp.contains(e.relatedTarget)) grp.classList.remove('is-drag-over');
      });
      grp.addEventListener('drop', (e) => {
        e.preventDefault();
        grp.classList.remove('is-drag-over');
        handleDropOnGroup(e, grp.dataset.groupKey);
      });
    });
  }

  function handleDropOnGroup(e, targetGroupKey) {
    let chatId = e.dataTransfer.getData('application/x-nlm-chat-id');
    const srcFolderId = e.dataTransfer.getData('application/x-nlm-src-folder');
    if (!chatId) {
      const uri = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain') || '';
      const m = uri.match(/\/(?:app|gem\/[^/]+)\/([a-zA-Z0-9_-]+)/);
      if (m) chatId = m[1];
    }
    if (!chatId) return;

    scanSidebarChats();
    if (!state.chats[chatId]) {
      const nativeLink = document.querySelector(`a[href*="/app/${chatId}"], a[href*="${chatId}"]`);
      const title = (nativeLink?.innerText || nativeLink?.textContent || '').replace(/\s+/g, ' ').trim() || `对话 ${chatId.slice(0, 6)}`;
      const href = nativeLink?.getAttribute('href') || `/app/${chatId}`;
      state.chats[chatId] = { id: chatId, title, href, lastSeen: Date.now() };
    }

    if (targetGroupKey.startsWith('folder_')) {
      const targetId = targetGroupKey.slice('folder_'.length);
      const targetFolder = state.folders.find((f) => f.id === targetId);
      if (!targetFolder) return;
      if (srcFolderId && srcFolderId !== targetId) {
        const src = state.folders.find((f) => f.id === srcFolderId);
        if (src) src.chatIds = src.chatIds.filter((id) => id !== chatId);
      }
      if (!targetFolder.chatIds.includes(chatId)) targetFolder.chatIds.unshift(chatId);
      state.collapsedGroups[targetGroupKey] = false;
    } else if (targetGroupKey.startsWith('auto_')) {
      const autoKey = targetGroupKey.slice('auto_'.length);
      state.manualGroupOverrides[chatId] = autoKey;
      state.collapsedGroups[targetGroupKey] = false;
    }
    saveState();
    render();
  }

  function ensureMounted() {
    const sidebar = findSidebarContainer();
    if (!sidebar) return;

    const sidebarWidth = sidebar.getBoundingClientRect().width;
    if (rootEl && document.body.contains(rootEl)) {
      rootEl.style.display = sidebarWidth < 150 ? 'none' : '';
      return;
    }

    const anchor = findInsertionAnchor(sidebar);
    if (!anchor || !anchor.parentElement) return;

    rootEl = document.createElement('div');
    rootEl.id = ROOT_ID;
    rootEl.className = 'nlm-gf-root';
    rootEl.style.display = sidebarWidth < 150 ? 'none' : '';
    anchor.parentElement.insertBefore(rootEl, anchor);
    scanSidebarChats();
    render();
  }

  function scheduleSync() {
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      ensureMounted();
      const changed = scanSidebarChats();
      const pathChanged = window.location.pathname !== lastPathname;
      if (pathChanged) lastPathname = window.location.pathname;
      if (changed || pathChanged) render();
    }, 350);
  }

  async function init() {
    if (isInitialized) return;
    isInitialized = true;
    lastPathname = window.location.pathname;
    await loadState();

    ensureMounted();
    observer = new MutationObserver(scheduleSync);
    observer.observe(document.body, { childList: true, subtree: true });

    // 轻量检测侧边栏折叠/展开与 SPA 路由变化
    const tick = () => {
      if (!isInitialized) return;
      ensureMounted();
      if (window.location.pathname !== lastPathname) {
        lastPathname = window.location.pathname;
        scanSidebarChats();
        render();
      }
      layoutTimer = setTimeout(tick, 900);
    };
    layoutTimer = setTimeout(tick, 900);
  }

  function destroy() {
    isInitialized = false;
    if (syncTimer) clearTimeout(syncTimer);
    if (layoutTimer) clearTimeout(layoutTimer);
    if (observer) { observer.disconnect(); observer = null; }
    rootEl?.remove();
    rootEl = null;
    syncTimer = null;
    layoutTimer = null;
  }

  return { init, destroy, getQuickModules };
})();
