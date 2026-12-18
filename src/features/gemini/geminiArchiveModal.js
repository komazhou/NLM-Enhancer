/**
 * NLM Enhancer - Gemini 对话归档到 NotebookLM 模态框 (NLM.GeminiArchiveModal)
 * 职责：
 * 1. 选择目标笔记本（实时搜索、新建、记忆项目上次归属本）
 * 2. 管理前置标签与标题预览（双轨：优先原生 GraphQL 关联，失败自动降级 Markdown 推送）
 * 3. 委托 NLM.GeminiArchiveRunner 执行归档，渲染结果页并支持一键新开对话接续
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.GeminiArchiveModal = (() => {
  if (window.self !== window.top) {
    return { open() {}, close() {} };
  }

  const DEFAULT_TYPE_TAGS = ['开发', '配置', '专利', '事务', '自媒体', '日常'];
  let overlayEl = null;
  let state = null;

  function escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function close() {
    if (overlayEl) {
      overlayEl.remove();
      overlayEl = null;
    }
    state = null;
  }

  function getQuickTypeTags() {
    const dynamic = NLM.GeminiSidebarFolders?.getQuickModules?.();
    return Array.isArray(dynamic) && dynamic.length > 0 ? dynamic : DEFAULT_TYPE_TAGS;
  }

  function composeFinalTitle() {
    if (!state) return '';
    const prefix = state.tags.filter((t) => t !== '归档').map((t) => `[${t}]`).join('');
    const base = (state.titleBody || '').trim() || 'Gemini 对话记录';
    const dateSuffix = state.appendDate ? ` (${NLM.GeminiChatExporter.formatDateMMDD()})` : '';
    return `${prefix ? `${prefix} ` : ''}${base}${dateSuffix}`;
  }

  function composeGeminiRenameTitle() {
    if (!state) return '';
    return NLM.GeminiChatExporter.buildGeminiArchivedTitle({
      tags: state.tags,
      titleBody: state.titleBody,
      statusIcon: '✅'
    });
  }

  function addTag(raw) {
    const clean = String(raw || '').replace(/[\[\]【】#]/g, '').trim();
    if (!clean || !state || state.tags.includes(clean)) return;
    state.tags.push(clean);
    renderTagsSection();
    updatePreviewAndSubmitState();
  }

  function removeTag(tag) {
    if (!state) return;
    state.tags = state.tags.filter((t) => t !== tag);
    renderTagsSection();
    updatePreviewAndSubmitState();
  }

  function toggleTag(tag) {
    if (!state) return;
    if (state.tags.includes(tag)) removeTag(tag);
    else addTag(tag);
  }

  function renderTagsSection() {
    if (!overlayEl || !state) return;
    const activeWrap = overlayEl.querySelector('.nlm-arch-active-tags');
    const nbTagsWrap = overlayEl.querySelector('.nlm-arch-nb-tags');
    const typeTagsWrap = overlayEl.querySelector('.nlm-arch-type-tags');

    if (activeWrap) {
      activeWrap.innerHTML = state.tags.length > 0
        ? state.tags.map((t) => `
            <span class="nlm-arch-tag-chip is-selected">
              <span>${escapeHtml(t)}</span>
              <button type="button" class="nlm-arch-tag-rm" data-rm-tag="${escapeHtml(t)}" aria-label="移除标签">×</button>
            </span>
          `).join('')
        : '<span class="nlm-arch-tag-empty">请至少添加 1 个标签（如类型或项目名）</span>';
      activeWrap.querySelectorAll('[data-rm-tag]').forEach((b) => { b.onclick = () => removeTag(b.dataset.rmTag); });
    }

    if (nbTagsWrap) {
      const selectedNb = state.notebooks.find((n) => n.id === state.selectedNbId);
      const nbTags = selectedNb ? NLM.GeminiChatExporter.extractTagsFromSourceTitles(selectedNb.sourceTitles) : [];
      nbTagsWrap.innerHTML = nbTags.length === 0
        ? '<span class="nlm-arch-hint-inline">该笔记本暂无历史标签</span>'
        : nbTags.slice(0, 16).map(({ tag, count }) => {
            const active = state.tags.includes(tag) ? 'is-active' : '';
            return `<button type="button" class="nlm-arch-suggest-chip ${active}" data-toggle-tag="${escapeHtml(tag)}">${escapeHtml(tag)} <em>${count}</em></button>`;
          }).join('');
      nbTagsWrap.querySelectorAll('[data-toggle-tag]').forEach((b) => { b.onclick = () => toggleTag(b.dataset.toggleTag); });
    }

    if (typeTagsWrap) {
      typeTagsWrap.innerHTML = getQuickTypeTags().map((tag) => {
        const active = state.tags.includes(tag) ? 'is-active' : '';
        return `<button type="button" class="nlm-arch-suggest-chip ${active}" data-toggle-tag="${escapeHtml(tag)}">${escapeHtml(tag)}</button>`;
      }).join('');
      typeTagsWrap.querySelectorAll('[data-toggle-tag]').forEach((b) => { b.onclick = () => toggleTag(b.dataset.toggleTag); });
    }
  }

  function renderNotebookList(filterText = '') {
    if (!overlayEl || !state) return;
    const listEl = overlayEl.querySelector('.nlm-arch-nb-list');
    if (!listEl) return;

    if (state.loadingNotebooks) {
      listEl.innerHTML = '<div class="nlm-arch-nb-status">正在拉取 NotebookLM 笔记本列表...</div>';
      return;
    }
    if (state.loadError) {
      listEl.innerHTML = `
        <div class="nlm-arch-nb-status is-error">
          <div>${escapeHtml(state.loadError)}</div>
          <a href="https://notebooklm.google.com/" target="_blank" rel="noopener noreferrer" class="nlm-arch-login-link">打开 NotebookLM 登录</a>
        </div>`;
      return;
    }

    const q = filterText.trim().toLowerCase();
    const filtered = state.notebooks.filter((nb) => nb.title.toLowerCase().includes(q));
    if (filtered.length === 0) {
      const rawQ = filterText.trim();
      listEl.innerHTML = rawQ
        ? `<div class="nlm-arch-nb-status">未找到「${escapeHtml(rawQ)}」<button type="button" class="nlm-arch-inline-create-btn" data-create-name="${escapeHtml(rawQ)}">+ 直接新建并选中</button></div>`
        : '<div class="nlm-arch-nb-status">未找到匹配的笔记本</div>';
      listEl.querySelector('[data-create-name]')?.addEventListener('click', (e) => {
        createNewNotebook(e.currentTarget.dataset.createName);
      });
      return;
    }

    listEl.innerHTML = filtered.map((nb) => {
      const selected = nb.id === state.selectedNbId ? 'is-selected' : '';
      return `
        <button type="button" class="nlm-arch-nb-item ${selected}" data-nb-id="${escapeHtml(nb.id)}">
          <span class="nlm-arch-nb-icon">${escapeHtml(nb.icon || '📓')}</span>
          <span class="nlm-arch-nb-name" title="${escapeHtml(nb.title)}">${escapeHtml(nb.title)}</span>
          <span class="nlm-arch-nb-count">${nb.sourceCount || 0} 源</span>
        </button>`;
    }).join('');

    listEl.querySelectorAll('[data-nb-id]').forEach((btn) => {
      btn.onclick = () => {
        state.selectedNbId = btn.dataset.nbId;
        renderNotebookList(overlayEl.querySelector('.nlm-arch-nb-search')?.value || '');
        renderTagsSection();
        updatePreviewAndSubmitState();
      };
    });
  }

  function updatePreviewAndSubmitState() {
    if (!overlayEl || !state) return;
    const previewEl = overlayEl.querySelector('.nlm-arch-title-preview');
    const geminiPreviewEl = overlayEl.querySelector('.nlm-arch-gemini-rename-preview');
    const submitBtn = overlayEl.querySelector('.nlm-arch-submit');
    const errorEl = overlayEl.querySelector('.nlm-arch-validation');

    if (previewEl) previewEl.textContent = composeFinalTitle();
    if (geminiPreviewEl) geminiPreviewEl.textContent = composeGeminiRenameTitle();

    const valid = Boolean(state.selectedNbId && state.tags.length > 0 && state.convData.turns.length > 0 && !state.submitting);
    if (submitBtn) submitBtn.disabled = !valid;

    if (errorEl) {
      if (state.convData.turns.length === 0) errorEl.textContent = '当前页面未提取到可归档的对话内容';
      else if (state.tags.length === 0) errorEl.textContent = '请至少设置 1 个标签后再归档';
      else if (!state.selectedNbId) errorEl.textContent = '请选择一个目标笔记本';
      else errorEl.textContent = '';
    }
  }

  function renderSuccessView(result) {
    if (!overlayEl || !state) return;
    const box = overlayEl.querySelector('.nlm-arch-dialog');
    if (!box) return;
    const { mode, fallbackReason, nb, finalTitle, renamedGeminiTitle, copiedHandoff, handoffText } = result;
    const nbUrl = `https://notebooklm.google.com/notebook/${nb.id}`;
    const modeHtml = mode === 'native'
      ? '<div class="nlm-arch-mode-badge is-native">✨ 原生关联成功（NotebookLM 标题自动联动）</div>'
      : `<div class="nlm-arch-mode-badge is-fallback">📄 已降级 Markdown 来源推送（${escapeHtml(fallbackReason || '原生接口不可用')}）</div>`;

    box.innerHTML = `
      <div class="nlm-arch-success">
        <div class="nlm-arch-success-icon">✓</div>
        <h3 class="nlm-arch-title">归档成功</h3>
        ${modeHtml}
        <div class="nlm-arch-success-meta">
          <div><strong>目标笔记本：</strong>${escapeHtml(nb.title)}</div>
          ${mode === 'markdown' ? `<div><strong>Markdown 来源：</strong>${escapeHtml(finalTitle)}</div>` : ''}
          ${renamedGeminiTitle ? `<div><strong>Gemini 对话已改名：</strong>${escapeHtml(renamedGeminiTitle)}</div>` : ''}
          ${handoffText ? '<div class="nlm-arch-copied-tip">💾 已写入本地交接缓存（新对话点击「🔗 接续」可秒搜预填）</div>' : ''}
          ${copiedHandoff ? '<div class="nlm-arch-copied-tip">📋 已复制清洗后的交接锚点到剪贴板</div>' : ''}
        </div>
        <div class="nlm-arch-success-actions">
          <a href="${nbUrl}" target="_blank" rel="noopener noreferrer" class="nlm-arch-btn nlm-arch-btn-secondary">在 NotebookLM 中打开</a>
          ${handoffText ? '<button type="button" class="nlm-arch-btn nlm-arch-btn-primary nlm-arch-new-chat">新开对话并预填交接文本</button>' : ''}
          <button type="button" class="nlm-arch-btn nlm-arch-btn-ghost nlm-arch-done">完成</button>
        </div>
      </div>`;

    box.querySelector('.nlm-arch-done')?.addEventListener('click', close);
    box.querySelector('.nlm-arch-new-chat')?.addEventListener('click', async () => {
      close();
      await NLM.GeminiChatExporter.openNewChatWithHandoff(handoffText);
    });
  }

  async function handleSubmit() {
    if (!state || state.submitting) return;
    if (state.tags.length === 0 || !state.selectedNbId) {
      updatePreviewAndSubmitState();
      return;
    }

    const nb = state.notebooks.find((n) => n.id === state.selectedNbId);
    if (!nb) return;

    state.submitting = true;
    const submitBtn = overlayEl?.querySelector('.nlm-arch-submit');
    if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = '正在归档...'; }

    try {
      const convId = NLM.Adapters?.Gemini?.getConversationId?.() || null;
      const result = await NLM.GeminiArchiveRunner.executeArchive({
        convId,
        nb,
        convData: state.convData,
        tags: state.tags,
        moduleTag: state.moduleTag,
        projectTag: state.projectTag,
        finalTitle: composeFinalTitle(),
        geminiRenameTitle: composeGeminiRenameTitle(),
        syncRenameGemini: state.syncRenameGemini,
        downloadBackup: state.downloadBackup,
        copyHandoff: state.copyHandoff
      });

      if (result.mode === 'native') {
        state.showToast?.(`已原生关联至《${nb.title}》 · 刷新后可读取笔记本内容`, {
          actionLabel: '立即刷新',
          onAction: () => window.location.reload()
        });
      } else {
        state.showToast?.(`已归档至《${nb.title}》`);
      }
      renderSuccessView(result);
    } catch (err) {
      console.error('[NLM Archive] 归档失败:', err);
      state.submitting = false;
      if (submitBtn) submitBtn.textContent = '确认归档到笔记本';
      const errorEl = overlayEl?.querySelector('.nlm-arch-validation');
      if (errorEl) errorEl.textContent = `归档失败：${err.message || '请确认已登录 NotebookLM'}`;
      updatePreviewAndSubmitState();
    }
  }

  async function loadNotebooksAndRestoreSelection() {
    try {
      const notebooks = await NLM.Rpc.listNotebooks();
      if (!state) return;
      state.loadingNotebooks = false;
      state.notebooks = Array.isArray(notebooks) ? notebooks : [];
      if (state.notebooks.length === 0) {
        state.loadError = '未检测到可用的 NotebookLM 笔记本，请先登录。';
      } else {
        state.selectedNbId = await NLM.GeminiArchiveRunner.restorePreferredNotebookId(state.notebooks, state.projectTag);
      }
    } catch (err) {
      if (!state) return;
      state.loadingNotebooks = false;
      state.loadError = err.message || '拉取笔记本失败，请先登录 NotebookLM';
    }
    renderNotebookList();
    renderTagsSection();
    updatePreviewAndSubmitState();
  }

  async function createNewNotebook(rawName) {
    if (!state || state.creatingNb) return;
    const clean = String(rawName || '').trim();
    if (!clean) {
      const errEl = overlayEl?.querySelector('.nlm-arch-validation');
      if (errEl) errEl.textContent = '请输入新笔记本名称';
      return;
    }
    state.creatingNb = true;
    const createBtn = overlayEl?.querySelector('.nlm-arch-nb-create-confirm');
    if (createBtn) { createBtn.disabled = true; createBtn.textContent = '创建中...'; }

    try {
      const newId = await NLM.Rpc.createNotebook(clean);
      if (!state) return;
      state.notebooks.unshift({ id: newId, title: clean, icon: '📓', sourceCount: 0, sourceTitles: [] });
      state.selectedNbId = newId;
      state.loadError = '';
      const searchEl = overlayEl?.querySelector('.nlm-arch-nb-search');
      const createRow = overlayEl?.querySelector('.nlm-arch-nb-create-row');
      const createInput = overlayEl?.querySelector('.nlm-arch-nb-create-input');
      if (searchEl) searchEl.value = '';
      if (createRow) createRow.style.display = 'none';
      if (createInput) createInput.value = '';
      state.showToast?.(`已新建笔记本《${clean}》`);
      renderNotebookList();
      renderTagsSection();
      updatePreviewAndSubmitState();
    } catch (err) {
      const errEl = overlayEl?.querySelector('.nlm-arch-validation');
      if (errEl) errEl.textContent = `新建笔记本失败：${err.message || '请确认已登录 NotebookLM'}`;
    } finally {
      if (state) state.creatingNb = false;
      if (createBtn) { createBtn.disabled = false; createBtn.textContent = '创建'; }
    }
  }

  function bindModalEvents() {
    if (!overlayEl || !state) return;
    overlayEl.addEventListener('click', (e) => { if (e.target === overlayEl) close(); });
    overlayEl.querySelector('.nlm-arch-close')?.addEventListener('click', close);
    overlayEl.querySelector('.nlm-arch-cancel')?.addEventListener('click', close);

    const searchInput = overlayEl.querySelector('.nlm-arch-nb-search');
    searchInput?.addEventListener('input', (e) => renderNotebookList(e.target.value));

    const createRow = overlayEl.querySelector('.nlm-arch-nb-create-row');
    const createInput = overlayEl.querySelector('.nlm-arch-nb-create-input');
    overlayEl.querySelector('.nlm-arch-nb-create-toggle')?.addEventListener('click', () => {
      if (!createRow) return;
      const opening = createRow.style.display === 'none';
      createRow.style.display = opening ? 'flex' : 'none';
      if (opening && createInput) {
        if (!createInput.value.trim()) createInput.value = searchInput?.value?.trim() || state.projectTag || '';
        createInput.focus();
        createInput.select();
      }
    });
    overlayEl.querySelector('.nlm-arch-nb-create-confirm')?.addEventListener('click', () => createNewNotebook(createInput?.value || ''));
    createInput?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); createNewNotebook(createInput.value); } });

    const tagInput = overlayEl.querySelector('.nlm-arch-tag-input');
    const commitTagInput = () => {
      const val = tagInput?.value?.trim();
      if (val) { val.split(/[,，\s]+/).forEach(addTag); tagInput.value = ''; }
    };
    overlayEl.querySelector('.nlm-arch-tag-add')?.addEventListener('click', commitTagInput);
    tagInput?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); commitTagInput(); } });

    overlayEl.querySelector('.nlm-arch-title-input')?.addEventListener('input', (e) => {
      state.titleBody = e.target.value;
      updatePreviewAndSubmitState();
    });
    overlayEl.querySelector('.nlm-arch-opt-date')?.addEventListener('change', (e) => { state.appendDate = e.target.checked; updatePreviewAndSubmitState(); });
    overlayEl.querySelector('.nlm-arch-opt-rename')?.addEventListener('change', (e) => { state.syncRenameGemini = e.target.checked; });
    overlayEl.querySelector('.nlm-arch-opt-copy')?.addEventListener('change', (e) => { state.copyHandoff = e.target.checked; });
    overlayEl.querySelector('.nlm-arch-opt-download')?.addEventListener('change', (e) => { state.downloadBackup = e.target.checked; });
    overlayEl.querySelector('.nlm-arch-quick-handoff')?.addEventListener('click', () => {
      const { rawTitle, showToast } = state;
      close();
      NLM.GeminiChatExporter?.triggerHandoffSend?.(rawTitle, showToast);
    });
    overlayEl.querySelector('.nlm-arch-submit')?.addEventListener('click', handleSubmit);
  }

  function buildModalMarkup(convData, meta, recommendedTitle) {
    const totalChars = convData.turns.reduce((sum, t) => sum + t.content.length, 0);
    const bannerHtml = recommendedTitle
      ? `<div class="nlm-arch-banner is-success">✨ 已从交接摘要自动识别推荐命名：<strong>${escapeHtml(recommendedTitle)}</strong></div>`
      : (!meta.isStandard
        ? `<div class="nlm-arch-banner is-warn">
            <span>当前对话为自动命名且未生成交接摘要，建议先由 AI 总结交接文本与推荐标题</span>
            <button type="button" class="nlm-arch-banner-btn nlm-arch-quick-handoff">🏁 一键生成交接</button>
          </div>`
        : '');

    return `
      <div class="nlm-arch-dialog" role="dialog" aria-modal="true" aria-labelledby="nlm-arch-heading">
        <div class="nlm-arch-header">
          <div>
            <h3 class="nlm-arch-title" id="nlm-arch-heading">归档对话到 NotebookLM</h3>
            <div class="nlm-arch-subtitle">已提取 ${convData.turnsCount} 轮 · 约 ${totalChars.toLocaleString()} 字（优先原生关联，失败自动降级 MD）</div>
          </div>
          <button type="button" class="nlm-arch-close" aria-label="关闭">×</button>
        </div>
        <div class="nlm-arch-body">
          ${bannerHtml}
          <div class="nlm-arch-field">
            <label class="nlm-arch-label">1. 选择目标笔记本</label>
            <div class="nlm-arch-nb-toolbar">
              <input type="text" class="nlm-arch-input nlm-arch-nb-search" placeholder="搜索笔记本名称..." />
              <button type="button" class="nlm-arch-btn nlm-arch-btn-secondary nlm-arch-nb-create-toggle">+ 新建</button>
            </div>
            <div class="nlm-arch-nb-create-row" style="display: none;">
              <input type="text" class="nlm-arch-input nlm-arch-nb-create-input" placeholder="输入新笔记本名称，回车创建并选中" />
              <button type="button" class="nlm-arch-btn nlm-arch-btn-primary nlm-arch-nb-create-confirm">创建</button>
            </div>
            <div class="nlm-arch-nb-list"></div>
          </div>
          <div class="nlm-arch-field">
            <label class="nlm-arch-label">2. 设置标签 <span class="nlm-arch-req">（必填，至少 1 个）</span></label>
            <div class="nlm-arch-active-tags"></div>
            <div class="nlm-arch-tag-input-row">
              <input type="text" class="nlm-arch-input nlm-arch-tag-input" placeholder="输入项目或类型标签后回车，如 TotalCMD、CaseProcess" />
              <button type="button" class="nlm-arch-btn nlm-arch-btn-secondary nlm-arch-tag-add">添加</button>
            </div>
            <div class="nlm-arch-suggest-group"><span class="nlm-arch-suggest-label">目标本已有标签：</span><div class="nlm-arch-nb-tags"></div></div>
            <div class="nlm-arch-suggest-group"><span class="nlm-arch-suggest-label">常用类型：</span><div class="nlm-arch-type-tags"></div></div>
          </div>
          <div class="nlm-arch-field">
            <label class="nlm-arch-label">3. 标题与同步改名</label>
            <input type="text" class="nlm-arch-input nlm-arch-title-input" value="${escapeHtml(state.titleBody)}" />
            <div class="nlm-arch-preview-row">降级 MD 来源名：<code class="nlm-arch-title-preview"></code></div>
            <label class="nlm-arch-sync-rename-row">
              <input type="checkbox" class="nlm-arch-opt-rename" checked />
              <span>同步重命名 Gemini 对话为：<code class="nlm-arch-gemini-rename-preview"></code></span>
            </label>
          </div>
          <div class="nlm-arch-options">
            <label><input type="checkbox" class="nlm-arch-opt-date" checked /> 降级 MD 附带日期 (${NLM.GeminiChatExporter.formatDateMMDD()})</label>
            <label><input type="checkbox" class="nlm-arch-opt-copy" checked /> 归档后自动复制清洗后的交接锚点</label>
            <label><input type="checkbox" class="nlm-arch-opt-download" /> 同时下载本地 .md 备份</label>
          </div>
          <div class="nlm-arch-validation"></div>
        </div>
        <div class="nlm-arch-footer">
          <button type="button" class="nlm-arch-btn nlm-arch-btn-secondary nlm-arch-cancel">取消</button>
          <button type="button" class="nlm-arch-btn nlm-arch-btn-primary nlm-arch-submit" disabled>确认归档到笔记本</button>
        </div>
      </div>`;
  }

  function open({ rawTitle = '', showToast = null } = {}) {
    close();
    const convData = NLM.GeminiChatExporter.extractConversation(rawTitle);
    const recommendedTitle = NLM.GeminiChatExporter.extractRecommendedTitle(convData.lastModelMarkdown);
    const meta = NLM.GeminiChatExporter.parseTitleMetadata(recommendedTitle || rawTitle);

    state = {
      rawTitle, convData, recommendedTitle,
      moduleTag: meta.moduleTag,
      projectTag: meta.projectTag,
      tags: [...meta.suggestedTags],
      titleBody: meta.coreTopic,
      appendDate: true, syncRenameGemini: true, copyHandoff: true, downloadBackup: false,
      notebooks: [], selectedNbId: null, loadingNotebooks: true, loadError: '', submitting: false,
      showToast
    };

    overlayEl = document.createElement('div');
    overlayEl.className = 'nlm-arch-overlay';
    overlayEl.innerHTML = buildModalMarkup(convData, meta, recommendedTitle);
    document.body.appendChild(overlayEl);

    bindModalEvents();
    renderNotebookList();
    renderTagsSection();
    updatePreviewAndSubmitState();
    loadNotebooksAndRestoreSelection();
  }

  return { open, close };
})();
