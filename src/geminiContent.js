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

    // 子模块装载
    const initActiveModules = () => {
      if (!isMasterEnabled) return;

      if (settings.geminiTitleBarEnabled !== false) {
        NLM.GeminiChatTitle?.init?.();
      }
      if (settings.geminiNotebookSearchEnabled !== false) {
        NLM.GeminiNotebookPickerFilter?.init?.();
      }
      if (settings.geminiQuoteReplyEnabled !== false) {
        NLM.GeminiQuoteReply?.init?.();
      }
    };

    // 子模块完全销毁
    const destroyAllModules = () => {
      NLM.GeminiChatTitle?.destroy?.();
      NLM.GeminiNotebookPickerFilter?.destroy?.();
      NLM.GeminiQuoteReply?.destroy?.();
    };

    if (isMasterEnabled) {
      initActiveModules();
    } else {
      console.log(`${LOG} Gemini 增强功能已关闭（保持原生纯净体验）`);
    }

    // 监听设置动态变更
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'sync') return;

      // 总开关响应
      if (changes.geminiEnabled !== undefined) {
        const newMaster = changes.geminiEnabled.newValue !== false;
        if (isMasterEnabled !== newMaster) {
          isMasterEnabled = newMaster;
          if (!isMasterEnabled) {
            destroyAllModules();
            console.log(`${LOG} Gemini 增强功能已关闭并已卸载所有组件`);
            return;
          } else {
            initActiveModules();
            console.log(`${LOG} Gemini 增强功能已开启并初始化组件`);
            return;
          }
        }
      }

      if (!isMasterEnabled) return;

      // 子功能独立动态响应
      if (changes.geminiTitleBarEnabled !== undefined) {
        settings.geminiTitleBarEnabled = changes.geminiTitleBarEnabled.newValue;
        if (changes.geminiTitleBarEnabled.newValue === false) {
          NLM.GeminiChatTitle?.destroy?.();
        } else {
          NLM.GeminiChatTitle?.init?.();
        }
      }
      if (changes.geminiNotebookSearchEnabled !== undefined) {
        settings.geminiNotebookSearchEnabled = changes.geminiNotebookSearchEnabled.newValue;
        if (changes.geminiNotebookSearchEnabled.newValue === false) {
          NLM.GeminiNotebookPickerFilter?.destroy?.();
        } else {
          NLM.GeminiNotebookPickerFilter?.init?.();
        }
      }
      if (changes.geminiQuoteReplyEnabled !== undefined) {
        settings.geminiQuoteReplyEnabled = changes.geminiQuoteReplyEnabled.newValue;
        if (changes.geminiQuoteReplyEnabled.newValue === false) {
          NLM.GeminiQuoteReply?.destroy?.();
        } else {
          NLM.GeminiQuoteReply?.init?.();
        }
      }
    });
  } catch (err) {
    console.error(`${LOG} 初始化异常:`, err);
  }
})();
