/**
 * NLM Enhancer - Mermaid 图表渲染核心引擎 (Coordinator)
 * 拦截聊天区 Markdown 中的 Mermaid 代码块并进行按需内联实时渲染。
 * 复杂的图表工作台与原位编辑委派给 mermaidEditorModal.js，
 * 矢量清洗与 PNG 导出委派给 svgExport.js。
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.MermaidRender = (() => {
  const LOG = '[NLM Enhancer Mermaid]';

  if (window.self !== window.top) {
    return { init() {}, destroy() {}, openStudio() {} };
  }

  let mermaidInstance = null;
  let observer = null;
  let isInitialized = false;
  let userMermaidPrefix = '';

  function handleStorageChange(changes, area) {
    if (area === 'sync' && changes.mermaidPrefix) {
      userMermaidPrefix = changes.mermaidPrefix.newValue || '';
    }
  }

  const DEFAULT_CONFIG_HEADER = `%%{init: {
  'theme': 'base',
  'themeVariables': {
    'fontFamily': 'SimSun, "Songti SC", system-ui, -apple-system, sans-serif',
    'fontSize': '14px',
    'primaryColor': '#ffffff',
    'primaryBorderColor': '#000000',
    'primaryTextColor': '#000000',
    'secondaryColor': '#ffffff',
    'secondaryBorderColor': '#000000',
    'secondaryTextColor': '#000000',
    'tertiaryColor': '#ffffff',
    'tertiaryBorderColor': '#000000',
    'tertiaryTextColor': '#000000',
    'lineColor': '#000000',
    'edgeLabelBackground': '#ffffff',
    'clusterBkg': '#ffffff',
    'clusterBorder': '#000000',
    'mainBkg': '#ffffff',
    'nodeBorder': '#000000',
    'actorBorder': '#000000',
    'actorBkg': '#ffffff',
    'actorTextColor': '#000000',
    'actorLineColor': '#000000',
    'signalColor': '#000000',
    'signalTextColor': '#000000',
    'labelBoxBkgColor': '#ffffff',
    'labelBoxBorderColor': '#000000',
    'labelTextColor': '#000000',
    'noteBorderColor': '#000000',
    'noteBkgColor': '#ffffff',
    'noteTextColor': '#000000',
    'dropShadow': 'none'
  },
  'flowchart': {
    'curve': 'stepBefore',
    'htmlLabels': true,
    'diagramPadding': 12,
    'nodeSpacing': 45,
    'rankSpacing': 45
  }
}}%%
`;

  const MERMAID_KEYWORDS = [
    'graph', 'flowchart', 'sequenceDiagram', 'classDiagram',
    'stateDiagram', 'erDiagram', 'gantt', 'pie', 'gitGraph',
    'journey', 'mindmap', 'timeline', 'zenuml', 'quadrantChart',
    'sankey', 'xychart', 'block', 'kanban', 'C4Context',
    'C4Container', 'C4Component', 'requirementDiagram',
  ];

  function toBase64Url(str) {
    const utf8Bytes = new TextEncoder().encode(str);
    let binaryString = '';
    for (let i = 0; i < utf8Bytes.length; i++) {
      binaryString += String.fromCharCode(utf8Bytes[i]);
    }
    return btoa(binaryString).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function isMermaidCode(code) {
    const trimmed = code.trim();
    if (trimmed.length < 10) return false;
    let startsWithKeyword = trimmed.startsWith('%%') ||
      MERMAID_KEYWORDS.some((kw) => {
        const lower = trimmed.toLowerCase();
        return lower.startsWith(kw.toLowerCase()) && 
               (lower.length === kw.length || /[\s\r\n\t\[\(\{]/.test(lower.charAt(kw.length)));
      });

    if (!startsWithKeyword && trimmed.startsWith('---')) {
      const lines = trimmed.split('\n');
      for (const line of lines) {
        const lineTrimmed = line.trim();
        const matchesKeyword = MERMAID_KEYWORDS.some((kw) => {
          const lower = lineTrimmed.toLowerCase();
          return lower.startsWith(kw.toLowerCase()) && 
                 (lower.length === kw.length || /[\s\r\n\t\[\(\{]/.test(lower.charAt(kw.length)));
        });
        if (matchesKeyword) {
          startsWithKeyword = true;
          break;
        }
      }
    }

    if (!startsWithKeyword) return false;

    const lines = trimmed.split('\n').filter((l) => l.trim().length > 0);
    if (lines.length < 2) return false;
    return true;
  }

  function hasMermaidConfigPrefix(code) {
    const trimmed = code.trim();
    if (trimmed.toLowerCase().includes('%%{init:') || trimmed.toLowerCase().includes('%%{')) {
      return true;
    }
    if (trimmed.startsWith('---')) {
      return true;
    }
    return false;
  }

  function sanitizeMermaidCode(rawCode) {
    if (!rawCode) return '';
    let code = rawCode.trim();

    code = code.replace(/^```(?:mermaid)?\s*[\r\n]+/i, '')
               .replace(/[\r\n]+```\s*$/i, '')
               .trim();

    code = code.replace(/[\u00A0\u2002\u2003\u2009\u3000]/g, ' ')
               .replace(/[\u200B\u200C\u200D\uFEFF]/g, '');

    code = code.replace(/(\b[a-zA-Z0-9_\-]+)\[([^"\]\r\n]*[\(\)（）\/\\+&:\?？<>=*•·λΔε][^"\]\r\n]*)\]/g, (match, id, text) => {
      return `${id}["${text.trim()}"]`;
    });

    code = code.replace(/(\b[a-zA-Z0-9_\-]+)\{([^"\}\r\n]*[\(\)（）\/\\+&:\?？<>=*•·λΔε][^"\}\r\n]*)\}/g, (match, id, text) => {
      return `${id}{"${text.trim()}"}`;
    });

    return code;
  }

  const debounceTimers = new Map();

  function renderBlock(codeEl, code) {
    const normalizedCode = sanitizeMermaidCode(code);

    const preEl = codeEl.closest('pre');
    const container = preEl ? (preEl.closest('code-block-element-view') || preEl) : (codeEl.closest('code-block-element-view') || codeEl.parentElement);

    const siblingContainer = container.previousElementSibling;
    const hasSibling = siblingContainer && siblingContainer.classList.contains('nlm-mermaid-sibling-container');

    if (container.dataset.mermaidCode === normalizedCode && hasSibling) return;

    if (debounceTimers.has(container)) {
      clearTimeout(debounceTimers.get(container));
    }

    const timerId = setTimeout(() => {
      debounceTimers.delete(container);
      executeRender(container, codeEl, normalizedCode, code);
    }, 500);

    debounceTimers.set(container, timerId);
  }

  function executeRender(container, codeEl, normalizedCode, originalCode) {
    if (container.dataset.mermaidProcessing === 'true') return;
    container.dataset.mermaidProcessing = 'true';

    try {
      const parent = container;
      if (!parent) { container.dataset.mermaidProcessing = 'false'; return; }

      const configHeader = userMermaidPrefix ? userMermaidPrefix + '\n' : DEFAULT_CONFIG_HEADER;
      let processedCode = normalizedCode;
      if (!hasMermaidConfigPrefix(processedCode)) {
        processedCode = configHeader + processedCode;
      }

      let siblingContainer = parent.previousElementSibling;
      let toggle, previewBtn, codeBtn, copyImgBtn, modalBtn, copyBtn, diagram;

      if (!siblingContainer || !siblingContainer.classList.contains('nlm-mermaid-sibling-container')) {
        siblingContainer = document.createElement('div');
        siblingContainer.className = 'nlm-mermaid-sibling-container';
        parent.parentElement?.insertBefore(siblingContainer, parent);

        toggle = document.createElement('div');
        toggle.className = 'nlm-mermaid-toggle';

        previewBtn = document.createElement('button');
        previewBtn.textContent = NLM.i18n.get('btnMermaidPreview') || '📊 预览图表';
        previewBtn.className = 'nlm-mermaid-preview-btn';
        previewBtn.title = '将 Mermaid 代码渲染为图表';

        codeBtn = document.createElement('button');
        codeBtn.textContent = NLM.i18n.get('btnMermaidCode') ? ('💻 ' + NLM.i18n.get('btnMermaidCode')) : '💻 查看源码';
        codeBtn.className = 'nlm-mermaid-code-btn';
        codeBtn.title = '返回查看 Mermaid 源码';

        copyImgBtn = document.createElement('button');
        copyImgBtn.textContent = NLM.i18n.get('btnMermaidCopyImg') || '📷 复制图片';
        copyImgBtn.className = 'nlm-mermaid-copy-img-btn';
        copyImgBtn.title = '复制高清 PNG 图片';

        modalBtn = document.createElement('button');
        modalBtn.textContent = '🎨 独立画板';
        modalBtn.className = 'nlm-mermaid-modal-btn';
        modalBtn.title = '在独立标签页中打开 Mermaid Studio';

        copyBtn = document.createElement('button');
        copyBtn.textContent = NLM.i18n.get('btnMermaidCopyCode') || '📋 复制代码';
        copyBtn.className = 'nlm-mermaid-copy-btn';
        copyBtn.title = '复制 Mermaid 源代码';

        toggle.appendChild(previewBtn);
        toggle.appendChild(codeBtn);
        toggle.appendChild(copyImgBtn);
        toggle.appendChild(modalBtn);
        toggle.appendChild(copyBtn);
        siblingContainer.appendChild(toggle);

        diagram = document.createElement('div');
        diagram.className = 'nlm-mermaid-diagram';
        siblingContainer.appendChild(diagram);

        updateViewMode('code');
      } else {
        toggle = siblingContainer.querySelector('.nlm-mermaid-toggle');
        previewBtn = siblingContainer.querySelector('.nlm-mermaid-preview-btn');
        codeBtn = siblingContainer.querySelector('.nlm-mermaid-code-btn');
        copyImgBtn = siblingContainer.querySelector('.nlm-mermaid-copy-img-btn');
        modalBtn = siblingContainer.querySelector('.nlm-mermaid-modal-btn');
        copyBtn = siblingContainer.querySelector('.nlm-mermaid-copy-btn');
        diagram = siblingContainer.querySelector('.nlm-mermaid-diagram');

        if (container.dataset.mermaidCode !== normalizedCode) {
          delete siblingContainer.dataset.rendered;
          updateViewMode('code');
        }
      }

      function updateViewMode(mode) {
        if (mode === 'diagram') {
          parent.style.setProperty('display', 'none', 'important');
          if (diagram) diagram.style.setProperty('display', 'block', 'important');
          if (previewBtn) previewBtn.style.setProperty('display', 'none', 'important');
          if (codeBtn) codeBtn.style.removeProperty('display');
          if (copyImgBtn) copyImgBtn.style.removeProperty('display');
          if (modalBtn) modalBtn.style.removeProperty('display');
          if (copyBtn) copyBtn.style.removeProperty('display');
          siblingContainer.dataset.view = 'diagram';
        } else {
          parent.style.removeProperty('display');
          if (diagram) diagram.style.setProperty('display', 'none', 'important');
          if (previewBtn) previewBtn.style.removeProperty('display');
          if (codeBtn) codeBtn.style.setProperty('display', 'none', 'important');
          if (copyImgBtn) copyImgBtn.style.setProperty('display', 'none', 'important');
          if (modalBtn) modalBtn.style.setProperty('display', 'none', 'important');
          if (copyBtn) copyBtn.style.removeProperty('display');
          siblingContainer.dataset.view = 'code';
        }
      }

      if (previewBtn) {
        previewBtn.onclick = (e) => {
          e.stopPropagation();
          updateViewMode('diagram');
          triggerMermaidRender();
        };
      }

      if (codeBtn) {
        codeBtn.onclick = (e) => {
          e.stopPropagation();
          updateViewMode('code');
        };
      }

      if (modalBtn) {
        modalBtn.onclick = (e) => {
          e.stopPropagation();
          chrome.runtime.sendMessage({
            action: 'OPEN_MERMAID_TAB',
            code: normalizedCode
          });
        };
      }

      if (copyImgBtn) {
        copyImgBtn.onclick = (e) => {
          e.stopPropagation();
          const svg = diagram ? diagram.querySelector('svg') : null;
          if (svg) {
            NLM.SvgExport.copySvgAsPng(svg, copyImgBtn);
          }
        };
      }

      if (copyBtn) {
        copyBtn.onclick = (e) => {
          e.stopPropagation();
          navigator.clipboard.writeText(processedCode).then(() => {
            copyBtn.textContent = '✓ ' + (NLM.i18n.get('copiedLabel') || '已复制');
            setTimeout(() => {
              copyBtn.textContent = NLM.i18n.get('btnMermaidCopyCode') || '📋 复制代码';
            }, 1500);
          }).catch(err => {
            console.error('Clipboard copy failed:', err);
          });
        };
      }

      function triggerMermaidRender() {
        if (siblingContainer.dataset.rendered === 'true') {
          return;
        }

        diagram.innerHTML = `
          <div class="nlm-mermaid-loading">
            <div class="nlm-mermaid-loading-spinner"></div>
            <div>正在生成图表...</div>
          </div>
        `;

        setTimeout(() => {
          try {
            if (!mermaidInstance && window.mermaid) {
              window.mermaid.initialize({
                startOnLoad: false,
                theme: 'base',
                themeVariables: {
                  darkMode: false,
                  background: '#ffffff',
                  mainBkg: '#ffffff',
                  primaryColor: '#ffffff',
                  primaryBorderColor: '#000000',
                  primaryTextColor: '#000000',
                  secondaryColor: '#ffffff',
                  secondaryBorderColor: '#000000',
                  secondaryTextColor: '#000000',
                  tertiaryColor: '#ffffff',
                  tertiaryBorderColor: '#000000',
                  tertiaryTextColor: '#000000',
                  nodeBorder: '#000000',
                  nodeTextColor: '#000000',
                  clusterBkg: '#ffffff',
                  clusterBorder: '#000000',
                  defaultLinkColor: '#000000',
                  lineColor: '#000000',
                  edgeLabelBackground: '#ffffff',
                  actorBorder: '#000000',
                  actorBkg: '#ffffff',
                  actorTextColor: '#000000',
                  actorLineColor: '#000000',
                  signalColor: '#000000',
                  signalTextColor: '#000000',
                  labelBoxBkgColor: '#ffffff',
                  labelBoxBorderColor: '#000000',
                  labelTextColor: '#000000',
                  noteBorderColor: '#000000',
                  noteBkgColor: '#ffffff',
                  noteTextColor: '#000000',
                  activationBorderColor: '#000000',
                  activationBkgColor: '#ffffff',
                  sequenceNumberColor: '#000000',
                  fontFamily: 'SimSun, "Songti SC", serif',
                  fontSize: '14px'
                },
                flowchart: {
                  curve: 'stepBefore',
                  htmlLabels: true,
                  diagramPadding: 12,
                  nodeSpacing: 45,
                  rankSpacing: 45,
                  useMaxWidth: false
                },
                securityLevel: 'loose'
              });
              mermaidInstance = window.mermaid;
            }

            if (mermaidInstance) {
              const renderId = 'nlm-mermaid-' + Math.random().toString(36).substring(2, 11);
              mermaidInstance.render(renderId, processedCode).then(({ svg }) => {
                diagram.innerHTML = svg;
                
                const svgElement = diagram.querySelector('svg');
                if (svgElement) {
                  NLM.SvgExport.cleanPatentSvg(svgElement);
                  NLM.SvgExport.calibrateSvgViewBox(svgElement, 6);
                }

                container.dataset.mermaidCode = normalizedCode;
                siblingContainer.dataset.rendered = 'true';
                container.dataset.mermaidProcessing = 'false';
              }).catch(err => {
                console.error(LOG, 'Mermaid 本地渲染错误:', err);
                showErrorUI();
              });
            } else {
              throw new Error('Mermaid 库未正常载入');
            }
          } catch (err) {
            console.error(LOG, 'Mermaid 执行出错:', err);
            showErrorUI();
          }
        }, 50);
      }

      function showErrorUI() {
        diagram.innerHTML = `
          <div class="nlm-mermaid-error">
            <span>⚠️ 图表本地生成失败，请检查语法</span>
            <button class="nlm-mermaid-retry-btn">重新生成</button>
          </div>
        `;
        const retryBtn = diagram.querySelector('.nlm-mermaid-retry-btn');
        if (retryBtn) {
          retryBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            delete siblingContainer.dataset.rendered;
            triggerMermaidRender();
          });
        }
        container.dataset.mermaidProcessing = 'false';
      }

      container.dataset.mermaidCode = normalizedCode;
      container.dataset.mermaidProcessing = 'false';

    } catch (e) {
      console.error(LOG, e);
      container.dataset.mermaidProcessing = 'false';
    }
  }

  // === 独立悬浮触发按钮 ===
  let studioTriggerBtn = null;
  let posTimer = null;
  let studioMenu = null;

  function closeStudioMenu() {
    if (studioMenu) {
      studioMenu.remove();
      studioMenu = null;
      document.removeEventListener('click', closeStudioMenu);
    }
  }

  function insertDiagramPrompt(promptText) {
    const input = NLM.DOM.findChatInput();
    if (!input) return;
    NLM.DOM.insertTextToInput(input, promptText);
    if (NLM.DOM?.showToast) {
      NLM.DOM.showToast('✓ 已填入 Mermaid 图表生成提示词', window.innerWidth / 2, 100, true);
    }
  }

  function toggleStudioMenu(e) {
    e.stopPropagation();
    if (studioMenu) {
      closeStudioMenu();
      return;
    }

    studioMenu = document.createElement('div');
    studioMenu.className = 'nlm-mermaid-quick-menu';
    studioMenu.innerHTML = `
      <div class="nlm-mermaid-menu-header">
        <span>📊 Mermaid 图表工作台</span>
      </div>
      <div class="nlm-mermaid-menu-item nlm-item-studio">
        <span class="nlm-item-icon">🎨</span>
        <div class="nlm-item-info">
          <div class="nlm-item-title">打开全屏画板 (Studio)</div>
          <div class="nlm-item-desc">可视化编辑、预设模板与 2x 导出</div>
        </div>
      </div>
      <div class="nlm-mermaid-menu-divider"></div>
      <div class="nlm-mermaid-menu-subtitle">⚡ 快速生成图表 (注入提示词)</div>
      <div class="nlm-mermaid-menu-item" data-type="flowchart">
        <span class="nlm-item-icon">🔀</span>
        <div class="nlm-item-info">
          <div class="nlm-item-title">业务流程图 (Flowchart)</div>
          <div class="nlm-item-desc">梳理处理流程与条件分支</div>
        </div>
      </div>
      <div class="nlm-mermaid-menu-item" data-type="architecture">
        <span class="nlm-item-icon">🏛️</span>
        <div class="nlm-item-info">
          <div class="nlm-item-title">系统架构图 (Architecture)</div>
          <div class="nlm-item-desc">分层模块与数据流拓扑</div>
        </div>
      </div>
      <div class="nlm-mermaid-menu-item" data-type="sequence">
        <span class="nlm-item-icon">⏱️</span>
        <div class="nlm-item-info">
          <div class="nlm-item-title">交互时序图 (Sequence)</div>
          <div class="nlm-item-desc">主体间时序与调用流程</div>
        </div>
      </div>
      <div class="nlm-mermaid-menu-item" data-type="mindmap">
        <span class="nlm-item-icon">🧠</span>
        <div class="nlm-item-info">
          <div class="nlm-item-title">思维脑图 (Mindmap)</div>
          <div class="nlm-item-desc">概念发散与核心衍生树</div>
        </div>
      </div>
    `;

    const rect = studioTriggerBtn.getBoundingClientRect();
    studioMenu.style.position = 'fixed';
    studioMenu.style.bottom = `${Math.round(window.innerHeight - rect.top + 8)}px`;
    studioMenu.style.zIndex = '99999';
    const isGemini = window.location.hostname.includes('gemini.google.com');
    if (isGemini) {
      studioMenu.style.right = `${Math.max(10, Math.round(window.innerWidth - rect.right))}px`;
    } else {
      studioMenu.style.left = `${Math.max(10, Math.round(rect.left))}px`;
    }

    studioMenu.querySelector('.nlm-item-studio').onclick = (ev) => {
      ev.stopPropagation();
      closeStudioMenu();
      chrome.runtime.sendMessage({ action: 'OPEN_MERMAID_TAB' });
    };

    const prompts = {
      flowchart: '请根据上述知识库内容，绘制一个精美的 Mermaid 业务流程图（flowchart TD），准确梳理关键处理节点与判断分支。',
      architecture: '请根据上述内容，绘制一个结构严谨的 Mermaid 系统架构图（flowchart TD + subgraph 分组），标明各层级模块与数据流向。',
      sequence: '请根据上述内容，绘制一个标准的 Mermaid 交互时序图（sequenceDiagram），详细展示各参与主体（Participant）之间的异步/同步调用与交互时序。',
      mindmap: '请根据上述知识库内容，绘制一个多层级发散的 Mermaid 思维导图（mindmap），提炼核心主题与衍生分支。'
    };

    studioMenu.querySelectorAll('.nlm-mermaid-menu-item[data-type]').forEach(item => {
      item.onclick = (ev) => {
        ev.stopPropagation();
        const type = item.dataset.type;
        if (prompts[type]) {
          insertDiagramPrompt(prompts[type]);
        }
        closeStudioMenu();
      };
    });

    document.body.appendChild(studioMenu);
    setTimeout(() => {
      document.addEventListener('click', closeStudioMenu);
    }, 50);
  }

  function createStudioTriggerButton() {
    if (studioTriggerBtn) return;
    studioTriggerBtn = document.createElement('div');
    studioTriggerBtn.className = 'nlm-prompt-trigger nlm-mermaid-trigger';
    studioTriggerBtn.innerHTML = `
      <span class="nlm-trigger-main-action" title="打开独立 Mermaid 流程图画板">📊<span class="nlm-trigger-label">Mermaid Studio</span></span>
      <span class="nlm-trigger-menu-arrow" title="更多图表模板与快速生成提示词">▾</span>
    `;

    studioTriggerBtn.querySelector('.nlm-trigger-main-action').addEventListener('click', (e) => {
      e.stopPropagation();
      chrome.runtime.sendMessage({ action: 'OPEN_MERMAID_TAB' });
    });

    studioTriggerBtn.querySelector('.nlm-trigger-menu-arrow').addEventListener('click', (e) => {
      e.stopPropagation();
      toggleStudioMenu(e);
    });

    document.body.appendChild(studioTriggerBtn);
  }

  let lastStudioLeft = -1;
  let lastStudioTop = -1;
  let lastStudioDisplay = '';

  function updateStudioBtnPosition() {
    if (studioTriggerBtn) {
      const container = NLM.DOM.findChatInputContainer();
      if (container) {
        const rect = container.getBoundingClientRect();
        if (rect.width > 0 && rect.top > 0) {
          const isGemini = window.location.hostname.includes('gemini.google.com');
          let calculatedLeft;
          let canShow = true;
          if (isGemini) {
            calculatedLeft = Math.max(8, Math.round(rect.right - 8 - studioTriggerBtn.offsetWidth));
          } else {
            let offset = 0;
            const promptBtn = document.querySelector('.nlm-prompt-trigger:not(.nlm-mermaid-trigger)');
            const historyBtn = document.querySelector('.nlm-history-trigger');
            const citationBtn = document.querySelector('.nlm-source-cite-trigger, .nlm-source-citation-trigger');
            if (promptBtn && promptBtn.offsetWidth > 0) offset += promptBtn.offsetWidth + 6;
            if (historyBtn && historyBtn.offsetWidth > 0) offset += historyBtn.offsetWidth + 6;
            if (citationBtn && citationBtn.offsetWidth > 0) offset += citationBtn.offsetWidth + 6;

            const exportGroup = document.querySelector('.nlm-export-btn-group');
            let maxAllowedLeft = rect.right - studioTriggerBtn.offsetWidth;
            if (exportGroup && exportGroup.offsetWidth > 0 && exportGroup.getBoundingClientRect().left > rect.left + 100) {
              maxAllowedLeft = exportGroup.getBoundingClientRect().left - studioTriggerBtn.offsetWidth - 6;
            }
            calculatedLeft = Math.round(rect.left + offset);
            canShow = calculatedLeft <= maxAllowedLeft + 10;
          }

          if (canShow) {
            const top = Math.round(rect.top - studioTriggerBtn.offsetHeight);
            if (lastStudioDisplay !== '') { studioTriggerBtn.style.display = ''; lastStudioDisplay = ''; }
            if (lastStudioLeft !== calculatedLeft) { studioTriggerBtn.style.left = `${calculatedLeft}px`; lastStudioLeft = calculatedLeft; }
            if (lastStudioTop !== top) { studioTriggerBtn.style.top = `${top}px`; lastStudioTop = top; }
          } else if (lastStudioDisplay !== 'none') {
            studioTriggerBtn.style.display = 'none';
            lastStudioDisplay = 'none';
          }
        } else if (lastStudioDisplay !== 'none') {
          studioTriggerBtn.style.display = 'none';
          lastStudioDisplay = 'none';
        }
      } else if (lastStudioDisplay !== 'none') {
        studioTriggerBtn.style.display = 'none';
        lastStudioDisplay = 'none';
      }
    }
    posTimer = setTimeout(updateStudioBtnPosition, 350);
  }

  function processCodeBlocks() {
    const codeEls = document.querySelectorAll('pre, code, [data-test-id="code-content"]');
    codeEls.forEach((codeEl) => {
      if (codeEl.closest('.from-user-message-card-content, .from-user-container')) {
        return;
      }

      if (codeEl.tagName.toLowerCase() === 'pre' && codeEl.querySelector('code')) {
        return;
      }

      const text = codeEl.textContent || '';
      const langClass = Array.from(codeEl.classList).find((c) => c.startsWith('language-'));
      if (langClass === 'language-mermaid') {
        renderBlock(codeEl, text);
        return;
      }
      if (isMermaidCode(text)) {
        renderBlock(codeEl, text);
      }
    });
  }

  function init() {
    if (isInitialized) return;

    chrome.storage.sync.get({ mermaidPrefix: '' }, (res) => {
      userMermaidPrefix = res.mermaidPrefix || '';
    });
    chrome.storage.onChanged.addListener(handleStorageChange);

    processCodeBlocks();
    createStudioTriggerButton();
    updateStudioBtnPosition();
    window.addEventListener('resize', updateStudioBtnPosition);

    observer = new MutationObserver(() => {
      clearTimeout(observer._debounceTimer);
      observer._debounceTimer = setTimeout(processCodeBlocks, 800);
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
    });

    isInitialized = true;
    console.log(LOG, '已启动');
  }

  function destroy() {
    if (observer) {
      clearTimeout(observer._debounceTimer);
      observer.disconnect();
      observer = null;
    }
    NLM.PanelManager?.unregister('mermaidModal');
    closeStudioMenu();
    if (studioTriggerBtn) {
      studioTriggerBtn.remove();
      studioTriggerBtn = null;
    }
    if (posTimer) clearTimeout(posTimer);
    window.removeEventListener('resize', updateStudioBtnPosition);
    chrome.storage.onChanged.removeListener(handleStorageChange);
    isInitialized = false;
  }

  return {
    init,
    destroy,
    openStudio: (code) => chrome.runtime.sendMessage({ action: 'OPEN_MERMAID_TAB', code }),
    sanitizeMermaidCode,
    DEFAULT_CONFIG_HEADER
  };
})();
