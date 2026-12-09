/**
 * NLM Enhancer - 对话沉淀为来源模块 (Save Chat as Source)
 * 职责：
 * 1. 严格在每条 AI 回答底部的操作栏注入「存为来源」按钮（与「复制」并列居于左侧，绝不在顶部或思维链注入）
 * 2. 优先调用官方“保存到笔记 -> 转换为来源”原生自动化链路，保真沉淀；若受阻则优雅回退至直接导入
 * 3. 在聊天导出工具栏提供「整场存为来源」入口，实现长对话一键闭环回灌
 * 4. 遵循 SRP 原则与轻量解耦，严格保持函数在 60 行以内
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.SaveChatAsSource = (() => {
  const LOG = '[NLM SaveChatAsSource]';
  const i18n = NLM.i18n;

  if (window.top !== window.self) {
    return { init() {}, destroy() {} };
  }

  let chatObserver = null;
  let isInitialized = false;

  /**
   * 清洗用户问题纯文本
   */
  function cleanQuestionText(el) {
    if (!el) return '用户提问';
    const clone = el.cloneNode(true);
    clone.querySelectorAll('button, mat-icon, .mat-icon, .citation-marker, .source-annotation').forEach(n => n.remove());
    return (clone.innerText || clone.textContent || '').trim().replace(/\s+/g, ' ');
  }

  /**
   * 提取模型回答的干净 Markdown 内容
   */
  function extractAnswerMarkdown(answerEl) {
    if (!answerEl) return '';
    const contentEl = answerEl.querySelector('.message-text-content, .message-content, .mat-mdc-card-content') || answerEl;
    if (NLM.ExportParser?.extractCleanHtml && NLM.ExportParser?.htmlToMarkdown) {
      const cleanHtml = NLM.ExportParser.extractCleanHtml(contentEl);
      const tempDiv = document.createElement('div');
      tempDiv.innerHTML = cleanHtml;
      return NLM.ExportParser.htmlToMarkdown(tempDiv);
    }
    return (contentEl.innerText || contentEl.textContent || '').trim();
  }

  /**
   * 保存单条问答对为来源（通过高保真粘贴文本通道直存）
   */
  async function saveSingleTurn(turnEl, triggerBtn) {
    if (triggerBtn) {
      triggerBtn.disabled = true;
      triggerBtn.classList.add('nlm-btn-loading');
    }

    if (NLM.DOM?.showToast) {
      NLM.DOM.showToast(i18n.get('savingChatAsSource') || '正在将对话沉淀为新来源...', window.innerWidth / 2, 100, true);
    }

    try {
      const pair = turnEl.closest('.chat-message-pair, chat-message') || turnEl;
      const qEl = pair.querySelector('.from-user-container, mat-mdc-card.from-user-message-card-content, .from-user-message-inner-content, [data-message-author-role="user"]') ||
                  pair.previousElementSibling?.querySelector?.('.from-user-container, mat-mdc-card.from-user-message-card-content, [data-message-author-role="user"]') ||
                  pair.previousElementSibling;

      const questionText = cleanQuestionText(qEl);
      const answerMarkdown = extractAnswerMarkdown(turnEl);

      if (!answerMarkdown) throw new Error('未提取到回答内容');

      const shortSummary = questionText.slice(0, 28) || '精选问答';
      const title = `问答: ${shortSummary}`;
      const nowStr = new Date().toLocaleString();
      const markdownDoc = `# 问答沉淀: ${shortSummary}\n*沉淀时间: ${nowStr}*\n\n### ❓ 用户提问\n${questionText}\n\n### 💡 回答内容\n${answerMarkdown}\n`;

      const ok = await (async () => {
        const currentMatch = window.location.pathname.match(/\/notebook\/([a-zA-Z0-9_-]+)/);
        const currentNotebookId = currentMatch ? currentMatch[1] : null;
        if (currentNotebookId && NLM.Rpc?.addTextSource) {
          try {
            await NLM.Rpc.addTextSource(currentNotebookId, title, markdownDoc);
            return true;
          } catch (rpcErr) {
            console.warn(LOG, 'RPC 直存失败，优雅回退至粘贴通道:', rpcErr);
          }
        }
        return NLM.SourceImporter.addSinglePastedText(title, markdownDoc);
      })();

      if (ok) {
        if (NLM.DOM?.showToast) {
          NLM.DOM.showToast(i18n.get('saveChatSuccess') || '✓ 已成功沉淀为来源！', window.innerWidth / 2, 100, true);
        }
        markBtnSaved(triggerBtn);
      } else {
        throw new Error('导入来源失败');
      }
    } catch (err) {
      console.error(LOG, '保存问答对失败:', err);
      if (NLM.DOM?.showToast) {
        NLM.DOM.showToast(i18n.get('saveChatFailed') || '❌ 沉淀为来源失败，请重试', window.innerWidth / 2, 100, false);
      }
      resetBtn(triggerBtn);
    }
  }

  function markBtnSaved(triggerBtn) {
    if (!triggerBtn) return;
    triggerBtn.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="nlm-icon-svg">
        <polyline points="20 6 9 17 4 12"></polyline>
      </svg>
      <span>已存为来源</span>
    `;
    triggerBtn.classList.remove('nlm-btn-loading');
    triggerBtn.classList.add('nlm-btn-saved');
  }

  function resetBtn(btn) {
    if (!btn) return;
    btn.disabled = false;
    btn.classList.remove('nlm-btn-loading', 'nlm-btn-saved');
    btn.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="nlm-icon-svg">
        <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path>
        <polyline points="17 21 17 13 7 13 7 21"></polyline>
        <polyline points="7 3 7 8 15 8"></polyline>
      </svg>
      <span>${i18n.get('btnSaveAnswerAsSource') || '存为来源'}</span>
    `;
  }

  /**
   * 将 RPC 问答数组格式化为高保真 Markdown 文本
   */
  function formatHistoryToMarkdown(history, nbTitle) {
    const now = new Date();
    let md = `# 对话记录: ${nbTitle}\n*导出与沉淀时间: ${now.toLocaleString()}*\n\n---\n\n`;
    let roundIndex = 1;

    for (let i = 0; i < history.length; i++) {
      const item = history[i];
      if (item.role === 'user' || item.type === 'user') {
        const next = history[i + 1];
        const nextIsModel = next && (next.role === 'assistant' || next.type === 'model');
        const userText = (item.text || '').trim();
        const modelText = nextIsModel ? (next.text || '').trim() : '';

        md += `### 第 ${roundIndex++} 轮问答\n\n**❓ 用户**: ${userText}\n\n`;
        if (modelText) {
          md += `**💡 回答**:\n\n${modelText}\n\n---\n\n`;
        }
        if (nextIsModel) i++;
      } else {
        const modelText = (item.text || '').trim();
        if (modelText) {
          md += `**💡 回答**:\n\n${modelText}\n\n---\n\n`;
        }
      }
    }
    return md;
  }

  /**
   * 将当前 DOM 消息格式化为 Markdown（降级回退）
   */
  function formatDomMessagesToMarkdown(messages, nbTitle) {
    const now = new Date();
    let md = `# 对话记录: ${nbTitle}\n*导出与沉淀时间: ${now.toLocaleString()}*\n\n---\n\n`;
    let roundIndex = 1;

    for (let i = 0; i < messages.length; i++) {
      const msg = messages[i];
      if (msg.type === 'user') {
        md += `### 第 ${roundIndex++} 轮问答\n\n**❓ 用户**: ${msg.text}\n\n`;
      } else {
        const answerMd = extractAnswerMarkdown(msg.element);
        md += `**💡 回答**:\n\n${answerMd}\n\n---\n\n`;
      }
    }
    return md;
  }

  function confirmSaveAndClearModal() {
    return new Promise((resolve) => {
      document.getElementById('nlm-save-chat-confirm-overlay')?.remove();
      const overlay = document.createElement('div');
      overlay.id = 'nlm-save-chat-confirm-overlay';
      overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.45);z-index:99999;display:flex;align-items:center;justify-content:center;font-family:system-ui,-apple-system,sans-serif;';
      overlay.innerHTML = `
        <div style="width:400px;max-width:90vw;background:#fff;border-radius:12px;padding:18px 20px;box-shadow:0 12px 32px rgba(0,0,0,0.22);color:#202124;">
          <div style="font-size:15px;font-weight:600;margin-bottom:8px;">沉淀整场对话为新来源</div>
          <div style="font-size:13px;color:#5f6368;line-height:1.5;margin-bottom:16px;">将当前完整对话保存为左侧新来源后，是否同时清空当前对话框？</div>
          <div style="display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;">
            <button type="button" data-choice="cancel" style="padding:6px 12px;border:1px solid #dadce0;border-radius:6px;background:#fff;color:#5f6368;font-size:12px;cursor:pointer;">取消</button>
            <button type="button" data-choice="save_only" style="padding:6px 12px;border:1px solid #1a73e8;border-radius:6px;background:#fff;color:#1a73e8;font-size:12px;font-weight:500;cursor:pointer;">仅存为来源</button>
            <button type="button" data-choice="save_and_clear" style="padding:6px 12px;border:none;border-radius:6px;background:#1a73e8;color:#fff;font-size:12px;font-weight:500;cursor:pointer;">存为来源并清空对话</button>
          </div>
        </div>`;
      const finish = (choice) => {
        window.removeEventListener('keydown', onKey, true);
        overlay.remove();
        resolve(choice);
      };
      const onKey = (e) => {
        if (e.key === 'Escape') { e.stopPropagation(); finish(null); }
      };
      overlay.onclick = (e) => { if (e.target === overlay) finish(null); };
      overlay.querySelectorAll('button').forEach(btn => {
        btn.onclick = () => finish(btn.dataset.choice === 'cancel' ? null : btn.dataset.choice);
      });
      window.addEventListener('keydown', onKey, true);
      document.body.appendChild(overlay);
    });
  }

  /**
   * 保存整场对话为新来源（优先原生 RPC 全量穿透拉取，降级 DOM 兜底）
   */
  async function saveFullConversation(options = {}) {
    let choice = 'save_only';
    if (options.askClear) {
      choice = await confirmSaveAndClearModal();
      if (!choice) return;
    }

    if (NLM.DOM?.showToast) {
      NLM.DOM.showToast(i18n.get('savingChatAsSource') || '正在导出对话记录并沉淀为来源...', window.innerWidth / 2, 100, true);
    }

    const currentMatch = window.location.pathname.match(/\/notebook\/([a-zA-Z0-9_-]+)/);
    const currentNotebookId = currentMatch ? currentMatch[1] : null;
    const nbTitle = NLM.ExportParser?.getCleanNotebookTitle ? NLM.ExportParser.getCleanNotebookTitle('对话全集') : '对话全集';
    const now = new Date();
    const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const docTitle = `对话记录: ${nbTitle} (${dateStr})`;

    let mdContent = '';

    // 1. 优先调用原生 RPC 拉取全量历史会话（彻底穿透 DOM 虚拟滚动限制）
    if (currentNotebookId && NLM.Rpc?.getChatHistory) {
      try {
        const rpcHistory = await NLM.Rpc.getChatHistory(currentNotebookId);
        if (Array.isArray(rpcHistory) && rpcHistory.length > 0) {
          mdContent = formatHistoryToMarkdown(rpcHistory, nbTitle);
        }
      } catch (rpcErr) {
        console.warn(LOG, 'RPC 获取全量对话失败，回退至 DOM 提取:', rpcErr);
      }
    }

    // 2. 降级回退方案：从当前 DOM 中提取
    if (!mdContent) {
      const domMessages = NLM.DOM?.findAllMessages ? NLM.DOM.findAllMessages() : [];
      if (domMessages.length === 0) {
        if (NLM.DOM?.showToast) NLM.DOM.showToast('未检测到对话内容', window.innerWidth / 2, 100, false);
        return;
      }
      mdContent = formatDomMessagesToMarkdown(domMessages, nbTitle);
    }

    // 3. 执行静默写入来源 (原生 RPC izAoDd 优先，失败降级至模拟粘贴)
    try {
      const ok = await (async () => {
        if (currentNotebookId && NLM.Rpc?.addTextSource) {
          try {
            await NLM.Rpc.addTextSource(currentNotebookId, docTitle, mdContent);
            return true;
          } catch (rpcErr) {
            console.warn(LOG, '整场保存 RPC 直存失败，优雅回退至粘贴通道:', rpcErr);
          }
        }
        return NLM.SourceImporter.addSinglePastedText(docTitle, mdContent);
      })();

      if (ok && NLM.DOM?.showToast) {
        if (choice === 'save_and_clear') {
          let cleared = false;
          if (currentNotebookId && NLM.Rpc?.deleteChatHistory) {
            try {
              const res = await NLM.Rpc.deleteChatHistory(currentNotebookId);
              cleared = Boolean(res?.success);
            } catch (clearErr) {
              console.warn(LOG, '存为来源后清空对话失败:', clearErr);
            }
          }
          NLM.DOM.showToast(
            cleared ? '✓ 整场对话已沉淀为新来源并清空对话！' : '✓ 对话已沉淀为新来源，但清空对话失败，请手动清空',
            window.innerWidth / 2,
            100,
            true
          );
        } else {
          NLM.DOM.showToast(i18n.get('saveChatSuccess') || '✓ 整场对话已成功沉淀为新来源！', window.innerWidth / 2, 100, true);
        }
      }
    } catch (err) {
      console.error(LOG, '保存整场对话失败:', err);
      if (NLM.DOM?.showToast) {
        NLM.DOM.showToast(i18n.get('saveChatFailed') || '❌ 沉淀为来源失败，请重试', window.innerWidth / 2, 100, false);
      }
    }
  }

  /**
   * 严格且仅在回答底部的操作栏注入“存为来源”按钮
   */
  function injectButtonIntoActionBar(actionBar, card) {
    if (!actionBar || actionBar.querySelector('.nlm-save-as-source-btn')) return;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'nlm-save-as-source-btn';
    btn.title = i18n.get('btnSaveAnswerAsSourceDesc') || '将此回答保存为来源';
    btn.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="nlm-icon-svg">
        <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path>
        <polyline points="17 21 17 13 7 13 7 21"></polyline>
        <polyline points="7 3 7 8 15 8"></polyline>
      </svg>
      <span>${i18n.get('btnSaveAnswerAsSource') || '存为来源'}</span>
    `;

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      saveSingleTurn(card, btn);
    });

    // 优先放置在「复制」按钮右侧，并列保持在左侧操作组
    const copyBtn = actionBar.querySelector('.nlm-copy-msg-btn');
    if (copyBtn) {
      copyBtn.after(btn);
    } else {
      actionBar.insertBefore(btn, actionBar.firstChild);
    }
  }

  /**
   * 扫描全页面对话流，仅在底部操作栏注入，严禁在顶部或思维链注入
   */
  function scanAndInjectAnswers() {
    // 1. 清理误注入到顶部或思维链区域的历史按钮
    document.querySelectorAll(
      '.to-user-container > .nlm-save-as-source-btn, .mat-mdc-card-content > .nlm-save-as-source-btn, .thought-container > .nlm-save-as-source-btn'
    ).forEach(b => b.remove());

    // 2. 找到所有回答底部的真正操作栏
    const actionBars = document.querySelectorAll(
      'mat-mdc-card.to-user-message-card-content .mat-mdc-card-actions, ' +
      '.to-user-container .mat-mdc-card-actions, ' +
      '.chat-message-pair .mat-mdc-card-actions'
    );

    actionBars.forEach(bar => {
      const card = bar.closest('mat-mdc-card, .to-user-message-card-content, .to-user-container');
      if (card) {
        injectButtonIntoActionBar(bar, card);
      }
    });
  }

  function init() {
    if (isInitialized) return;
    if (window.top !== window.self) return;

    scanAndInjectAnswers();

    chatObserver = new MutationObserver(() => {
      clearTimeout(chatObserver._timer);
      chatObserver._timer = setTimeout(() => {
        scanAndInjectAnswers();
      }, 400);
    });

    const targetContainer = document.querySelector('.chat-panel-content, .chat-messages-scroll-container, section.chat-panel') || document.body;
    chatObserver.observe(targetContainer, { childList: true, subtree: true });
    isInitialized = true;
  }

  function destroy() {
    if (chatObserver) {
      clearTimeout(chatObserver._timer);
      chatObserver.disconnect();
    }
    document.querySelectorAll('.nlm-save-as-source-btn').forEach(b => b.remove());
    isInitialized = false;
  }

  return {
    init,
    destroy,
    saveFullConversation,
    saveSingleTurn
  };
})();
