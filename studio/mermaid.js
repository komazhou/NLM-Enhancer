/**
 * Mermaid Studio Standalone Workbench (v1.9.3)
 * 职责：
 * 1. 独立画板实时解析并渲染 Mermaid 语法
 * 2. 视觉样式微调 (全局字体、阴影、布局引擎、线条走位)
 * 3. 常见图表预设模版快速切换与公式符号指南
 * 4. 画布平移、自由缩放与重置视角
 * 5. 高清 2x PNG 导出、SVG 导出与源码剪贴板复制
 */

(function () {
  'use strict';

  // DOM 元素引用
  const codeInput = document.getElementById('mermaidCodeInput');
  const previewViewport = document.getElementById('previewViewport');
  const diagramCanvas = document.getElementById('diagramCanvas');
  const diagramTarget = document.getElementById('diagramTarget');
  const errorBanner = document.getElementById('errorBanner');
  const errorMsgText = document.getElementById('errorMsgText');
  const editorStatus = document.getElementById('editorStatus');
  const templateSelect = document.getElementById('templateSelect');
  const themeSelect = document.getElementById('themeSelect');
  const zoomLevelText = document.getElementById('zoomLevelText');
  const toast = document.getElementById('toast');
  const paneResizer = document.getElementById('paneResizer');
  const editorPane = document.querySelector('.editor-pane');

  // 微调控制器
  const fontSelect = document.getElementById('fontSelect');
  const shadowSelect = document.getElementById('shadowSelect');
  const rendererSelect = document.getElementById('rendererSelect');
  const curveSelect = document.getElementById('curveSelect');
  const btnToggleGuide = document.getElementById('btnToggleGuide');
  const btnCloseGuide = document.getElementById('btnCloseGuide');
  const formulaGuidePanel = document.getElementById('formulaGuidePanel');

  // 画布变换状态
  let scale = 1.0;
  let translateX = 0;
  let translateY = 0;
  let isPanning = false;
  let startX = 0;
  let startY = 0;
  let renderDebounceTimer = null;
  let currentTheme = 'pure_white';
  let isUpdatingConfig = false;

  // 模版预设字典引用 (解耦至 presets.js)
  const PRESETS = window.MERMAID_STUDIO_PRESETS || {};

  /**
   * 解析代码中的 frontmatter config (字体、阴影、渲染引擎、线条)
   */
  function parseMermaidConfig(code) {
    const result = {
      fontFamily: "SimSun, 'Times New Roman', serif",
      dropShadow: "none",
      defaultRenderer: "elk",
      curve: "stepBefore"
    };

    if (!code) return result;

    const fontMatch = code.match(/fontFamily:\s*["']?([^"'\r\n]+)["']?/i);
    if (fontMatch) {
      const found = fontMatch[1].trim();
      if (found.includes('Times')) {
        result.fontFamily = "SimSun, 'Times New Roman', serif";
      } else if (found.includes('SimHei') || (found.includes('Arial') && !found.includes('Times'))) {
        result.fontFamily = "SimHei, Arial, sans-serif";
      } else if (found.includes('YaHei')) {
        result.fontFamily = "'Microsoft YaHei', sans-serif";
      } else if (found.includes('SimSun') || found.includes('Songti') || found.includes('serif')) {
        result.fontFamily = "SimSun, serif";
      }
    }

    const shadowMatch = code.match(/dropShadow:\s*([a-zA-Z0-9_\-]+)/i);
    if (shadowMatch) {
      const s = shadowMatch[1].trim().toLowerCase();
      result.dropShadow = (s === 'true' || s === '1') ? 'true' : 'none';
    }

    const rendererMatch = code.match(/defaultRenderer:\s*([a-zA-Z0-9_\-]+)/i);
    if (rendererMatch) {
      result.defaultRenderer = rendererMatch[1].trim().toLowerCase() === 'dagre' ? 'dagre' : 'elk';
    }

    const curveMatch = code.match(/curve:\s*([a-zA-Z0-9_\-]+)/i);
    if (curveMatch) {
      result.curve = curveMatch[1].trim();
    }

    return result;
  }

  /**
   * 将当前视觉微调选项写回到代码 frontmatter 中
   */
  function updateMermaidConfigInCode(code, { fontFamily, dropShadow, defaultRenderer, curve }) {
    const cleanFont = (fontFamily || "SimSun, 'Times New Roman', serif").replace(/["']/g, '');
    const frontmatter = [
      '---',
      'config:',
      '  themeVariables:',
      `    fontFamily: "${cleanFont}"`,
      `    dropShadow: ${dropShadow || 'none'}`,
      '  flowchart:',
      `    defaultRenderer: ${defaultRenderer || 'elk'}`,
      `    curve: ${curve || 'stepBefore'}`,
      '    htmlLabels: true',
      '---'
    ].join('\n');

    let trimmed = (code || '').trim();

    if (trimmed.startsWith('---')) {
      const endIdx = trimmed.indexOf('---', 3);
      if (endIdx !== -1) {
        const rest = trimmed.slice(endIdx + 3).replace(/^[\r\n]+/, '');
        return frontmatter + '\n' + rest;
      }
    }

    const initMatch = trimmed.match(/^%%\{init:[\s\S]*?\}%%\s*/i);
    if (initMatch) {
      const rest = trimmed.slice(initMatch[0].length);
      return frontmatter + '\n' + rest;
    }

    return frontmatter + '\n' + trimmed;
  }

  /**
   * 同步微调选择器状态
   */
  function syncTunerFromCode(code) {
    if (isUpdatingConfig) return;
    const cfg = parseMermaidConfig(code);
    if (fontSelect && fontSelect.value !== cfg.fontFamily) fontSelect.value = cfg.fontFamily;
    if (shadowSelect && shadowSelect.value !== cfg.dropShadow) shadowSelect.value = cfg.dropShadow;
    if (rendererSelect && rendererSelect.value !== cfg.defaultRenderer) rendererSelect.value = cfg.defaultRenderer;
    if (curveSelect && curveSelect.value !== cfg.curve) curveSelect.value = cfg.curve;
  }

  /**
   * 当微调选择器改变时更新代码
   */
  function onTunerChange() {
    isUpdatingConfig = true;
    const cfg = {
      fontFamily: fontSelect.value,
      dropShadow: shadowSelect.value,
      defaultRenderer: rendererSelect.value,
      curve: curveSelect.value
    };
    codeInput.value = updateMermaidConfigInCode(codeInput.value, cfg);
    scheduleRender();
    isUpdatingConfig = false;
  }

  /**
   * 初始化 Mermaid 引擎并挂载主题配置
   */
  function initMermaid(themeName) {
    if (typeof mermaid === 'undefined') return;
    try {
      const theme = themeName || 'pure_white';
      if (theme === 'pure_white') {
        mermaid.initialize({
          startOnLoad: false,
          theme: 'base',
          securityLevel: 'loose',
          fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
          themeVariables: {
            primaryColor: '#ffffff',
            primaryBorderColor: '#1e293b',
            primaryTextColor: '#0f172a',
            secondaryColor: '#ffffff',
            secondaryBorderColor: '#1e293b',
            secondaryTextColor: '#0f172a',
            tertiaryColor: '#ffffff',
            tertiaryBorderColor: '#1e293b',
            tertiaryTextColor: '#0f172a',
            background: '#ffffff',
            mainBkg: '#ffffff',
            nodeBorder: '#1e293b',
            nodeTextColor: '#0f172a',
            lineColor: '#1e293b',
            arrowheadColor: '#1e293b',
            clusterBkg: '#ffffff',
            clusterBorder: '#475569',
            edgeLabelBackground: '#ffffff'
          }
        });
      } else {
        mermaid.initialize({
          startOnLoad: false,
          theme: theme,
          securityLevel: 'loose',
          fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
        });
      }
    } catch (e) {
      console.warn('[Studio] mermaid init warn:', e);
    }
  }

  function updateBodyThemeClass(theme) {
    document.body.classList.remove('theme-pure-white', 'theme-dark');
    if (theme === 'pure_white') {
      document.body.classList.add('theme-pure-white');
    } else if (theme === 'dark') {
      document.body.classList.add('theme-dark');
    }
  }

  /**
   * 提炼友好的语法错误信息 (提取行号与关键原因)
   */
  function formatErrorSummary(rawMsg) {
    if (!rawMsg) return '图表语法解析异常';
    const lineMatch = rawMsg.match(/Parse error on line (\d+)/i) || rawMsg.match(/line (\d+)/i);
    const linePrefix = lineMatch ? `第 ${lineMatch[1]} 行: ` : '';
    const cleanLines = rawMsg.split('\n')
      .map(s => s.trim())
      .filter(s => s && !s.startsWith('---') && !s.includes('mermaid version') && !s.includes('^'));
    return linePrefix + (cleanLines.slice(0, 2).join('；') || '请检查节点的开闭括号或连线语法');
  }

  /**
   * 执行语法解析与 SVG 渲染 (纯净原生渲染 + 错误孤儿节点单点清理)
   */
  async function renderDiagram() {
    const code = (codeInput.value || '').trim();
    if (!code) {
      diagramTarget.innerHTML = '';
      hideError();
      updateStatus('等待输入...');
      return;
    }

    updateStatus('正在渲染...');
    const renderId = 'studio_svg_' + Date.now();

    try {
      const { svg } = await mermaid.render(renderId, code);
      diagramTarget.innerHTML = svg;
      hideError();
      updateStatus('✓ 渲染完成');
      syncTunerFromCode(code);

      try {
        localStorage.setItem('nlm_mermaid_studio_code', code);
      } catch (err) {}
    } catch (err) {
      // 语法错误时立即单点清理 Mermaid 残留在 body 上的临时错误容器，杜绝视口被挤压
      const orphan = document.getElementById('d' + renderId);
      if (orphan) orphan.remove();
      document.querySelectorAll('body > [id^="dstudio_svg_"]').forEach(el => {
        try { el.remove(); } catch (e) {}
      });

      const rawMsg = err.message || String(err);
      showError(formatErrorSummary(rawMsg));
      updateStatus('❌ 语法错误');
    }
  }

  function scheduleRender() {
    clearTimeout(renderDebounceTimer);
    renderDebounceTimer = setTimeout(renderDiagram, 280);
  }

  function updateStatus(text) {
    if (editorStatus) editorStatus.textContent = text;
  }

  function showError(msg) {
    if (!errorBanner) return;
    errorMsgText.textContent = msg;
    errorBanner.style.display = 'flex';
  }

  function hideError() {
    if (errorBanner) errorBanner.style.display = 'none';
  }

  /**
   * 画布变换更新
   */
  function applyTransform() {
    if (diagramCanvas) {
      diagramCanvas.style.transform = `translate(${translateX}px, ${translateY}px) scale(${scale})`;
    }
    if (zoomLevelText) {
      zoomLevelText.textContent = `${Math.round(scale * 100)}%`;
    }
  }

  function zoomBy(delta, clientX, clientY) {
    const prevScale = scale;
    const nextScale = Math.min(Math.max(scale + delta, 0.2), 4.0);
    if (nextScale === prevScale) return;

    if (clientX !== undefined && clientY !== undefined && previewViewport) {
      const rect = previewViewport.getBoundingClientRect();
      const offsetX = clientX - rect.left - rect.width / 2;
      const offsetY = clientY - rect.top - rect.height / 2;
      translateX -= (offsetX - translateX) * (nextScale / prevScale - 1);
      translateY -= (offsetY - translateY) * (nextScale / prevScale - 1);
    }

    scale = nextScale;
    applyTransform();
  }

  function resetZoom() {
    scale = 1.0;
    translateX = 0;
    translateY = 0;
    applyTransform();
  }

  /**
   * 绑定画布鼠标拖拽平移与滚轮交互
   */
  function bindCanvasNavigation() {
    if (!previewViewport) return;

    previewViewport.addEventListener('wheel', (e) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.15 : -0.15;
      zoomBy(delta, e.clientX, e.clientY);
    }, { passive: false });

    previewViewport.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      isPanning = true;
      startX = e.clientX - translateX;
      startY = e.clientY - translateY;
    });

    window.addEventListener('mousemove', (e) => {
      if (!isPanning) return;
      translateX = e.clientX - startX;
      translateY = e.clientY - startY;
      applyTransform();
    });

    window.addEventListener('mouseup', () => {
      isPanning = false;
    });

    document.getElementById('btnZoomIn')?.addEventListener('click', () => zoomBy(0.2));
    document.getElementById('btnZoomOut')?.addEventListener('click', () => zoomBy(-0.2));
    document.getElementById('btnZoomReset')?.addEventListener('click', resetZoom);
  }

  /**
   * 左右分栏拖拽调整宽度
   */
  function bindPaneResizer() {
    if (!paneResizer || !editorPane) return;
    let isResizing = false;

    paneResizer.addEventListener('mousedown', (e) => {
      isResizing = true;
      paneResizer.classList.add('resizing');
      document.body.style.cursor = 'col-resize';
      e.preventDefault();
    });

    window.addEventListener('mousemove', (e) => {
      if (!isResizing) return;
      const newWidth = Math.min(Math.max(e.clientX, 300), 850);
      editorPane.style.width = `${newWidth}px`;
    });

    window.addEventListener('mouseup', () => {
      if (isResizing) {
        isResizing = false;
        paneResizer.classList.remove('resizing');
        document.body.style.cursor = '';
      }
    });
  }

  /**
   * Toast 轻提示通知
   */
  function showToast(msg) {
    if (!toast) return;
    toast.textContent = msg;
    toast.style.display = 'block';
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => {
      toast.style.display = 'none';
    }, 2000);
  }

  /**
   * 导出与剪贴板操作
   */
  function bindExportActions() {
    document.getElementById('btnCopyCode')?.addEventListener('click', () => {
      const code = codeInput.value;
      if (!code) return;
      navigator.clipboard.writeText(code).then(() => showToast('✓ 已复制 Mermaid 源码'));
    });

    document.getElementById('btnCopySvg')?.addEventListener('click', () => {
      const svg = diagramTarget.querySelector('svg');
      if (!svg) { showToast('⚠️ 暂无可复制的图表'); return; }
      const svgData = new XMLSerializer().serializeToString(svg);
      navigator.clipboard.writeText(svgData).then(() => showToast('✓ 已复制 SVG 矢量代码'));
    });

    document.getElementById('btnCopyPng')?.addEventListener('click', handleCopyPng);

    document.getElementById('btnExportSvg')?.addEventListener('click', () => {
      const svg = diagramTarget.querySelector('svg');
      if (!svg) { showToast('⚠️ 暂无可导出的图表'); return; }
      const svgClone = svg.cloneNode(true);
      if (currentTheme === 'pure_white') {
        const pureWhiteStyle = document.createElementNS('http://www.w3.org/2000/svg', 'style');
        pureWhiteStyle.textContent = `
          rect, circle, ellipse, polygon, path.basic, .node path, .label-container { fill: #ffffff !important; stroke: #1e293b !important; }
          .cluster rect, [id*="subgraph"] rect { fill: #ffffff !important; stroke: #475569 !important; }
          .edgePaths path, .flowchart-link { stroke: #1e293b !important; }
          marker path, .arrowheadPath { fill: #1e293b !important; stroke: #1e293b !important; }
          .edgeLabel, .edgeLabel rect, .labelBkg { fill: #ffffff !important; background-color: #ffffff !important; }
        `;
        svgClone.appendChild(pureWhiteStyle);
      }
      if (!svgClone.getAttribute('xmlns')) {
        svgClone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      }
      if (!svgClone.getAttribute('xmlns:xlink')) {
        svgClone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
      }
      const svgData = new XMLSerializer().serializeToString(svgClone);
      const blob = new Blob([svgData], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `mermaid-diagram-${Date.now()}.svg`;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }, 100);
      showToast('✓ 已下载 SVG 文件');
    });

    document.getElementById('btnExportPng')?.addEventListener('click', handleExportPng);

    document.getElementById('btnClearCode')?.addEventListener('click', () => {
      codeInput.value = '';
      scheduleRender();
    });

    document.getElementById('btnFormatCode')?.addEventListener('click', formatCodeIndent);
  }

  function formatCodeIndent() {
    const lines = codeInput.value.split('\n');
    let indent = 0;
    const formatted = lines.map(line => {
      const trimmed = line.trim();
      if (!trimmed) return '';
      if (trimmed.startsWith('end') || trimmed === '}') {
        indent = Math.max(0, indent - 1);
      }
      const pad = '  '.repeat(indent);
      if (trimmed.startsWith('subgraph') || trimmed.endsWith('{')) {
        indent++;
      }
      return pad + trimmed;
    }).join('\n');
    codeInput.value = formatted;
    scheduleRender();
    showToast('✓ 代码已整理对齐');
  }

  /**
   * 触发复制高清 PNG 协调器
   */
  async function handleCopyPng() {
    const svg = diagramTarget.querySelector('svg');
    if (!svg) { showToast('⚠️ 暂无可复制的图表'); return; }

    const copyBtn = document.getElementById('btnCopyPng');
    const origHtml = copyBtn ? copyBtn.innerHTML : '';

    await window.MermaidExporter.copyPngToClipboard(svg, {
      scaleFactor: 2.0,
      themeName: currentTheme,
      onProgress: () => {
        if (copyBtn) {
          copyBtn.disabled = true;
          copyBtn.style.opacity = '0.7';
          const span = copyBtn.querySelector('span');
          if (span) span.textContent = '正在复制...';
        }
      },
      onSuccess: () => {
        if (copyBtn) {
          const span = copyBtn.querySelector('span');
          if (span) span.textContent = '✓ 已复制';
          setTimeout(() => {
            copyBtn.disabled = false;
            copyBtn.style.opacity = '';
            copyBtn.innerHTML = origHtml;
          }, 1500);
        }
        showToast('✓ 高清 PNG 已复制到剪贴板');
      },
      onError: (msg) => {
        if (copyBtn) {
          copyBtn.disabled = false;
          copyBtn.style.opacity = '';
          copyBtn.innerHTML = origHtml;
        }
        showToast('⚠️ 复制失败: ' + msg);
      }
    });
  }

  /**
   * 触发导出高清 PNG 协调器
   */
  async function handleExportPng() {
    const svg = diagramTarget.querySelector('svg');
    if (!svg) { showToast('⚠️ 暂无可导出的图表'); return; }

    const exportBtn = document.getElementById('btnExportPng');
    const origHtml = exportBtn ? exportBtn.innerHTML : '';

    await window.MermaidExporter.exportPngAtScale(svg, {
      scaleFactor: 2.0,
      themeName: currentTheme,
      onProgress: () => {
        if (exportBtn) {
          exportBtn.disabled = true;
          exportBtn.style.opacity = '0.7';
          const span = exportBtn.querySelector('span');
          if (span) span.textContent = '正在生成...';
        }
      },
      onSuccess: () => {
        if (exportBtn) {
          exportBtn.disabled = false;
          exportBtn.style.opacity = '';
          exportBtn.innerHTML = origHtml;
        }
        showToast('✓ 高清 PNG 已下载');
      },
      onError: (msg) => {
        if (exportBtn) {
          exportBtn.disabled = false;
          exportBtn.style.opacity = '';
          exportBtn.innerHTML = origHtml;
        }
        showToast('⚠️ 导出出错: ' + msg);
      }
    });
  }

  /**
   * 模板与主题切换
   */
  function bindSelectors() {
    if (templateSelect) {
      templateSelect.addEventListener('change', () => {
        const val = templateSelect.value;
        if (PRESETS[val]) {
          codeInput.value = PRESETS[val];
          resetZoom();
          scheduleRender();
        }
      });
    }

    if (themeSelect) {
      themeSelect.addEventListener('change', () => {
        currentTheme = themeSelect.value;
        try { localStorage.setItem('nlm_mermaid_studio_theme', currentTheme); } catch (e) {}
        updateBodyThemeClass(currentTheme);
        initMermaid(currentTheme);
        renderDiagram();
      });
    }

    [fontSelect, shadowSelect, rendererSelect, curveSelect].forEach(sel => {
      sel?.addEventListener('change', onTunerChange);
    });

    btnToggleGuide?.addEventListener('click', () => {
      if (formulaGuidePanel) {
        const isHidden = formulaGuidePanel.style.display === 'none';
        formulaGuidePanel.style.display = isHidden ? 'block' : 'none';
      }
    });

    btnCloseGuide?.addEventListener('click', () => {
      if (formulaGuidePanel) formulaGuidePanel.style.display = 'none';
    });

    // 复制上下标代码片段
    document.querySelectorAll('.copy-snippet-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const text = btn.dataset.copy;
        if (text) {
          navigator.clipboard.writeText(text).then(() => showToast(`✓ 已复制: ${text}`));
        }
      });
    });

    // 希腊字母与特殊符号点击直接插入光标处
    document.querySelectorAll('.symbol-chip').forEach(chip => {
      chip.addEventListener('click', () => {
        const sym = chip.dataset.sym;
        if (!sym) return;
        insertTextAtCursor(sym);
        navigator.clipboard.writeText(sym);
        showToast(`✓ 已插入符号: ${sym}`);
      });
    });
  }

  function insertTextAtCursor(text) {
    const start = codeInput.selectionStart;
    const end = codeInput.selectionEnd;
    codeInput.value = codeInput.value.substring(0, start) + text + codeInput.value.substring(end);
    codeInput.selectionStart = codeInput.selectionEnd = start + text.length;
    codeInput.focus();
    scheduleRender();
  }

  /**
   * 初始化数据读取与启动
   */
  function init() {
    const cachedTheme = localStorage.getItem('nlm_mermaid_studio_theme') || 'pure_white';
    currentTheme = cachedTheme;
    if (themeSelect) themeSelect.value = currentTheme;
    updateBodyThemeClass(currentTheme);
    initMermaid(currentTheme);
    bindCanvasNavigation();
    bindPaneResizer();
    bindExportActions();
    bindSelectors();

    codeInput.addEventListener('input', () => {
      scheduleRender();
    });

    codeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') {
        e.preventDefault();
        const start = codeInput.selectionStart;
        const end = codeInput.selectionEnd;
        codeInput.value = codeInput.value.substring(0, start) + '  ' + codeInput.value.substring(end);
        codeInput.selectionStart = codeInput.selectionEnd = start + 2;
        scheduleRender();
      }
    });

    const params = new URLSearchParams(window.location.search);
    const queryCode = params.get('code');
    if (queryCode) {
      codeInput.value = queryCode;
    } else {
      const cached = localStorage.getItem('nlm_mermaid_studio_code');
      codeInput.value = cached || PRESETS.visio_flowchart;
    }

    renderDiagram();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
