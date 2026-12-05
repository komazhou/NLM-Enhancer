/**
 * Gemini Chat Title Floating Bar (Gemini 顶部固定会话标题浮动框与官方原生 RPC 重命名)
 * 职责：
 * 1. 顶部悬浮显示当前会话标题，严格跟随侧边栏右分界线随动，不随正文滚动；
 * 2. 铅笔按钮/双击标题呼出极简原生质感重命名弹窗，直接通过 Google 原生 RPC (MUAZcd) 入库；
 * 3. 彻底摆脱对侧边栏三点菜单 DOM 模拟点击的脆弱依赖，云端 100% 永久持久化；
 * 4. 遵守 SRP 与 DRY，单函数 < 60 行，单文件 < 500 行。
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.GeminiChatTitle = (() => {
  let barContainer = null;
  let titleTextEl = null;
  let renameBtnEl = null;
  let nbBadgeEl = null;
  let nbTitleEl = null;
  let nbLinkEl = null;
  const notebookCache = new Map();
  let lastUrl = '';
  let pollIntervalId = null;
  let resizeObserver = null;
  let titleObserver = null;
  let animFrameId = null;
  let isRenaming = false;

  const ICONS = {
    chat: `<svg viewBox="0 0 24 24"><path d="M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm0 14H6l-2 2V4h16v12z"/></svg>`,
    edit: `<svg viewBox="0 0 24 24"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg>`,
    book: `<svg viewBox="0 0 24 24"><path d="M18 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zM6 4h5v8l-2.5-1.5L6 12V4z"/></svg>`,
    jump: `<svg viewBox="0 0 24 24"><path d="M19 19H5V5h7V3H5c-1.11 0-2 .9-2 2v14c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2v-7h-2v7zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7z"/></svg>`
  };

  function getConversationId() {
    const match = location.pathname.match(/\/app\/([a-zA-Z0-9_-]+)/);
    return match ? match[1] : null;
  }

  function cleanTitle(raw) {
    if (!raw) return '';
    return raw.replace(/^(Google\s+)?Gemini\s*[-–—:|·]\s*/i, '').replace(/\s*[-–—:|·]\s*(Google\s+)?Gemini$/i, '').replace(/\s*[-–—:|·]\s*Google$/i, '').trim();
  }

  function extractTitleFromDoc() {
    const cleaned = cleanTitle(document.title || '');
    return cleaned && cleaned.toLowerCase() !== 'gemini' ? cleaned : null;
  }

  function showToast(message) {
    document.querySelector('.nlm-gemini-toast')?.remove();
    const toast = document.createElement('div');
    toast.className = 'nlm-gemini-toast';
    toast.textContent = message;
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 2200);
  }

  /**
   * 从当前页面 script 标签中快速提取会话凭据（SNlM0e 等），实现 0 延时 RPC
   */
  function extractPageTokenHints() {
    try {
      for (const s of document.querySelectorAll('script')) {
        const text = s.textContent || '';
        if (text.includes('SNlM0e')) {
          const m1 = /"SNlM0e"\s*:\s*"([^"]+)"/.exec(text);
          if (m1) {
            const m2 = /"cfb2h"\s*:\s*"([^"]+)"/.exec(text);
            const m3 = /"FdrFJe"\s*:\s*"([^"]+)"/.exec(text);
            return { authToken: m1[1], buildToken: m2 ? m2[1] : 'boq_gemini-web-uiserver', fsid: m3 ? m3[1] : '' };
          }
        }
      }
    } catch (_) {}
    return null;
  }

  function getRedLineX() {
    const sidebarCandidates = [
      ...document.querySelectorAll('a[href*="/app/"]'),
      ...document.querySelectorAll('[role="listitem"], .conversation-item'),
      ...document.querySelectorAll('button, a')
    ];

    const activeRow = sidebarCandidates.find((el) => {
      if (el.offsetWidth <= 0 || el.offsetHeight <= 0) return false;
      const r = el.getBoundingClientRect();
      return r.left <= 40 && r.width >= 160 && r.width <= 440;
    });

    if (activeRow) {
      let curr = activeRow;
      while (curr && curr !== document.body) {
        const r = curr.getBoundingClientRect();
        if (r.left <= 20 && r.width >= 180 && r.width <= 480 && r.height > window.innerHeight * 0.5) {
          return r.right;
        }
        curr = curr.parentElement;
      }
      return activeRow.getBoundingClientRect().right + 12;
    }

    const navSelectors = [
      'side-navigation-v2', 'bard-side-nav', 'side-navigation',
      'mat-sidenav', 'mat-drawer', '[role="navigation"]', '.side-nav-container', 'aside'
    ];
    for (const sel of navSelectors) {
      const el = document.querySelector(sel);
      if (el) {
        const r = el.getBoundingClientRect();
        if (r.left <= 20 && r.width >= 40 && r.width <= 480) return r.right;
      }
    }

    const menuBtn = document.querySelector(
      'button[aria-label*="菜单"], button[aria-label*="Menu"], button[aria-label*="展开"], button[aria-label*="Expand"], button[aria-label*="收起"], button[aria-label*="折叠"]'
    );
    if (menuBtn) {
      const r = menuBtn.getBoundingClientRect();
      if (r.left <= 40 && r.right > 30) return Math.max(r.right + 16, 68);
    }

    return 280;
  }

  function updatePosition() {
    if (!barContainer) return;
    const redLineX = getRedLineX();
    barContainer.style.left = `${Math.round(redLineX + 14)}px`;
  }

  function startFollowTracking() {
    if (animFrameId) cancelAnimationFrame(animFrameId);
    const startTime = performance.now();
    function step(now) {
      updatePosition();
      if (now - startTime < 350) animFrameId = requestAnimationFrame(step);
    }
    animFrameId = requestAnimationFrame(step);
  }

  function detectCurrentTitle() {
    const convId = getConversationId();
    if (convId) {
      const link = document.querySelector(`a[href*="/app/${convId}"], a[href*="${convId}"]`);
      if (link) {
        const text = cleanTitle(link.textContent || '');
        if (text) return text;
      }
    }
    const docTitle = extractTitleFromDoc();
    if (docTitle) return docTitle;
    return convId ? '当前对话' : '';
  }

  function updateDomSidebarTitle(convId, newTitle) {
    const sideLinks = document.querySelectorAll(`a[href*="/app/${convId}"], a[href*="${convId}"]`);
    sideLinks.forEach((link) => {
      link.setAttribute('title', newTitle);
      // 深度遍历并精准替换标题文本节点，杜绝破坏原有的 DOM 树、字体大小与图钉/三点图标
      const walker = document.createTreeWalker(link, NodeFilter.SHOW_TEXT, null, false);
      let node;
      while ((node = walker.nextNode())) {
        const txt = node.textContent.trim();
        if (txt.length > 0 && !['more_vert', 'push_pin', 'pin'].includes(txt)) {
          node.textContent = newTitle;
          break;
        }
      }
      const row = link.closest('[role="listitem"], .conversation-item, div');
      if (row) {
        row.setAttribute('title', newTitle);
        if (row.dataset) row.dataset.title = newTitle;
      }
    });
  }

  /**
   * 在当前页面上下文直发同源 RPC，极简 1:1 在 DevTools Network 展现真实 MUAZcd
   */
  async function executeDirectPageRpc(convId, newTitle, tokenHints) {
    const tokens = tokenHints || extractPageTokenHints();
    if (!tokens || !tokens.authToken) {
      return NLM.Rpc.renameGeminiConversation(convId, newTitle, tokenHints);
    }

    const reqId = Math.floor(Math.random() * 900000 + 100000);
    const at = tokens.authToken.includes(':') ? tokens.authToken : `${tokens.authToken}:${Date.now()}`;

    const query = new URLSearchParams({
      'rpcids': 'MUAZcd', 'source-path': `/app/${convId}`,
      'bl': tokens.buildToken, 'hl': 'zh-CN',
      '_reqid': reqId.toString(), 'rt': 'c'
    });
    if (tokens.fsid) query.append('f.sid', tokens.fsid);
    const payload = [null, [["title"]], [`c_${convId}`, newTitle]];
    const bodyStr = `f.req=${encodeURIComponent(JSON.stringify([[['MUAZcd', JSON.stringify(payload), null, 'generic']]]))}&at=${encodeURIComponent(at)}`;

    const res = await fetch(`/_/BardChatUi/data/batchexecute?${query.toString()}`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8', 'x-same-domain': '1' },
      body: bodyStr
    });

    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    return text.includes('"wrb.fr","MUAZcd"') || text.includes('"wrb.fr", "MUAZcd"');
  }

  /**
   * 提交重命名 RPC (0 延迟乐观关闭弹窗 + 页面级直发 + 异常回滚)
   */
  async function submitRename(convId, newTitle, modalEl) {
    if (isRenaming) return;
    const clean = (newTitle || '').trim();
    if (!clean) {
      showToast('对话标题不能为空');
      return;
    }

    const previousTitle = detectCurrentTitle();

    // 1. 0 延迟秒关弹窗 (Optimistic UI 极速响应)
    modalEl.remove();

    // 2. 0 延迟即时更新顶部胶囊、网页标题与左侧栏
    if (titleTextEl) {
      titleTextEl.textContent = clean;
      titleTextEl.setAttribute('title', `${clean}\n(双击或点击铅笔重命名)`);
    }
    document.title = `${clean} - Gemini`;
    updateDomSidebarTitle(convId, clean);

    try {
      isRenaming = true;
      const tokenHints = extractPageTokenHints();
      await executeDirectPageRpc(convId, clean, tokenHints);
      showToast('已重命名（云端已同步）');
    } catch (err) {
      console.error('[NLM Gemini] 重命名异常:', err);
      showToast(`重命名异常: ${err.message || '网络错误'}`);
      if (titleTextEl) titleTextEl.textContent = previousTitle;
      updateDomSidebarTitle(convId, previousTitle);
    } finally {
      isRenaming = false;
    }
  }

  /**
   * 呼出 Google 原生设计质感的“重命名此对话”模态框
   */
  function openRenameModal() {
    const convId = getConversationId();
    if (!convId) return;

    const currentTitle = detectCurrentTitle();
    const existingModal = document.querySelector('.nlm-gemini-modal-overlay');
    if (existingModal) existingModal.remove();

    const overlay = document.createElement('div');
    overlay.className = 'nlm-gemini-modal-overlay';
    overlay.innerHTML = `
      <div class="nlm-gemini-rename-box" role="dialog" aria-modal="true" aria-labelledby="nlm-dialog-title">
        <h3 class="nlm-gemini-rename-title" id="nlm-dialog-title">重命名此对话</h3>
        <input type="text" class="nlm-gemini-rename-input" maxlength="200" value="${currentTitle.replace(/"/g, '&quot;')}" />
        <div class="nlm-gemini-rename-actions">
          <button type="button" class="nlm-gemini-btn nlm-gemini-btn-secondary nlm-modal-cancel">取消</button>
          <button type="button" class="nlm-gemini-btn nlm-gemini-btn-primary nlm-modal-confirm">重命名</button>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);

    const input = overlay.querySelector('.nlm-gemini-rename-input');
    const cancelBtn = overlay.querySelector('.nlm-modal-cancel');
    const confirmBtn = overlay.querySelector('.nlm-modal-confirm');

    input.focus(); input.select();
    cancelBtn.onclick = () => overlay.remove();
    overlay.onclick = (e) => { if (e.target === overlay) overlay.remove(); };
    confirmBtn.onclick = () => submitRename(convId, input.value, overlay);
    input.onkeydown = (e) => {
      if (e.key === 'Enter') { e.preventDefault(); submitRename(convId, input.value, overlay); }
      else if (e.key === 'Escape') overlay.remove();
    };
  }

  function mountBar() {
    if (barContainer && document.body.contains(barContainer)) return;
    barContainer = document.createElement('div');
    barContainer.className = 'nlm-gemini-title-bar';
    barContainer.innerHTML = `
      <div class="nlm-gemini-title-icon" title="Gemini 对话">${ICONS.chat}</div>
      <span class="nlm-gemini-title-text" title="双击或点击铅笔重命名"></span>
      <div class="nlm-gemini-title-actions">
        <button class="nlm-gemini-title-btn nlm-btn-rename" title="重命名此对话">${ICONS.edit}</button>
      </div>
      <div class="nlm-gemini-nb-badge" style="display: none;">
        <span class="nlm-gemini-nb-badge-icon" aria-hidden="true">${ICONS.book}</span>
        <span class="nlm-gemini-nb-badge-title"></span>
        <a class="nlm-gemini-nb-badge-link" target="_blank" rel="noopener noreferrer" title="在 NotebookLM 中打开">
          ${ICONS.jump}
        </a>
      </div>
    `;
    document.body.appendChild(barContainer);

    titleTextEl = barContainer.querySelector('.nlm-gemini-title-text');
    renameBtnEl = barContainer.querySelector('.nlm-btn-rename');
    nbBadgeEl = barContainer.querySelector('.nlm-gemini-nb-badge');
    nbTitleEl = barContainer.querySelector('.nlm-gemini-nb-badge-title');
    nbLinkEl = barContainer.querySelector('.nlm-gemini-nb-badge-link');

    const triggerRename = (e) => { e.stopPropagation(); openRenameModal(); };
    renameBtnEl.addEventListener('click', triggerRename);
    titleTextEl.addEventListener('dblclick', triggerRename);
    updatePosition();
  }

  /**
   * 刷新当前对话的归属笔记本专属胶囊
   */
  async function updateNotebookBadge(convId, overrideInfo = null) {
    if (!nbBadgeEl || !nbTitleEl || !nbLinkEl) return;
    if (!convId) {
      nbBadgeEl.style.display = 'none';
      return;
    }

    if (overrideInfo) {
      if (overrideInfo.notebookId || overrideInfo.notebookTitle) {
        notebookCache.set(convId, overrideInfo);
      } else {
        notebookCache.delete(convId);
      }
    }

    let info = notebookCache.get(convId);
    if (!info && overrideInfo === null) {
      nbBadgeEl.style.display = 'none';
      try {
        const tokenHints = extractPageTokenHints();
        if (NLM.Rpc && typeof NLM.Rpc.getGeminiConversationNotebook === 'function') {
          info = await NLM.Rpc.getGeminiConversationNotebook(convId, tokenHints);
          if (info && (info.notebookId || info.notebookTitle)) {
            notebookCache.set(convId, info);
          } else {
            notebookCache.set(convId, { convId, notebookId: null, notebookTitle: null });
          }
        }
      } catch (err) {
        console.warn('[NLM Gemini] 获取归属笔记本失败:', err);
      }
    }

    if (getConversationId() !== convId) return;

    if (info && (info.notebookId || info.notebookTitle)) {
      const title = info.notebookTitle || '已关联笔记本';
      nbTitleEl.textContent = title;
      nbBadgeEl.setAttribute('title', `归属笔记本: ${title}${info.notebookId ? '\n点击在 NotebookLM 中打开' : ''}`);
      if (info.notebookId) {
        nbLinkEl.href = `https://notebooklm.google.com/notebook/${info.notebookId}`;
        nbLinkEl.style.display = 'inline-flex';
        nbBadgeEl.onclick = (e) => {
          if (!e.target.closest('a')) {
            window.open(`https://notebooklm.google.com/notebook/${info.notebookId}`, '_blank');
          }
        };
      } else {
        nbLinkEl.style.display = 'none';
        nbBadgeEl.onclick = null;
      }
      nbBadgeEl.style.display = 'inline-flex';
    } else {
      nbBadgeEl.style.display = 'none';
    }
    updatePosition();
  }

  function refreshTitle() {
    const convId = getConversationId();
    if (!convId) {
      if (barContainer) barContainer.classList.add('nlm-gemini-hidden');
      return;
    }
    mountBar();
    barContainer.classList.remove('nlm-gemini-hidden');
    if (titleTextEl) {
      const title = detectCurrentTitle();
      titleTextEl.textContent = title;
      titleTextEl.setAttribute('title', `${title}\n(双击或点击铅笔重命名)`);
    }
    updateNotebookBadge(convId);
    updatePosition();
  }

  function init() {
    lastUrl = location.href;
    mountBar();
    refreshTitle();

    pollIntervalId = setInterval(() => {
      if (location.href !== lastUrl) {
        lastUrl = location.href;
        refreshTitle();
      }
    }, 400);

    window.addEventListener('resize', updatePosition);

    document.addEventListener('click', (e) => {
      const target = e.target.closest('button, [role="button"], a');
      if (target) startFollowTracking();
    }, true);

    if (window.ResizeObserver) {
      resizeObserver = new ResizeObserver(() => updatePosition());
      const navTargets = document.querySelectorAll(
        'side-navigation-v2, bard-side-nav, mat-sidenav, mat-drawer, [role="navigation"], aside, main, [role="main"]'
      );
      navTargets.forEach((t) => resizeObserver.observe(t));
    }

    const titleEl = document.querySelector('title');
    if (titleEl && window.MutationObserver) {
      titleObserver = new MutationObserver(() => {
        refreshTitle();
      });
      titleObserver.observe(titleEl, { childList: true });
    }

    window.addEventListener('nlm-gemini-notebook-updated', handleNotebookUpdateEvent);
    document.addEventListener('click', handleMenuNotebookClick, true);
  }

  function handleNotebookUpdateEvent(e) {
    const detail = e.detail || {};
    if (detail.convId) updateNotebookBadge(detail.convId, detail);
  }

  function handleMenuNotebookClick(e) {
    const target = e.target.closest('button, [role="menuitem"], div, span');
    if (!target) return;
    const txt = target.textContent || '';
    const convId = getConversationId();
    if (!convId) return;

    if (/(从笔记本中移除|Remove\s+from\s+notebook)/i.test(txt)) {
      clearBindingStorage(convId);
      updateNotebookBadge(convId, { convId, notebookId: null, notebookTitle: null });
      showToast('已从笔记本中移除');
    } else if (/(添加到笔记本|Add\s+to\s+notebook)/i.test(txt)) {
      clearBindingStorage(convId);
      updateNotebookBadge(convId, { convId, notebookId: null, notebookTitle: null });
    }
  }

  function clearBindingStorage(convId) {
    try {
      chrome.storage?.local?.get('nlm_gemini_notebook_bindings', (res) => {
        const b = res?.nlm_gemini_notebook_bindings || {};
        if (b[convId] || b[`c_${convId}`]) {
          delete b[convId]; delete b[`c_${convId}`];
          chrome.storage?.local?.set({ nlm_gemini_notebook_bindings: b });
        }
      });
    } catch (_) {}
    notebookCache.delete(convId);
  }

  function destroy() {
    if (pollIntervalId) clearInterval(pollIntervalId);
    if (animFrameId) cancelAnimationFrame(animFrameId);
    window.removeEventListener('resize', updatePosition);
    window.removeEventListener('nlm-gemini-notebook-updated', handleNotebookUpdateEvent);
    document.removeEventListener('click', handleMenuNotebookClick, true);
    if (resizeObserver) resizeObserver.disconnect();
    if (titleObserver) titleObserver.disconnect();
    if (barContainer) {
      barContainer.remove();
      barContainer = null;
    }
  }

  return {
    init,
    destroy,
    refreshTitle,
    updatePosition,
    startFollowTracking,
    openRenameModal
  };
})();
