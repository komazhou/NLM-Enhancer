/**
 * NLM Enhancer - Gemini 标题胶囊笔记本状态感知菜单与快选弹窗 (NLM.GeminiNotebookActions)
 * 职责：
 * 1. 未关联时展示「添加至笔记本」；已关联时展示「移至笔记本」+「从笔记本中移除」；
 * 2. 提供轻量级笔记本快选弹窗（搜索 + 新建），直调原生 GraphQL（通吃普通与任务模式）；
 * 3. 操作完成后即时广播 nlm-gemini-notebook-updated 刷新胶囊下方关联笔记本标签。
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.GeminiNotebookActions = (() => {
  if (window.self !== window.top) {
    return { toggleMenu() {}, closeMenu() {}, destroy() {} };
  }

  let menuEl = null;
  let menuAnchorEl = null;
  let pickerOverlayEl = null;
  let pickerState = null;

  function escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function closeMenu() {
    if (menuEl) {
      menuEl.remove();
      menuEl = null;
    }
    menuAnchorEl?.setAttribute('aria-expanded', 'false');
    menuAnchorEl = null;
    document.removeEventListener('click', handleMenuOutsideClick, true);
    window.removeEventListener('keydown', handleMenuEscape, true);
  }

  function handleMenuOutsideClick(e) {
    if (!menuEl) return;
    if (menuEl.contains(e.target) || menuAnchorEl?.contains(e.target)) return;
    closeMenu();
  }

  function handleMenuEscape(e) {
    if (e.key === 'Escape') closeMenu();
  }

  function closePicker() {
    if (pickerOverlayEl) {
      pickerOverlayEl.remove();
      pickerOverlayEl = null;
    }
    pickerState = null;
  }

  function broadcastNotebookUpdate(convId, notebookId, notebookTitle) {
    NLM.GeminiNotebookBadge?.clearCache?.(convId);
    NLM.GeminiNotebookHistory?.invalidateCache?.();
    NLM.GeminiNotebookHistory?.close?.();
    window.dispatchEvent(new CustomEvent('nlm-gemini-notebook-updated', {
      detail: { convId, notebookId: notebookId || null, notebookTitle: notebookTitle || null }
    }));
  }

  async function handleUnlink(ctx) {
    const { convId, extractPageTokenHints, showToast } = ctx;
    if (!convId) return;
    showToast?.('正在从笔记本中移除...');
    try {
      const tokenHints = typeof extractPageTokenHints === 'function' ? extractPageTokenHints() : null;
      await NLM.Rpc.unlinkGeminiConversationFromNotebook(convId, tokenHints);
      broadcastNotebookUpdate(convId, null, null);
      showToast?.('已从笔记本中移除 · 刷新后同步状态', {
        actionLabel: '立即刷新',
        onAction: () => window.location.reload()
      });
    } catch (err) {
      console.error('[NLM Gemini] 从笔记本移出失败:', err);
      showToast?.(`移出失败：${err.message || '请稍后重试'}`);
    }
  }

  async function selectNotebook(nb) {
    if (!pickerState || pickerState.submitting || !nb?.id) return;
    pickerState.submitting = true;
    const statusEl = pickerOverlayEl?.querySelector('.nlm-nbp-status');
    if (statusEl) statusEl.textContent = `正在关联至《${nb.title}》...`;

    try {
      const { convId, mode, extractPageTokenHints, showToast } = pickerState;
      const tokenHints = typeof extractPageTokenHints === 'function' ? extractPageTokenHints() : null;
      await NLM.Rpc.linkGeminiConversationToNotebook(convId, nb.id, nb.title, tokenHints);
      broadcastNotebookUpdate(convId, nb.id, nb.title);
      closePicker();
      showToast?.(
        mode === 'move' ? `已移至《${nb.title}》 · 刷新后生效` : `已添加至《${nb.title}》 · 刷新后可读取笔记本内容`,
        { actionLabel: '立即刷新', onAction: () => window.location.reload() }
      );
    } catch (err) {
      console.error('[NLM Gemini] 关联笔记本失败:', err);
      if (pickerState) pickerState.submitting = false;
      if (statusEl) {
        statusEl.textContent = `关联失败：${err.message || '请确认已登录并重试'}`;
        statusEl.classList.add('is-error');
      }
    }
  }

  function renderPickerList(filterText = '') {
    if (!pickerOverlayEl || !pickerState) return;
    const listEl = pickerOverlayEl.querySelector('.nlm-nbp-list');
    if (!listEl) return;

    if (pickerState.loading) {
      listEl.innerHTML = '<div class="nlm-nbp-empty">正在加载 NotebookLM 笔记本...</div>';
      return;
    }
    if (pickerState.error) {
      listEl.innerHTML = `<div class="nlm-nbp-empty is-error">${escapeHtml(pickerState.error)}</div>`;
      return;
    }

    const q = filterText.trim().toLowerCase();
    const filtered = pickerState.notebooks.filter((nb) => nb.title.toLowerCase().includes(q));
    if (filtered.length === 0) {
      const rawQ = filterText.trim();
      listEl.innerHTML = rawQ
        ? `<div class="nlm-nbp-empty">未找到「${escapeHtml(rawQ)}」<button type="button" class="nlm-nbp-inline-create" data-create="${escapeHtml(rawQ)}">+ 新建并关联</button></div>`
        : '<div class="nlm-nbp-empty">暂无可用笔记本</div>';
      listEl.querySelector('[data-create]')?.addEventListener('click', (e) => {
        createAndLinkNotebook(e.currentTarget.dataset.create);
      });
      return;
    }

    listEl.innerHTML = filtered.map((nb) => {
      const isCurrent = nb.id === pickerState.currentNbId;
      return `
        <button type="button" class="nlm-nbp-item ${isCurrent ? 'is-current' : ''}" data-nb-id="${escapeHtml(nb.id)}" ${isCurrent ? 'disabled' : ''}>
          <span class="nlm-nbp-icon">${escapeHtml(nb.icon || '📓')}</span>
          <span class="nlm-nbp-name" title="${escapeHtml(nb.title)}">${escapeHtml(nb.title)}</span>
          <span class="nlm-nbp-meta">${isCurrent ? '当前所属' : `${nb.sourceCount || 0} 源`}</span>
        </button>
      `;
    }).join('');

    listEl.querySelectorAll('[data-nb-id]:not([disabled])').forEach((btn) => {
      btn.addEventListener('click', () => {
        const hit = pickerState?.notebooks?.find((n) => n.id === btn.dataset.nbId);
        if (hit) selectNotebook(hit);
      });
    });
  }

  async function createAndLinkNotebook(rawName) {
    const clean = String(rawName || '').trim();
    if (!clean || !pickerState || pickerState.submitting) return;
    const statusEl = pickerOverlayEl?.querySelector('.nlm-nbp-status');
    if (statusEl) {
      statusEl.classList.remove('is-error');
      statusEl.textContent = `正在新建笔记本《${clean}》...`;
    }
    try {
      const newId = await NLM.Rpc.createNotebook(clean);
      const nb = { id: newId, title: clean, icon: '📓', sourceCount: 0 };
      pickerState.notebooks.unshift(nb);
      await selectNotebook(nb);
    } catch (err) {
      if (statusEl) {
        statusEl.textContent = `新建失败：${err.message || '请确认已登录 NotebookLM'}`;
        statusEl.classList.add('is-error');
      }
    }
  }

  async function openPickerModal(ctx, mode = 'add') {
    closeMenu();
    closePicker();

    pickerState = {
      ...ctx,
      mode,
      currentNbId: ctx.currentNb?.notebookId || null,
      notebooks: [],
      loading: true,
      error: '',
      submitting: false
    };

    const heading = mode === 'move' ? '移至其他笔记本' : '添加至笔记本';
    pickerOverlayEl = document.createElement('div');
    pickerOverlayEl.className = 'nlm-arch-overlay nlm-nbp-overlay';
    pickerOverlayEl.innerHTML = `
      <div class="nlm-nbp-dialog" role="dialog" aria-modal="true">
        <div class="nlm-nbp-header">
          <h4>${heading}</h4>
          <button type="button" class="nlm-nbp-close" aria-label="关闭">×</button>
        </div>
        <div class="nlm-nbp-search-row">
          <input type="text" class="nlm-arch-input nlm-nbp-search" placeholder="搜索笔记本名称，或输入新名称直接新建..." />
        </div>
        <div class="nlm-nbp-list"></div>
        <div class="nlm-nbp-status"></div>
      </div>
    `;
    document.body.appendChild(pickerOverlayEl);

    pickerOverlayEl.addEventListener('click', (e) => { if (e.target === pickerOverlayEl) closePicker(); });
    pickerOverlayEl.querySelector('.nlm-nbp-close')?.addEventListener('click', closePicker);
    const searchEl = pickerOverlayEl.querySelector('.nlm-nbp-search');
    searchEl?.addEventListener('input', (e) => renderPickerList(e.target.value));
    searchEl?.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePicker(); });
    searchEl?.focus();

    renderPickerList();
    try {
      const list = await NLM.Rpc.listNotebooks();
      if (!pickerState) return;
      pickerState.loading = false;
      pickerState.notebooks = Array.isArray(list) ? list : [];
      if (pickerState.notebooks.length === 0) pickerState.error = '未检测到可用笔记本，请先登录 NotebookLM';
    } catch (err) {
      if (!pickerState) return;
      pickerState.loading = false;
      pickerState.error = err.message || '加载笔记本失败，请先登录 NotebookLM';
    }
    renderPickerList(searchEl?.value || '');
  }

  function positionMenu(anchorEl) {
    if (!menuEl || !anchorEl) return;
    const rect = anchorEl.getBoundingClientRect();
    const menuW = menuEl.offsetWidth || 210;
    const left = Math.max(10, Math.min(rect.left, window.innerWidth - menuW - 10));
    menuEl.style.left = `${Math.round(left)}px`;
    menuEl.style.top = `${Math.round(rect.bottom + 6)}px`;
  }

  function toggleMenu(ctx) {
    const { anchorEl, convId, currentNb } = ctx || {};
    if (!anchorEl || !convId) return;
    if (menuEl && menuAnchorEl === anchorEl) {
      closeMenu();
      return;
    }

    closeMenu();
    menuAnchorEl = anchorEl;
    const isLinked = Boolean(currentNb?.notebookId);

    menuEl = document.createElement('div');
    menuEl.className = 'nlm-gemini-nb-menu';
    menuEl.setAttribute('role', 'menu');
    menuEl.innerHTML = isLinked
      ? `
        <div class="nlm-gemini-nb-menu-header" title="${escapeHtml(currentNb.notebookTitle || '')}">
          📓 ${escapeHtml(currentNb.notebookTitle || '已关联笔记本')}
        </div>
        <button type="button" class="nlm-gemini-nb-menu-item" role="menuitem" data-act="move">
          <span>🔀</span><span>移至笔记本</span>
        </button>
        <button type="button" class="nlm-gemini-nb-menu-item is-danger" role="menuitem" data-act="remove">
          <span>⏏️</span><span>从笔记本中移除</span>
        </button>
      `
      : `
        <button type="button" class="nlm-gemini-nb-menu-item" role="menuitem" data-act="add">
          <span>➕</span><span>添加至笔记本</span>
        </button>
      `;

    menuEl.querySelector('[data-act="add"]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      openPickerModal(ctx, 'add');
    });
    menuEl.querySelector('[data-act="move"]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      openPickerModal(ctx, 'move');
    });
    menuEl.querySelector('[data-act="remove"]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      closeMenu();
      handleUnlink(ctx);
    });

    document.body.appendChild(menuEl);
    positionMenu(anchorEl);
    anchorEl.setAttribute('aria-expanded', 'true');
    setTimeout(() => {
      document.addEventListener('click', handleMenuOutsideClick, true);
      window.addEventListener('keydown', handleMenuEscape, true);
    }, 0);
  }

  function destroy() {
    closeMenu();
    closePicker();
  }

  return {
    toggleMenu,
    closeMenu,
    handleUnlink,
    openPickerModal,
    closePicker,
    destroy
  };
})();
