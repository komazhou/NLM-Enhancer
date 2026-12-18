/**
 * NLM Enhancer Popup 设置界面逻辑
 * 管理所有功能的开关、格式选择和滑块配置
 */

document.addEventListener('DOMContentLoaded', async () => {
  // === i18n 本地化系统（复用 NLM.i18n） ===
  await NLM.i18n.init();
  const isMac = /Mac|iPhone|iPod|iPad/.test(navigator.platform);

  // === 版本号自动注入 ===
  const currentVersion = chrome.runtime.getManifest().version;
  const versionEl = document.getElementById('app-version');
  if (versionEl) {
    versionEl.textContent = 'v' + currentVersion;
  }

  // === 可选权限按需授权横幅 (?grant=tabs) ===
  if (new URLSearchParams(window.location.search).get('grant') === 'tabs') {
    const container = document.querySelector('.popup-container');
    if (container) {
      const banner = document.createElement('div');
      banner.style.cssText = 'margin:10px 12px;padding:12px;border-radius:10px;background:#e8f0fe;border:1px solid #aecbfa;font-size:12px;color:#174ea6;';
      banner.innerHTML = '<div style="font-weight:600;margin-bottom:6px;">授权读取当前窗口标签页</div><button type="button" id="nlm-grant-tabs-btn" style="padding:6px 12px;border:none;border-radius:6px;background:#1a73e8;color:#fff;cursor:pointer;font-size:12px;">确认授权</button><span id="nlm-grant-tabs-msg" style="margin-left:8px;"></span>';
      container.insertBefore(banner, container.firstChild.nextSibling);
      banner.querySelector('#nlm-grant-tabs-btn').onclick = async () => {
        const ok = await chrome.permissions.request({ permissions: ['tabs'] });
        const msgEl = banner.querySelector('#nlm-grant-tabs-msg');
        if (ok) {
          msgEl.textContent = '✓ 已授权，可返回 NotebookLM 刷新标签页列表';
          setTimeout(() => window.close(), 1000);
        } else {
          msgEl.textContent = '已取消授权';
        }
      };
    }
  }

  function getMsg(key, substitutions) {
    let msg = NLM.i18n.get(key, substitutions);
    if (isMac && msg && msg.includes('Ctrl')) {
      msg = msg.replace(/Ctrl/g, 'Cmd');
    }
    return msg;
  }

  function applyI18n() {
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.dataset.i18n;
      const msg = getMsg(key);
      if (msg) el.textContent = msg;
    });
    document.title = getMsg('popupTitle');

    // 同步下拉框状态
    const select = document.getElementById('langSelect');
    if (select) {
      chrome.storage.sync.get({ uiLanguage: 'auto' }, (stored) => {
        select.value = stored.uiLanguage || 'auto';
      });
    }
  }

  applyI18n();

  // === 语言切换下拉框 ===
  const langSelect = document.getElementById('langSelect');
  if (langSelect) {
    langSelect.addEventListener('change', async () => {
      await NLM.Storage.set('uiLanguage', langSelect.value);
      applyI18n();
    });
  }

  // === 平台并列标签切换 (NotebookLM vs Gemini) ===
  const tabBtns = document.querySelectorAll('.platform-tab');
  const tabPanels = document.querySelectorAll('.tab-panel');

  function switchTab(targetTabId) {
    tabBtns.forEach((btn) => {
      const isActive = btn.dataset.tab === targetTabId;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });

    tabPanels.forEach((panel) => {
      const isMatch = panel.id === `tab-panel-${targetTabId}`;
      panel.classList.toggle('active', isMatch);
    });

    try {
      chrome.storage.local?.set({ nlm_last_active_tab: targetTabId });
    } catch (_) {}
  }

  tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      switchTab(btn.dataset.tab);
    });
  });

  // 根据当前网页环境或历史偏好智能预选标签页
  try {
    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const tabUrl = activeTab?.url || '';
    if (tabUrl.includes('gemini.google.com')) {
      switchTab('gemini');
    } else if (tabUrl.includes('notebooklm.google.com') || tabUrl.includes('notebook.google.com')) {
      switchTab('notebooklm');
    } else {
      chrome.storage.local?.get(['nlm_last_active_tab'], (res) => {
        if (res?.nlm_last_active_tab) {
          switchTab(res.nlm_last_active_tab);
        }
      });
    }
  } catch (_) {
    // 默认保持 notebooklm 标签激活
  }

  // 加载当前设置（统一下沉至 NLM.Storage.getAll，杜绝 DEFAULTS 维护脱节）
  const settings = await NLM.Storage.getAll();

  // === 初始化 Toggle 开关 ===
  const toggles = document.querySelectorAll('.toggle input[data-key]');
  toggles.forEach((input) => {
    const key = input.dataset.key;
    input.checked = settings[key] === true;

    input.addEventListener('change', () => {
      chrome.storage.sync.set({ [key]: input.checked });
    });
  });

  // === 初始化引用回复格式单选 ===
  const quoteRadios = document.querySelectorAll('input[name="quoteReplyFormat"]');
  quoteRadios.forEach((radio) => {
    radio.checked = radio.value === (settings.quoteReplyFormat || 'codeblock');
    radio.addEventListener('change', () => {
      if (radio.checked) {
        chrome.storage.sync.set({ quoteReplyFormat: radio.value });
      }
    });
  });

  // === 初始化来源引用格式单选 ===
  const citationRadios = document.querySelectorAll('input[name="sourceCitationQuoteFormat"]');
  citationRadios.forEach((radio) => {
    radio.checked = radio.value === (settings.sourceCitationQuoteFormat || 'book');
    radio.addEventListener('change', () => {
      if (radio.checked) {
        chrome.storage.sync.set({ sourceCitationQuoteFormat: radio.value });
      }
    });
  });

  // === 初始化 Mermaid 预定义前缀输入框 ===
  const prefixInput = document.getElementById('mermaidPrefixInput');
  if (prefixInput) {
    prefixInput.value = settings.mermaidPrefix || '';
    prefixInput.placeholder = getMsg('mermaidPrefixPlaceholder') || '例如: %%{init: {\'theme\': \'default\'}}%%';
    prefixInput.addEventListener('input', () => {
      chrome.storage.sync.set({ mermaidPrefix: prefixInput.value });
    });
  }

  // === 初始化公式格式单选 ===
  const formatRadios = document.querySelectorAll('input[name="formulaFormat"]');
  formatRadios.forEach((radio) => {
    radio.checked = radio.value === settings.formulaCopyFormat;
    radio.addEventListener('change', () => {
      if (radio.checked) {
        chrome.storage.sync.set({ formulaCopyFormat: radio.value });
      }
    });
  });

  // === 初始化滑块 ===
  const widthSlider = document.getElementById('chatWidthSlider');
  const widthValue = document.getElementById('widthValue');
  const fontSlider = document.getElementById('fontSizeSlider');
  const fontValue = document.getElementById('fontValue');

  if (widthSlider) {
    widthSlider.value = settings.chatWidthPercent;
    widthValue.textContent = `${settings.chatWidthPercent}%`;

    widthSlider.addEventListener('input', () => {
      const val = parseInt(widthSlider.value);
      widthValue.textContent = `${val}%`;
      chrome.storage.sync.set({ chatWidthPercent: val });
    });
  }

  if (fontSlider) {
    fontSlider.value = settings.fontSizePercent;
    fontValue.textContent = `${settings.fontSizePercent}%`;

    fontSlider.addEventListener('input', () => {
      const val = parseInt(fontSlider.value);
      fontValue.textContent = `${val}%`;
      chrome.storage.sync.set({ fontSizePercent: val });
    });
  }

  // === 初始化 Gemini 版面宽窄与字号滑块 ===
  const geminiWidthSlider = document.getElementById('geminiChatWidthSlider');
  const geminiWidthValue = document.getElementById('geminiWidthValue');
  const geminiFontSlider = document.getElementById('geminiFontSizeSlider');
  const geminiFontValue = document.getElementById('geminiFontValue');

  if (geminiWidthSlider && geminiWidthValue) {
    const initW = settings.geminiChatWidthPercent ?? 75;
    geminiWidthSlider.value = initW;
    geminiWidthValue.textContent = `${initW}%`;
    geminiWidthSlider.addEventListener('input', () => {
      const val = parseInt(geminiWidthSlider.value, 10);
      geminiWidthValue.textContent = `${val}%`;
      chrome.storage.sync.set({ geminiChatWidthPercent: val });
    });
  }

  if (geminiFontSlider && geminiFontValue) {
    const initF = settings.geminiFontSizePercent ?? 100;
    geminiFontSlider.value = initF;
    geminiFontValue.textContent = `${initF}%`;
    geminiFontSlider.addEventListener('input', () => {
      const val = parseInt(geminiFontSlider.value, 10);
      geminiFontValue.textContent = `${val}%`;
      chrome.storage.sync.set({ geminiFontSizePercent: val });
    });
  }

  // === 子设置组的联动显示/隐藏 ===
  function updateSubSettingVisibility() {
    // 引用格式组
    const quoteGroup = document.getElementById('quote-reply-format-group');
    const quoteToggle = document.querySelector('[data-key="quoteReplyEnabled"]');
    if (quoteGroup && quoteToggle) {
      quoteGroup.style.display = quoteToggle.checked ? '' : 'none';
    }

    // 公式格式组
    const formulaGroup = document.getElementById('formula-format-group');
    const formulaToggle = document.querySelector('[data-key="formulaCopyEnabled"]');
    if (formulaGroup && formulaToggle) {
      formulaGroup.style.display = formulaToggle.checked ? '' : 'none';
    }

    // 来源引用格式组
    const citationGroup = document.getElementById('source-citation-format-group');
    const citationToggle = document.querySelector('[data-key="sourceCitationEnabled"]');
    if (citationGroup && citationToggle) {
      citationGroup.style.display = citationToggle.checked ? '' : 'none';
    }

    // UI 自定义组
    const uiGroup = document.getElementById('ui-tweaks-group');
    const uiToggle = document.querySelector('[data-key="uiTweaksEnabled"]');
    if (uiGroup && uiToggle) {
      uiGroup.style.display = uiToggle.checked ? '' : 'none';
    }

    // Mermaid 预设前缀组
    const mermaidPrefixGroup = document.getElementById('mermaid-prefix-group');
    const mermaidToggle = document.querySelector('[data-key="mermaidEnabled"]');
    if (mermaidPrefixGroup && mermaidToggle) {
      mermaidPrefixGroup.style.display = mermaidToggle.checked ? 'flex' : 'none';
    }

    // Gemini 独立增强子功能组联动
    const geminiSubGroup = document.getElementById('gemini-sub-settings-group');
    const geminiMasterToggle = document.querySelector('[data-key="geminiEnabled"]');
    if (geminiSubGroup && geminiMasterToggle) {
      geminiSubGroup.style.display = geminiMasterToggle.checked ? 'flex' : 'none';
    }

    const geminiLayoutGroup = document.getElementById('gemini-layout-tweaks-group');
    const geminiLayoutToggle = document.querySelector('[data-key="geminiLayoutTweaksEnabled"]');
    if (geminiLayoutGroup && geminiLayoutToggle) {
      geminiLayoutGroup.style.display = geminiLayoutToggle.checked ? 'flex' : 'none';
    }
  }

  // 初始化联动
  updateSubSettingVisibility();

  // 监听 toggle 变化以更新联动
  toggles.forEach((input) => {
    input.addEventListener('change', updateSubSettingVisibility);
  });

  // === 预设提示词库勾选面板 ===
  if (typeof window.NLM_InitPresetPicker === 'function') {
    window.NLM_InitPresetPicker(settings);
  }

  // === 工具箱：Mermaid Studio 独立画板入口 ===
  const mermaidStudioBtn = document.getElementById('btn-openMermaidStudio');
  if (mermaidStudioBtn) {
    mermaidStudioBtn.addEventListener('click', () => {
      chrome.tabs.create({ url: chrome.runtime.getURL('studio/mermaid.html') });
      window.close();
    });
  }
});
