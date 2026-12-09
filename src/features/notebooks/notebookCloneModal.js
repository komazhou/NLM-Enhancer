/**
 * NLM Enhancer - 笔记本模板复制弹窗与标题栏复制入口 (NLM.NotebookCloneModal)
 * 职责：提供可视化命名复制弹窗，并在笔记本详情页标题右侧挂载“复制笔记本”按钮
 * 遵循 SRP / DRY / 内存防泄漏规范，单文件 < 200 行，单函数 < 60 行
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.NotebookCloneModal = (() => {
  const LOG = '[NLM NotebookCloneModal]';
  if (window.top !== window.self) {
    return { show() {}, close() {}, syncHeaderButton() {}, removeHeaderButton() {} };
  }

  let activeOverlay = null;
  let keyHandler = null;
  let resizeHandler = null;

  function getNotebookId() {
    const m = window.location.pathname.match(/\/notebook\/([a-zA-Z0-9_-]+)/);
    return m ? m[1] : null;
  }

  function getCurrentPageTitle() {
    const input = document.querySelector('input.title-input');
    if (input?.value?.trim()) return input.value.trim();
    const label = document.querySelector('.title-label-inner, .title-label, .notebook-title, h1');
    if (label?.textContent?.trim()) return label.textContent.trim();
    const docTitle = document.title.replace(/\s*-\s*NotebookLM\s*$/i, '').trim();
    return docTitle || '未命名笔记本';
  }

  function close() {
    if (keyHandler) {
      window.removeEventListener('keydown', keyHandler, true);
      keyHandler = null;
    }
    if (activeOverlay) {
      activeOverlay.remove();
      activeOverlay = null;
    }
  }

  function buildModal(currentTitle, openDefault) {
    const esc = (s) => (NLM.DOM?.escapeHtml ? NLM.DOM.escapeHtml(s) : String(s || ''));
    const overlay = document.createElement('div');
    overlay.id = 'nlm-clone-modal-overlay';
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.45);backdrop-filter:blur(3px);z-index:10000;display:flex;align-items:center;justify-content:center;font-family:system-ui,-apple-system,sans-serif;';
    overlay.innerHTML = `
      <div style="width:420px;max-width:92vw;background:#fff;border-radius:14px;padding:18px 20px;box-shadow:0 12px 36px rgba(0,0,0,0.22);color:#202124;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
          <strong style="font-size:15px;">📋 复制笔记本</strong>
          <button type="button" class="nlm-cl-close" style="border:none;background:transparent;font-size:18px;cursor:pointer;color:#5f6368;line-height:1;">×</button>
        </div>
        <div style="font-size:12px;color:#5f6368;margin-bottom:12px;word-break:break-all;">基于「${esc(currentTitle)}」创建副本</div>
        <label style="display:block;font-size:12px;font-weight:500;margin-bottom:6px;color:#3c4043;">新笔记本名称</label>
        <input type="text" id="nlm-clone-title-input" style="width:100%;box-sizing:border-box;height:36px;padding:0 10px;border:1px solid #dadce0;border-radius:8px;font-size:13px;outline:none;margin-bottom:10px;">
        <label style="display:flex;align-items:center;gap:6px;font-size:12px;color:#3c4043;cursor:pointer;margin-bottom:16px;">
          <input type="checkbox" id="nlm-clone-open-cb" ${openDefault ? 'checked' : ''}>
          <span>复制完成后立即打开新笔记本</span>
        </label>
        <div style="display:flex;justify-content:flex-end;gap:8px;">
          <button type="button" class="nlm-cl-cancel" style="padding:7px 14px;border:1px solid #dadce0;border-radius:8px;background:#fff;color:#3c4043;font-size:12px;cursor:pointer;">取消</button>
          <button type="button" class="nlm-cl-confirm" style="padding:7px 14px;border:none;border-radius:8px;background:#1a73e8;color:#fff;font-size:12px;font-weight:500;cursor:pointer;">确认复制</button>
        </div>
      </div>`;
    return overlay;
  }

  function show(notebookId, currentTitle, options = {}) {
    if (!notebookId) return;
    close();
    const baseTitle = (currentTitle || '未命名笔记本').trim();
    const openDefault = options.openAfterClone !== false;
    const overlay = buildModal(baseTitle, openDefault);

    const input = overlay.querySelector('#nlm-clone-title-input');
    const openCb = overlay.querySelector('#nlm-clone-open-cb');
    const confirmBtn = overlay.querySelector('.nlm-cl-confirm');
    input.value = `${baseTitle} (副本)`;

    const submit = async () => {
      const nextTitle = input.value.trim();
      if (!nextTitle) { input.focus(); return; }
      confirmBtn.disabled = true;
      confirmBtn.textContent = '复制中...';
      try {
        const res = await NLM.Rpc.cloneNotebook(notebookId, nextTitle);
        NLM.NotebookSwitcherModal?.refresh?.();
        NLM.DOM?.showToast?.(`✓ 已复制为「${res.newNotebookTitle}」`, window.innerWidth / 2, 100, true);
        const shouldOpen = openCb.checked;
        close();
        if (shouldOpen && res.newNotebookId) {
          window.location.href = `/notebook/${res.newNotebookId}`;
        } else if (options.onCloned) {
          options.onCloned(res);
        }
      } catch (err) {
        console.error(LOG, '复制笔记本失败:', err);
        NLM.DOM?.showToast?.(`❌ 复制失败: ${err.message || '请重试'}`, window.innerWidth / 2, 100, false);
        confirmBtn.disabled = false;
        confirmBtn.textContent = '确认复制';
      }
    };

    overlay.querySelector('.nlm-cl-close').onclick = close;
    overlay.querySelector('.nlm-cl-cancel').onclick = close;
    overlay.onclick = (e) => { if (e.target === overlay) close(); };
    confirmBtn.onclick = submit;
    keyHandler = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === 'Enter' && document.activeElement === input) { e.preventDefault(); submit(); }
    };
    window.addEventListener('keydown', keyHandler, true);

    document.body.appendChild(overlay);
    activeOverlay = overlay;
    setTimeout(() => { input.focus(); input.select(); }, 30);
  }

  function removeHeaderButton() {
    document.getElementById('nlm-header-clone-btn')?.remove();
    if (resizeHandler) {
      window.removeEventListener('resize', resizeHandler);
      resizeHandler = null;
    }
  }

  function positionHeaderButton(btn) {
    const titleEl = document.querySelector('editable-project-title') ||
                    document.querySelector('page-header .title-container, header .title-container, .title-container');
    if (!titleEl || !btn) return;
    const rect = titleEl.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    btn.style.left = Math.max(16, Math.round(rect.left)) + 'px';
    btn.style.top = Math.max(36, Math.round(rect.bottom + 1)) + 'px';
  }

  function syncHeaderButton() {
    const notebookId = getNotebookId();
    if (!notebookId) {
      removeHeaderButton();
      return;
    }
    const titleEl = document.querySelector('editable-project-title') ||
                    document.querySelector('page-header .title-container, header .title-container, .title-container');
    if (!titleEl) return;

    let btn = document.getElementById('nlm-header-clone-btn');
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'nlm-header-clone-btn';
      btn.className = 'nlm-header-clone-btn';
      btn.title = '以此笔记本为模板创建副本（支持自定义名称）';
      btn.innerHTML = '<span>📋</span><span>复制笔记本</span>';
      const stop = (e) => e.stopPropagation();
      btn.addEventListener('mousedown', stop);
      btn.addEventListener('pointerdown', stop);
      btn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        const id = getNotebookId();
        if (id) show(id, getCurrentPageTitle(), { openAfterClone: true });
      };
    }
    if (btn.parentElement !== document.body) {
      document.body.appendChild(btn);
    }
    if (!resizeHandler) {
      resizeHandler = () => {
        const el = document.getElementById('nlm-header-clone-btn');
        if (el) positionHeaderButton(el);
      };
      window.addEventListener('resize', resizeHandler);
    }
    positionHeaderButton(btn);
  }

  return { show, close, syncHeaderButton, removeHeaderButton };
})();
