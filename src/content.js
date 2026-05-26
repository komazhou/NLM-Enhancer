/**
 * NLM Enhancer 内容脚本主入口
 * 根据用户设置有条件地启动各功能模块
 */

(async () => {
  const LOG = '[NLM Enhancer]';
  const VERSION = chrome.runtime.getManifest().version;
  console.log(`${LOG} v${VERSION} 扩展已加载，正在初始化...`);

  try {
    // 先初始化 i18n 模块，确保后续模块可以获取翻译
    await NLM.i18n.init();

    // 等待 document.body 准备就绪，规避 document_start 竞态崩溃问题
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

    const settings = await NLM.Storage.getAll();

    // 安全沙箱初始化助手
    const safeInit = async (name, initFunc) => {
      try {
        await initFunc();
      } catch (err) {
        console.error(`${LOG} 模块 ${name} 初始化失败:`, err);
      }
    };

    // 安全沙箱变更助手
    const safeChange = (name, action) => {
      try {
        action();
      } catch (err) {
        console.error(`${LOG} 模块 ${name} 动态变更失败:`, err);
      }
    };

    // 功能模块启动
    if (settings.quoteReplyEnabled) {
      await safeInit('QuoteReply', () => NLM.QuoteReply.init());
    }

    if (settings.formulaCopyEnabled) {
      await safeInit('FormulaCopy', () => NLM.FormulaCopy.init());
    }

    if (settings.timelineEnabled) {
      await safeInit('Timeline', () => {
        NLM.Timeline.init();
        NLM.TimelineSearch.init();
      });
    }

    if (settings.exportEnabled) {
      await safeInit('Export', () => NLM.Export.init());
    }

    if (settings.stashCartEnabled) {
      await safeInit('StashCart', () => NLM.StashCart.init());
    }

    if (settings.promptVaultEnabled) {
      await safeInit('PromptVault', () => NLM.PromptVault.init());
    }

    if (settings.questionHistoryEnabled) {
      await safeInit('QuestionHistory', () => NLM.QuestionHistory.init());
    }

    if (settings.videoWatermarkEnabled) {
      await safeInit('VideoWatermark', () => NLM.VideoWatermark.init());
    }

    if (settings.batchDeleteEnabled !== false) {
      await safeInit('BatchDelete', () => NLM.BatchDelete.init());
    }

    if (settings.sourceCitationEnabled !== false) {
      await safeInit('SourceCitation', () => NLM.SourceCitation.init());
    }

    if (settings.mermaidEnabled !== false) {
      await safeInit('MermaidRender', () => NLM.MermaidRender.init());
    }

    // 以下模块自行管理 enabled 状态
    await safeInit('DraftSave', () => NLM.DraftSave.init());
    await safeInit('SendBehavior', () => NLM.SendBehavior.init());
    if (NLM.UiTweaks) await safeInit('UiTweaks', () => NLM.UiTweaks.init());
    if (NLM.PreventScroll) await safeInit('PreventScroll', () => NLM.PreventScroll.init());

    // 监听设置变更以动态启用/禁用模块
    NLM.Storage.onChange((changes, area) => {
      if (area !== 'sync') return;

      if (changes.quoteReplyEnabled) {
        if (changes.quoteReplyEnabled.newValue) safeChange('QuoteReply', () => NLM.QuoteReply.init());
        else safeChange('QuoteReply', () => NLM.QuoteReply.destroy());
      }

      if (changes.formulaCopyEnabled) {
        if (changes.formulaCopyEnabled.newValue) safeChange('FormulaCopy', () => NLM.FormulaCopy.init());
        else safeChange('FormulaCopy', () => NLM.FormulaCopy.destroy());
      }

      if (changes.timelineEnabled) {
        if (changes.timelineEnabled.newValue) {
          safeChange('Timeline', () => {
            NLM.Timeline.init();
            NLM.TimelineSearch.init();
          });
        } else {
          safeChange('Timeline', () => {
            NLM.Timeline.destroy();
            NLM.TimelineSearch.destroy();
          });
        }
      }

      if (changes.exportEnabled) {
        if (changes.exportEnabled.newValue) safeChange('Export', () => NLM.Export.init());
        else safeChange('Export', () => NLM.Export.destroy());
      }

      if (changes.stashCartEnabled) {
        if (changes.stashCartEnabled.newValue) safeChange('StashCart', () => NLM.StashCart.init());
        else safeChange('StashCart', () => NLM.StashCart.destroy());
      }

      if (changes.promptVaultEnabled) {
        if (changes.promptVaultEnabled.newValue) safeChange('PromptVault', () => NLM.PromptVault.init());
        else safeChange('PromptVault', () => NLM.PromptVault.destroy());
      }

      if (changes.questionHistoryEnabled) {
        if (changes.questionHistoryEnabled.newValue) safeChange('QuestionHistory', () => NLM.QuestionHistory.init());
        else safeChange('QuestionHistory', () => NLM.QuestionHistory.destroy());
      }

      if (changes.videoWatermarkEnabled) {
        if (changes.videoWatermarkEnabled.newValue) safeChange('VideoWatermark', () => NLM.VideoWatermark.init());
        else safeChange('VideoWatermark', () => NLM.VideoWatermark.destroy());
      }

      if (changes.batchDeleteEnabled) {
        if (changes.batchDeleteEnabled.newValue !== false) safeChange('BatchDelete', () => NLM.BatchDelete.init());
        else safeChange('BatchDelete', () => NLM.BatchDelete.destroy());
      }

      if (changes.sourceCitationEnabled) {
        if (changes.sourceCitationEnabled.newValue !== false) safeChange('SourceCitation', () => NLM.SourceCitation.init());
        else safeChange('SourceCitation', () => NLM.SourceCitation.destroy());
      }

      if (changes.mermaidEnabled) {
        if (changes.mermaidEnabled.newValue !== false) safeChange('MermaidRender', () => NLM.MermaidRender.init());
        else safeChange('MermaidRender', () => NLM.MermaidRender.destroy());
      }
    });

    console.log(LOG, '✅ 全部模块初始化完成');
  } catch (err) {
    console.error(LOG, '初始化失败:', err);
  }
})();
