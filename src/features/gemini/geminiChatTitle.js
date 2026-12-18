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
  let titlePillEl = null;
  let iconBtnEl = null;
  let titleTextEl = null;
  let addNbBtnEl = null;
  let renameBtnEl = null;
  let collapseBtnEl = null;
  let nbBadgeEl = null;
  let lastUrl = '';
  let lastConvId = null;
  let pollIntervalId = null;
  let resizeObserver = null;
  let titleObserver = null;
  let animFrameId = null;
  let settleTimerId = null;
  let isRenaming = false;
  let isCollapsed = false;

  const ICONS = {
    chat: `<svg viewBox="0 0 24 24"><path d="M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm0 14H6l-2 2V4h16v12z"/></svg>`,
    addNb: `<svg viewBox="0 0 24 24"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/></svg>`,
    edit: `<svg viewBox="0 0 24 24"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg>`,
    collapse: `<svg viewBox="0 0 24 24"><path d="M18.41 16.59L13.82 12l4.59-4.59L17 6l-6 6 6 6 1.41-1.41zM6 6h2v12H6V6z"/></svg>`,
    book: `<svg viewBox="0 0 24 24"><path d="M18 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zM6 4h5v8l-2.5-1.5L6 12V4z"/></svg>`,
    chevron: `<svg viewBox="0 0 24 24"><path d="M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41z"/></svg>`,
    jump: `<svg viewBox="0 0 24 24"><path d="M19 19H5V5h7V3H5c-1.11 0-2 .9-2 2v14c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2v-7h-2v7zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7z"/></svg>`
  };

  const QUICK_STATUSES = ['🔥', '🚧', '⏳', '✅'];
  const DEFAULT_QUICK_MODULES = ['工作', '学习', '开发', '创作', '生活'];

  function getQuickModules() {
    const dynamic = NLM.GeminiSidebarFolders?.getQuickModules?.();
    return Array.isArray(dynamic) && dynamic.length > 0 ? dynamic : DEFAULT_QUICK_MODULES;
  }

  function parseTitleParts(raw) {
    const m = String(raw || '').trim().match(/^(?:(🔥|🚧|⏳|✅)\s*)?(?:([\u4e00-\u9fa5A-Za-z0-9_]{1,8})\|)?(.*)$/);
    return { status: m?.[1] || '', mod: m?.[2] || '', rest: (m?.[3] || '').trim() };
  }

  function composeTitle(status, mod, rest) {
    return `${status ? `${status} ` : ''}${mod ? `${mod}|` : ''}${rest}`;
  }

  function getConversationId() {
    if (NLM.Adapters?.Gemini?.getConversationId) {
      return NLM.Adapters.Gemini.getConversationId();
    }
    const match = location.pathname.match(/\/(?:app|gem\/[^/]+)\/([a-zA-Z0-9_-]+)/);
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

  function showToast(message, opts = null) {
    document.querySelector('.nlm-gemini-toast')?.remove();
    const toast = document.createElement('div');
    toast.className = 'nlm-gemini-toast';
    const hasAction = Boolean(opts?.actionLabel && typeof opts?.onAction === 'function');
    if (hasAction) {
      toast.classList.add('has-action');
      const msgSpan = document.createElement('span');
      msgSpan.textContent = message;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'nlm-gemini-toast-action';
      btn.textContent = opts.actionLabel;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        toast.remove();
        opts.onAction();
      });
      toast.appendChild(msgSpan);
      toast.appendChild(btn);
    } else {
      toast.textContent = message;
    }
    document.body.appendChild(toast);
    const duration = typeof opts?.duration === 'number' ? opts.duration : (hasAction ? 5500 : 2200);
    setTimeout(() => toast.remove(), duration);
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

  function updatePosition() {
    if (!barContainer) return;
    if (NLM.GeminiTitleLayout?.applyBarGeometry) {
      NLM.GeminiTitleLayout.applyBarGeometry(barContainer);
    } else {
      barContainer.style.left = '294px';
    }
    NLM.GeminiNotebookHistory?.reposition?.();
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
      NLM.GeminiNotebookHistory?.invalidateCache?.();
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

    const statusHtml = QUICK_STATUSES.map((s) => `<button type="button" class="nlm-rename-chip" data-status="${s}">${s}</button>`).join('');
    const modHtml = getQuickModules().map((m) => `<button type="button" class="nlm-rename-chip" data-mod="${m}">${m}</button>`).join('');

    const overlay = document.createElement('div');
    overlay.className = 'nlm-gemini-modal-overlay';
    overlay.innerHTML = `
      <div class="nlm-gemini-rename-box" role="dialog" aria-modal="true" aria-labelledby="nlm-dialog-title">
        <h3 class="nlm-gemini-rename-title" id="nlm-dialog-title">重命名此对话</h3>
        <div class="nlm-rename-chips-row" aria-label="快捷状态与模块标签">
          <div class="nlm-rename-chip-group">${statusHtml}</div>
          <span class="nlm-rename-chip-sep"></span>
          <div class="nlm-rename-chip-group">${modHtml}</div>
        </div>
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

    const syncActiveChips = () => {
      const { status, mod } = parseTitleParts(input.value);
      overlay.querySelectorAll('.nlm-rename-chip[data-status]').forEach((b) => b.classList.toggle('is-active', b.dataset.status === status));
      overlay.querySelectorAll('.nlm-rename-chip[data-mod]').forEach((b) => b.classList.toggle('is-active', b.dataset.mod === mod));
    };
    overlay.querySelectorAll('.nlm-rename-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        const parts = parseTitleParts(input.value);
        if (btn.dataset.status) parts.status = parts.status === btn.dataset.status ? '' : btn.dataset.status;
        if (btn.dataset.mod) parts.mod = parts.mod === btn.dataset.mod ? '' : btn.dataset.mod;
        input.value = composeTitle(parts.status, parts.mod, parts.rest);
        syncActiveChips();
        input.focus();
      });
    });
    input.addEventListener('input', syncActiveChips);
    syncActiveChips();

    input.focus(); input.select();
    cancelBtn.onclick = () => overlay.remove();
    overlay.onclick = (e) => { if (e.target === overlay) overlay.remove(); };
    confirmBtn.onclick = () => submitRename(convId, input.value, overlay);
    input.onkeydown = (e) => {
      if (e.key === 'Enter') { e.preventDefault(); submitRename(convId, input.value, overlay); }
      else if (e.key === 'Escape') overlay.remove();
    };
  }

  function syncMiniStateTooltip() {
    if (!barContainer || !iconBtnEl) return;
    const hasNb = Boolean(nbBadgeEl && nbBadgeEl.style.display !== 'none');
    barContainer.classList.toggle('has-notebook', hasNb);
    if (addNbBtnEl) {
      addNbBtnEl.style.display = hasNb ? 'none' : 'inline-flex';
      addNbBtnEl.classList.remove('is-linked');
      addNbBtnEl.innerHTML = ICONS.addNb;
      addNbBtnEl.title = '添加至笔记本';
    }
    if (isCollapsed) {
      const title = titleTextEl?.textContent || '当前对话';
      const nbTitle = hasNb ? (nbBadgeEl?.dataset?.notebookTitle || '') : '';
      iconBtnEl.title = `${title}${nbTitle ? `\n所属笔记本：${nbTitle}` : ''}\n(点击展开悬浮栏)`;
      collapseBtnEl?.setAttribute('aria-expanded', 'false');
    } else {
      iconBtnEl.title = 'Gemini 对话';
      collapseBtnEl?.setAttribute('aria-expanded', 'true');
    }
  }

  function setCollapsed(collapsed) {
    isCollapsed = Boolean(collapsed);
    barContainer?.classList.toggle('is-collapsed', isCollapsed);
    if (isCollapsed) NLM.GeminiNotebookHistory?.close?.();
    syncMiniStateTooltip();
    updatePosition();
  }

  function mountBar() {
    if (barContainer && document.body.contains(barContainer)) return;
    barContainer = document.createElement('div');
    barContainer.className = 'nlm-gemini-title-bar';
    if (isCollapsed) barContainer.classList.add('is-collapsed');
    barContainer.innerHTML = `
      <div class="nlm-gemini-title-pill">
        <button type="button" class="nlm-gemini-title-icon" title="Gemini 对话">
          ${ICONS.chat}
          <span class="nlm-gemini-mini-dot" aria-hidden="true"></span>
        </button>
        <span class="nlm-gemini-title-text" title="双击或点击铅笔重命名"></span>
        <div class="nlm-gemini-title-actions">
          <button type="button" class="nlm-gemini-title-btn nlm-btn-add-notebook" title="添加到笔记本">${ICONS.addNb}</button>
          <button type="button" class="nlm-gemini-title-btn nlm-btn-rename" title="重命名此对话">${ICONS.edit}</button>
          <button type="button" class="nlm-gemini-title-btn nlm-btn-collapse" aria-expanded="true" title="收起为迷你图标">${ICONS.collapse}</button>
        </div>
        <span class="nlm-gemini-title-resizer" title="拖拽调整标题栏宽度（双击恢复自动宽度）" aria-hidden="true"></span>
      </div>
      ${NLM.GeminiNotebookBadge ? NLM.GeminiNotebookBadge.buildMarkup(ICONS) : ''}
    `;
    document.body.appendChild(barContainer);

    titlePillEl = barContainer.querySelector('.nlm-gemini-title-pill');
    iconBtnEl = barContainer.querySelector('.nlm-gemini-title-icon');
    titleTextEl = barContainer.querySelector('.nlm-gemini-title-text');
    addNbBtnEl = barContainer.querySelector('.nlm-btn-add-notebook');
    renameBtnEl = barContainer.querySelector('.nlm-btn-rename');
    collapseBtnEl = barContainer.querySelector('.nlm-btn-collapse');
    nbBadgeEl = barContainer.querySelector('.nlm-gemini-nb-badge');
    NLM.GeminiNotebookBadge?.bindEvents(nbBadgeEl, { extractPageTokenHints, getConversationId, showToast });

    const triggerRename = (e) => { e.stopPropagation(); openRenameModal(); };
    addNbBtnEl?.addEventListener('click', (e) => {
      e.stopPropagation();
      const convId = getConversationId();
      if (!convId) return;
      if (NLM.GeminiNotebookActions?.openPickerModal) {
        NLM.GeminiNotebookActions.openPickerModal({
          convId,
          currentNb: null,
          extractPageTokenHints,
          showToast
        }, 'add');
      } else {
        NLM.GeminiNotebookBadge?.triggerNativeAddToNotebook?.(convId, showToast);
      }
    });
    renameBtnEl.addEventListener('click', triggerRename);
    titleTextEl.addEventListener('dblclick', triggerRename);
    collapseBtnEl.addEventListener('click', (e) => { e.stopPropagation(); setCollapsed(true); });
    titlePillEl.addEventListener('click', (e) => {
      if (!isCollapsed) return;
      e.stopPropagation();
      setCollapsed(false);
    });
    bindTitleResizer(barContainer.querySelector('.nlm-gemini-title-resizer'));
    NLM.GeminiTitleLayout?.loadCustomWidth?.(() => updatePosition());
    syncMiniStateTooltip();
    updatePosition();
  }

  function bindTitleResizer(resizerEl) {
    if (!resizerEl) return;
    resizerEl.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      NLM.GeminiTitleLayout?.setCustomWidth?.(null, true);
      updatePosition();
      showToast('标题栏已恢复自动宽度');
    });
    resizerEl.addEventListener('mousedown', (e) => {
      if (isCollapsed || e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const startX = e.clientX;
      const startW = titlePillEl ? titlePillEl.getBoundingClientRect().width : 260;
      let latestW = startW;
      resizerEl.classList.add('is-dragging');
      const onMove = (ev) => {
        latestW = startW + (ev.clientX - startX);
        NLM.GeminiTitleLayout?.setCustomWidth?.(latestW, false);
        updatePosition();
      };
      const onUp = () => {
        resizerEl.classList.remove('is-dragging');
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
        NLM.GeminiTitleLayout?.setCustomWidth?.(latestW, true);
        updatePosition();
      };
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    });
  }

  /**
   * 刷新当前对话的归属笔记本专属胶囊
   */
  async function updateNotebookBadge(convId, overrideInfo = null) {
    if (!nbBadgeEl || !NLM.GeminiNotebookBadge) return;
    await NLM.GeminiNotebookBadge.update(nbBadgeEl, convId, {
      overrideInfo,
      extractPageTokenHints,
      getConversationId,
      onUpdated: () => {
        syncMiniStateTooltip();
        updatePosition();
      }
    });
  }

  function refreshTitle() {
    const convId = getConversationId();
    if (convId !== lastConvId) {
      lastConvId = convId;
      NLM.GeminiNotebookHistory?.close?.();
      if (settleTimerId) clearTimeout(settleTimerId);
      if (convId) settleTimerId = setTimeout(updatePosition, 450);
    }
    if (!convId) {
      if (barContainer) barContainer.classList.add('nlm-gemini-hidden');
      NLM.GeminiChatExporter?.consumePendingPrefill?.(showToast);
      return;
    }
    mountBar();
    barContainer.classList.remove('nlm-gemini-hidden');
    if (titleTextEl) {
      const title = detectCurrentTitle();
      titleTextEl.textContent = title;
      titleTextEl.setAttribute('title', `${title}\n(双击或点击铅笔重命名)`);
    }
    syncMiniStateTooltip();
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
    if (e.target.closest?.('.nlm-gemini-title-bar, .nlm-gemini-nb-menu, .nlm-arch-overlay, .nlm-nbp-overlay')) return;
    const target = e.target.closest('[role="menuitem"], .mat-mdc-menu-item');
    if (!target) return;
    const txt = (target.textContent || '').trim();
    if (!txt || txt.length > 40) return;
    const convId = getConversationId();
    if (!convId) return;

    if (/(从笔记本中移除|Remove\s+from\s+notebook)/i.test(txt)) {
      clearBindingStorage(convId);
      NLM.GeminiNotebookHistory?.invalidateCache?.();
      NLM.GeminiNotebookHistory?.close?.();
      updateNotebookBadge(convId, { convId, notebookId: null, notebookTitle: null });
      showToast('已从笔记本中移除');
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
    NLM.GeminiNotebookBadge?.clearCache(convId);
  }

  function destroy() {
    NLM.GeminiArchiveModal?.close?.();
    NLM.GeminiNotebookActions?.destroy?.();
    NLM.GeminiNotebookHistory?.destroy?.();
    if (pollIntervalId) clearInterval(pollIntervalId);
    if (animFrameId) cancelAnimationFrame(animFrameId);
    if (settleTimerId) clearTimeout(settleTimerId);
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

  /**
   * 供归档弹窗等外部模块调用的静默/同步云端重命名接口
   */
  async function renameCurrentConversation(newTitle, { silent = false } = {}) {
    const convId = getConversationId();
    const clean = String(newTitle || '').trim();
    if (!convId || !clean) return false;
    const prev = detectCurrentTitle();
    if (titleTextEl) {
      titleTextEl.textContent = clean;
      titleTextEl.setAttribute('title', `${clean}\n(双击或点击铅笔重命名)`);
    }
    document.title = `${clean} - Gemini`;
    updateDomSidebarTitle(convId, clean);
    try {
      await executeDirectPageRpc(convId, clean, extractPageTokenHints());
      NLM.GeminiNotebookHistory?.invalidateCache?.();
      if (!silent) showToast('已重命名（云端已同步）');
      return true;
    } catch (err) {
      console.error('[NLM Gemini] 同步重命名失败:', err);
      if (titleTextEl) titleTextEl.textContent = prev;
      updateDomSidebarTitle(convId, prev);
      return false;
    }
  }

  return {
    init,
    destroy,
    refreshTitle,
    updatePosition,
    startFollowTracking,
    openRenameModal,
    detectCurrentTitle,
    showToast,
    renameCurrentConversation
  };
})();
