/**
 * Mermaid Studio - 图表深度净化与高清导出引擎 (studio/exporter.js)
 * 职责：
 * 1. 深度净化 Mermaid SVG（将 foreignObject 转为标准 text/tspan，彻底阻断 Canvas Tainted）
 * 2. 隔离外部画布 CSS 缩放/平移干扰，提取精确的几何基准尺寸与 ViewBox
 * 3. 2x 高清 Canvas 绘制、图片下载与直接复制到系统剪贴板 (ClipboardItem)
 */

(function () {
  'use strict';

  /**
   * 将行内 HTML 节点（如 text, sub, sup, b, i）递归解析转为 SVG <tspan>
   */
  function parseTextNodesToTspan(container, targetTspan) {
    container.childNodes.forEach(child => {
      if (child.nodeType === Node.TEXT_NODE) {
        const text = child.textContent;
        if (text) targetTspan.appendChild(document.createTextNode(text));
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        const tag = child.tagName.toLowerCase();
        if (tag === 'sub' || tag === 'sup' || tag === 'b' || tag === 'strong' || tag === 'i' || tag === 'em') {
          const innerTspan = document.createElementNS('http://www.w3.org/2000/svg', 'tspan');
          innerTspan.textContent = child.textContent;
          if (tag === 'sub') {
            innerTspan.setAttribute('baseline-shift', 'sub');
            innerTspan.setAttribute('font-size', '72%');
          } else if (tag === 'sup') {
            innerTspan.setAttribute('baseline-shift', 'super');
            innerTspan.setAttribute('font-size', '72%');
          } else if (tag === 'b' || tag === 'strong') {
            innerTspan.setAttribute('font-weight', 'bold');
          } else if (tag === 'i' || tag === 'em') {
            innerTspan.setAttribute('font-style', 'italic');
          }
          targetTspan.appendChild(innerTspan);
        } else {
          parseTextNodesToTspan(child, targetTspan);
        }
      }
    });
  }

  /**
   * 根据 HTML 内容与行高，在 textEl 下构建多行垂直居中的 <tspan>
   */
  function buildTspansForLines(htmlContent, centerX, centerY, fontSizeStr, textEl) {
    const rawLines = htmlContent
      .replace(/<\/?(div|p)[^>]*>/gi, '\n')
      .replace(/<br\s*[\/]?>/gi, '\n')
      .split('\n')
      .map(l => l.trim())
      .filter(Boolean);

    const lines = rawLines.length > 0 ? rawLines : [''];
    const lineCount = lines.length;
    const numFontSize = parseFloat(fontSizeStr) || 14;
    const lineHeight = Math.max(numFontSize * 1.35, 18);

    lines.forEach((lineHtml, lineIdx) => {
      const lineYOffset = (lineIdx - (lineCount - 1) / 2) * lineHeight;
      const outerTspan = document.createElementNS('http://www.w3.org/2000/svg', 'tspan');
      outerTspan.setAttribute('x', centerX.toFixed(2));
      outerTspan.setAttribute('y', (centerY + lineYOffset).toFixed(2));
      outerTspan.setAttribute('text-anchor', 'middle');
      outerTspan.setAttribute('dominant-baseline', 'central');

      const temp = document.createElement('div');
      temp.innerHTML = lineHtml;

      if (temp.childNodes.length === 0) {
        outerTspan.textContent = lineHtml;
      } else {
        parseTextNodesToTspan(temp, outerTspan);
      }
      textEl.appendChild(outerTspan);
    });
  }

  /**
   * 将克隆 SVG 内所有 foreignObject 转换为原生 SVG <text>，彻底杜绝 Canvas Tainted
   */
  function convertForeignObjectsToSvgText(svgRoot, origSvg, isDarkTheme) {
    if (!svgRoot || !origSvg) return;
    const origFos = Array.from(origSvg.querySelectorAll('foreignObject'));
    const cloneFos = Array.from(svgRoot.querySelectorAll('foreignObject'));

    cloneFos.forEach((cloneFo, idx) => {
      const origFo = origFos[idx] || cloneFo;
      const parent = cloneFo.parentNode;
      if (!parent) return;

      const attrX = cloneFo.getAttribute('x');
      const attrY = cloneFo.getAttribute('y');
      const attrW = cloneFo.getAttribute('width');
      const attrH = cloneFo.getAttribute('height');

      let foX = attrX !== null ? parseFloat(attrX) : 0;
      let foY = attrY !== null ? parseFloat(attrY) : 0;
      let foW = attrW !== null ? parseFloat(attrW) : 120;
      let foH = attrH !== null ? parseFloat(attrH) : 40;

      if ((foW <= 0 || foH <= 0 || isNaN(foX)) && origFo.getBBox) {
        try {
          const b = origFo.getBBox();
          if (b && b.width > 0 && b.height > 0) {
            foX = b.x;
            foY = b.y;
            foW = b.width;
            foH = b.height;
          }
        } catch (e) {}
      }

      const centerX = foX + foW / 2;
      const centerY = foY + foH / 2;

      const origDiv = origFo.querySelector('.nodeLabel') || origFo.querySelector('div') || origFo;
      let textColor = isDarkTheme ? '#f3f4f6' : '#1f2937';
      let fontSizeStr = '14px';
      let fontWeightStr = 'normal';
      let fontFamilyStr = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";

      try {
        const cs = window.getComputedStyle(origDiv);
        if (cs.color && cs.color !== 'rgba(0, 0, 0, 0)') textColor = cs.color;
        if (cs.fontSize) fontSizeStr = cs.fontSize;
        if (cs.fontWeight) fontWeightStr = cs.fontWeight;
        if (cs.fontFamily) fontFamilyStr = cs.fontFamily;
      } catch (e) {}

      const textEl = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      textEl.setAttribute('text-anchor', 'middle');
      textEl.setAttribute('dominant-baseline', 'central');
      textEl.setAttribute('fill', textColor);
      textEl.style.setProperty('fill', textColor, 'important');
      textEl.style.setProperty('font-size', fontSizeStr, 'important');
      textEl.style.setProperty('font-weight', fontWeightStr, 'important');
      textEl.style.setProperty('font-family', fontFamilyStr, 'important');

      if (cloneFo.closest('.edgeLabel, .edgeLabels')) {
        const bgStroke = isDarkTheme ? '#181825' : '#ffffff';
        textEl.setAttribute('paint-order', 'stroke fill');
        textEl.setAttribute('stroke', bgStroke);
        textEl.setAttribute('stroke-width', '4px');
        textEl.setAttribute('stroke-linejoin', 'round');
        textEl.setAttribute('stroke-linecap', 'round');
      } else {
        // 节点内文字必须显式声明 stroke 为 none，阻断从父级 <g> 容器继承边框描边导致文字发黑黏连
        textEl.setAttribute('stroke', 'none');
        textEl.style.setProperty('stroke', 'none', 'important');
        textEl.style.setProperty('stroke-width', '0', 'important');
      }

      const div = cloneFo.querySelector('div') || cloneFo;
      const htmlContent = div.innerHTML || div.textContent || '';
      buildTspansForLines(htmlContent, centerX, centerY, fontSizeStr, textEl);

      parent.replaceChild(textEl, cloneFo);
    });
  }

  /**
   * 精准提取 SVG 基准几何尺寸（不受画布 CSS 缩放/平移污染）
   */
  function getSvgBaseDimensions(svgEl) {
    let baseWidth = 800;
    let baseHeight = 600;
    let minX = 0;
    let minY = 0;

    const viewBoxAttr = svgEl.getAttribute('viewBox');
    if (viewBoxAttr) {
      const parts = viewBoxAttr.trim().split(/[\s,]+/).map(parseFloat);
      if (parts.length >= 4 && parts[2] > 0 && parts[3] > 0) {
        minX = parts[0];
        minY = parts[1];
        baseWidth = parts[2];
        baseHeight = parts[3];
        return { minX, minY, baseWidth, baseHeight };
      }
    }

    try {
      const b = svgEl.getBBox();
      if (b.width > 0 && b.height > 0) {
        minX = Math.floor(b.x - 8);
        minY = Math.floor(b.y - 8);
        baseWidth = Math.ceil(b.width + 16);
        baseHeight = Math.ceil(b.height + 16);
        return { minX, minY, baseWidth, baseHeight };
      }
    } catch (e) {}

    const w = parseFloat(svgEl.getAttribute('width'));
    const h = parseFloat(svgEl.getAttribute('height'));
    if (w > 0 && h > 0) {
      baseWidth = w;
      baseHeight = h;
    }
    return { minX, minY, baseWidth, baseHeight };
  }

  /**
   * 触发下载图片文件的轻量方法
   */
  function triggerDownload(hrefUrl, filename) {
    const a = document.createElement('a');
    a.href = hrefUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      if (hrefUrl.startsWith('blob:')) {
        URL.revokeObjectURL(hrefUrl);
      }
    }, 120);
  }

  /**
   * 将 SVG 深度净化并以指定缩放比绘制到 Canvas
   */
  function renderSvgToCanvas(svgEl, scaleFactor = 2.0, themeName = 'pure_white') {
    return new Promise((resolve, reject) => {
      try {
        const isDark = themeName === 'dark';
        const isPureWhite = themeName === 'pure_white';
        const svgClone = svgEl.cloneNode(true);
        const { minX, minY, baseWidth, baseHeight } = getSvgBaseDimensions(svgEl);

        // 如果是纯白学术主题，注入全局纯白样式层，彻底杜绝任何灰色底色
        if (isPureWhite) {
          const pureWhiteStyle = document.createElementNS('http://www.w3.org/2000/svg', 'style');
          pureWhiteStyle.textContent = `
            rect, circle, ellipse, polygon, path.basic, .node path, .label-container {
              fill: #ffffff !important;
              stroke: #1e293b !important;
            }
            .cluster rect, [id*="subgraph"] rect {
              fill: #ffffff !important;
              stroke: #475569 !important;
            }
            .edgePaths path, .flowchart-link {
              stroke: #1e293b !important;
            }
            marker path, .arrowheadPath {
              fill: #1e293b !important;
              stroke: #1e293b !important;
            }
            .edgeLabel, .edgeLabel rect, .labelBkg {
              fill: #ffffff !important;
              background-color: #ffffff !important;
            }
          `;
          svgClone.appendChild(pureWhiteStyle);
        }

        convertForeignObjectsToSvgText(svgClone, svgEl, isDark);

        svgClone.setAttribute('viewBox', `${minX} ${minY} ${baseWidth} ${baseHeight}`);
        svgClone.setAttribute('width', `${baseWidth}`);
        svgClone.setAttribute('height', `${baseHeight}`);
        svgClone.removeAttribute('style');

        if (!svgClone.getAttribute('xmlns')) {
          svgClone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        }
        if (!svgClone.getAttribute('xmlns:xlink')) {
          svgClone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
        }

        const serializer = new XMLSerializer();
        let svgStr = serializer.serializeToString(svgClone);
        if (!svgStr.includes('xmlns="http://www.w3.org/2000/svg"')) {
          svgStr = svgStr.replace(/^<svg/, '<svg xmlns="http://www.w3.org/2000/svg"');
        }

        const targetWidth = Math.round(baseWidth * scaleFactor);
        const targetHeight = Math.round(baseHeight * scaleFactor);

        const canvas = document.createElement('canvas');
        canvas.width = targetWidth;
        canvas.height = targetHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          return reject(new Error('无法初始化 Canvas 绘图上下文'));
        }

        const svgBlob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
        const blobUrl = URL.createObjectURL(svgBlob);
        const img = new Image();

        img.onload = () => {
          try {
            ctx.fillStyle = isDark ? '#181825' : '#ffffff';
            ctx.fillRect(0, 0, targetWidth, targetHeight);
            ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
            URL.revokeObjectURL(blobUrl);
            resolve({ canvas, targetWidth, targetHeight });
          } catch (err) {
            URL.revokeObjectURL(blobUrl);
            reject(err);
          }
        };

        img.onerror = () => {
          URL.revokeObjectURL(blobUrl);
          reject(new Error('SVG 图像加载解析失败'));
        };

        img.src = blobUrl;
      } catch (err) {
        reject(err);
      }
    });
  }

  /**
   * 直接复制 2x 超清 PNG 图片到剪贴板
   */
  async function copyPngToClipboard(svgEl, { scaleFactor = 2.0, themeName = 'pure_white', onProgress, onSuccess, onError } = {}) {
    if (typeof onProgress === 'function') onProgress();

    try {
      if (!navigator.clipboard || !window.ClipboardItem) {
        throw new Error('浏览器暂不支持写入剪贴板图片');
      }

      const { canvas } = await renderSvgToCanvas(svgEl, scaleFactor, themeName);

      canvas.toBlob(async (blob) => {
        if (!blob) {
          if (typeof onError === 'function') onError('生成 PNG 图像失败');
          return;
        }

        try {
          const item = new ClipboardItem({ 'image/png': blob });
          await navigator.clipboard.write([item]);
          if (typeof onSuccess === 'function') onSuccess();
        } catch (clipErr) {
          console.error('[Mermaid Exporter] 写入剪贴板失败:', clipErr);
          if (typeof onError === 'function') onError('写入剪贴板受阻，请重试');
        }
      }, 'image/png');
    } catch (err) {
      console.error('[Mermaid Exporter] copyPngToClipboard 异常:', err);
      if (typeof onError === 'function') onError(err.message || '未知错误');
    }
  }

  /**
   * 导出 2x 超清 PNG 图片文件
   */
  async function exportPngAtScale(svgEl, { scaleFactor = 2.0, themeName = 'pure_white', onProgress, onSuccess, onError } = {}) {
    if (typeof onProgress === 'function') onProgress();

    try {
      const { canvas } = await renderSvgToCanvas(svgEl, scaleFactor, themeName);
      const fileName = `mermaid-chart-${Date.now()}.png`;

      try {
        const dataUrl = canvas.toDataURL('image/png');
        triggerDownload(dataUrl, fileName);
        if (typeof onSuccess === 'function') onSuccess();
      } catch (dataUrlErr) {
        canvas.toBlob((blob) => {
          if (!blob) {
            if (typeof onError === 'function') onError('生成 PNG 图像失败');
            return;
          }
          const pngUrl = URL.createObjectURL(blob);
          triggerDownload(pngUrl, fileName);
          if (typeof onSuccess === 'function') onSuccess();
        }, 'image/png');
      }
    } catch (err) {
      console.error('[Mermaid Exporter] exportPngAtScale 异常:', err);
      if (typeof onError === 'function') onError(err.message || '未知错误');
    }
  }

  window.MermaidExporter = {
    renderSvgToCanvas,
    copyPngToClipboard,
    exportPngAtScale
  };
})();
