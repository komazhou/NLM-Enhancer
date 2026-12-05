/**
 * NLM Enhancer - AI 输出语言快切模块 (NLM.OutputLanguage)
 * 职责：在笔记本页面提供轻量悬浮胶囊，一键调用 hT54vc RPC 切换 AI 输出语言
 * 遵循 SRP / DRY / 内存防泄漏规范，单文件 < 200 行，单函数 < 60 行
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.OutputLanguage = (() => {
  const LOG = '[NLM OutputLanguage]';
  if (window.top !== window.self) return { init() {}, destroy() {} };

  const STORAGE_KEY = 'nlmOutputLanguage';
  const LANGUAGES = [
    { code: 'zh-Hans', label: '简体中文', short: '简中' },
    { code: 'zh-Hant', label: '繁體中文', short: '繁中' },
    { code: 'en', label: 'English', short: 'EN' },
    { code: 'ja', label: '日本語', short: 'JA' },
    { code: 'ko', label: '한국어', short: 'KO' },
    { code: 'es', label: 'Español', short: 'ES' },
    { code: 'fr', label: 'Français', short: 'FR' },
    { code: 'de', label: 'Deutsch', short: 'DE' },
    { code: '', label: '跟随系统默认', short: '默认' }
  ];

  let rootEl = null;
  let menuEl = null;
  let triggerBtn = null;
  let observer = null;
  let currentCode = '';
  let isInitialized = false;

  function isNotebookPage() {
    return window.location.pathname.startsWith('/notebook/');
  }

  function findShortLabel(code) {
    const hit = LANGUAGES.find(l => l.code === code);
    return hit ? hit.short : (code || '语言');
  }

  function updateTriggerText() {
    if (!triggerBtn) return;
    triggerBtn.innerHTML = `<span>🌐</span><span>${findShortLabel(currentCode)}</span>`;
  }

  function closeMenu() {
    if (menuEl) menuEl.style.display = 'none';
  }

  function handleDocClick(e) {
    if (rootEl && !rootEl.contains(e.target)) closeMenu();
  }

  async function selectLanguage(lang) {
    closeMenu();
    if (!NLM.Rpc?.changeOutputLanguage) return;
    try {
      await NLM.Rpc.changeOutputLanguage(lang.code);
      currentCode = lang.code;
      updateTriggerText();
      if (NLM.Storage?.set) await NLM.Storage.set(STORAGE_KEY, currentCode);
      if (NLM.DOM?.showToast) {
        NLM.DOM.showToast(`✓ AI 输出语言已切换为「${lang.label}」`, window.innerWidth / 2, 100, true);
      }
    } catch (err) {
      console.error(LOG, '切换输出语言失败:', err);
      if (NLM.DOM?.showToast) {
        NLM.DOM.showToast(`❌ 切换失败: ${err.message || '请重试'}`, window.innerWidth / 2, 100, false);
      }
    }
  }

  function findMountContainer() {
    const container = document.querySelector('.chat-header-buttons');
    if (!container || container.offsetParent === null) return null;
    return container;
  }

  function buildWidget() {
    if (rootEl) return;
    rootEl = document.createElement('div');
    rootEl.id = 'nlm-output-lang-root';
    rootEl.style.cssText = 'position:relative;display:inline-flex;align-items:center;margin-right:4px;z-index:9990;font-family:system-ui,-apple-system,sans-serif;';

    triggerBtn = document.createElement('button');
    triggerBtn.type = 'button';
    triggerBtn.title = '快速切换 NotebookLM 输出语言';
    triggerBtn.style.cssText = 'display:inline-flex;align-items:center;gap:4px;height:28px;padding:0 9px;border-radius:14px;border:1px solid rgba(128,128,128,0.28);background:rgba(255,255,255,0.88);backdrop-filter:blur(8px);color:#202124;font-size:12px;font-weight:500;cursor:pointer;box-shadow:0 1px 3px rgba(0,0,0,0.06);white-space:nowrap;';
    updateTriggerText();

    menuEl = document.createElement('div');
    menuEl.style.cssText = 'display:none;position:absolute;top:calc(100% + 6px);right:0;min-width:140px;padding:4px;border-radius:10px;background:#ffffff;border:1px solid #dadce0;box-shadow:0 4px 16px rgba(0,0,0,0.14);z-index:99999;';

    LANGUAGES.forEach(lang => {
      const item = document.createElement('button');
      item.type = 'button';
      item.textContent = lang.label;
      item.style.cssText = 'display:block;width:100%;text-align:left;padding:6px 10px;border:none;border-radius:6px;background:transparent;color:#202124;font-size:12px;cursor:pointer;';
      item.onmouseenter = () => { item.style.background = '#f1f3f4'; };
      item.onmouseleave = () => { item.style.background = 'transparent'; };
      item.onclick = (e) => {
        e.stopPropagation();
        selectLanguage(lang);
      };
      menuEl.appendChild(item);
    });

    triggerBtn.onclick = (e) => {
      e.stopPropagation();
      menuEl.style.display = menuEl.style.display === 'none' ? 'block' : 'none';
    };

    rootEl.appendChild(triggerBtn);
    rootEl.appendChild(menuEl);
  }

  function syncVisibility() {
    if (!isNotebookPage()) {
      if (rootEl) rootEl.style.display = 'none';
      return;
    }
    const container = findMountContainer();
    if (!container) return;
    buildWidget();
    if (rootEl.parentElement !== container) {
      container.insertBefore(rootEl, container.firstChild);
    }
    rootEl.style.display = 'inline-flex';
  }

  async function init() {
    if (isInitialized) return;
    isInitialized = true;
    try {
      if (NLM.Storage?.get) {
        const saved = await NLM.Storage.get(STORAGE_KEY);
        if (typeof saved === 'string') currentCode = saved;
      }
    } catch (_) {}

    syncVisibility();
    document.addEventListener('click', handleDocClick);
    let timer = null;
    observer = new MutationObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(syncVisibility, 300);
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  function destroy() {
    if (!isInitialized) return;
    isInitialized = false;
    document.removeEventListener('click', handleDocClick);
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    if (rootEl) {
      rootEl.remove();
      rootEl = null;
      menuEl = null;
      triggerBtn = null;
    }
  }

  return { init, destroy };
})();
