/**
 * NLM Enhancer - Studio 工具箱模态窗 (NLM.StudioToolkitModal)
 * 职责：页内统一入口提供 Studio 产物下载/导出、整本 ZIP 打包、Fast/Deep 联网研究自动化
 * 遵循 SRP / DRY / 内存防泄漏规范，单文件 < 300 行，单函数 < 60 行
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.StudioToolkitModal = (() => {
  if (window.top !== window.self) return { init() {}, destroy() {}, show() {} };

  let triggerBtn = null;
  let observer = null;
  let pollTimer = null;
  let isInitialized = false;

  const TYPE_LABELS = {
    audio_overview: '🎧 音频概览',
    flashcard: '🃏 闪卡',
    quiz: '📝 测验',
    report: '📄 报告',
    mind_map: '🧠 思维导图',
    slide_deck: '📊 幻灯片',
    data_table: '📋 数据表',
    infographic: '🖼️ 信息图',
    video_overview: '🎬 视频'
  };

  function getNotebookId() {
    const m = window.location.pathname.match(/\/notebook\/([a-zA-Z0-9_-]+)/);
    return m ? m[1] : null;
  }

  function stopPolling() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  function downloadTextFile(text, filename, mime = 'text/plain;charset=utf-8') {
    if (NLM.ExportParser?.downloadBlob) {
      NLM.ExportParser.downloadBlob(text, filename, mime);
      return;
    }
    const url = URL.createObjectURL(new Blob([text], { type: mime }));
    const a = Object.assign(document.createElement('a'), { href: url, download: filename });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function formatFlashcards(details, fmt) {
    if (fmt === 'tsv') {
      return details.flashcards.map(c => `${c.front.replace(/\t|\r?\n/g, ' ')}\t${c.back.replace(/\t|\r?\n/g, ' ')}`).join('\n');
    }
    return `# ${details.title}\n\n` + details.flashcards.map((c, i) => `## 卡片 ${i + 1}\n**Q:** ${c.front}\n\n**A:** ${c.back}\n`).join('\n---\n\n');
  }

  function formatQuiz(details, fmt) {
    if (fmt === 'csv') {
      const esc = s => `"${String(s || '').replace(/"/g, '""')}"`;
      const rows = ['题目,选项,正确答案,解析'];
      details.questions.forEach(q => {
        const opts = q.options.map((o, i) => `${String.fromCharCode(65 + i)}. ${o.text || ''}`).join(' | ');
        rows.push([esc(q.question), esc(opts), esc(q.answer), esc(q.explanation)].join(','));
      });
      return '\uFEFF' + rows.join('\n');
    }
    return `# ${details.title}\n\n` + details.questions.map((q, i) => {
      const opts = q.options.map((o, idx) => `- ${o.isCorrect ? '**[✓]** ' : ''}${String.fromCharCode(65 + idx)}. ${o.text || ''}`).join('\n');
      return `## ${i + 1}. ${q.question}\n${opts}\n\n> 解析：${q.explanation || '无'}\n`;
    }).join('\n');
  }

  async function renderArtifactsPane(pane, notebookId) {
    pane.innerHTML = '<div style="padding:12px;color:#5f6368;font-size:12px;">正在拉取 Studio 产物...</div>';
    try {
      const list = await NLM.Rpc.listArtifacts(notebookId);
      if (!list.length) {
        pane.innerHTML = '<div style="padding:16px;color:#5f6368;font-size:12px;text-align:center;">当前笔记本暂无 Studio 产物。</div>';
        return;
      }
      pane.innerHTML = '';
      list.forEach(art => {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;border-bottom:1px solid #f1f3f4;font-size:12px;';
        const info = document.createElement('div');
        info.style.cssText = 'flex:1;min-width:0;';
        info.innerHTML = `<span style="color:#1a73e8;font-weight:500;margin-right:6px;">${TYPE_LABELS[art.type] || art.type}</span><span style="word-break:break-all;">${NLM.DOM?.escapeHtml ? NLM.DOM.escapeHtml(art.title) : art.title}</span>`;

        const acts = document.createElement('div');
        acts.style.cssText = 'display:flex;gap:4px;flex-shrink:0;';
        const mkBtn = (text, fn) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.textContent = text;
          b.style.cssText = 'padding:3px 7px;border:1px solid #dadce0;border-radius:5px;background:#fff;font-size:11px;cursor:pointer;';
          b.onclick = fn;
          return b;
        };

        if (art.type === 'audio_overview' && art.audioUrl) {
          acts.appendChild(mkBtn('下载音频', () => window.open(art.audioUrl, '_blank')));
        }
        if (art.type === 'flashcard') {
          acts.appendChild(mkBtn('TSV', async () => downloadTextFile(formatFlashcards(await NLM.Rpc.getArtifactDetails(notebookId, art.id), 'tsv'), `${art.title}.tsv`)));
          acts.appendChild(mkBtn('MD', async () => downloadTextFile(formatFlashcards(await NLM.Rpc.getArtifactDetails(notebookId, art.id), 'md'), `${art.title}.md`, 'text/markdown;charset=utf-8')));
        }
        if (art.type === 'quiz') {
          acts.appendChild(mkBtn('CSV', async () => downloadTextFile(formatQuiz(await NLM.Rpc.getArtifactDetails(notebookId, art.id), 'csv'), `${art.title}.csv`, 'text/csv;charset=utf-8')));
          acts.appendChild(mkBtn('MD', async () => downloadTextFile(formatQuiz(await NLM.Rpc.getArtifactDetails(notebookId, art.id), 'md'), `${art.title}.md`, 'text/markdown;charset=utf-8')));
        }
        acts.appendChild(mkBtn('✏️', async () => {
          const next = prompt('请输入新标题：', art.title);
          if (next && next.trim()) { await NLM.Rpc.renameArtifact(notebookId, art.id, next.trim()); renderArtifactsPane(pane, notebookId); }
        }));
        acts.appendChild(mkBtn('🗑️', async () => {
          if (confirm(`确认删除「${art.title}」吗？`)) { await NLM.Rpc.deleteArtifact(notebookId, art.id); renderArtifactsPane(pane, notebookId); }
        }));
        row.append(info, acts);
        pane.appendChild(row);
      });
    } catch (err) {
      pane.innerHTML = `<div style="padding:12px;color:#d93025;font-size:12px;">拉取失败：${err.message || '请重试'}</div>`;
    }
  }

  async function runZipExport(pane, notebookId) {
    const status = pane.querySelector('.nlm-zip-status');
    const goBtn = pane.querySelector('.nlm-zip-go');
    const incSrc = pane.querySelector('.nlm-zip-src').checked;
    const incChat = pane.querySelector('.nlm-zip-chat').checked;
    const incStudio = pane.querySelector('.nlm-zip-studio').checked;
    goBtn.disabled = true;
    const entries = [];
    try {
      if (incSrc && NLM.Rpc?.exportAllSources) {
        status.textContent = '正在拉取全部来源正文...';
        const sources = await NLM.Rpc.exportAllSources(notebookId);
        sources.forEach((s, i) => entries.push({ name: `sources/${String(i + 1).padStart(2, '0')}_${(s.title || 'source').replace(/[\\/:*?"<>|]/g, '_')}.md`, content: `# ${s.title}\n\n${s.content || ''}` }));
      }
      if (incChat && NLM.Rpc?.exportChatHistory) {
        status.textContent = '正在拉取完整对话记录...';
        const turns = await NLM.Rpc.exportChatHistory(notebookId);
        const chatMd = (turns || []).map((t, i) => `## Turn ${i + 1}\n**Q:** ${t.query || ''}\n\n**A:**\n${t.answer || ''}\n`).join('\n---\n\n');
        entries.push({ name: 'chat_history.md', content: chatMd || '(暂无对话记录)' });
      }
      if (incStudio && NLM.Rpc?.listArtifacts) {
        status.textContent = '正在拉取 Studio 测验与闪卡...';
        const arts = await NLM.Rpc.listArtifacts(notebookId);
        for (const a of arts.filter(x => x.type === 'flashcard' || x.type === 'quiz')) {
          const det = await NLM.Rpc.getArtifactDetails(notebookId, a.id);
          const safe = (a.title || a.id).replace(/[\\/:*?"<>|]/g, '_');
          if (a.type === 'flashcard' && det.flashcards.length) entries.push({ name: `studio/${safe}.tsv`, content: formatFlashcards(det, 'tsv') });
          if (a.type === 'quiz' && det.questions.length) entries.push({ name: `studio/${safe}.md`, content: formatQuiz(det, 'md') });
        }
      }
      if (!entries.length) { status.textContent = '没有可打包的内容。'; return; }
      status.textContent = `正在打包 ${entries.length} 个文件...`;
      const blob = NLM.MiniZip.createZipBlob(entries);
      const nbTitle = (NLM.ExportParser?.getCleanNotebookTitle?.('Notebook') || 'Notebook').replace(/[\\/:*?"<>|]/g, '_');
      const url = URL.createObjectURL(blob);
      Object.assign(document.createElement('a'), { href: url, download: `${nbTitle}_${new Date().toISOString().slice(0, 10)}.zip` }).click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      status.textContent = `✓ 已打包下载 ${entries.length} 个文件`;
    } catch (err) {
      status.textContent = `打包失败: ${err.message || '请重试'}`;
    } finally {
      goBtn.disabled = false;
    }
  }

  function wireResearchPane(pane, notebookId) {
    const startBtn = pane.querySelector('.nlm-res-go');
    const status = pane.querySelector('.nlm-res-status');
    const listEl = pane.querySelector('.nlm-res-list');
    const importBtn = pane.querySelector('.nlm-res-import');
    let currentTaskId = '';

    startBtn.onclick = async () => {
      const q = pane.querySelector('.nlm-res-query').value.trim();
      if (!q) { status.textContent = '请输入研究主题或关键词。'; return; }
      const mode = pane.querySelector('.nlm-res-mode').value;
      const source = pane.querySelector('.nlm-res-source').value;
      stopPolling();
      startBtn.disabled = true;
      importBtn.style.display = 'none';
      listEl.innerHTML = '';
      try {
        status.textContent = '正在提交研究任务...';
        const res = await NLM.Rpc.startResearch(notebookId, q, mode, source);
        currentTaskId = res.taskId;
        let polls = 0;
        const tick = async () => {
          polls++;
          const tasks = await NLM.Rpc.pollResearch(notebookId);
          const hit = tasks.find(t => t.taskId === currentTaskId) || tasks[0];
          if (hit && hit.sources.length) {
            stopPolling();
            startBtn.disabled = false;
            status.textContent = `✓ 发现 ${hit.sources.length} 篇候选来源`;
            hit.sources.forEach(s => {
              const row = document.createElement('label');
              row.style.cssText = 'display:flex;align-items:center;gap:6px;padding:5px 8px;border-bottom:1px solid #f1f3f4;font-size:12px;cursor:pointer;';
              row.innerHTML = `<input type="checkbox" checked data-url="${s.url}" data-title="${(s.title || '').replace(/"/g, '&quot;')}"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${NLM.DOM?.escapeHtml ? NLM.DOM.escapeHtml(s.title || s.url) : (s.title || s.url)}</span>`;
              listEl.appendChild(row);
            });
            importBtn.style.display = 'block';
          } else if (polls >= 30) {
            stopPolling();
            startBtn.disabled = false;
            status.textContent = '研究耗时较长，请稍后重试。';
          } else {
            status.textContent = `正在联网检索中... (${polls * 3}s)`;
          }
        };
        pollTimer = setInterval(tick, 3000);
        tick();
      } catch (err) {
        startBtn.disabled = false;
        status.textContent = `启动失败: ${err.message || '请重试'}`;
      }
    };

    importBtn.onclick = async () => {
      const selected = Array.from(listEl.querySelectorAll('input:checked')).map(cb => ({ url: cb.dataset.url, title: cb.dataset.title }));
      if (!selected.length) return;
      importBtn.disabled = true;
      try {
        const res = await NLM.Rpc.importResearchSources(notebookId, currentTaskId, selected);
        if (NLM.DOM?.showToast) NLM.DOM.showToast(`✓ 已导入 ${res.imported} 篇研究来源`, window.innerWidth / 2, 100, true);
        status.textContent = `✓ 已成功导入 ${res.imported} 篇来源`;
      } catch (err) {
        status.textContent = `导入失败: ${err.message || '请重试'}`;
      } finally {
        importBtn.disabled = false;
      }
    };
  }

  function show() {
    const notebookId = getNotebookId();
    if (!notebookId) { alert('请先进入具体笔记本页面后再打开工具箱。'); return; }
    document.getElementById('nlm-studio-toolkit-overlay')?.remove();

    const overlay = document.createElement('div');
    overlay.id = 'nlm-studio-toolkit-overlay';
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.45);z-index:99999;display:flex;align-items:center;justify-content:center;font-family:system-ui,-apple-system,sans-serif;';
    overlay.innerHTML = `
      <div style="width:560px;max-width:92vw;background:#fff;border-radius:14px;padding:18px 20px;box-shadow:0 12px 36px rgba(0,0,0,0.22);color:#202124;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
          <strong style="font-size:15px;">🧰 NLM Studio 与研究工具箱</strong>
          <button type="button" class="nlm-tk-close" style="border:none;background:transparent;font-size:18px;cursor:pointer;color:#5f6368;">×</button>
        </div>
        <div style="display:flex;gap:8px;margin-bottom:12px;border-bottom:1px solid #e0e0e0;padding-bottom:8px;">
          <button type="button" class="nlm-tk-tab" data-tab="art" style="padding:5px 10px;border-radius:6px;border:none;background:#e8f0fe;color:#1a73e8;font-size:12px;font-weight:600;cursor:pointer;">Studio 产物</button>
          <button type="button" class="nlm-tk-tab" data-tab="zip" style="padding:5px 10px;border-radius:6px;border:none;background:#f1f3f4;color:#5f6368;font-size:12px;cursor:pointer;">整本打包 ZIP</button>
          <button type="button" class="nlm-tk-tab" data-tab="res" style="padding:5px 10px;border-radius:6px;border:none;background:#f1f3f4;color:#5f6368;font-size:12px;cursor:pointer;">联网研究</button>
        </div>
        <div class="nlm-tk-pane-art" style="max-height:300px;overflow-y:auto;"></div>
        <div class="nlm-tk-pane-zip" style="display:none;font-size:12px;">
          <label style="display:block;margin:6px 0;"><input type="checkbox" class="nlm-zip-src" checked> 全部来源正文 (Markdown)</label>
          <label style="display:block;margin:6px 0;"><input type="checkbox" class="nlm-zip-chat" checked> 完整对话记录 (Markdown)</label>
          <label style="display:block;margin:6px 0;"><input type="checkbox" class="nlm-zip-studio" checked> Studio 闪卡与测验 (TSV / MD)</label>
          <div class="nlm-zip-status" style="min-height:18px;margin:8px 0;color:#5f6368;"></div>
          <button type="button" class="nlm-zip-go" style="width:100%;padding:8px;border:none;border-radius:8px;background:#1a73e8;color:#fff;font-size:13px;cursor:pointer;">生成并下载整本 ZIP</button>
        </div>
        <div class="nlm-tk-pane-res" style="display:none;font-size:12px;">
          <div style="display:flex;gap:6px;margin-bottom:8px;">
            <input type="text" class="nlm-res-query" placeholder="输入研究主题或问题..." style="flex:1;padding:6px 10px;border:1px solid #dadce0;border-radius:6px;font-size:12px;">
            <select class="nlm-res-mode" style="padding:6px;border:1px solid #dadce0;border-radius:6px;font-size:12px;"><option value="fast">Fast</option><option value="deep">Deep</option></select>
            <select class="nlm-res-source" style="padding:6px;border:1px solid #dadce0;border-radius:6px;font-size:12px;"><option value="web">Web</option><option value="drive">Drive</option></select>
            <button type="button" class="nlm-res-go" style="padding:6px 12px;border:none;border-radius:6px;background:#1a73e8;color:#fff;cursor:pointer;">研究</button>
          </div>
          <div class="nlm-res-status" style="min-height:18px;margin-bottom:6px;color:#5f6368;"></div>
          <div class="nlm-res-list" style="max-height:190px;overflow-y:auto;border:1px solid #f1f3f4;border-radius:8px;margin-bottom:8px;"></div>
          <button type="button" class="nlm-res-import" style="display:none;width:100%;padding:8px;border:none;border-radius:8px;background:#0d9488;color:#fff;font-size:13px;cursor:pointer;">导入已选研究来源</button>
        </div>
      </div>`;

    const closeFn = () => { stopPolling(); overlay.remove(); };
    overlay.querySelector('.nlm-tk-close').onclick = closeFn;
    overlay.onclick = (e) => { if (e.target === overlay) closeFn(); };

    const panes = { art: overlay.querySelector('.nlm-tk-pane-art'), zip: overlay.querySelector('.nlm-tk-pane-zip'), res: overlay.querySelector('.nlm-tk-pane-res') };
    overlay.querySelectorAll('.nlm-tk-tab').forEach(btn => {
      btn.onclick = () => {
        Object.keys(panes).forEach(k => { panes[k].style.display = k === btn.dataset.tab ? 'block' : 'none'; });
        overlay.querySelectorAll('.nlm-tk-tab').forEach(b => {
          b.style.background = b === btn ? '#e8f0fe' : '#f1f3f4';
          b.style.color = b === btn ? '#1a73e8' : '#5f6368';
        });
      };
    });

    renderArtifactsPane(panes.art, notebookId);
    panes.zip.querySelector('.nlm-zip-go').onclick = () => runZipExport(panes.zip, notebookId);
    wireResearchPane(panes.res, notebookId);
    document.body.appendChild(overlay);
  }

  function syncButton() {
    if (!getNotebookId()) { if (triggerBtn) triggerBtn.style.display = 'none'; return; }
    const container = document.querySelector('.chat-header-buttons');
    if (!container || container.offsetParent === null) return;
    if (!triggerBtn) {
      triggerBtn = document.createElement('button');
      triggerBtn.type = 'button';
      triggerBtn.id = 'nlm-studio-toolkit-btn';
      triggerBtn.title = '打开 Studio 产物导出、整本 ZIP 打包与联网研究工具箱';
      triggerBtn.innerHTML = '<span>🧰</span><span>工具箱</span>';
      triggerBtn.style.cssText = 'display:inline-flex;align-items:center;gap:4px;height:28px;padding:0 9px;margin-right:4px;border-radius:14px;border:1px solid rgba(128,128,128,0.28);background:rgba(255,255,255,0.88);color:#202124;font-size:12px;font-weight:500;cursor:pointer;white-space:nowrap;';
      triggerBtn.onclick = show;
    }
    if (triggerBtn.parentElement !== container) container.insertBefore(triggerBtn, container.firstChild);
    triggerBtn.style.display = 'inline-flex';
  }

  function init() {
    if (isInitialized) return;
    isInitialized = true;
    syncButton();
    let timer = null;
    observer = new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(syncButton, 300); });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  function destroy() {
    isInitialized = false;
    stopPolling();
    if (observer) { observer.disconnect(); observer = null; }
    if (triggerBtn) { triggerBtn.remove(); triggerBtn = null; }
  }

  return { init, destroy, show };
})();
