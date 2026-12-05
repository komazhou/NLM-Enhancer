/**
 * GN Clipper Popup Controller
 * 控制剪藏数据提取、YouTube 批量嗅探触发、用户预览修改与双轨制直送 NotebookLM
 */

document.addEventListener('DOMContentLoaded', async () => {
  const titleInput = document.getElementById('sourceTitle');
  const contentInput = document.getElementById('sourceContent');
  const charCountEl = document.getElementById('charCount');
  const pageUrlEl = document.getElementById('pageUrl');
  const modeBadgeEl = document.getElementById('modeBadge');
  const nlmStatusEl = document.getElementById('nlmStatus');
  const ytBatchCard = document.getElementById('ytBatchCard');
  const btnOpenYTBatchModal = document.getElementById('btnOpenYTBatchModal');
  const btnQuickCopy50 = document.getElementById('btnQuickCopy50');
  const btnPush = document.getElementById('btnPush');
  const btnCopy = document.getElementById('btnCopy');
  const btnDownload = document.getElementById('btnDownload');
  const toastEl = document.getElementById('toast');
  const selectNotebook = document.getElementById('selectNotebook');
  const nbCapacityTag = document.getElementById('nbCapacityTag');

  let activeTab = null;
  let targetNLMTab = null;
  let loadedNotebooks = [];

  async function loadNotebooksDropdown() {
    if (typeof GNNotebookCache === 'undefined') return;
    loadedNotebooks = await GNNotebookCache.getNotebooks();
    selectNotebook.innerHTML = loadedNotebooks.map(nb => {
      const used = nb.sourceCount || 0;
      return `<option value="${nb.id}">${nb.icon || '📓'} ${nb.title} (${used}/50)</option>`;
    }).join('');

    function updateCap() {
      const cur = loadedNotebooks.find(n => n.id === selectNotebook.value);
      if (cur) {
        const left = Math.max(0, 50 - (cur.sourceCount || 0));
        nbCapacityTag.innerText = `余 ${left} 空位`;
      }
    }
    selectNotebook.onchange = updateCap;
    updateCap();

    if (GNNotebookCache.fetchRemoteNotebooks) {
      GNNotebookCache.fetchRemoteNotebooks().then(updated => {
        if (updated && updated.length > 0) {
          loadedNotebooks = updated;
          const curVal = selectNotebook.value;
          selectNotebook.innerHTML = loadedNotebooks.map(nb => {
            const used = nb.sourceCount || 0;
            return `<option value="${nb.id}" ${nb.id === curVal ? 'selected' : ''}>${nb.icon || '📓'} ${nb.title} (${used}/50)</option>`;
          }).join('');
          updateCap();
        }
      });
    }
  }

  function showToast(text, duration = 2500) {
    toastEl.innerText = text;
    toastEl.style.display = 'block';
    setTimeout(() => { toastEl.style.display = 'none'; }, duration);
  }

  function updateCharCount() {
    const len = contentInput.value.length;
    charCountEl.innerText = `${len} 字符`;
  }

  contentInput.addEventListener('input', updateCharCount);

  async function checkNLMConnection() {
    targetNLMTab = await NLMBridge.findNotebookLMTab();
    const dot = nlmStatusEl.querySelector('.status-dot');
    const txt = nlmStatusEl.querySelector('.status-text');

    if (targetNLMTab) {
      dot.className = 'status-dot connected';
      txt.innerText = targetNLMTab.title.replace(' - NotebookLM', '').replace(' - Gemini notebook', '').slice(0, 12);
      nlmStatusEl.title = `已连接目标: ${targetNLMTab.title}`;
    } else {
      dot.className = 'status-dot disconnected';
      txt.innerText = '未打开笔记本';
      nlmStatusEl.title = '未找到打开的 NotebookLM 标签页，点击打开';
    }
  }

  nlmStatusEl.onclick = () => {
    if (!targetNLMTab) {
      chrome.tabs.create({ url: 'https://notebooklm.google.com/' });
    } else {
      chrome.tabs.update(targetNLMTab.id, { active: true });
    }
  };

  function isYouTubeBatchUrl(url) {
    if (!url.includes('youtube.com')) return false;
    return (
      url.includes('/playlist') ||
      url.includes('/@') ||
      url.includes('/channel/') ||
      url.includes('list=')
    );
  }

  async function extractActivePage() {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tabs || tabs.length === 0) return;
    activeTab = tabs[0];
    pageUrlEl.innerText = activeTab.url;
    pageUrlEl.title = activeTab.url;

    const url = activeTab.url || '';

    // 检测 YouTube 播放列表或频道
    if (isYouTubeBatchUrl(url)) {
      ytBatchCard.style.display = 'flex';
      modeBadgeEl.innerText = '📺 YouTube 批量';
    }

    try {
      if (url.includes('youtube.com/watch')) {
        modeBadgeEl.innerText = '📺 YouTube 视频';
        await chrome.scripting.executeScript({
          target: { tabId: activeTab.id },
          files: ['content/youtubeExtractor.js']
        });
        const res = await chrome.tabs.sendMessage(activeTab.id, { action: 'GN_EXTRACT_YOUTUBE' });
        if (res?.success && res.data) {
          titleInput.value = res.data.title;
          contentInput.value = res.data.markdown;
          updateCharCount();
          return;
        }
      }

      if (url.includes('chatgpt.com') || url.includes('claude.ai') || url.includes('deepseek.com')) {
        modeBadgeEl.innerText = '💬 AI 对话';
        await chrome.scripting.executeScript({
          target: { tabId: activeTab.id },
          files: ['content/aiChatExtractor.js']
        });
        const res = await chrome.tabs.sendMessage(activeTab.id, { action: 'GN_EXTRACT_AI' });
        if (res?.success && res.data) {
          titleInput.value = res.data.title;
          contentInput.value = res.data.markdown;
          updateCharCount();
          return;
        }
      }

      // 通用网页或选中文本提取
      modeBadgeEl.innerText = '📑 网页剪藏';
      await chrome.scripting.executeScript({
        target: { tabId: activeTab.id },
        files: ['content/pageExtractor.js']
      });
      const res = await chrome.tabs.sendMessage(activeTab.id, { action: 'GN_EXTRACT_PAGE' });
      if (res?.success && res.data) {
        titleInput.value = res.data.title;
        contentInput.value = res.data.markdown;
        if (res.data.isSelection) modeBadgeEl.innerText = '✂️ 选中文本';
        updateCharCount();
      }
    } catch (err) {
      console.warn('Direct extraction failed, falling back:', err);
      titleInput.value = activeTab.title || '网页剪藏';
      contentInput.value = `# ${activeTab.title}\n> 来源: ${activeTab.url}\n\n`;
      updateCharCount();
    }
  }

  btnOpenYTBatchModal.onclick = async () => {
    if (!activeTab) return;
    try {
      await chrome.tabs.sendMessage(activeTab.id, { action: 'GN_OPEN_YOUTUBE_BATCH_MODAL' });
      window.close();
    } catch {
      showToast('请刷新 YouTube 页面以激活批量选择器');
    }
  };

  btnQuickCopy50.onclick = async () => {
    if (!activeTab) return;
    showToast('正在嗅探视频链接...');
    try {
      const results = await chrome.scripting.executeScript({
        target: { tabId: activeTab.id },
        func: () => {
          if (typeof GNYoutubeSniffer !== 'undefined') {
            return GNYoutubeSniffer.sniffAllVideos().slice(0, 50).map(v => v.url);
          }
          const links = Array.from(document.querySelectorAll('a[href*="/watch?v="]'));
          const seen = new Set();
          const list = [];
          for (const a of links) {
            const match = a.href.match(/[?&]v=([a-zA-Z0-9_-]{11})/);
            if (match && !seen.has(match[1])) {
              seen.add(match[1]);
              list.push(`https://www.youtube.com/watch?v=${match[1]}`);
              if (list.length >= 50) break;
            }
          }
          return list;
        }
      });

      const urls = results?.[0]?.result || [];
      if (urls.length > 0) {
        await navigator.clipboard.writeText(urls.join('\n'));
        showToast(`✓ 已成功复制 ${urls.length} 个视频链接！`);
        setTimeout(() => window.close(), 1200);
      } else {
        showToast('未嗅探到有效视频，请滚动页面后重试');
      }
    } catch (err) {
      showToast('快速提取失败: ' + err.message);
    }
  };

  btnPush.onclick = async () => {
    const title = titleInput.value.trim() || '剪藏文档';
    const content = contentInput.value.trim();
    if (!content) {
      showToast('❌ 剪藏内容不能为空');
      return;
    }

    btnPush.disabled = true;
    btnPush.innerText = '⌛ 正在传输...';
    await checkNLMConnection();

    const curNb = loadedNotebooks.find(n => n.id === selectNotebook.value);
    const nbTitle = curNb ? curNb.title : 'NotebookLM';

    if (targetNLMTab) {
      const res = await NLMBridge.sendToNotebookLM(targetNLMTab.id, title, content);
      if (res?.success) {
        if (curNb && typeof GNNotebookCache !== 'undefined') {
          await GNNotebookCache.incrementSourceCount(curNb.id, 1);
        }
        showToast(`✓ 已成功送入《${nbTitle}》！`);
        setTimeout(() => window.close(), 1200);
      } else {
        await navigator.clipboard.writeText(content);
        showToast('✓ 已复制内容，请在 NotebookLM 中粘贴');
        chrome.tabs.update(targetNLMTab.id, { active: true });
        setTimeout(() => window.close(), 1500);
      }
    } else {
      await navigator.clipboard.writeText(content);
      showToast('已复制内容并打开 NotebookLM');
      chrome.tabs.create({ url: 'https://notebooklm.google.com/' });
      setTimeout(() => window.close(), 1500);
    }
  };

  btnCopy.onclick = async () => {
    const content = contentInput.value.trim();
    if (!content) return;
    await navigator.clipboard.writeText(content);
    showToast('✓ 已复制到剪贴板');
  };

  btnDownload.onclick = () => {
    const title = titleInput.value.trim() || 'Clipped_Source';
    const content = contentInput.value.trim();
    if (!content) return;

    const safeTitle = title.replace(/[^a-zA-Z0-9\u4e00-\u9fff-_]/g, '_');
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeTitle}.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('✓ 已开始下载文件');
  };

  await loadNotebooksDropdown();
  await checkNLMConnection();
  await extractActivePage();
});
