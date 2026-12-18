/**
 * NLM Enhancer - Gemini 端独立 Content Script 入口
 * 职责：专用于 gemini.google.com 的功能初始化与生命周期编排，与 NotebookLM 彻底解耦
 */

(async () => {
  const LOG = '[NLM Gemini]';
  const VERSION = chrome.runtime.getManifest().version;
  console.log(
    `%c${LOG} v${VERSION}%c Gemini 增强套件就绪`,
    'background: #1a73e8; color: #ffffff; padding: 2px 8px; border-radius: 4px; font-weight: bold;',
    'color: #1a73e8; font-weight: bold; margin-left: 6px;'
  );

  try {
    // 顶层窗口守卫 (Top Frame Guard)
    if (window.self !== window.top) {
      return;
    }

    // 等待 DOM 树基本就绪
    if (!document.body) {
      await new Promise((resolve) => {
        const observer = new MutationObserver(() => {
          if (document.body) {
            observer.disconnect();
            resolve();
          }
        });
        observer.observe(document.documentElement, { childList: true });
      });
    }

    // 初始化国际化配置
    if (NLM.i18n && typeof NLM.i18n.init === 'function') {
      await NLM.i18n.init();
    }

    // 读取存储配置
    let settings = (NLM.Storage && typeof NLM.Storage.getAll === 'function')
      ? await NLM.Storage.getAll()
      : {};

    // 检查 Gemini 增强总开关（严格独立于 NotebookLM）
    let isMasterEnabled = settings.geminiEnabled !== false;

    const MODULE_MAP = [
      { key: 'geminiTitleBarEnabled', def: true, init: () => NLM.GeminiChatTitle?.init?.(), destroy: () => NLM.GeminiChatTitle?.destroy?.() },
      { key: 'geminiNotebookSearchEnabled', def: true, init: () => NLM.GeminiNotebookPickerFilter?.init?.(), destroy: () => NLM.GeminiNotebookPickerFilter?.destroy?.() },
      { key: 'geminiQuoteReplyEnabled', def: true, init: () => NLM.GeminiQuoteReply?.init?.(), destroy: () => NLM.GeminiQuoteReply?.destroy?.() },
      { key: 'geminiUsageBarEnabled', def: true, init: () => NLM.GeminiUsageBar?.init?.(), destroy: () => NLM.GeminiUsageBar?.destroy?.() },
      { key: 'geminiFormulaCopyEnabled', def: true, init: () => NLM.FormulaCopy?.init?.(), destroy: () => NLM.FormulaCopy?.destroy?.() },
      {
        key: 'geminiTimelineEnabled', def: true,
        init: () => { NLM.Timeline?.init?.(); NLM.TimelineSearch?.init?.(); },
        destroy: () => { NLM.Timeline?.destroy?.(); NLM.TimelineSearch?.destroy?.(); }
      },
      { key: 'geminiPromptVaultEnabled', def: true, init: () => NLM.PromptVault?.init?.(), destroy: () => NLM.PromptVault?.destroy?.() },
      { key: 'geminiArchiveEnabled', def: true, init: () => NLM.GeminiArchiveTrigger?.init?.(), destroy: () => NLM.GeminiArchiveTrigger?.destroy?.() },
      { key: 'geminiMermaidEnabled', def: true, init: () => NLM.MermaidRender?.init?.(), destroy: () => NLM.MermaidRender?.destroy?.() },
      { key: 'geminiDraftSaveEnabled', def: true, init: () => NLM.DraftSave?.init?.(), destroy: () => NLM.DraftSave?.destroy?.() },
      { key: 'geminiCtrlEnterSend', def: false, init: () => NLM.SendBehavior?.init?.(), destroy: () => NLM.SendBehavior?.destroy?.() },
      { key: 'geminiPreventScrollEnabled', def: false, init: () => NLM.PreventScroll?.init?.(), destroy: () => NLM.PreventScroll?.destroy?.() },
      { key: 'geminiPinnedQuestionEnabled', def: true, init: () => NLM.PinnedQuestion?.init?.(), destroy: () => NLM.PinnedQuestion?.destroy?.() },
      { key: 'geminiLayoutTweaksEnabled', def: false, init: () => NLM.GeminiLayoutTweaks?.init?.(), destroy: () => NLM.GeminiLayoutTweaks?.destroy?.() },
      { key: 'geminiMarkdownFixEnabled', def: true, init: () => NLM.GeminiMarkdownFix?.init?.(), destroy: () => NLM.GeminiMarkdownFix?.destroy?.() },
      { key: 'geminiModelLockEnabled', def: false, init: () => NLM.GeminiModelLock?.init?.(), destroy: () => NLM.GeminiModelLock?.destroy?.() },
      { key: 'geminiSidebarFoldersEnabled', def: true, init: () => NLM.GeminiSidebarFolders?.init?.(), destroy: () => NLM.GeminiSidebarFolders?.destroy?.() }
    ];

    const isEnabledByConfig = (item) => (
      item.def ? settings[item.key] !== false : settings[item.key] === true
    );

    const safeRun = (name, fn) => {
      try {
        const res = fn();
        if (res && typeof res.catch === 'function') {
          res.catch((err) => console.error(`${LOG} 模块 ${name} 异步异常:`, err));
        }
      } catch (err) {
        console.error(`${LOG} 模块 ${name} 执行异常:`, err);
      }
    };

    const initActiveModules = () => {
      if (!isMasterEnabled) return;
      MODULE_MAP.forEach((item) => {
        if (isEnabledByConfig(item)) safeRun(item.key, item.init);
      });
    };

    const destroyAllModules = () => {
      MODULE_MAP.forEach((item) => safeRun(item.key, item.destroy));
    };

    if (isMasterEnabled) {
      initActiveModules();
    } else {
      console.log(`${LOG} Gemini 增强功能已关闭（保持原生纯净体验）`);
    }

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'sync') return;

      if (changes.geminiEnabled !== undefined) {
        const newMaster = changes.geminiEnabled.newValue !== false;
        if (isMasterEnabled !== newMaster) {
          isMasterEnabled = newMaster;
          if (!isMasterEnabled) {
            destroyAllModules();
            console.log(`${LOG} Gemini 增强功能已关闭并已卸载所有组件`);
          } else {
            initActiveModules();
            console.log(`${LOG} Gemini 增强功能已开启并初始化组件`);
          }
          return;
        }
      }

      if (!isMasterEnabled) return;

      MODULE_MAP.forEach((item) => {
        if (changes[item.key] === undefined) return;
        settings[item.key] = changes[item.key].newValue;
        if (isEnabledByConfig(item)) safeRun(item.key, item.init);
        else safeRun(item.key, item.destroy);
      });
    });
  } catch (err) {
    console.error(`${LOG} 初始化异常:`, err);
  }
})();
