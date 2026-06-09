/**
 * NLM Enhancer Mermaid 图表渲染模块
 * 拦截 Mermaid 代码块并渲染为可视化 SVG 图表
 * Mermaid 库按需动态加载以减小初始包体积
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.MermaidRender = (() => {
  const LOG = '[NLM Enhancer Mermaid]';
  let mermaidInstance = null;
  let mermaidLoadFailed = false;
  let observer = null;
  let isInitialized = false;

  // 缓存的用户预定义前缀
  let userMermaidPrefix = '';

  function handleStorageChange(changes, area) {
    if (area === 'sync' && changes.mermaidPrefix) {
      userMermaidPrefix = changes.mermaidPrefix.newValue || '';
    }
  }

  // Mermaid 图表类型关键字
  const MERMAID_KEYWORDS = [
    'graph', 'flowchart', 'sequenceDiagram', 'classDiagram',
    'stateDiagram', 'erDiagram', 'gantt', 'pie', 'gitGraph',
    'journey', 'mindmap', 'timeline', 'zenuml', 'quadrantChart',
    'sankey', 'xychart', 'block', 'kanban', 'C4Context',
    'C4Container', 'C4Component', 'requirementDiagram',
  ];

  /**
   * 将字符串转换为 Base64Url 编码
   */
  function toBase64Url(str) {
    const utf8Bytes = new TextEncoder().encode(str);
    let binaryString = '';
    for (let i = 0; i < utf8Bytes.length; i++) {
      binaryString += String.fromCharCode(utf8Bytes[i]);
    }
    return btoa(binaryString).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  /**
   * 判断代码是否为 Mermaid 语法
   */
  function isMermaidCode(code) {
    const trimmed = code.trim();
    if (trimmed.length < 10) return false;
    let startsWithKeyword = trimmed.startsWith('%%') ||
      MERMAID_KEYWORDS.some((kw) => {
        const lower = trimmed.toLowerCase();
        return lower.startsWith(kw.toLowerCase()) && 
               (lower.length === kw.length || /[\s\r\n\t\[\(\{]/.test(lower.charAt(kw.length)));
      });

    // 如果不符合上述，但在前缀配置中以 --- 开头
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

  /**
   * 判断代码中是否已包含 Mermaid 配置前缀（如 %%{init: ... }%% 或者是 --- 头部）
   */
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

  const debounceTimers = new Map();

  function renderBlock(codeEl, code) {
    const normalizedCode = code.replace(/[\u00A0\u2002\u2003\u2009\u3000]/g, ' ')
                                .replace(/[\u200B\u200C\u200D\uFEFF]/g, '');

    // 将防抖和校验的 dataset 移到 code-block-element-view 最外层容器上，防止破坏 Angular 组件子树
    const preEl = codeEl.closest('pre');
    const container = preEl ? (preEl.closest('code-block-element-view') || preEl) : (codeEl.closest('code-block-element-view') || codeEl.parentElement);

    // 检查兄弟节点是否还在。如果不在，即便代码未变也允许重新渲染以重新生成控制按钮
    const siblingContainer = container.previousElementSibling;
    const hasSibling = siblingContainer && siblingContainer.classList.contains('nlm-mermaid-sibling-container');

    if (container.dataset.mermaidCode === normalizedCode && hasSibling) return;

    if (debounceTimers.has(container)) {
      clearTimeout(debounceTimers.get(container));
    }

    const timerId = setTimeout(() => {
      debounceTimers.delete(container);
      executeRender(container, codeEl, normalizedCode, code);
    }, 500); // 防抖时间缩短到 500ms，加速响应

    debounceTimers.set(container, timerId);
  }

  /**
   * 真正执行渲染的内部函数
   */
  function executeRender(container, codeEl, normalizedCode, originalCode) {
    if (container.dataset.mermaidProcessing === 'true') return;
    container.dataset.mermaidProcessing = 'true';

    try {
      const parent = container;
      if (!parent) { container.dataset.mermaidProcessing = 'false'; return; }

      // 创建稳定兄弟容器贴在 parent (外层自定义节点) 上方，不破坏组件内部 DOM 树
      let siblingContainer = parent.previousElementSibling;
      if (!siblingContainer || !siblingContainer.classList.contains('nlm-mermaid-sibling-container')) {
        siblingContainer = document.createElement('div');
        siblingContainer.className = 'nlm-mermaid-sibling-container';
        parent.parentElement?.insertBefore(siblingContainer, parent);

        // 切换按钮
        const toggle = document.createElement('div');
        toggle.className = 'nlm-mermaid-toggle';

        const diagramBtn = document.createElement('button');
        diagramBtn.textContent = NLM.i18n.get('btnMermaidDiagram');
        diagramBtn.className = 'active'; // 默认激活图表显示

        const codeBtn = document.createElement('button');
        codeBtn.textContent = NLM.i18n.get('btnMermaidCode');

        const copyBtn = document.createElement('button');
        copyBtn.textContent = '📋 ' + (NLM.i18n.get('copyMsgLabel') || '复制');
        copyBtn.className = 'nlm-mermaid-copy-btn';

        toggle.appendChild(diagramBtn);
        toggle.appendChild(codeBtn);
        toggle.appendChild(copyBtn);
        siblingContainer.appendChild(toggle);

        // 图表容器
        const diagramContainer = document.createElement('div');
        diagramContainer.className = 'nlm-mermaid-diagram';
        // 默认显示图表，隐藏代码
        diagramContainer.style.setProperty('display', 'block', 'important');
        parent.style.setProperty('display', 'none', 'important');
        siblingContainer.appendChild(diagramContainer);

        diagramBtn.addEventListener('click', () => {
          triggerMermaidRender();
        });

        codeBtn.addEventListener('click', () => {
          parent.style.removeProperty('display');
          diagramContainer.style.setProperty('display', 'none', 'important');
          codeBtn.classList.add('active');
          diagramBtn.classList.remove('active');
        });
      } else {
        // 如果已存在且代码发生更新，重置状态为“图表状态”并清空已渲染标记
        if (container.dataset.mermaidCode !== normalizedCode) {
          delete siblingContainer.dataset.rendered;
          const dBtn = siblingContainer.querySelector('.nlm-mermaid-toggle button:first-child');
          const cBtn = siblingContainer.querySelector('.nlm-mermaid-toggle button:nth-child(2)');
          const dContainer = siblingContainer.querySelector('.nlm-mermaid-diagram');
          if (dBtn && cBtn && dContainer) {
            dBtn.classList.add('active');
            cBtn.classList.remove('active');
            parent.style.setProperty('display', 'none', 'important');
            dContainer.style.setProperty('display', 'block', 'important');
          }
        }
      }

      const diagram = siblingContainer.querySelector('.nlm-mermaid-diagram');
      const diagramBtn = siblingContainer.querySelector('.nlm-mermaid-toggle button:first-child');
      const codeBtn = siblingContainer.querySelector('.nlm-mermaid-toggle button:nth-child(2)');

      const DEFAULT_CONFIG_HEADER = `%%{init: {
  'theme': 'base',
  'themeVariables': {
    'fontFamily': 'system-ui, -apple-system, \\"Segoe UI\\", Roboto, Helvetica, Arial, sans-serif',
    'fontSize': '14px',
    'nodeBorder': '#000',
    'lineColor': '#000'
  },
  'flowchart': {
    'curve': 'linear',
    'diagramPadding': 20,
    'nodeSpacing': 50,
    'rankSpacing': 50
  }
}}%%\n`;

      // 如果用户配置了预定义前缀，则使用用户的；否则使用系统默认配置前缀
      const configHeader = userMermaidPrefix ? userMermaidPrefix + '\n' : DEFAULT_CONFIG_HEADER;

      let processedCode = normalizedCode;
      if (!hasMermaidConfigPrefix(processedCode)) {
        processedCode = configHeader + processedCode;
      }

      // 绑定复制按钮事件，使用闭包复制包含字体及直角配置头的 processedCode
      const copyBtn = siblingContainer.querySelector('.nlm-mermaid-copy-btn');
      if (copyBtn) {
        // 替换掉原有的 click 监听，使用 cloneNode 快速清除旧事件
        const newCopyBtn = copyBtn.cloneNode(true);
        copyBtn.replaceWith(newCopyBtn);
        newCopyBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          navigator.clipboard.writeText(processedCode).then(() => {
            newCopyBtn.textContent = '✓ ' + (NLM.i18n.get('copiedLabel') || '已复制');
            setTimeout(() => {
              newCopyBtn.textContent = '📋 ' + (NLM.i18n.get('copyMsgLabel') || '复制');
            }, 1500);
          }).catch(err => {
            console.error('Clipboard copy failed:', err);
          });
        });
      }

      // 延迟与按需渲染流程
      function triggerMermaidRender() {
        if (siblingContainer.dataset.rendered === 'true') {
          parent.style.setProperty('display', 'none', 'important');
          diagram.style.setProperty('display', 'block', 'important');
          diagramBtn.classList.add('active');
          codeBtn.classList.remove('active');
          return;
        }

        // 显示加载状态，并标记正进行渲染
        parent.style.setProperty('display', 'none', 'important');
        diagram.style.setProperty('display', 'block', 'important');
        diagramBtn.classList.add('active');
        codeBtn.classList.remove('active');

        diagram.innerHTML = `
          <div class="nlm-mermaid-loading">
            <div class="nlm-mermaid-loading-spinner"></div>
            <div>正在生成图表...</div>
          </div>
        `;

        setTimeout(() => {
          try {
            if (!mermaidInstance && window.mermaid) {
              const isDark = window.matchMedia('(prefers-color-scheme: dark)').matches || document.documentElement.classList.contains('dark');
              window.mermaid.initialize({
                startOnLoad: false,
                theme: isDark ? 'dark' : 'default',
                securityLevel: 'loose',
                fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif'
              });
              mermaidInstance = window.mermaid;
            }

            if (mermaidInstance) {
              const renderId = 'nlm-mermaid-' + Math.random().toString(36).substring(2, 11);
              mermaidInstance.render(renderId, processedCode).then(({ svg }) => {
                diagram.innerHTML = svg;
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

      // 自动触发渲染流程
      triggerMermaidRender();

      // 同步属性以防止 processCodeBlocks 重复触发 executeRender
      container.dataset.mermaidCode = normalizedCode;
      container.dataset.mermaidProcessing = 'false';

    } catch (e) {
      console.error(LOG, e);
      container.dataset.mermaidProcessing = 'false';
    }
  }

  function processCodeBlocks() {
    // 查找代码块 (支持 pre, code, 以及特定 data-test-id 属性)
    const codeEls = document.querySelectorAll('pre, code, [data-test-id="code-content"]');
    codeEls.forEach((codeEl) => {
      // 排除用户发送的消息：若处于用户消息容器内，则跳过不渲染
      if (codeEl.closest('.from-user-message-card-content, .from-user-container')) {
        return;
      }

      // 避免重复处理：如果 el 是 pre，且它包含 code 子元素，则忽略 pre 并仅处理 code 子元素
      if (codeEl.tagName.toLowerCase() === 'pre' && codeEl.querySelector('code')) {
        return;
      }

      const text = codeEl.textContent || '';
      // 检查语言标记
      const langClass = Array.from(codeEl.classList).find((c) => c.startsWith('language-'));
      if (langClass === 'language-mermaid') {
        renderBlock(codeEl, text);
        return;
      }
      // 内容检测
      if (isMermaidCode(text)) {
        renderBlock(codeEl, text);
      }
    });
  }

  // === 公开 API ===
  function init() {
    if (isInitialized) return;

    chrome.storage.sync.get({ mermaidPrefix: '' }, (res) => {
      userMermaidPrefix = res.mermaidPrefix || '';
    });
    chrome.storage.onChanged.addListener(handleStorageChange);

    processCodeBlocks();

    // 1. 每 2 秒进行一次轻量级的轮询处理，解决路由切换与流式打字结束后可能发生的事件丢失
    const pollTimer = setInterval(processCodeBlocks, 2000);

    // 2. 使用 MutationObserver 实时监听快速变动
    let debounceTimer;
    observer = new MutationObserver(() => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(processCodeBlocks, 800);
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });

    isInitialized = { pollTimer };
    console.log(LOG, '已启动');
  }

  function destroy() {
    if (observer) observer.disconnect();
    if (isInitialized && isInitialized.pollTimer) {
      clearInterval(isInitialized.pollTimer);
    }
    chrome.storage.onChanged.removeListener(handleStorageChange);
    observer = null;
    isInitialized = false;
  }

  return { init, destroy };
})();
