/**
 * GN Clipper - NotebookLM Automated Ingestion Runner
 * 职责：双轨制中的独立自动化运行器（无需依赖 NLM-Enhancer 也能在 NotebookLM 页面自动执行单条/批量添加 YouTube 与剪藏内容）
 */

(() => {
  if (window.top !== window.self) return;

  const LOG = '[GNClipper NLM Runner]';

  function pollFor(selectorFn, timeout = 6000) {
    return new Promise((resolve) => {
      const start = Date.now();
      const check = () => {
        const el = selectorFn();
        if (el) return resolve(el);
        if (Date.now() - start >= timeout) return resolve(null);
        setTimeout(check, 200);
      };
      check();
    });
  }

  function simulateClick(el) {
    if (!el) return;
    el.click();
    el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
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

  let progressEl = null;
  function showProgressToast(current, total, title) {
    if (!progressEl) {
      progressEl = document.createElement('div');
      progressEl.style.cssText = `
        position: fixed;
        bottom: 24px;
        right: 24px;
        background: #1e293b;
        color: #ffffff;
        padding: 12px 20px;
        border-radius: 10px;
        box-shadow: 0 10px 25px rgba(0,0,0,0.3);
        z-index: 999999;
        font-family: system-ui, sans-serif;
        font-size: 13px;
        display: flex;
        align-items: center;
        gap: 10px;
        transition: all 0.3s ease;
      `;
      document.body.appendChild(progressEl);
    }
    progressEl.innerHTML = `
      <span style="display:inline-block;width:14px;height:14px;border:2px solid #fff;border-top-color:transparent;border-radius:50%;animation:gnSpin 0.8s linear infinite;"></span>
      <span>正在导入 (${current}/${total}): <b>${title.slice(0, 20)}...</b></span>
    `;
  }

  function hideProgressToast() {
    if (progressEl) {
      progressEl.remove();
      progressEl = null;
    }
  }

  function findAddSourceButton() {
    const btns = document.querySelectorAll('button');
    for (const b of btns) {
      const text = (b.textContent || b.innerText || '').trim();
      const aria = (b.getAttribute('aria-label') || '').trim();
      if (
        text.includes('添加来源') || text.includes('Add source') || text.includes('新增来源') ||
        aria.includes('添加来源') || aria.includes('Add source')
      ) {
        if (b.offsetWidth > 0 && b.offsetHeight > 0) return b;
      }
    }
    return null;
  }

  async function clickYouTubeOption() {
    const opt = await pollFor(() => {
      const dialogs = document.querySelectorAll('[role="dialog"], mat-dialog-container, .dialog-container, .cdk-overlay-pane');
      for (const dlg of dialogs) {
        const btns = dlg.querySelectorAll('button');
        for (const btn of btns) {
          const t = (btn.textContent || btn.innerText || '').trim();
          if (t.includes('YouTube') || t.includes('YouTube 视频')) {
            return btn;
          }
        }
      }
      return null;
    }, 4000);

    if (opt) {
      simulateClick(opt);
      return true;
    }
    return false;
  }

  async function addSingleYouTubeUrl(url) {
    const addBtn = findAddSourceButton();
    if (!addBtn) {
      console.warn(LOG, '未找到添加来源按钮');
      return false;
    }

    simulateClick(addBtn);
    await new Promise(r => setTimeout(r, 600));

    const openedYT = await clickYouTubeOption();
    if (!openedYT) {
      console.warn(LOG, '未找到 YouTube 选项卡');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
      return false;
    }
    await new Promise(r => setTimeout(r, 500));

    const input = await pollFor(() => {
      return document.querySelector('input[formcontrolname="url"], input[placeholder*="YouTube"], input[type="url"], input[type="text"]');
    }, 3000);

    if (!input) {
      console.warn(LOG, '未找到 YouTube 链接输入框');
      return false;
    }

    setInputValue(input, url);
    await new Promise(r => setTimeout(r, 400));

    const insertBtn = await pollFor(() => {
      const btns = document.querySelectorAll('[role="dialog"] button, mat-dialog-container button');
      for (const b of btns) {
        const t = (b.textContent || b.innerText || '').trim();
        if (t === '插入' || t === 'Insert' || t.includes('插入') || t.includes('Insert')) {
          if (!b.disabled && b.offsetWidth > 0) return b;
        }
      }
      return null;
    }, 2000);

    if (insertBtn) {
      simulateClick(insertBtn);
      await new Promise(r => setTimeout(r, 800));
      return true;
    }

    // 回车尝试
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
    await new Promise(r => setTimeout(r, 800));
    return true;
  }

  async function runBatchYouTubeImport(items) {
    const total = items.length;
    let successCount = 0;

    for (let i = 0; i < total; i++) {
      const item = items[i];
      showProgressToast(i + 1, total, item.title || item.url);
      try {
        const ok = await addSingleYouTubeUrl(item.url);
        if (ok) successCount++;
      } catch (e) {
        console.error(LOG, '导入项失败:', item, e);
      }
      // 间隔保护，防止 Google 请求过密
      await new Promise(r => setTimeout(r, 1200));
    }

    hideProgressToast();
    alert(`GN Clipper 导入完成: 成功添加 ${successCount}/${total} 个视频！`);
    return { success: true, count: successCount };
  }

  // 接收背景消息
  chrome.runtime.onMessage.addListener((req, sender, sendResponse) => {
    if (req.action === 'GN_RUNNER_IMPORT_BATCH_YOUTUBE') {
      runBatchYouTubeImport(req.items || []).then(res => sendResponse(res));
      return true;
    }
  });
})();
