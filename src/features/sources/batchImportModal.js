/**
 * NLM Enhancer - 批量 URL / Sitemap / 打开标签页导入弹窗 (NLM.BatchImportModal)
 * 职责：支持从 URL 列表、XML Sitemap 或当前窗口已打开标签页批量导入来源
 * 遵循 SRP / DRY 规范，单文件 < 260 行，单函数 < 60 行
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.BatchImportModal = (() => {
  if (window.top !== window.self) return { show() {} };

  function getNotebookId() {
    const match = window.location.pathname.match(/\/notebook\/([a-zA-Z0-9_-]+)/);
    return match ? match[1] : null;
  }

  function parseValidUrls(rawText) {
    const seen = new Set();
    return String(rawText || '')
      .split(/\r?\n/)
      .map(s => s.trim())
      .filter(s => /^https?:\/\/.+/i.test(s) && !seen.has(s) && seen.add(s));
  }

  async function importUrlsInBatches(notebookId, urls, statusEl, actionBtn, closeFn) {
    if (!urls.length) {
      statusEl.textContent = '请先输入或勾选至少 1 个有效 http(s) URL。';
      return;
    }
    actionBtn.disabled = true;
    let done = 0;
    try {
      for (let i = 0; i < urls.length; i += 10) {
        const batch = urls.slice(i, i + 10);
        statusEl.textContent = `正在导入 ${i + 1}~${Math.min(i + batch.length, urls.length)} / ${urls.length}...`;
        await NLM.Rpc.addUrls(notebookId, batch);
        done += batch.length;
      }
      if (NLM.DOM?.showToast) NLM.DOM.showToast(`✓ 已成功批量导入 ${done} 个来源`, window.innerWidth / 2, 100, true);
      closeFn();
    } catch (err) {
      statusEl.textContent = `导入失败: ${err.message || '请检查网络或配额'}`;
    } finally {
      actionBtn.disabled = false;
    }
  }

  function buildTabRow(tab) {
    const row = document.createElement('label');
    row.style.cssText = 'display:flex;align-items:center;gap:8px;padding:6px 8px;border-bottom:1px solid #f1f3f4;cursor:pointer;font-size:12px;';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = true;
    cb.dataset.url = tab.url;
    const text = document.createElement('span');
    text.textContent = `${tab.title || tab.url}`;
    text.title = tab.url;
    text.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;';
    row.append(cb, text);
    return row;
  }

  function renderTabsPane(pane, notebookId, closeFn) {
    pane.innerHTML = '<div style="padding:12px;color:#5f6368;font-size:12px;">正在检测标签页权限...</div>';
    chrome.runtime.sendMessage({ action: 'NLM_LIST_OPEN_TABS' }, (res) => {
      if (!res?.success) {
        pane.innerHTML = `<div style="padding:12px;color:#d93025;font-size:12px;">读取失败：${res?.error || '未知错误'}</div>`;
        return;
      }
      if (res.needsPermission) {
        pane.innerHTML = `
          <div style="padding:14px;background:#f8f9fa;border-radius:8px;font-size:12px;line-height:1.6;color:#3c4043;">
            <p style="margin:0 0 10px;">为保护隐私，读取当前窗口已打开标签页需要一次性的可选 <code>tabs</code> 权限授权。</p>
            <div style="display:flex;gap:8px;">
              <button type="button" class="nlm-imp-grant" style="padding:6px 12px;border:none;border-radius:6px;background:#1a73e8;color:#fff;cursor:pointer;font-size:12px;">授权读取标签页</button>
              <button type="button" class="nlm-imp-reload" style="padding:6px 12px;border:1px solid #dadce0;border-radius:6px;background:#fff;cursor:pointer;font-size:12px;">我已授权，刷新列表</button>
            </div>
          </div>`;
        pane.querySelector('.nlm-imp-grant').onclick = () => chrome.runtime.sendMessage({ action: 'NLM_OPEN_TABS_GRANT' });
        pane.querySelector('.nlm-imp-reload').onclick = () => renderTabsPane(pane, notebookId, closeFn);
        return;
      }
      const tabs = res.tabs || [];
      if (!tabs.length) {
        pane.innerHTML = '<div style="padding:12px;color:#5f6368;font-size:12px;">当前窗口暂无可导入的外部网页标签页。</div>';
        return;
      }
      pane.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;font-size:12px;">
          <label style="cursor:pointer;"><input type="checkbox" class="nlm-imp-all" checked> 全选 (${tabs.length})</label>
          <span class="nlm-imp-tab-status" style="color:#5f6368;"></span>
        </div>
        <div class="nlm-imp-tab-list" style="max-height:220px;overflow-y:auto;border:1px solid #dadce0;border-radius:8px;margin-bottom:10px;"></div>
        <button type="button" class="nlm-imp-tabs-go" style="width:100%;padding:8px;border:none;border-radius:8px;background:#0d9488;color:#fff;font-size:13px;font-weight:500;cursor:pointer;">导入已选标签页</button>`;
      const listEl = pane.querySelector('.nlm-imp-tab-list');
      tabs.forEach(t => listEl.appendChild(buildTabRow(t)));
      pane.querySelector('.nlm-imp-all').onchange = (e) => {
        listEl.querySelectorAll('input[type="checkbox"]').forEach(cb => { cb.checked = e.target.checked; });
      };
      const statusEl = pane.querySelector('.nlm-imp-tab-status');
      const goBtn = pane.querySelector('.nlm-imp-tabs-go');
      goBtn.onclick = () => {
        const urls = Array.from(listEl.querySelectorAll('input:checked')).map(cb => cb.dataset.url);
        importUrlsInBatches(notebookId, urls, statusEl, goBtn, closeFn);
      };
    });
  }

  function show() {
    const notebookId = getNotebookId();
    if (!notebookId) {
      alert('请先进入具体的笔记本页面后再使用批量导入。');
      return;
    }
    const existing = document.getElementById('nlm-batch-import-overlay');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.id = 'nlm-batch-import-overlay';
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.45);z-index:99999;display:flex;align-items:center;justify-content:center;font-family:system-ui,-apple-system,sans-serif;';
    overlay.innerHTML = `
      <div style="width:520px;max-width:92vw;background:#fff;border-radius:14px;padding:18px 20px;box-shadow:0 12px 36px rgba(0,0,0,0.22);color:#202124;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
          <strong style="font-size:15px;">📥 批量导入来源 (URL / Sitemap / 标签页)</strong>
          <button type="button" class="nlm-imp-close" style="border:none;background:transparent;font-size:18px;cursor:pointer;color:#5f6368;">×</button>
        </div>
        <div style="display:flex;gap:8px;margin-bottom:12px;border-bottom:1px solid #e0e0e0;padding-bottom:8px;">
          <button type="button" class="nlm-imp-tab-btn" data-tab="urls" style="padding:5px 12px;border-radius:6px;border:none;background:#e8f0fe;color:#1a73e8;font-size:12px;font-weight:600;cursor:pointer;">批量 URL / Sitemap</button>
          <button type="button" class="nlm-imp-tab-btn" data-tab="tabs" style="padding:5px 12px;border-radius:6px;border:none;background:#f1f3f4;color:#5f6368;font-size:12px;font-weight:500;cursor:pointer;">当前窗口标签页</button>
        </div>
        <div class="nlm-imp-pane-urls">
          <div style="display:flex;gap:6px;margin-bottom:8px;">
            <input type="url" class="nlm-imp-sitemap" placeholder="可选：输入 sitemap.xml 地址自动提取链接..." style="flex:1;padding:6px 10px;border:1px solid #dadce0;border-radius:6px;font-size:12px;">
            <button type="button" class="nlm-imp-parse-sm" style="padding:6px 10px;border:1px solid #dadce0;border-radius:6px;background:#f8f9fa;font-size:12px;cursor:pointer;">解析 Sitemap</button>
          </div>
          <textarea class="nlm-imp-textarea" rows="7" placeholder="每行输入一个网页或 YouTube URL..." style="width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid #dadce0;border-radius:8px;font-size:12px;resize:vertical;"></textarea>
          <div class="nlm-imp-url-status" style="min-height:18px;margin:6px 0;font-size:12px;color:#5f6368;"></div>
          <button type="button" class="nlm-imp-urls-go" style="width:100%;padding:8px;border:none;border-radius:8px;background:#0d9488;color:#fff;font-size:13px;font-weight:500;cursor:pointer;">开始批量导入</button>
        </div>
        <div class="nlm-imp-pane-tabs" style="display:none;"></div>
      </div>`;

    const closeFn = () => overlay.remove();
    overlay.querySelector('.nlm-imp-close').onclick = closeFn;
    overlay.onclick = (e) => { if (e.target === overlay) closeFn(); };

    const urlPane = overlay.querySelector('.nlm-imp-pane-urls');
    const tabPane = overlay.querySelector('.nlm-imp-pane-tabs');
    overlay.querySelectorAll('.nlm-imp-tab-btn').forEach(btn => {
      btn.onclick = () => {
        const isUrls = btn.dataset.tab === 'urls';
        urlPane.style.display = isUrls ? 'block' : 'none';
        tabPane.style.display = isUrls ? 'none' : 'block';
        overlay.querySelectorAll('.nlm-imp-tab-btn').forEach(b => {
          const active = b === btn;
          b.style.background = active ? '#e8f0fe' : '#f1f3f4';
          b.style.color = active ? '#1a73e8' : '#5f6368';
        });
        if (!isUrls) renderTabsPane(tabPane, notebookId, closeFn);
      };
    });

    const smInput = overlay.querySelector('.nlm-imp-sitemap');
    const textarea = overlay.querySelector('.nlm-imp-textarea');
    const statusEl = overlay.querySelector('.nlm-imp-url-status');
    overlay.querySelector('.nlm-imp-parse-sm').onclick = () => {
      const smUrl = smInput.value.trim();
      if (!/^https?:\/\/.+/i.test(smUrl)) {
        statusEl.textContent = '请输入有效的 Sitemap URL。';
        return;
      }
      statusEl.textContent = '正在解析 Sitemap...';
      chrome.runtime.sendMessage({ action: 'NLM_FETCH_SITEMAP', url: smUrl }, (res) => {
        if (!res?.success || !res.urls?.length) {
          statusEl.textContent = res?.error || '未解析到有效 URL。';
          return;
        }
        const merged = parseValidUrls(`${textarea.value}\n${res.urls.join('\n')}`);
        textarea.value = merged.join('\n');
        statusEl.textContent = `✓ 已提取 ${res.urls.length} 条链接（去重后共 ${merged.length} 条）`;
      });
    };

    const goBtn = overlay.querySelector('.nlm-imp-urls-go');
    goBtn.onclick = () => importUrlsInBatches(notebookId, parseValidUrls(textarea.value), statusEl, goBtn, closeFn);
    document.body.appendChild(overlay);
  }

  return { show };
})();
