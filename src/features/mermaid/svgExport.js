/**
 * NLM Enhancer - Mermaid SVG 专利级清洗与高清导出引擎
 * 负责纯白黑线矢量清洗、foreignObject 转原生 SVG <text>（杜绝画布污染）、
 * 坐标系与 ViewBox 紧凑校准、Canvas 高清渲染、PNG 复制与下载
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.SvgExport = (() => {
  const LOG = '[NLM SvgExport]';

  if (window.self !== window.top) {
    return {};
  }

  /**
   * 专利级 SVG 深度清洗：
   * 1. 彻底去除所有子图/节点灰底
   * 2. 在所有连线文字 (edgeLabel) 后方自动补足纯白背景遮挡框，实现 Visio 级连线断开效果
   * 3. 清除非业务辅助线条与杂质
   */
  function cleanPatentSvg(svgEl, customFontFamily = null, allowShadow = false) {
    if (!svgEl) return;
    try {
      const font = customFontFamily || 'SimSun, "Songti SC", serif';

      svgEl.removeAttribute('style');
      svgEl.style.backgroundColor = '#ffffff';
      svgEl.style.boxShadow = 'none';
      svgEl.style.borderRadius = '0';
      svgEl.style.border = 'none';
      svgEl.style.outline = 'none';

      svgEl.querySelectorAll('defs rect, clipPath rect, mask rect, pattern rect').forEach(r => {
        r.removeAttribute('stroke');
        r.removeAttribute('style');
        r.style.stroke = 'none';
        r.style.fill = 'none';
      });

      svgEl.querySelectorAll('rect, polygon, circle, ellipse').forEach(el => {
        if (el.closest('.edgeLabels') || el.closest('.edgeLabel') || el.classList.contains('labelBkg') || el.closest('.edge-label-container') || el.classList.contains('edge-label-bg')) {
          el.setAttribute('fill', '#ffffff');
          el.setAttribute('stroke', 'none');
          el.style.setProperty('fill', '#ffffff', 'important');
          el.style.setProperty('stroke', 'none', 'important');
          el.style.setProperty('fill-opacity', '1', 'important');
          return;
        }

        if (el.closest('.node') || el.closest('.cluster') || el.closest('[id*="subgraph"]') || el.closest('[class*="cluster"]') || el.classList.contains('outer') || el.classList.contains('inner') || el.classList.contains('basic')) {
          el.setAttribute('fill', '#ffffff');
          el.setAttribute('stroke', '#000000');
          el.setAttribute('stroke-width', '1.5');
          el.style.setProperty('fill', '#ffffff', 'important');
          el.style.setProperty('fill-opacity', '1', 'important');
          el.style.setProperty('stroke', '#000000', 'important');
          el.style.setProperty('stroke-width', '1.5px', 'important');
          el.style.setProperty('stroke-dasharray', 'none', 'important');
        } else {
          el.removeAttribute('stroke');
          el.style.setProperty('stroke', 'none', 'important');
        }
      });

      svgEl.querySelectorAll('.edgePaths path, .flowchart-link, path.path').forEach(p => {
        if (!p.closest('marker')) {
          p.setAttribute('stroke', '#000000');
          p.setAttribute('stroke-width', '1.5');
          p.style.setProperty('stroke', '#000000', 'important');
          p.style.setProperty('stroke-width', '1.5px', 'important');
          p.style.setProperty('fill', 'none', 'important');
        }
      });

      svgEl.querySelectorAll('marker path, .arrowheadPath').forEach(m => {
        m.setAttribute('fill', '#000000');
        m.setAttribute('stroke', '#000000');
        m.style.setProperty('fill', '#000000', 'important');
        m.style.setProperty('stroke', '#000000', 'important');
      });

      svgEl.querySelectorAll('.edgeLabel, .edgeLabels g').forEach(edgeLabelG => {
        const textEl = edgeLabelG.querySelector('text');
        if (textEl) {
          let bgRect = edgeLabelG.querySelector('rect.edge-label-bg');
          if (!bgRect) {
            bgRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
            bgRect.setAttribute('class', 'edge-label-bg');
            edgeLabelG.insertBefore(bgRect, textEl);
          }
          try {
            const tb = textEl.getBBox();
            if (tb.width > 0 && tb.height > 0) {
              const padX = 6;
              const padY = 3;
              bgRect.setAttribute('x', tb.x - padX);
              bgRect.setAttribute('y', tb.y - padY);
              bgRect.setAttribute('width', tb.width + padX * 2);
              bgRect.setAttribute('height', tb.height + padY * 2);
              bgRect.setAttribute('fill', '#ffffff');
              bgRect.setAttribute('stroke', 'none');
              bgRect.style.setProperty('fill', '#ffffff', 'important');
              bgRect.style.setProperty('stroke', 'none', 'important');
              bgRect.style.setProperty('fill-opacity', '1', 'important');
            }
          } catch (e) {}
        }
      });

      svgEl.querySelectorAll('text, tspan, .nodeLabel, .label, p, span, div, sub, sup').forEach(t => {
        t.setAttribute('fill', '#000000');
        t.style.setProperty('fill', '#000000', 'important');
        t.style.setProperty('color', '#000000', 'important');
        if (!t.closest('.katex, math, mjx-container')) {
          t.style.setProperty('font-family', font, 'important');
        }
      });

      if (allowShadow) {
        svgEl.querySelectorAll('.node rect, .node polygon, .node circle, .node ellipse, .node path, .node .label-container').forEach(el => {
          el.style.setProperty('filter', 'drop-shadow(3px 4px 3.5px rgba(0, 0, 0, 0.28))', 'important');
        });
      } else {
        svgEl.querySelectorAll('*[filter]').forEach(el => {
          el.removeAttribute('filter');
          el.style.filter = 'none';
        });
      }

      let overrideStyle = svgEl.querySelector('style#nlm-patent-override');
      if (!overrideStyle) {
        overrideStyle = document.createElementNS('http://www.w3.org/2000/svg', 'style');
        overrideStyle.id = 'nlm-patent-override';
        svgEl.appendChild(overrideStyle);
      }
      overrideStyle.textContent = `
        svg { background-color: #ffffff !important; background: #ffffff !important; box-shadow: none !important; border: none !important; border-radius: 0 !important; }
        .cluster rect, .cluster polygon, .cluster path, [id*="subgraph"] rect, [class*="cluster"] rect {
          fill: #ffffff !important;
          fill-opacity: 1 !important;
          stroke: #000000 !important;
          stroke-width: 1.5px !important;
        }
        .node rect, .node polygon, .node circle, .node path, .node .label-container {
          fill: #ffffff !important;
          fill-opacity: 1 !important;
          stroke: #000000 !important;
          stroke-width: 1.5px !important;
          ${allowShadow ? 'filter: drop-shadow(3px 4px 3.5px rgba(0, 0, 0, 0.28)) !important;' : 'filter: none !important;'}
        }
        .edgePaths path {
          stroke: #000000 !important;
          stroke-width: 1.5px !important;
          fill: none !important;
        }
        .edgeLabels rect, .edgeLabel rect, .labelBkg, rect.edge-label-bg {
          fill: #ffffff !important;
          stroke: none !important;
          opacity: 1 !important;
        }
        .edgeLabel text, .edgeLabels text {
          paint-order: stroke fill !important;
          stroke: #ffffff !important;
          stroke-width: 4px !important;
          stroke-linejoin: round !important;
          stroke-linecap: round !important;
          fill: #000000 !important;
        }
        marker path, .arrowheadPath {
          fill: #000000 !important;
          stroke: #000000 !important;
        }
        text, tspan, .nodeLabel, .label, p, span, div {
          fill: #000000 !important;
          color: #000000 !important;
        }
        .nodeLabel sub, .nodeLabel sup, sub, sup {
          font-size: 0.78em !important;
          line-height: 1 !important;
          font-family: inherit;
        }
        sub { vertical-align: sub !important; }
        sup { vertical-align: super !important; }
      `;
    } catch (e) {
      console.warn(LOG, 'cleanPatentSvg error:', e);
    }
  }

  /**
   * 将克隆 SVG 内的所有 HTML foreignObject 标签转为原生 SVG <text> 与 <tspan>
   */
  function convertForeignObjectsToSvgText(svgRoot) {
    if (!svgRoot) return;
    const foreignObjects = Array.from(svgRoot.querySelectorAll('foreignObject'));
    foreignObjects.forEach(fo => {
      const parent = fo.parentNode;
      if (!parent) return;

      const foW = parseFloat(fo.getAttribute('width')) || 120;
      const foH = parseFloat(fo.getAttribute('height')) || 40;
      const foX = parseFloat(fo.getAttribute('x')) || 0;
      const foY = parseFloat(fo.getAttribute('y')) || 0;

      const centerX = foX + foW / 2;
      const centerY = foY + foH / 2;

      const div = fo.querySelector('div') || fo;
      const htmlContent = div.innerHTML || div.textContent || '';

      const textEl = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      textEl.setAttribute('text-anchor', 'middle');
      textEl.setAttribute('dominant-baseline', 'central');
      textEl.setAttribute('fill', '#000000');
      textEl.style.setProperty('fill', '#000000', 'important');
      textEl.style.setProperty('font-size', '14px', 'important');
      textEl.style.setProperty('font-family', 'var(--nlm-mermaid-font, "SimSun", "Songti SC", serif)', 'important');

      const rawLines = htmlContent
        .replace(/<br\s*[\/]?>/gi, '\n')
        .split('\n')
        .map(l => l.trim())
        .filter(Boolean);

      const lines = rawLines.length > 0 ? rawLines : [div.textContent.trim() || ''];
      const lineCount = lines.length;
      const lineHeight = 19;

      lines.forEach((lineHtml, lineIdx) => {
        const lineYOffset = (lineIdx - (lineCount - 1) / 2) * lineHeight;

        const outerTspan = document.createElementNS('http://www.w3.org/2000/svg', 'tspan');
        outerTspan.setAttribute('x', `${centerX.toFixed(2)}`);
        outerTspan.setAttribute('y', `${(centerY + lineYOffset).toFixed(2)}`);
        outerTspan.setAttribute('text-anchor', 'middle');
        outerTspan.setAttribute('dominant-baseline', 'central');

        const temp = document.createElement('div');
        temp.innerHTML = lineHtml;

        if (temp.childNodes.length === 0) {
          outerTspan.textContent = lineHtml;
        } else {
          function parseChildNodes(container, targetTspan) {
            container.childNodes.forEach(child => {
              if (child.nodeType === Node.TEXT_NODE) {
                const text = child.textContent;
                if (text) targetTspan.appendChild(document.createTextNode(text));
              } else if (child.nodeType === Node.ELEMENT_NODE) {
                const tag = child.tagName.toLowerCase();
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
              }
            });
          }
          parseChildNodes(temp, outerTspan);
        }

        textEl.appendChild(outerTspan);
      });

      parent.replaceChild(textEl, fo);
    });
  }

  /**
   * 基于 SVG 容器自身 getBBox 进行紧致 ViewBox 校准
   */
  function calibrateSvgViewBox(svgEl, pad = 8) {
    if (!svgEl) return { vx: 0, vy: 0, vw: 800, vh: 600 };
    let vx = 0, vy = 0, vw = 800, vh = 600;

    try {
      const rootBbox = svgEl.getBBox ? svgEl.getBBox() : { x: 0, y: 0, width: 800, height: 600 };
      vx = Math.floor(rootBbox.x - pad);
      vy = Math.floor(rootBbox.y - pad);
      vw = Math.ceil(rootBbox.width + pad * 2);
      vh = Math.ceil(rootBbox.height + pad * 2);
    } catch (e) {
      const vbAttr = svgEl.getAttribute('viewBox');
      if (vbAttr) {
        const p = vbAttr.trim().split(/[\s,]+/);
        if (p.length >= 4) {
          vx = parseFloat(p[0]) || 0;
          vy = parseFloat(p[1]) || 0;
          vw = parseFloat(p[2]) || 800;
          vh = parseFloat(p[3]) || 600;
        }
      }
    }

    svgEl.setAttribute('viewBox', `${vx} ${vy} ${vw} ${vh}`);
    svgEl.setAttribute('width', `${vw}`);
    svgEl.setAttribute('height', `${vh}`);
    svgEl.style.setProperty('width', `${vw}px`, 'important');
    svgEl.style.setProperty('height', `${vh}px`, 'important');
    svgEl.style.setProperty('max-width', 'none', 'important');
    svgEl.style.setProperty('max-height', 'none', 'important');
    svgEl.style.setProperty('overflow', 'visible', 'important');
    return { vx, vy, vw, vh };
  }

  /**
   * 将 SVG 生成高清纯白 2x PNG 图片 Blob
   */
  function generateSvgPngBlob(svgEl) {
    return new Promise((resolve, reject) => {
      try {
        if (!svgEl) return reject(new Error('未找到有效的 SVG 元素'));
        cleanPatentSvg(svgEl);

        const dimensions = calibrateSvgViewBox(svgEl, 8) || { vx: 0, vy: 0, vw: 800, vh: 600 };
        const { vx, vy, vw, vh } = dimensions;

        const cloned = svgEl.cloneNode(true);
        cleanPatentSvg(cloned);
        convertForeignObjectsToSvgText(cloned);

        cloned.setAttribute('viewBox', `${vx} ${vy} ${vw} ${vh}`);
        cloned.setAttribute('width', `${vw}`);
        cloned.setAttribute('height', `${vh}`);
        cloned.removeAttribute('style');
        cloned.style.backgroundColor = '#ffffff';
        cloned.style.border = 'none';
        cloned.style.outline = 'none';

        if (!cloned.getAttribute('xmlns')) {
          cloned.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        }

        const serializer = new XMLSerializer();
        let source = serializer.serializeToString(cloned);
        if (!source.match(/^<svg[^>]+xmlns="http\:\/\/www\.w3\.org\/2000\/svg"/)) {
          source = source.replace(/^<svg/, '<svg xmlns="http://www.w3.org/2000/svg"');
        }

        const svgBlob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
        const URLObj = window.URL || window.webkitURL || window;
        const blobURL = URLObj.createObjectURL(svgBlob);
        const image = new Image();
        image.crossOrigin = 'anonymous';

        image.onload = () => {
          try {
            const scale = 2;
            const initialW = Math.max(Math.round(vw * scale), 400);
            const initialH = Math.max(Math.round(vh * scale), 300);

            const canvas = document.createElement('canvas');
            canvas.width = initialW;
            canvas.height = initialH;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(image, 0, 0, canvas.width, canvas.height);

            targetCanvas = canvas;
            targetCanvas.toBlob((pngBlob) => {
              URLObj.revokeObjectURL(blobURL);
              if (pngBlob) resolve(pngBlob);
              else reject(new Error('Canvas toBlob failed'));
            }, 'image/png');
          } catch (err) {
            URLObj.revokeObjectURL(blobURL);
            reject(err);
          }
        };

        image.onerror = (imgErr) => {
          console.error(LOG, 'SVG Image load error:', imgErr);
          URLObj.revokeObjectURL(blobURL);
          reject(imgErr);
        };

        image.src = blobURL;
      } catch (e) {
        reject(e);
      }
    });
  }

  function downloadBlob(blob, filename) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(a.href);
    }, 100);
  }

  function copySvgAsPng(svgEl, notifyBtn) {
    if (!svgEl) return;
    const pngPromise = generateSvgPngBlob(svgEl);

    if (navigator.clipboard && window.ClipboardItem) {
      const item = new ClipboardItem({ 'image/png': pngPromise });
      navigator.clipboard.write([item]).then(() => {
        if (notifyBtn) {
          const original = notifyBtn.textContent;
          notifyBtn.textContent = '✓ 已复制图片';
          setTimeout(() => { notifyBtn.textContent = original; }, 1500);
        }
      }).catch((clipErr) => {
        console.error(LOG, 'ClipboardItem write failed:', clipErr);
        if (notifyBtn) {
          const original = notifyBtn.textContent;
          notifyBtn.textContent = '⚠️ 复制失败，请重试';
          setTimeout(() => { notifyBtn.textContent = original; }, 2000);
        }
      });
    } else {
      pngPromise.then(blob => {
        downloadBlob(blob, 'mermaid-diagram.png');
        if (notifyBtn) {
          const original = notifyBtn.textContent;
          notifyBtn.textContent = '✓ 已下载图片 (PNG)';
          setTimeout(() => { notifyBtn.textContent = original; }, 1500);
        }
      }).catch(err => {
        console.error(LOG, 'PNG blob generation failed:', err);
      });
    }
  }

  function downloadSvgAsPng(svgEl, notifyBtn) {
    if (!svgEl) return;
    generateSvgPngBlob(svgEl).then(blob => {
      downloadBlob(blob, 'mermaid-diagram.png');
      if (notifyBtn) {
        const original = notifyBtn.textContent;
        notifyBtn.textContent = '✓ 已下载图片 (PNG)';
        setTimeout(() => { notifyBtn.textContent = original; }, 1500);
      }
    }).catch(err => {
      console.error(LOG, 'downloadSvgAsPng error:', err);
      if (notifyBtn) {
        const original = notifyBtn.textContent;
        notifyBtn.textContent = '⚠️ 下载 PNG 失败';
        setTimeout(() => { notifyBtn.textContent = original; }, 2000);
      }
    });
  }

  return {
    cleanPatentSvg,
    convertForeignObjectsToSvgText,
    calibrateSvgViewBox,
    generateSvgPngBlob,
    copySvgAsPng,
    downloadSvgAsPng,
    downloadBlob
  };
})();
