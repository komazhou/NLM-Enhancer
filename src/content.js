/**
 * NLM Enhancer 内容脚本主入口
 * 根据用户设置有条件地启动各功能模块
 */

(async () => {
  const LOG = '[NLM Enhancer]';
  const VERSION = chrome.runtime.getManifest().version;
  console.log(
    `%c${LOG} v${VERSION}%c 扩展已成功载入 · 全功能套件就绪`,
    'background: #2563eb; color: #ffffff; padding: 2px 8px; border-radius: 4px; font-weight: bold;',
    'color: #2563eb; font-weight: bold; margin-left: 6px;'
  );

  try {
    // 先初始化 i18n 模块，确保后续模块可以获取翻译
    await NLM.i18n.init();

    // === 顶层窗口守卫 (Top Frame Guard) ===
    if (window.self !== window.top) {
      return;
    }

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
      if (NLM.SourceCopyName) {
        await safeInit('SourceCopyName', () => NLM.SourceCopyName.init());
      }
    }

    if (settings.geminiSourceJumpEnabled !== false && NLM.GeminiSourceJump) {
      await safeInit('GeminiSourceJump', () => NLM.GeminiSourceJump.init());
    }

    if (NLM.SourceTitleTooltip) {
      await safeInit('SourceTitleTooltip', () => NLM.SourceTitleTooltip.init());
    }

    if (settings.mermaidEnabled !== false) {
      await safeInit('MermaidRender', () => NLM.MermaidRender.init());
    }

    // 输入草稿自动保存
    if (settings.draftSaveEnabled !== false) {
      await safeInit('DraftSave', () => NLM.DraftSave.init());
    }

    // 发送行为自定义 (Ctrl+Enter 发送)
    if (settings.ctrlEnterSend) {
      await safeInit('SendBehavior', () => NLM.SendBehavior.init());
    }

    // 防止 AI 生成时强制自动滚动
    if (settings.preventScrollEnabled) {
      await safeInit('PreventScroll', () => NLM.PreventScroll.init());
    }

    // 对话健康度指示条与存入来源并清空模块
    if (NLM.ContextHealth) {
      await safeInit('ContextHealth', () => NLM.ContextHealth.init());
    }

    // 官方 AI 用量监控进度条
    if (NLM.UsageTracker && settings.usageBarEnabled !== false) {
      await safeInit('UsageTracker', () => NLM.UsageTracker.init());
    }

    // 提问吸顶预览条 (长回答向上滚动时吸附在视窗正顶部)
    if (NLM.PinnedQuestion) {
      await safeInit('PinnedQuestion', () => NLM.PinnedQuestion.init());
    }

    // 对话沉淀为来源模块 (Save Chat as Source)
    if (NLM.SaveChatAsSource) {
      await safeInit('SaveChatAsSource', () => NLM.SaveChatAsSource.init());
    }

    // 首页笔记本深度管理模块 (Notebook Manager: 搜索、分类、克隆与合并)
    if (NLM.NotebookManager) {
      await safeInit('NotebookManager', () => NLM.NotebookManager.init());
    }

    // 输出语言快切模块 (Output Language)
    if (NLM.OutputLanguage) {
      await safeInit('OutputLanguage', () => NLM.OutputLanguage.init());
    }

    if (NLM.StudioToolkitModal) {
      await safeInit('StudioToolkitModal', () => NLM.StudioToolkitModal.init());
    }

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
        if (changes.sourceCitationEnabled.newValue !== false) {
          safeChange('SourceCitation', () => NLM.SourceCitation.init());
          if (NLM.SourceCopyName) safeChange('SourceCopyName', () => NLM.SourceCopyName.init());
        } else {
          safeChange('SourceCitation', () => NLM.SourceCitation.destroy());
          if (NLM.SourceCopyName) safeChange('SourceCopyName', () => NLM.SourceCopyName.destroy());
        }
      }

      if (changes.mermaidEnabled) {
        if (changes.mermaidEnabled.newValue !== false) safeChange('MermaidRender', () => NLM.MermaidRender.init());
        else safeChange('MermaidRender', () => NLM.MermaidRender.destroy());
      }
      if (changes.draftSaveEnabled && NLM.DraftSave) {
        if (changes.draftSaveEnabled.newValue !== false) safeChange('DraftSave', () => NLM.DraftSave.init());
        else safeChange('DraftSave', () => NLM.DraftSave.destroy());
      }
      if (changes.ctrlEnterSend && NLM.SendBehavior) {
        if (changes.ctrlEnterSend.newValue) safeChange('SendBehavior', () => NLM.SendBehavior.init());
        else safeChange('SendBehavior', () => NLM.SendBehavior.destroy());
      }
      if (changes.preventScrollEnabled && NLM.PreventScroll) {
        if (changes.preventScrollEnabled.newValue) safeChange('PreventScroll', () => NLM.PreventScroll.init());
        else safeChange('PreventScroll', () => NLM.PreventScroll.destroy());
      }
      if (changes.usageBarEnabled && NLM.UsageTracker) {
        if (changes.usageBarEnabled.newValue !== false) safeChange('UsageTracker', () => NLM.UsageTracker.init());
        else safeChange('UsageTracker', () => NLM.UsageTracker.destroy());
      }
      if (changes.geminiSourceJumpEnabled && NLM.GeminiSourceJump) {
        if (changes.geminiSourceJumpEnabled.newValue !== false) safeChange('GeminiSourceJump', () => NLM.GeminiSourceJump.init());
        else safeChange('GeminiSourceJump', () => NLM.GeminiSourceJump.destroy());
      }
    });

    // === Clipper 跨扩展桥接协议 (Bridge Listener) ===
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (!msg) return;

      if (msg.action === 'NLM_GET_NOTEBOOKS') {
        const cards = document.querySelectorAll('project-card, .project-card, .notebook-card, a[href*="/notebook/"]');
        const list = [];
        cards.forEach((c, idx) => {
          const title = c.querySelector('.project-title, .title, [class*="title"]')?.textContent?.trim() || `笔记本 #${idx + 1}`;
          const href = c.getAttribute('href') || c.querySelector('a')?.getAttribute('href') || '';
          const match = href.match(/\/notebook\/([a-zA-Z0-9_-]+)/);
          const id = match ? match[1] : ('nb-' + idx);
          const icon = c.querySelector('.project-icon, [class*="emoji"]')?.textContent?.trim() || '📓';
          const metaText = c.textContent || '';
          const countMatch = metaText.match(/(\d+)\s*(?:个来源|来源|sources)/i);
          const sourceCount = countMatch ? parseInt(countMatch[1], 10) : 0;
          list.push({ id, title, icon, sourceCount, maxSources: 50 });
        });

        // 处于具体笔记本页面时补充当前笔记本
        const currentMatch = window.location.pathname.match(/\/notebook\/([a-zA-Z0-9_-]+)/);
        if (currentMatch) {
          const currentId = currentMatch[1];
          const titleEl = document.querySelector('.notebook-title, input[aria-label*="笔记本标题"], input[aria-label*="Title"], h1');
          const currentTitle = titleEl?.value || titleEl?.textContent?.trim() || document.title.replace(/\s*[-–|]\s*NotebookLM.*$/i, '').trim() || '当前笔记本';
          const sourceCards = document.querySelectorAll('.source-item, [class*="source-card"], mat-list-item');
          const currentSourceCount = sourceCards.length || 0;

          const existingIndex = list.findIndex(nb => nb.id === currentId);
          if (existingIndex >= 0) {
            list[existingIndex].title = currentTitle;
            list[existingIndex].sourceCount = currentSourceCount;
          } else {
            list.unshift({
              id: currentId,
              title: currentTitle,
              icon: '📓',
              sourceCount: currentSourceCount,
              maxSources: 50
            });
          }
        }

        if (list.length > 0) {
          chrome.storage.local.get(['nlm_user_notebooks'], (storeRes) => {
            const existing = storeRes.nlm_user_notebooks || [];
            const map = new Map();
            list.forEach(item => map.set(item.id, item));
            existing.forEach(item => {
              if (!map.has(item.id)) map.set(item.id, item);
            });
            const merged = Array.from(map.values());
            chrome.storage.local.set({ nlm_user_notebooks: merged });
          });
        }
        sendResponse({ success: true, notebooks: list });
        return true;
      }

      if (msg.action === 'NLM_GET_SOURCES') {
        const sources = (NLM.SourceImporter && typeof NLM.SourceImporter.getExistingSourceTitles === 'function')
          ? NLM.SourceImporter.getExistingSourceTitles()
          : (NLM.SourceDOM?.getVisibleSources ? NLM.SourceDOM.getVisibleSources().map(s => s.title) : []);
        sendResponse({ success: true, sources });
        return true;
      }

      if (msg.action === 'NLM_ADD_YOUTUBE_BATCH') {
        if (NLM.SourceImporter && typeof NLM.SourceImporter.batchAddYouTubeUrls === 'function') {
          NLM.SourceImporter.batchAddYouTubeUrls(msg.items).then(res => {
            sendResponse(res);
          }).catch(err => {
            console.error(LOG, 'NLM_ADD_YOUTUBE_BATCH 执行异常:', err);
            sendResponse({ success: false, error: err.message });
          });
          return true;
        } else {
          sendResponse({ success: false, error: '未激活来源自动化模块' });
        }
      }

      if (msg.action === 'NLM_ADD_SOURCE') {
        const uploader = (NLM.SourceImporter && typeof NLM.SourceImporter.addSinglePastedText === 'function')
          ? (title, content) => NLM.SourceImporter.addSinglePastedText(title, content)
          : (NLM.SourceMerger && typeof NLM.SourceMerger.autoUploadMergedText === 'function'
            ? (title, content) => NLM.SourceMerger.autoUploadMergedText(null, title, content)
            : null);

        if (uploader) {
          uploader(msg.title, msg.content).then(success => {
            if (success && NLM.DOM && typeof NLM.DOM.showToast === 'function') {
              NLM.DOM.showToast(`✓ 已自动接收剪藏来源：${msg.title}`, window.innerWidth / 2, 100, true);
            }
            sendResponse({ success: !!success });
          }).catch(err => {
            console.error(LOG, 'NLM_ADD_SOURCE 执行异常:', err);
            sendResponse({ success: false, error: err.message });
          });
          return true;
        } else {
          sendResponse({ success: false, error: '未激活来源上传模块' });
        }
      }

      if (msg.action === 'OPEN_MERMAID_STUDIO' || msg.action === 'openMermaidStudio') {
        chrome.runtime.sendMessage({ action: 'OPEN_MERMAID_TAB' });
        sendResponse({ success: true });
        return true;
      }
    });

    function recordCurrentNotebook() {
      const match = window.location.pathname.match(/\/notebook\/([a-zA-Z0-9_-]+)/);
      if (!match) return null;
      const id = match[1];
      const titleEl = document.querySelector('.notebook-title, input[aria-label*="笔记本标题"], input[aria-label*="Title"], h1');
      const title = titleEl?.value?.trim() || titleEl?.textContent?.trim() || document.title.replace(/\s*[-–|]\s*NotebookLM.*$/i, '').trim() || '当前笔记本';
      chrome.storage.local.set({ nlm_last_notebook_id: id, nlm_last_notebook_title: title });
      return { id, title };
    }

    function syncHomepageNotebooks() {
      recordCurrentNotebook();
      setTimeout(() => {
        const isNotebookPage = window.location.pathname.includes('/notebook/');
        if (!isNotebookPage) {
          const cards = document.querySelectorAll('project-card, .project-card, .notebook-card, a[href*="/notebook/"]');
          if (cards.length > 0) {
            const list = Array.from(cards).map((c, idx) => {
              const title = c.querySelector('.project-title, .title, [class*="title"]')?.textContent?.trim() || `笔记本 #${idx + 1}`;
              const href = c.getAttribute('href') || c.querySelector('a')?.getAttribute('href') || '';
              const match = href.match(/\/notebook\/([a-zA-Z0-9_-]+)/);
              const id = match ? match[1] : ('nb-' + idx);
              const icon = c.querySelector('.project-icon, [class*="emoji"]')?.textContent?.trim() || '📓';
              const metaText = c.textContent || '';
              const countMatch = metaText.match(/(\d+)\s*(?:个来源|来源|sources)/i);
              const sourceCount = countMatch ? parseInt(countMatch[1], 10) : 0;
              return { id, title, icon, sourceCount, maxSources: 50 };
            });
            chrome.storage.local.set({ nlm_user_notebooks: list });
          }
        } else {
          const current = recordCurrentNotebook();
          if (current) {
            const { id, title } = current;
            const sourceCards = document.querySelectorAll('.source-item, [class*="source-card"], mat-list-item');
            const sourceCount = sourceCards.length || 0;
            chrome.storage.local.get(['nlm_user_notebooks'], (res) => {
              const currentList = res.nlm_user_notebooks || [];
              const idx = currentList.findIndex(n => n.id === id);
              const nbObj = { id, title, icon: '📓', sourceCount, maxSources: 50 };
              if (idx >= 0) {
                currentList[idx] = nbObj;
              } else {
                currentList.unshift(nbObj);
              }
              chrome.storage.local.set({ nlm_user_notebooks: currentList });
            });
          }
        }
      }, 1800);
    }
    syncHomepageNotebooks();
    window.addEventListener('focus', recordCurrentNotebook);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') recordCurrentNotebook();
    });

    console.log(LOG, '✅ 全部模块初始化完成');
  } catch (err) {
    console.error(LOG, '初始化失败:', err);
  }
})();
