/**
 * NLM Enhancer 历史问题记录模块 (v1.3.0.3 增强版)
 * 采用统一的左下固定、右上拉伸交互规范
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.QuestionHistory = (() => {
  const LOG = '[NLM Enhancer QuestionHistory]';

  // Iframe 安全门
  if (window.self !== window.top) {
    return { init() {}, destroy() {}, closePanel() {} };
  }

  const MAX_HISTORY = 50;

  let isInitialized = false;
  let triggerBtn = null;
  let panel = null;
  let historyData = [];
  let posTimer = null;
  let panelSize = { width: 380, height: 480 };

  async function loadData() {
    try {
      const data = await NLM.Storage.getLocal('nlm_question_history');
      historyData = Array.isArray(data) ? data : [];
      const sizeData = await NLM.Storage.get('promptVaultHistorySize');
      if (sizeData) panelSize = sizeData;
    } catch {
      historyData = [];
    }
  }

  async function saveData() {
    await NLM.Storage.setLocal('nlm_question_history', historyData);
    await NLM.Storage.set('promptVaultHistorySize', panelSize);
  }

  async function recordQuestion(text) {
    const trimmedText = text.trim();
    if (!trimmedText) return;
    const idx = historyData.findIndex(item => item.text === trimmedText);
    if (idx !== -1) historyData.splice(idx, 1);
    historyData.unshift({ id: Date.now().toString(), text: trimmedText, timestamp: Date.now() });
    if (historyData.length > MAX_HISTORY) historyData = historyData.slice(0, MAX_HISTORY);
    await saveData();
    if (panel) renderPanelContent();
  }

  function setupCapture() {
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const input = NLM.DOM.findChatInput();
        if (e.target === input) {
          const text = NLM.DOM.getInputText(input);
          if (text) recordQuestion(text);
        }
      }
    }, true);
    document.addEventListener('click', (e) => {
      const btn = e.target.closest('button, [role="button"]');
      if (!btn) return; // 快速跳过非按钮点击，0 损耗
      const sendBtn = NLM.DOM.findSendButton();
      if (sendBtn && (sendBtn === btn || sendBtn.contains(e.target))) {
        const input = NLM.DOM.findChatInput();
        if (input) {
          const text = NLM.DOM.getInputText(input);
          if (text) recordQuestion(text);
        }
      }
    }, true);
  }

  function createTriggerButton() {
    if (triggerBtn) return;
    triggerBtn = document.createElement('button');
    triggerBtn.className = 'nlm-history-trigger';
    triggerBtn.innerHTML = `🕒<span class="nlm-trigger-label">${NLM.i18n.get('questionHistoryTitle')}</span>`;
    triggerBtn.addEventListener('click', (e) => { e.stopPropagation(); togglePanel(); });
    document.body.appendChild(triggerBtn);
  }

  let lastLeft = -1;
  let lastTop = -1;
  let lastDisplay = '';

  function updateBtnPosition() {
    if (triggerBtn) {
      const container = NLM.DOM.findChatInputContainer();
      if (container) {
        const rect = container.getBoundingClientRect();
        if (rect.width > 0 && rect.top > 0) {
          const promptBtn = document.querySelector('.nlm-prompt-trigger');
          const offset = promptBtn ? promptBtn.offsetWidth + 8 : 100;
          const left = Math.round(rect.left + offset);
          const top = Math.round(rect.top - triggerBtn.offsetHeight);
          if (lastDisplay !== '') { triggerBtn.style.display = ''; lastDisplay = ''; }
          if (lastLeft !== left) { triggerBtn.style.left = `${left}px`; lastLeft = left; }
          if (lastTop !== top) { triggerBtn.style.top = `${top}px`; lastTop = top; }
        } else if (lastDisplay !== 'none') {
          triggerBtn.style.display = 'none';
          lastDisplay = 'none';
        }
      } else if (lastDisplay !== 'none') {
        triggerBtn.style.display = 'none';
        lastDisplay = 'none';
      }
    }
    posTimer = setTimeout(updateBtnPosition, 350);
  }

  function togglePanel() { panel ? closePanel() : openPanel(); }

  function openPanel() {
    if (panel) return;
    NLM.PanelManager?.activate('questionHistory');
    panel = document.createElement('div');
    panel.className = 'nlm-prompt-panel nlm-history-panel';
    if (triggerBtn) {
      const rect = triggerBtn.getBoundingClientRect();
      const bottomOffset = window.innerHeight - rect.top; // 精准对齐按钮上沿
      panel.style.left = `${rect.left}px`; // 精准对齐按钮左沿
      panel.style.bottom = `${bottomOffset}px`;
      panel.style.width = `${panelSize.width}px`;
      panel.style.height = `${panelSize.height}px`;
    }
    renderPanelContent();
    document.body.appendChild(panel);
    setupResizeHandler();
    setTimeout(() => document.addEventListener('click', handleOutsideClick), 100);
  }

  function setupResizeHandler() {
    NLM.DOM.makeResizable(panel, {
      handleSelector: '.nlm-resize-handle-tr',
      minWidth: 300,
      minHeight: 300,
      onResizeEnd: ({ width, height }) => {
        panelSize = { width, height };
        saveData();
      }
    });
  }

  function closePanel() {
    if (panel) panel.remove();
    panel = null;
    document.removeEventListener('click', handleOutsideClick);
    NLM.PanelManager?.deactivate('questionHistory');
  }

  function handleOutsideClick(e) {
    if (panel && !panel.contains(e.target) && e.target !== triggerBtn) closePanel();
  }

  function renderPanelContent() {
    if (!panel) return;
    panel.innerHTML = `
      <div class="nlm-resize-handle-tr" title="拖动右上角调整大小">
        <svg width="12" height="12" viewBox="0 0 12 12">
          <line x1="2" y1="0" x2="12" y2="10" stroke="currentColor" stroke-width="1.5" stroke-opacity="0.3" />
          <line x1="6" y1="0" x2="12" y2="6" stroke="currentColor" stroke-width="1.5" stroke-opacity="0.3" />
          <line x1="10" y1="0" x2="12" y2="2" stroke="currentColor" stroke-width="1.5" stroke-opacity="0.3" />
        </svg>
      </div>
      <div class="nlm-prompt-header">
        <h3>${NLM.i18n.get('questionHistoryPanelTitle')}</h3>
        <button class="nlm-history-clear-btn" title="${NLM.i18n.get('cartClearAll')}">🗑️</button>
      </div>
      <div class="nlm-prompt-list">
        ${historyData.length === 0 ? `<div class="nlm-prompt-empty">${NLM.i18n.get('questionHistoryEmpty')}</div>` : ''}
        ${historyData.map((item, i) => `
          <div class="nlm-prompt-item nlm-history-item" data-index="${i}">
            <div class="nlm-prompt-item-main">
              <div class="nlm-prompt-item-preview">${escapeHtml(item.text)}</div>
              <div class="nlm-history-item-time">${new Date(item.timestamp).toLocaleTimeString()}</div>
            </div>
            <button class="nlm-prompt-delete" title="${NLM.i18n.get('btnDelete')}">×</button>
          </div>
        `).join('')}
      </div>
    `;

    panel.querySelectorAll('.nlm-history-item').forEach(item => {
      item.addEventListener('click', (e) => {
        if (e.target.classList.contains('nlm-prompt-delete')) return;
        const idx = parseInt(item.dataset.index);
        const data = historyData[idx];
        if (data) {
          const input = NLM.DOM.findChatInput();
          if (input) { NLM.DOM.setInputText(input, data.text); input.focus(); closePanel(); }
        }
      });
    });

    panel.querySelectorAll('.nlm-prompt-delete').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.closest('.nlm-history-item').dataset.index);
        historyData.splice(idx, 1);
        await saveData();
        renderPanelContent();
      });
    });

    panel.querySelector('.nlm-history-clear-btn')?.addEventListener('click', async () => {
      if (confirm(NLM.i18n.get('cartClearAll') + '?')) {
        historyData = []; await saveData(); renderPanelContent();
      }
    });
  }

  function escapeHtml(str) {
    return NLM.DOM.escapeHtml(str);
  }

  async function init() {
    if (isInitialized) return;
    await loadData();
    createTriggerButton();
    setupCapture();
    updateBtnPosition();
    window.addEventListener('resize', updateBtnPosition);
    NLM.PanelManager?.register('questionHistory', { close: closePanel });
    isInitialized = true;
    console.log(LOG, '已启动 (v1.3.1.1)');
  }

  function destroy() {
    closePanel();
    NLM.PanelManager?.unregister('questionHistory');
    if (triggerBtn) triggerBtn.remove();
    if (posTimer) clearTimeout(posTimer);
    window.removeEventListener('resize', updateBtnPosition);
    triggerBtn = null;
    isInitialized = false;
  }

  return { init, destroy, closePanel };
})();
