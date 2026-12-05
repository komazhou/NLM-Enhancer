/**
 * NLM Enhancer Obsidian 导出器 (Obsidian Exporter)
 * 职责：负责将 NotebookLM 的 Studio 成果（报告、笔记、学习指南、大纲思维导图等）
 * 转化为结构化 Obsidian Markdown（含 YAML Frontmatter 与 Callouts）以及 Obsidian Canvas (.canvas) 画布文件
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.ObsidianExporter = (() => {
  const LOG = '[NLM ObsidianExporter]';
  const parser = NLM.ExportParser;

  /**
   * 将普通 Markdown 文本中的特定段落升级为 Obsidian Callouts 标注块
   */
  function enrichCallouts(markdown) {
    if (!markdown) return '';
    const lines = markdown.split('\n');
    const result = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      // 匹配核心摘要
      if (/^#{1,4}\s*(摘要|summary|核心概述)/i.test(trimmed)) {
        result.push(line);
        result.push('');
        result.push('> [!abstract] 核心提要');
        i++;
        while (i < lines.length && lines[i].trim() && !lines[i].startsWith('#')) {
          result.push(`> ${lines[i].trim()}`);
          i++;
        }
        result.push('');
        continue;
      }

      // 匹配重要结论与重点
      if (/^#{1,4}\s*(核心重点|重要结论|key takeaways|key points|takeaways)/i.test(trimmed)) {
        result.push(line);
        result.push('');
        result.push('> [!important] 关键结论');
        i++;
        while (i < lines.length && lines[i].trim() && !lines[i].startsWith('#')) {
          result.push(`> ${lines[i].trim()}`);
          i++;
        }
        result.push('');
        continue;
      }

      // 匹配思考题与 FAQ
      if (/^#{1,4}\s*(思考题|常见问题|faq|questions|q&a)/i.test(trimmed)) {
        result.push(line);
        result.push('');
        result.push('> [!question] 深度思考与问答');
        i++;
        while (i < lines.length && lines[i].trim() && !lines[i].startsWith('#')) {
          result.push(`> ${lines[i].trim()}`);
          i++;
        }
        result.push('');
        continue;
      }

      // 匹配时间线
      if (/^#{1,4}\s*(时间轴|时间线|timeline)/i.test(trimmed)) {
        result.push(line);
        result.push('');
        result.push('> [!timeline] 时间脉络');
        i++;
        while (i < lines.length && lines[i].trim() && !lines[i].startsWith('#')) {
          result.push(`> ${lines[i].trim()}`);
          i++;
        }
        result.push('');
        continue;
      }

      result.push(line);
      i++;
    }

    return result.join('\n');
  }

  /**
   * 生成 Obsidian 格式的标准 Markdown 内容
   */
  function generateObsidianMarkdown(title, contentElement, customTags = []) {
    const rawMd = parser.htmlToMarkdown(contentElement);
    const enrichedMd = enrichCallouts(rawMd);
    const date = new Date().toISOString().slice(0, 10);

    const tagsList = ['notebooklm', 'knowledge-base', ...customTags];
    const frontmatter = [
      '---',
      `title: "${title.replace(/"/g, '\\"')}"`,
      `date: ${date}`,
      'source: Google NotebookLM',
      'tags:',
      ...tagsList.map(t => `  - ${t}`),
      '---',
      '',
      `# ${title}`,
      '',
      enrichedMd
    ].join('\n');

    return frontmatter;
  }

  /**
   * 从 DOM 或 Markdown 中解析大纲层级结构
   */
  function parseHierarchy(contentElement) {
    const headings = contentElement.querySelectorAll('h1, h2, h3, h4, li');
    if (!headings || headings.length === 0) {
      const text = contentElement.innerText.trim();
      return [{ level: 1, text: text.slice(0, 200) }];
    }

    const items = [];
    headings.forEach(el => {
      const tag = el.tagName.toLowerCase();
      let level = 2;
      if (tag === 'h1') level = 1;
      else if (tag === 'h2') level = 2;
      else if (tag === 'h3') level = 3;
      else if (tag === 'h4') level = 4;
      else if (tag === 'li') level = 4;

      const clone = el.cloneNode(true);
      clone.querySelectorAll('button, mat-icon, sup, .citation').forEach(c => c.remove());
      const text = clone.innerText.trim();
      if (text) items.push({ level, text });
    });
    return items;
  }

  /**
   * 构建 Obsidian Canvas 节点布局
   */
  function buildCanvasTree(title, items) {
    const nodes = [];
    const edges = [];
    let idCounter = 1;

    // 根节点
    const rootId = 'node_root';
    nodes.push({
      id: rootId,
      x: 0,
      y: 0,
      width: 320,
      height: 120,
      type: 'text',
      text: `# 🧠 ${title}`,
      color: '1' // 红色/主题色
    });

    let currentY = -((items.length * 140) / 2);
    let lastL2Id = rootId;

    items.slice(0, 40).forEach(item => {
      const nodeId = `node_${idCounter++}`;
      const isL2 = item.level <= 2;
      const x = isL2 ? 420 : 820;
      const width = isL2 ? 280 : 260;
      const height = isL2 ? 90 : 80;
      const color = isL2 ? '4' : '6';

      nodes.push({
        id: nodeId,
        x,
        y: currentY,
        width,
        height,
        type: 'text',
        text: `${'#'.repeat(item.level)} ${item.text}`,
        color
      });

      const parentId = isL2 ? rootId : lastL2Id;
      edges.push({
        id: `edge_${idCounter++}`,
        fromNode: parentId,
        toNode: nodeId,
        fromSide: 'right',
        toSide: 'left'
      });

      if (isL2) lastL2Id = nodeId;
      currentY += height + 40;
    });

    return { nodes, edges };
  }

  /**
   * 生成 Obsidian Canvas (.canvas) JSON 数据
   */
  function generateObsidianCanvas(title, contentElement) {
    const items = parseHierarchy(contentElement);
    const canvasData = buildCanvasTree(title, items);
    return JSON.stringify(canvasData, null, 2);
  }

  /**
   * 下载为 Obsidian 增强 Markdown 文件
   */
  function downloadObsidianMarkdown(doc, defaultTitle) {
    const currentTitle = doc.getElementById('editableTitle')?.innerText?.trim() || defaultTitle;
    const contentEl = (NLM.ExportPreview?.getFilteredExportClone ? NLM.ExportPreview.getFilteredExportClone(doc) : null) || doc.getElementById('messages-container') || doc.querySelector('.content');
    if (!contentEl) return;

    const md = generateObsidianMarkdown(currentTitle, contentEl);
    const date = new Date().toISOString().slice(0, 10);
    const safeName = parser.sanitizeFilename(currentTitle);
    parser.downloadBlob(md, `${safeName}_Obsidian_${date}.md`, 'text/markdown;charset=utf-8');
  }

  /**
   * 下载为 Obsidian Canvas (.canvas) 文件
   */
  function downloadObsidianCanvas(doc, defaultTitle) {
    const currentTitle = doc.getElementById('editableTitle')?.innerText?.trim() || defaultTitle;
    const contentEl = (NLM.ExportPreview?.getFilteredExportClone ? NLM.ExportPreview.getFilteredExportClone(doc) : null) || doc.getElementById('messages-container') || doc.querySelector('.content');
    if (!contentEl) return;

    const canvasJson = generateObsidianCanvas(currentTitle, contentEl);
    const date = new Date().toISOString().slice(0, 10);
    const safeName = parser.sanitizeFilename(currentTitle);
    parser.downloadBlob(canvasJson, `${safeName}_Mindmap_${date}.canvas`, 'application/json;charset=utf-8');
    NLM.DOM.showToast(NLM.i18n.get('toastCanvasExportSuccess') || '已生成 Obsidian Canvas 画布文件', window.innerWidth / 2, 100, true);
  }

  return {
    generateObsidianMarkdown,
    generateObsidianCanvas,
    downloadObsidianMarkdown,
    downloadObsidianCanvas
  };
})();
