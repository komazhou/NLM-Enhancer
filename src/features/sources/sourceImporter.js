/**
 * NLM Enhancer - 来源自动化导入器 (Source Importer)
 * 职责：负责将外部来源（YouTube 纯净链接、网站 URL、剪藏文本）自动化导入 NotebookLM 笔记本
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.SourceImporter = (() => {
  const LOG = '[NLM SourceImporter]';

  if (window.top !== window.self) {
    return {};
  }

  function simulateClick(el) {
    if (!el) return;
    NLM.SourceDOM?.simulateClick ? NLM.SourceDOM.simulateClick(el) : el.click();
  }

  function setInputValue(input, val) {
    if (!input) return;
    const proto = input.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) setter.call(input, val);
    else input.value = val;

    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    input.focus();
  }

  async function clickYouTubeOption() {
    return NLM.SourceDOM.pollForCondition(() => {
      const dialogs = document.querySelectorAll('[role="dialog"], mat-dialog-container, .dialog-container, .cdk-overlay-pane');
      for (const dlg of dialogs) {
        const btns = dlg.querySelectorAll('button');
        for (const btn of btns) {
          const t = (btn.textContent || btn.innerText || '').trim();
          if (t.includes('YouTube') || t.includes('YouTube 视频')) {
            if (btn.offsetWidth > 0) return btn;
          }
        }
      }
      return null;
    }, 4000);
  }

  function getCurrentNotebookId() {
    const match = window.location.pathname.match(/\/notebook\/([a-zA-Z0-9_-]+)/);
    return match ? match[1] : null;
  }

  async function addSingleYouTubeUrl(url) {
    const notebookId = getCurrentNotebookId();
    if (notebookId && NLM.Rpc?.addUrls) {
      try {
        await NLM.Rpc.addUrls(notebookId, [url]);
        return true;
      } catch (e) {
        console.warn(LOG, 'RPC 导入 YouTube 失败，回退至 DOM 模拟:', e);
      }
    }

    const addBtn = NLM.SourceDOM.findAddSourceButton();
    if (!addBtn) {
      console.warn(LOG, '未找到添加来源按钮');
      return false;
    }

    simulateClick(addBtn);
    await new Promise(r => setTimeout(r, 600));

    const opt = await clickYouTubeOption();
    if (!opt) {
      console.warn(LOG, '未找到 YouTube 来源类型选项');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
      return false;
    }

    simulateClick(opt);
    await new Promise(r => setTimeout(r, 600));

    const input = await NLM.SourceDOM.pollForCondition(() => {
      return document.querySelector('input[formcontrolname="url"], input[placeholder*="YouTube"], input[type="url"], input[type="text"]');
    }, 3500);

    if (!input) {
      console.warn(LOG, '未找到 YouTube 链接输入框');
      return false;
    }

    setInputValue(input, url);
    await new Promise(r => setTimeout(r, 400));

    const insertBtn = await NLM.SourceDOM.pollForCondition(() => {
      const btns = document.querySelectorAll('[role="dialog"] button, mat-dialog-container button');
      for (const b of btns) {
        const t = (b.textContent || b.innerText || '').trim();
        if (t === '插入' || t === 'Insert' || t.includes('插入') || t.includes('Insert')) {
          if (!b.disabled && b.offsetWidth > 0) return b;
        }
      }
      return null;
    }, 2500);

    if (insertBtn) {
      simulateClick(insertBtn);
      await new Promise(r => setTimeout(r, 800));
      return true;
    }

    // 备用：模拟回车提交
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
    await new Promise(r => setTimeout(r, 800));
    return true;
  }

  async function batchAddYouTubeUrls(items = []) {
    const total = items.length;
    if (total === 0) return { success: true, count: 0, total: 0 };

    const notebookId = getCurrentNotebookId();
    if (notebookId && NLM.Rpc?.addUrls) {
      try {
        if (NLM.SourceDOM?.showFloatingProgress) {
          NLM.SourceDOM.showFloatingProgress(total, total, `正在批量导入 ${total} 个 YouTube 来源...`, 'direct');
        }
        const urls = items.map(it => it.url || it);
        await NLM.Rpc.addUrls(notebookId, urls);
        if (NLM.SourceDOM?.hideFloatingProgress) NLM.SourceDOM.hideFloatingProgress();
        if (NLM.DOM?.showToast) {
          NLM.DOM.showToast(`✓ YouTube 批量导入完成：成功 ${total}/${total} 个`, window.innerWidth / 2, 100, true);
        }
        return { success: true, count: total, total };
      } catch (e) {
        console.warn(LOG, 'RPC 批量导入失败，回退至 DOM 模拟循环:', e);
      }
    }

    let successCount = 0;
    for (let i = 0; i < total; i++) {
      const item = items[i];
      const title = item.title || item.url || '';
      if (NLM.SourceDOM?.showFloatingProgress) {
        NLM.SourceDOM.showFloatingProgress(i + 1, total, `[${i + 1}/${total}] 正在导入 YouTube: ${title.slice(0, 16)}...`, 'direct');
      }

      try {
        const ok = await addSingleYouTubeUrl(item.url || item);
        if (ok) successCount++;
      } catch (e) {
        console.error(LOG, '导入 YouTube 失败:', item, e);
      }

      await new Promise(r => setTimeout(r, 1200));
    }

    if (NLM.SourceDOM?.hideFloatingProgress) {
      NLM.SourceDOM.hideFloatingProgress();
    }

    if (NLM.DOM?.showToast) {
      NLM.DOM.showToast(`✓ YouTube 批量导入完成：成功 ${successCount}/${total} 个！`, window.innerWidth / 2, 100, true);
    }

    return { success: true, count: successCount, total };
  }

  async function clickPasteOption() {
    return NLM.SourceDOM.pollForCondition(() => {
      const dialogs = document.querySelectorAll(
        '.dialog-container, mat-dialog-container, [role="dialog"], .mat-mdc-dialog-container, .cdk-overlay-pane'
      );
      for (const dlg of dialogs) {
        if (dlg.closest('.nlm-merge-wizard-overlay') || dlg.closest('.nlm-notebook-selector-overlay')) continue;
        const buttons = dlg.querySelectorAll('button');
        for (const btn of buttons) {
          const text = (btn.textContent || btn.innerText || '').trim();
          const icon = btn.querySelector('mat-icon');
          const iconText = icon ? (icon.textContent || '').trim() : '';
          if (
            text.includes('复制的文字') || 
            text.includes('复制的文本') ||
            text.includes('Copied text') ||
            text.includes('Pasted text') ||
            iconText === 'content_paste' || 
            (btn.classList.contains('drop-zone-icon-button') && (text.includes('复制') || text.includes('Paste')))
          ) {
            if (btn.offsetWidth > 0 && btn.offsetHeight > 0) return btn;
          }
        }
      }
      return null;
    }, 4500);
  }

  async function findPasteTextarea() {
    return NLM.SourceDOM.pollForCondition(() => {
      const dialogs = document.querySelectorAll(
        '.dialog-container, mat-dialog-container, [role="dialog"], .mat-mdc-dialog-container'
      );
      for (const dlg of dialogs) {
        if (dlg.closest('.nlm-merge-wizard-overlay') || dlg.closest('.nlm-notebook-selector-overlay')) continue;
        const textarea = dlg.querySelector('textarea.copied-text-input-textarea, textarea[formcontrolname="copiedText"], textarea');
        if (textarea && textarea.offsetWidth > 0) {
          return { dialog: dlg, textarea };
        }
      }
      return null;
    }, 4500);
  }

  async function findInsertButton(dialog) {
    return NLM.SourceDOM.pollForCondition(() => {
      const btns = dialog.querySelectorAll('button');
      for (const b of btns) {
        const t = (b.textContent || b.innerText || '').trim();
        if (t === '插入' || t === 'Insert' || (b.getAttribute('color') === 'primary' && t.includes('插入')) || b.classList.contains('mat-primary')) {
          b.removeAttribute('disabled');
          b.disabled = false;
          if (b.offsetWidth > 0) return b;
        }
      }
      const visible = Array.from(btns).filter(b => b.offsetWidth > 0);
      if (visible.length > 0) {
        const last = visible[visible.length - 1];
        last.removeAttribute('disabled');
        last.disabled = false;
        return last;
      }
      return null;
    }, 3000);
  }

  async function addSinglePastedText(title = '未命名对话', content = '') {
    const notebookId = getCurrentNotebookId();
    if (notebookId && NLM.Rpc?.addTextSource) {
      try {
        await NLM.Rpc.addTextSource(notebookId, title, content);
        return true;
      } catch (e) {
        console.warn(LOG, 'RPC 导入文本来源失败，回退至 DOM 模拟:', e);
      }
    }

    const addBtn = NLM.SourceDOM.findAddSourceButton();
    if (!addBtn) {
      console.warn(LOG, '未找到添加来源按钮');
      return false;
    }

    simulateClick(addBtn);
    await new Promise(r => setTimeout(r, 600));

    const opt = await clickPasteOption();
    if (!opt) {
      console.warn(LOG, '未找到"粘贴文本"选项');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
      return false;
    }

    simulateClick(opt);
    await new Promise(r => setTimeout(r, 600));

    const inputData = await findPasteTextarea();
    if (!inputData) {
      console.warn(LOG, '未找到正文输入框');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
      return false;
    }

    const { dialog, textarea } = inputData;
    const titleInput = dialog.querySelector('input[formcontrolname="title"], input[placeholder*="标题"], input[placeholder*="Title"]');
    if (titleInput) {
      setInputValue(titleInput, title);
    }

    const formattedContent = `${title}\n\n${content}`;
    setInputValue(textarea, formattedContent);

    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    textarea.dispatchEvent(new KeyboardEvent('keyup', { key: 'a', bubbles: true }));
    await new Promise(r => setTimeout(r, 600));

    const insertBtn = await findInsertButton(dialog);
    if (insertBtn) {
      simulateClick(insertBtn);
      await new Promise(r => setTimeout(r, 800));

      setTimeout(() => {
        const activeDialog = document.querySelector('mat-dialog-container, [role="dialog"]');
        if (activeDialog) {
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
        }
      }, 1000);
      return true;
    }
    return false;
  }

  function getExistingSourceTitles() {
    if (!NLM.SourceDOM?.getVisibleSources) return [];
    const list = NLM.SourceDOM.getVisibleSources();
    return list.map(s => s.title);
  }

  return {
    addSingleYouTubeUrl,
    batchAddYouTubeUrls,
    addSinglePastedText,
    getExistingSourceTitles
  };
})();
