/**
 * NLM Enhancer - Mermaid 图表工作室与微调弹窗模块 (Mermaid Studio)
 * 提供全屏微调工作台、模板选择、视觉样式微调、缩放拖拽与图上原位直接编辑
 */

var NLM = window.NLM || {};
window.NLM = NLM;

NLM.MermaidEditorModal = (() => {
  const LOG = '[NLM MermaidEditorModal]';

  if (window.self !== window.top) {
    return { open() {} };
  }

  const MERMAID_PRESETS = [
    { name: '📑 选择预设模板...', code: '' },
    {
      name: '🎯 Visio 标准业务流程图',
      code: `---
config:
  themeVariables:
    fontFamily: "SimSun, serif"
    dropShadow: none
  flowchart:
    defaultRenderer: elk
    curve: stepBefore
    htmlLabels: true
---
flowchart TB
    A["用户提交结算请求"] --> B{"库存与风控校验：<br>库存充沛 + 账户正常？"}
    B -- 否 --> C["提示校验未通过并返回购物车"]
    B -- 是 --> D["锁定库存并生成预支付订单"]
    D --> E["调用第三方支付网关接口"]
    E --> F{"支付结果异步回调判定"}
    F -- 超时/失败 --> G["释放锁定库存并更新订单状态为已关闭"]
    F -- 成功 --> H["扣减库存并触发物流发货通知"]`
    },
    {
      name: '📊 科学实验与公式解耦图',
      code: `---
config:
  themeVariables:
    fontFamily: "SimSun, serif"
    dropShadow: none
  flowchart:
    defaultRenderer: elk
    curve: stepBefore
    htmlLabels: true
---
flowchart TB
    A["光纤传感实时采样：<br>采集温度与应变耦合波长偏移"] --> B["布拉格波长改变值公式：<br>λ<sub>ε</sub> = Δλ<sub>total</sub> - (K<sub>T</sub> / S<sub>T</sub>) • ΔT"]
    B --> C{"解耦判据检验：<br>λ<sub>ε</sub> ≥ 0.05 nm ?"}
    C -- 是 --> D["计算实测微应变：<br>ε = λ<sub>ε</sub> / (1 - P<sub>e</sub>)"]
    C -- 否 --> E["启动环境温度漂移自动补偿"]
    D --> F["输出解耦后的真实物理参量"]
    E --> F`
    },
    {
      name: '🏗️ 微服务分布式系统架构图',
      code: `flowchart TD
    subgraph 客户端接入层
        C1["Web 端应用"]
        C2["移动端客户端"]
    end

    subgraph API 网关集群
        GW["统一 API 网关"]
    end

    subgraph 核心微服务集群
        S1["用户与鉴权服务"]
        S2["订单与交易服务"]
    end

    subgraph 持久化存储层
        DB1[("MySQL 主从数据库")]
        Cache[("Redis 缓存集群")]
    end

    C1 --> GW
    C2 --> GW
    GW --> S1
    GW --> S2
    S1 --> Cache
    S2 --> DB1`
    },
    {
      name: '⏱️ OAuth2.0 鉴权认证时序图',
      code: `sequenceDiagram
    autonumber
    actor 用户 as 终端用户
    participant Client as 前端应用客户端
    participant Auth as 统一认证中心
    participant API as 业务资源服务器

    用户->>Client: 访问受保护资源
    Client->>Auth: 携带凭据申请授权 Token
    Auth-->>Client: 校验通过下发 Access Token
    Client->>API: 携带 Token 请求业务数据
    API-->>Client: 验证令牌有效并返回数据响应
    Client-->>用户: 渲染呈现受保护业务界面`
    },
    {
      name: '🔄 状态机流转模型图',
      code: `stateDiagram-v2
    [*] --> 待审核
    待审核 --> 审核通过: 校验合规
    待审核 --> 驳回修改: 发现缺陷
    驳回修改 --> 待审核: 重新提交
    审核通过 --> 发布运行: 上线部署
    发布运行 --> 已归档: 任务生命周期结束
    已归档 --> [*]`
    },
    {
      name: '📝 新建空白图表',
      code: `flowchart TD
    A["模块 A"] --> B["模块 B"]`
    }
  ];

  function parseMermaidConfig(code) {
    const result = {
      fontFamily: "SimSun, serif",
      dropShadow: "none",
      defaultRenderer: "elk",
      curve: "ortho"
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
      } else {
        result.fontFamily = found;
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

  function updateMermaidConfigInCode(code, { fontFamily, dropShadow, defaultRenderer, curve }) {
    const cleanFont = (fontFamily || "SimSun, serif").replace(/["']/g, '');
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

  function openMermaidModal(initialCode, initialSvgEl) {
    const existing = document.querySelector('.nlm-mermaid-modal-overlay');
    if (existing) existing.remove();

    if (!initialCode && !initialSvgEl) {
      initialCode = MERMAID_PRESETS[1].code;
    }

    const overlay = document.createElement('div');
    overlay.className = 'nlm-mermaid-modal-overlay';

    const modal = document.createElement('div');
    modal.className = 'nlm-mermaid-modal-container';

    const toolbar = document.createElement('div');
    toolbar.className = 'nlm-mermaid-modal-toolbar';

    const title = document.createElement('div');
    title.className = 'nlm-mermaid-modal-title';
    title.innerHTML = '<span>📊</span> <span>Mermaid 流程图工作台与微调</span> <span class="nlm-mermaid-modal-tip">💡 双击图上文字直接编辑（布局锁定）</span>';

    const actions = document.createElement('div');
    actions.className = 'nlm-mermaid-modal-actions';

    const toggleEditorBtn = document.createElement('button');
    toggleEditorBtn.innerHTML = '📝 代码微调';
    toggleEditorBtn.className = 'nlm-mermaid-editor-toggle-btn active';
    toggleEditorBtn.title = '展开/收起左侧源码编辑面板';

    const zoomInBtn = document.createElement('button');
    zoomInBtn.innerHTML = '➕ 放大';

    const zoomOutBtn = document.createElement('button');
    zoomOutBtn.innerHTML = '➖ 缩小';

    const resetBtn = document.createElement('button');
    resetBtn.innerHTML = '🔄 1:1';

    const fitBtn = document.createElement('button');
    fitBtn.innerHTML = NLM.i18n?.get('btnMermaidFit') || '🎯 适合窗口';
    fitBtn.title = '自适应缩放并居中到当前视口';

    const copyPngBtn = document.createElement('button');
    copyPngBtn.innerHTML = '📷 复制图片';
    copyPngBtn.title = '复制高清纯白无框 PNG 到剪贴板';

    const downloadBtn = document.createElement('button');
    downloadBtn.innerHTML = '⬇️ 下载 PNG';

    const downloadSvgBtn = document.createElement('button');
    downloadSvgBtn.innerHTML = '⬇️ 下载 SVG';

    const closeBtn = document.createElement('button');
    closeBtn.innerHTML = '✕ 关闭';
    closeBtn.className = 'nlm-mermaid-modal-close';

    actions.append(toggleEditorBtn, zoomInBtn, zoomOutBtn, resetBtn, fitBtn, copyPngBtn, downloadBtn, downloadSvgBtn, closeBtn);
    toolbar.append(title, actions);

    const body = document.createElement('div');
    body.className = 'nlm-mermaid-modal-body';

    const editorPanel = document.createElement('div');
    editorPanel.className = 'nlm-mermaid-modal-editor-panel';

    try {
      const savedWidth = localStorage.getItem('nlm_mermaid_editor_width');
      if (savedWidth) {
        const w = parseInt(savedWidth, 10);
        if (w >= 220 && w <= window.innerWidth * 0.75) {
          editorPanel.style.width = `${w}px`;
          editorPanel.style.flex = `0 0 ${w}px`;
        }
      }
    } catch (e) {}

    const editorHeader = document.createElement('div');
    editorHeader.className = 'nlm-mermaid-editor-header';

    const headerTitle = document.createElement('span');
    headerTitle.innerHTML = '✏️ 源码实时微调';

    const templateSelect = document.createElement('select');
    templateSelect.className = 'nlm-mermaid-template-select';
    templateSelect.title = '选择预设模板快速生成';

    const defaultOpt = document.createElement('option');
    defaultOpt.value = '';
    defaultOpt.textContent = '📑 选择预设模板...';
    templateSelect.appendChild(defaultOpt);

    const customOpt = document.createElement('option');
    customOpt.value = '__custom__';
    customOpt.textContent = '✏️ 自定义图表代码';
    templateSelect.appendChild(customOpt);

    MERMAID_PRESETS.filter(p => p.code).forEach(p => {
      const opt = document.createElement('option');
      opt.value = p.code;
      opt.textContent = p.name;
      templateSelect.appendChild(opt);
    });

    editorHeader.append(headerTitle, templateSelect);

    const styleTuner = document.createElement('div');
    styleTuner.className = 'nlm-mermaid-style-tuner';

    const tunerHeader = document.createElement('div');
    tunerHeader.className = 'nlm-mermaid-style-tuner-header';
    tunerHeader.innerHTML = `
      <div class="nlm-mermaid-style-tuner-header-left">
        <span class="nlm-mermaid-style-tuner-title">🎨 视觉与排版快捷微调</span>
        <span class="nlm-mermaid-style-tuner-tag">实时生效</span>
      </div>
      <button type="button" class="nlm-mermaid-formula-guide-btn" title="查看数学公式、上下标与特殊符号编写指南">💡 公式编写说明</button>
    `;

    const tunerGrid = document.createElement('div');
    tunerGrid.className = 'nlm-mermaid-style-tuner-grid';

    // 1. 全局字体
    const fontField = document.createElement('div');
    fontField.className = 'nlm-mermaid-style-field';
    fontField.innerHTML = '<label>🔤 全局字体</label>';
    const fontSelect = document.createElement('select');
    fontSelect.className = 'nlm-mermaid-style-font';
    const fontOptions = [
      { label: "中英学术 (宋体+Times)", value: "SimSun, 'Times New Roman', serif" },
      { label: "标准宋体 (论文/专利)", value: "SimSun, serif" },
      { label: "现代黑体 (无衬线)", value: "SimHei, Arial, sans-serif" },
      { label: "微软雅黑 (演示汇报)", value: "'Microsoft YaHei', sans-serif" }
    ];
    fontOptions.forEach(opt => {
      const o = document.createElement('option');
      o.value = opt.value;
      o.textContent = opt.label;
      fontSelect.appendChild(o);
    });
    fontField.appendChild(fontSelect);

    // 2. 节点阴影
    const shadowField = document.createElement('div');
    shadowField.className = 'nlm-mermaid-style-field';
    shadowField.innerHTML = '<label>🌓 节点阴影</label>';
    const shadowSelect = document.createElement('select');
    shadowSelect.className = 'nlm-mermaid-style-shadow';
    const shadowOptions = [
      { label: "关闭阴影 (纯净矢量推荐)", value: "none" },
      { label: "开启阴影 (立体层次效果)", value: "true" }
    ];
    shadowOptions.forEach(opt => {
      const o = document.createElement('option');
      o.value = opt.value;
      o.textContent = opt.label;
      shadowSelect.appendChild(o);
    });
    shadowField.appendChild(shadowSelect);

    // 3. 布局引擎
    const rendererField = document.createElement('div');
    rendererField.className = 'nlm-mermaid-style-field';
    rendererField.innerHTML = '<label>⚙️ 布局引擎</label>';
    const rendererSelect = document.createElement('select');
    rendererSelect.className = 'nlm-mermaid-style-renderer';
    const rendererOptions = [
      { label: "ELK 高级正交引擎 (推荐)", value: "elk" },
      { label: "Dagre 经典默认引擎", value: "dagre" }
    ];
    rendererOptions.forEach(opt => {
      const o = document.createElement('option');
      o.value = opt.value;
      o.textContent = opt.label;
      rendererSelect.appendChild(o);
    });
    rendererField.appendChild(rendererSelect);

    // 4. 线条走位
    const curveField = document.createElement('div');
    curveField.className = 'nlm-mermaid-style-field';
    curveField.innerHTML = '<label>〰️ 线条走位</label>';
    const curveSelect = document.createElement('select');
    curveSelect.className = 'nlm-mermaid-style-curve';
    const curveOptions = [
      { label: "stepBefore (阶梯直角: 先竖后横·推荐)", value: "stepBefore" },
      { label: "stepAfter (阶梯直角: 先横后竖)", value: "stepAfter" },
      { label: "step (阶梯折角: 中间拐折)", value: "step" },
      { label: "basis (平滑曲线: 柔和过渡)", value: "basis" },
      { label: "linear (直线折线: 直接相连)", value: "linear" },
      { label: "ortho (ELK 专用严格正交)", value: "ortho" }
    ];
    curveOptions.forEach(opt => {
      const o = document.createElement('option');
      o.value = opt.value;
      o.textContent = opt.label;
      curveSelect.appendChild(o);
    });
    curveField.appendChild(curveSelect);

    tunerGrid.append(fontField, shadowField, rendererField, curveField);

    const formulaGuidePanel = document.createElement('div');
    formulaGuidePanel.className = 'nlm-mermaid-formula-guide-panel';
    formulaGuidePanel.style.display = 'none';
    formulaGuidePanel.innerHTML = `
      <div class="nlm-mermaid-guide-inner">
        <div class="nlm-mermaid-guide-header">
          <span class="nlm-mermaid-guide-title">📐 公式、上下标与符号指南</span>
          <button type="button" class="nlm-mermaid-guide-close" title="收起指南">✕</button>
        </div>
        <div class="nlm-mermaid-guide-body">
          <div class="nlm-mermaid-guide-section">
            <div class="nlm-mermaid-guide-sec-title">✨ 方式一 (最推荐)：HTML 标准上下标语法</div>
            <div class="nlm-mermaid-guide-desc">原生渲染标准专利与科技论文格式，排版严整，支持 <code>&lt;br&gt;</code> 换行：</div>
            <div class="nlm-mermaid-guide-code-box">
              <code>λ&lt;sub&gt;ε&lt;/sub&gt; = Δλ&lt;sub&gt;total&lt;/sub&gt; - (K&lt;sub&gt;T&lt;/sub&gt; / S&lt;sub&gt;T&lt;/sub&gt;) • ΔT</code>
              <button type="button" class="nlm-mermaid-copy-chip-btn" data-copy="λ<sub>ε</sub> = Δλ<sub>total</sub> - (K<sub>T</sub> / S<sub>T</sub>) • ΔT" title="复制此示例">复制</button>
            </div>
            <div class="nlm-mermaid-guide-code-box">
              <code>x&lt;sup&gt;2&lt;/sup&gt; + y&lt;sup&gt;2&lt;/sup&gt; = r&lt;sup&gt;2&lt;/sup&gt;</code>
              <button type="button" class="nlm-mermaid-copy-chip-btn" data-copy="x<sup>2</sup> + y<sup>2</sup> = r<sup>2</sup>" title="复制此示例">复制</button>
            </div>
          </div>

          <div class="nlm-mermaid-guide-section">
            <div class="nlm-mermaid-guide-sec-title">🔤 方式二：Unicode 原生特殊符号（免标签·点击即拷）</div>
            <div class="nlm-mermaid-guide-desc">直接粘贴，在任何环境与导出中均保持纯文本矢量：</div>
            <div class="nlm-mermaid-symbol-chips">
              <span class="nlm-symbol-chip" data-sym="λ" title="点击复制 λ">λ</span>
              <span class="nlm-symbol-chip" data-sym="ε" title="点击复制 ε">ε</span>
              <span class="nlm-symbol-chip" data-sym="Δ" title="点击复制 Δ">Δ</span>
              <span class="nlm-symbol-chip" data-sym="α" title="点击复制 α">α</span>
              <span class="nlm-symbol-chip" data-sym="β" title="点击复制 β">β</span>
              <span class="nlm-symbol-chip" data-sym="θ" title="点击复制 θ">θ</span>
              <span class="nlm-symbol-chip" data-sym="π" title="点击复制 π">π</span>
              <span class="nlm-symbol-chip" data-sym="Σ" title="点击复制 Σ">Σ</span>
              <span class="nlm-symbol-chip" data-sym="Ω" title="点击复制 Ω">Ω</span>
              <span class="nlm-symbol-chip" data-sym="μ" title="点击复制 μ">μ</span>
              <span class="nlm-symbol-chip" data-sym="•" title="点击复制 •">•</span>
              <span class="nlm-symbol-chip" data-sym="±" title="点击复制 ±">±</span>
              <span class="nlm-symbol-chip" data-sym="≠" title="点击复制 ≠">≠</span>
              <span class="nlm-symbol-chip" data-sym="≈" title="点击复制 ≈">≈</span>
              <span class="nlm-symbol-chip" data-sym="≤" title="点击复制 ≤">≤</span>
              <span class="nlm-symbol-chip" data-sym="≥" title="点击复制 ≥">≥</span>
              <span class="nlm-symbol-chip" data-sym="∞" title="点击复制 ∞">∞</span>
              <span class="nlm-symbol-chip" data-sym="₀" title="点击复制 ₀">₀</span>
              <span class="nlm-symbol-chip" data-sym="₁" title="点击复制 ₁">₁</span>
              <span class="nlm-symbol-chip" data-sym="₂" title="点击复制 ₂">₂</span>
              <span class="nlm-symbol-chip" data-sym="ₜ" title="点击复制 ₜ">ₜ</span>
              <span class="nlm-symbol-chip" data-sym="ᵢ" title="点击复制 ᵢ">ᵢ</span>
              <span class="nlm-symbol-chip" data-sym="²" title="点击复制 ²">²</span>
              <span class="nlm-symbol-chip" data-sym="³" title="点击复制 ³">³</span>
            </div>
          </div>

          <div class="nlm-mermaid-guide-section">
            <div class="nlm-mermaid-guide-sec-title">🧮 方式三：LaTeX / KaTeX 语法（进阶复杂分式与积分）</div>
            <div class="nlm-mermaid-guide-desc">写在 <code>$$...$$</code> 内，节点外层必须加双引号：</div>
            <div class="nlm-mermaid-guide-code-box">
              <code>A["$$\\lambda_{\\epsilon} = \\Delta\\lambda_{total} - \\frac{K_T}{S_T} \\cdot \\Delta T$$"]</code>
              <button type="button" class="nlm-mermaid-copy-chip-btn" data-copy="A[&quot;$$\\lambda_{\\epsilon} = \\Delta\\lambda_{total} - \\frac{K_T}{S_T} \\cdot \\Delta T$$&quot;]" title="复制此示例">复制</button>
            </div>
          </div>

          <div class="nlm-mermaid-guide-action-bar">
            <button type="button" class="nlm-mermaid-insert-formula-sample-btn">⚡ 载入布拉格光栅解耦公式示例图</button>
          </div>
        </div>
      </div>
    `;

    styleTuner.append(tunerHeader, tunerGrid, formulaGuidePanel);

    const formulaGuideBtn = tunerHeader.querySelector('.nlm-mermaid-formula-guide-btn');
    const guideCloseBtn = formulaGuidePanel.querySelector('.nlm-mermaid-guide-close');
    const insertSampleBtn = formulaGuidePanel.querySelector('.nlm-mermaid-insert-formula-sample-btn');

    formulaGuideBtn.addEventListener('click', () => {
      const isVisible = formulaGuidePanel.style.display !== 'none';
      formulaGuidePanel.style.display = isVisible ? 'none' : 'block';
      formulaGuideBtn.classList.toggle('active', !isVisible);
    });

    guideCloseBtn.addEventListener('click', () => {
      formulaGuidePanel.style.display = 'none';
      formulaGuideBtn.classList.remove('active');
    });

    formulaGuidePanel.querySelectorAll('.nlm-symbol-chip').forEach(chip => {
      chip.addEventListener('click', (e) => {
        e.stopPropagation();
        const sym = chip.dataset.sym;
        if (sym) {
          navigator.clipboard.writeText(sym).then(() => {
            showToast(`已复制符号: ${sym}`);
          });
        }
      });
    });

    formulaGuidePanel.querySelectorAll('.nlm-mermaid-copy-chip-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const copyText = btn.dataset.copy;
        if (copyText) {
          navigator.clipboard.writeText(copyText).then(() => {
            const original = btn.textContent;
            btn.textContent = '✓ 已复制';
            setTimeout(() => { btn.textContent = original; }, 1500);
          });
        }
      });
    });

    insertSampleBtn.addEventListener('click', () => {
      const sample = MERMAID_PRESETS.find(p => p.name.includes('科学实验') || p.name.includes('公式'));
      if (sample && sample.code) {
        textarea.value = sample.code;
        syncTemplateDropdown(textarea.value);
        syncTunerFromCode(textarea.value);
        renderModalSvg(textarea.value, true);
        formulaGuidePanel.style.display = 'none';
        formulaGuideBtn.classList.remove('active');
        showToast('已载入光纤传感公式示例图');
      }
    });

    const textarea = document.createElement('textarea');
    textarea.className = 'nlm-mermaid-modal-textarea';
    textarea.spellcheck = false;
    textarea.value = initialCode || '';

    function syncTemplateDropdown(code) {
      const curTrim = (code || '').trim();
      const matched = MERMAID_PRESETS.find(p => p.code && p.code.trim() === curTrim);
      if (matched) {
        templateSelect.value = matched.code;
      } else if (curTrim) {
        templateSelect.value = '__custom__';
      } else {
        templateSelect.value = '';
      }
    }

    function syncTunerFromCode(code) {
      const cfg = parseMermaidConfig(code);
      if (Array.from(fontSelect.options).some(o => o.value === cfg.fontFamily)) {
        fontSelect.value = cfg.fontFamily;
      } else {
        if (cfg.fontFamily.includes('Times')) fontSelect.value = "SimSun, 'Times New Roman', serif";
        else if (cfg.fontFamily.includes('SimHei')) fontSelect.value = "SimHei, Arial, sans-serif";
        else if (cfg.fontFamily.includes('YaHei')) fontSelect.value = "'Microsoft YaHei', sans-serif";
        else fontSelect.value = "SimSun, serif";
      }

      shadowSelect.value = cfg.dropShadow === 'true' ? 'true' : 'none';
      rendererSelect.value = cfg.defaultRenderer === 'dagre' ? 'dagre' : 'elk';

      if (Array.from(curveSelect.options).some(o => o.value === cfg.curve)) {
        curveSelect.value = cfg.curve;
      } else {
        curveSelect.value = 'stepBefore';
      }
    }

    function applyTunerChange() {
      let rendererVal = rendererSelect.value;
      let curveVal = curveSelect.value;

      if (curveVal === 'ortho' && rendererVal === 'dagre') {
        rendererVal = 'elk';
        rendererSelect.value = 'elk';
      }

      const newCfg = {
        fontFamily: fontSelect.value,
        dropShadow: shadowSelect.value,
        defaultRenderer: rendererVal,
        curve: curveVal
      };
      textarea.value = updateMermaidConfigInCode(textarea.value, newCfg);
      syncTemplateDropdown(textarea.value);
      renderModalSvg(textarea.value, false);
    }

    fontSelect.addEventListener('change', applyTunerChange);
    shadowSelect.addEventListener('change', applyTunerChange);
    rendererSelect.addEventListener('change', () => {
      if (rendererSelect.value === 'dagre' && curveSelect.value === 'ortho') {
        curveSelect.value = 'stepBefore';
      }
      applyTunerChange();
    });
    curveSelect.addEventListener('change', applyTunerChange);

    templateSelect.addEventListener('change', () => {
      if (templateSelect.value && templateSelect.value !== '__custom__') {
        textarea.value = templateSelect.value;
        syncTunerFromCode(textarea.value);
        renderModalSvg(textarea.value, true);
      }
    });

    textarea.addEventListener('input', () => {
      syncTemplateDropdown(textarea.value);
      syncTunerFromCode(textarea.value);
    });

    syncTemplateDropdown(textarea.value);
    syncTunerFromCode(textarea.value);

    const editorFooter = document.createElement('div');
    editorFooter.className = 'nlm-mermaid-editor-footer';

    const refreshBtn = document.createElement('button');
    refreshBtn.className = 'nlm-mermaid-editor-refresh-btn';
    refreshBtn.innerHTML = '⚡ 立即渲染 (Ctrl+Enter)';

    const copyCodeBtn = document.createElement('button');
    copyCodeBtn.innerHTML = '📋 复制代码';

    const resetCodeBtn = document.createElement('button');
    resetCodeBtn.innerHTML = '↺ 还原初始';

    editorFooter.append(refreshBtn, copyCodeBtn, resetCodeBtn);

    const errorEl = document.createElement('div');
    errorEl.className = 'nlm-mermaid-editor-error';
    errorEl.style.display = 'none';

    editorPanel.append(editorHeader, styleTuner, textarea, editorFooter, errorEl);

    const resizer = document.createElement('div');
    resizer.className = 'nlm-mermaid-resizer';
    resizer.title = '拖动调整编辑器宽度';

    let isResizing = false;
    let resizeStartX = 0;
    let initialPanelWidth = 0;

    resizer.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      isResizing = true;
      resizeStartX = e.clientX;
      initialPanelWidth = editorPanel.getBoundingClientRect().width;
      modal.classList.add('is-resizing');
      resizer.classList.add('active');
    });

    const viewport = document.createElement('div');
    viewport.className = 'nlm-mermaid-modal-viewport';

    const content = document.createElement('div');
    content.className = 'nlm-mermaid-modal-content';

    viewport.appendChild(content);
    body.append(editorPanel, resizer, viewport);
    modal.append(toolbar, body);
    overlay.appendChild(modal);
    document.body.appendChild(overlay);

    let currentSvg = null;

    function renderModalSvg(codeToRender, autoFit = false) {
      try {
        const cleanCode = NLM.MermaidRender ? NLM.MermaidRender.sanitizeMermaidCode(codeToRender) : codeToRender.trim();
        let finalCode = cleanCode;
        if (!finalCode.includes('%%{init:') && !finalCode.startsWith('---')) {
          finalCode = (NLM.MermaidRender?.DEFAULT_CONFIG_HEADER || '') + finalCode;
        }

        const currentCfg = parseMermaidConfig(finalCode);

        if (window.mermaid) {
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
              fontFamily: currentCfg.fontFamily,
              fontSize: '14px'
            },
            flowchart: {
              defaultRenderer: currentCfg.defaultRenderer,
              curve: currentCfg.curve,
              htmlLabels: true,
              diagramPadding: 12,
              nodeSpacing: 45,
              rankSpacing: 45,
              useMaxWidth: false
            },
            securityLevel: 'loose'
          });
        }

        const renderId = 'nlm-modal-mermaid-' + Math.random().toString(36).substring(2, 11);
        window.mermaid.render(renderId, finalCode).then(async ({ svg }) => {
          content.innerHTML = svg;
          currentSvg = content.querySelector('svg');
          if (currentSvg) {
            NLM.SvgExport.cleanPatentSvg(currentSvg, currentCfg.fontFamily, currentCfg.dropShadow === 'true');
            currentSvg.style.setProperty('--nlm-mermaid-font', currentCfg.fontFamily);
            NLM.SvgExport.calibrateSvgViewBox(currentSvg, 6);
          }
          errorEl.style.display = 'none';
          errorEl.textContent = '';
          if (autoFit) {
            requestAnimationFrame(() => {
              fitToWindow();
            });
          }
        }).catch(err => {
          console.error(LOG, 'Modal live render error:', err);
          errorEl.style.display = 'block';
          errorEl.textContent = '⚠️ 语法错误: ' + (err.message || '请检查 Mermaid 代码结构');
        });
      } catch (err) {
        errorEl.style.display = 'block';
        errorEl.textContent = '⚠️ 渲染异常: ' + err.message;
      }
    }

    let scale = 1;
    let translateX = 0;
    let translateY = 0;
    let isDragging = false;
    let startX = 0;
    let startY = 0;

    function updateTransform() {
      content.style.transform = `translate(${translateX}px, ${translateY}px) scale(${scale})`;
    }

    function fitToWindow() {
      if (!currentSvg || !viewport) return;
      const vpW = viewport.clientWidth;
      const vpH = viewport.clientHeight;
      if (vpW <= 0 || vpH <= 0) return;

      let svgW = 0, svgH = 0;
      const vb = currentSvg.getAttribute('viewBox');
      if (vb) {
        const parts = vb.trim().split(/[\s,]+/);
        if (parts.length >= 4) {
          svgW = parseFloat(parts[2]);
          svgH = parseFloat(parts[3]);
        }
      }
      if (!svgW || !svgH) {
        svgW = parseFloat(currentSvg.getAttribute('width'));
        svgH = parseFloat(currentSvg.getAttribute('height'));
      }
      if (!svgW || !svgH) {
        try {
          const bbox = currentSvg.getBBox();
          svgW = bbox.width;
          svgH = bbox.height;
        } catch (e) {
          const rect = currentSvg.getBoundingClientRect();
          svgW = (scale > 0 ? rect.width / scale : rect.width);
          svgH = (scale > 0 ? rect.height / scale : rect.height);
        }
      }

      if (!svgW || !svgH || svgW <= 0 || svgH <= 0) {
        svgW = 800;
        svgH = 600;
      }

      const padding = 64;
      const availW = Math.max(vpW - padding, 100);
      const availH = Math.max(vpH - padding, 100);

      const fitScale = Math.min(availW / svgW, availH / svgH);
      scale = Math.min(Math.max(fitScale, 0.15), 2.0);
      translateX = 0;
      translateY = 0;
      updateTransform();
    }

    if (initialCode) {
      renderModalSvg(initialCode, true);
    } else if (initialSvgEl) {
      const cloned = initialSvgEl.cloneNode(true);
      const currentCfg = parseMermaidConfig(textarea.value || '');
      NLM.SvgExport.cleanPatentSvg(cloned, currentCfg.fontFamily, currentCfg.dropShadow === 'true');
      cloned.style.setProperty('--nlm-mermaid-font', currentCfg.fontFamily);
      NLM.SvgExport.calibrateSvgViewBox(cloned, 6);
      content.appendChild(cloned);
      currentSvg = cloned;
      fitToWindow();
    }

    toggleEditorBtn.addEventListener('click', () => {
      editorPanel.classList.toggle('hidden');
      toggleEditorBtn.classList.toggle('active', !editorPanel.classList.contains('hidden'));
      setTimeout(() => {
        fitToWindow();
      }, 50);
    });

    refreshBtn.addEventListener('click', () => {
      renderModalSvg(textarea.value);
    });

    textarea.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        renderModalSvg(textarea.value);
      }
    });

    copyCodeBtn.addEventListener('click', () => {
      navigator.clipboard.writeText(textarea.value).then(() => {
        copyCodeBtn.textContent = '✓ 已复制';
        setTimeout(() => { copyCodeBtn.textContent = '📋 复制代码'; }, 1500);
      });
    });

    resetCodeBtn.addEventListener('click', () => {
      textarea.value = initialCode || '';
      renderModalSvg(textarea.value, true);
    });

    zoomInBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      scale = Math.min(scale * 1.25, 5);
      updateTransform();
    });

    zoomOutBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      scale = Math.max(scale / 1.25, 0.15);
      updateTransform();
    });

    resetBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      scale = 1;
      translateX = 0;
      translateY = 0;
      updateTransform();
    });

    fitBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      fitToWindow();
    });

    copyPngBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (currentSvg) {
        NLM.SvgExport.copySvgAsPng(currentSvg, copyPngBtn);
      }
    });

    downloadBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (currentSvg) {
        NLM.SvgExport.downloadSvgAsPng(currentSvg, downloadBtn);
      }
    });

    downloadSvgBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (currentSvg) {
        NLM.SvgExport.cleanPatentSvg(currentSvg);
        const serializer = new XMLSerializer();
        const source = serializer.serializeToString(currentSvg);
        const svgBlob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
        NLM.SvgExport.downloadBlob(svgBlob, 'mermaid-diagram.svg');
        const original = downloadSvgBtn.textContent;
        downloadSvgBtn.textContent = '✓ 已下载 SVG';
        setTimeout(() => { downloadSvgBtn.textContent = original; }, 1500);
      }
    });

    // 局部原位编辑提示与管理
    let toastTimer = null;
    function showToast(msg) {
      const oldToast = modal.querySelector('.nlm-mermaid-toast');
      if (oldToast) oldToast.remove();
      if (toastTimer) clearTimeout(toastTimer);

      const toast = document.createElement('div');
      toast.className = 'nlm-mermaid-toast';
      toast.innerHTML = `<span>✨</span> <span>${msg}</span>`;
      modal.appendChild(toast);

      toastTimer = setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateY(10px)';
        setTimeout(() => toast.remove(), 250);
      }, 2200);
    }

    let activeInPlaceEditor = null;

    function closeActiveInPlaceEditor(commit = true) {
      if (activeInPlaceEditor) {
        const finishFn = activeInPlaceEditor.finish;
        activeInPlaceEditor = null;
        finishFn(commit);
      }
    }

    function applyTextChange(textEl, oldText, newText) {
      if (!textEl || !newText) return;

      const newLines = newText.split('\n').map(l => l.trim()).filter(Boolean);
      const oldLines = oldText.split('\n').map(l => l.trim()).filter(Boolean);
      const directTspans = Array.from(textEl.children).filter(el => el.tagName.toLowerCase() === 'tspan');

      if (directTspans.length === newLines.length && newLines.length > 0) {
        directTspans.forEach((tspan, idx) => {
          const inner = tspan.querySelector('.text-inner-tspan, tspan');
          if (inner) {
            inner.textContent = newLines[idx];
          } else {
            tspan.textContent = newLines[idx];
          }
        });
      } else if (directTspans.length === 0 && newLines.length <= 1) {
        textEl.textContent = newLines[0] || '';
      } else {
        textEl.innerHTML = '';
        newLines.forEach((line, idx) => {
          const outer = document.createElementNS('http://www.w3.org/2000/svg', 'tspan');
          outer.setAttribute('class', 'text-outer-tspan');
          outer.setAttribute('x', '0');
          outer.setAttribute('y', `${(idx * 1.1 - 0.1).toFixed(2)}em`);
          outer.setAttribute('dy', '1.1em');

          const inner = document.createElementNS('http://www.w3.org/2000/svg', 'tspan');
          inner.setAttribute('class', 'text-inner-tspan');
          inner.textContent = line;

          outer.appendChild(inner);
          textEl.appendChild(outer);
        });

        const labelG = textEl.closest('.label');
        if (labelG) {
          try {
            const tb = textEl.getBBox();
            if (tb.height > 0) {
              labelG.setAttribute('transform', `translate(0, ${(-tb.height / 2).toFixed(1)})`);
            }
          } catch (e) {}
        }
      }

      textEl.style.opacity = '1';
      textEl.setAttribute('fill', '#000000');
      textEl.style.setProperty('fill', '#000000', 'important');
      textEl.style.setProperty('font-family', 'var(--nlm-mermaid-font, "SimSun", "Songti SC", serif)', 'important');

      const edgeLabelG = textEl.closest('.edgeLabel, .edgeLabels g');
      if (edgeLabelG) {
        let bgRect = edgeLabelG.querySelector('rect.edge-label-bg, rect.labelBkg, rect');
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

      const nodeG = textEl.closest('.node');
      if (nodeG) {
        const rectEl = nodeG.querySelector('rect');
        if (rectEl) {
          try {
            const tb = textEl.getBBox();
            const curW = parseFloat(rectEl.getAttribute('width')) || 0;
            const curH = parseFloat(rectEl.getAttribute('height')) || 0;
            const curX = parseFloat(rectEl.getAttribute('x')) || 0;
            const curY = parseFloat(rectEl.getAttribute('y')) || 0;

            const neededW = tb.width + 24;
            if (neededW > curW) {
              const deltaW = neededW - curW;
              rectEl.setAttribute('width', neededW);
              rectEl.setAttribute('x', curX - deltaW / 2);
            }

            if (newLines.length > oldLines.length) {
              const neededH = tb.height + 16;
              if (neededH > curH) {
                const deltaH = neededH - curH;
                rectEl.setAttribute('height', neededH);
                rectEl.setAttribute('y', curY - deltaH / 2);
              }
            }
          } catch (e) {}
        }
      }

      if (currentSvg) {
        NLM.SvgExport.calibrateSvgViewBox(currentSvg, 6);
      }

      if (textarea && textarea.value) {
        let code = textarea.value;
        if (code.includes(oldText)) {
          textarea.value = code.replace(oldText, newText);
        } else {
          const oldWithBr1 = oldText.replace(/\n/g, '<br>');
          const newWithBr = newText.replace(/\n/g, '<br>');
          const oldWithBr2 = oldText.replace(/\n/g, '<br/>');
          if (code.includes(oldWithBr1)) {
            textarea.value = code.replace(oldWithBr1, newWithBr);
          } else if (code.includes(oldWithBr2)) {
            textarea.value = code.replace(oldWithBr2, newWithBr);
          } else {
            const linesCode = code.split('\n');
            for (let i = 0; i < linesCode.length; i++) {
              if (linesCode[i].includes(oldText)) {
                linesCode[i] = linesCode[i].replace(oldText, newText);
                textarea.value = linesCode.join('\n');
                break;
              }
            }
          }
        }
      }

      showToast('文字已更新，排版布局已锁定');
    }

    content.addEventListener('dblclick', (e) => {
      if (!currentSvg) return;

      let target = e.target;
      let textEl = null;
      let htmlLabelEl = null;

      if (target.closest && target.closest('.nodeLabel, [class*="label"] div, foreignObject div')) {
        htmlLabelEl = target.closest('.nodeLabel, [class*="label"] div, foreignObject div');
      } else if (target.tagName && target.tagName.toLowerCase() === 'tspan') {
        textEl = target.closest('text');
      } else if (target.tagName && target.tagName.toLowerCase() === 'text') {
        textEl = target;
      } else if (target.closest && target.closest('text')) {
        textEl = target.closest('text');
      } else if (target.closest) {
        const group = target.closest('.node, .cluster, .edgeLabel, [id*="subgraph"], [class*="cluster"]');
        if (group) {
          htmlLabelEl = group.querySelector('.nodeLabel, [class*="label"] div, foreignObject div');
          if (!htmlLabelEl) textEl = group.querySelector('text');
        }
      }

      const activeTarget = htmlLabelEl || textEl;
      if (!activeTarget || !currentSvg.contains(activeTarget)) return;

      e.stopPropagation();
      e.preventDefault();

      closeActiveInPlaceEditor(true);

      let originalText = '';
      if (htmlLabelEl) {
        originalText = htmlLabelEl.innerHTML
          .replace(/<br\s*[\/]?>/gi, '\n')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&amp;/g, '&')
          .trim();
      } else if (textEl) {
        const directTspans = Array.from(textEl.children).filter(el => el.tagName.toLowerCase() === 'tspan');
        if (directTspans.length > 0) {
          originalText = directTspans.map(t => t.textContent.trim()).filter(Boolean).join('\n');
        } else {
          originalText = (textEl.textContent || '').trim();
        }
      }

      // 安全计算宿主相对 viewport 坐标
      const textRect = activeTarget.getBoundingClientRect();
      const vpRect = viewport.getBoundingClientRect();
      const centerX = textRect.left + textRect.width / 2 - vpRect.left;
      const centerY = textRect.top + textRect.height / 2 - vpRect.top;

      const vpW = viewport.clientWidth || 800;
      const vpH = viewport.clientHeight || 600;

      const cardW = Math.max(Math.min(textRect.width + 80, 520), 280);
      const minH = Math.max(textRect.height + 16, 52);

      const safeCenterX = Math.max(cardW / 2 + 16, Math.min(centerX, vpW - cardW / 2 - 16));
      const safeCenterY = Math.max(80, Math.min(centerY, vpH - 80));

      const inPlaceOverlay = document.createElement('div');
      inPlaceOverlay.className = 'nlm-mermaid-inplace-overlay';
      inPlaceOverlay.style.left = `${safeCenterX}px`;
      inPlaceOverlay.style.top = `${safeCenterY}px`;
      inPlaceOverlay.style.transform = 'translate(-50%, -50%)';

      const card = document.createElement('div');
      card.className = 'nlm-mermaid-inplace-card';
      card.style.width = `${cardW}px`;

      const cardHeader = document.createElement('div');
      cardHeader.className = 'nlm-mermaid-inplace-card-header';
      cardHeader.innerHTML = `
        <span class="nlm-mermaid-inplace-card-title">✏️ 原位编辑节点文字与公式</span>
        <button type="button" class="nlm-mermaid-inplace-card-close" title="取消编辑">✕</button>
      `;

      const area = document.createElement('textarea');
      area.className = 'nlm-mermaid-inplace-textarea';
      area.value = originalText;
      area.style.minHeight = `${minH}px`;

      const computedStyle = window.getComputedStyle(activeTarget);
      if (computedStyle.fontFamily) area.style.fontFamily = computedStyle.fontFamily;

      const cardFooter = document.createElement('div');
      cardFooter.className = 'nlm-mermaid-inplace-card-footer';
      cardFooter.innerHTML = `
        <span class="nlm-inplace-hint-item"><kbd>Enter</kbd> 保存</span>
        <span class="nlm-inplace-hint-item"><kbd>Shift+Enter</kbd> 换行</span>
        <span class="nlm-inplace-hint-item"><kbd>Esc</kbd> 取消</span>
      `;

      card.append(cardHeader, area, cardFooter);
      inPlaceOverlay.appendChild(card);
      viewport.appendChild(inPlaceOverlay);

      const closeCardBtn = cardHeader.querySelector('.nlm-mermaid-inplace-card-close');
      if (closeCardBtn) {
        closeCardBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          finish(false);
        });
      }

      activeTarget.style.opacity = '0.2';

      function autoAdjustHeight() {
        area.style.height = 'auto';
        area.style.height = `${Math.max(area.scrollHeight + 4, minH)}px`;
      }
      autoAdjustHeight();

      area.focus();
      area.setSelectionRange(area.value.length, area.value.length);

      let isFinished = false;

      function finish(shouldCommit) {
        if (isFinished) return;
        isFinished = true;

        const newText = area.value.trim();

        if (shouldCommit && newText && newText !== originalText) {
          if (htmlLabelEl) {
            htmlLabelEl.innerHTML = newText.replace(/\n/g, '<br>');
            htmlLabelEl.style.opacity = '1';
            if (textarea && textarea.value) {
              const oldBr = originalText.replace(/\n/g, '<br>');
              const newBr = newText.replace(/\n/g, '<br>');
              if (textarea.value.includes(originalText)) {
                textarea.value = textarea.value.replace(originalText, newText);
              } else if (textarea.value.includes(oldBr)) {
                textarea.value = textarea.value.replace(oldBr, newBr);
              }
            }
            if (currentSvg) {
              NLM.SvgExport.calibrateSvgViewBox(currentSvg, 6);
            }
            showToast('文字与公式已更新，排版布局已锁定');
          } else if (textEl) {
            applyTextChange(textEl, originalText, newText);
          }
        } else {
          activeTarget.style.opacity = '1';
        }

        inPlaceOverlay.remove();
        if (activeInPlaceEditor && activeInPlaceEditor.overlay === inPlaceOverlay) {
          activeInPlaceEditor = null;
        }
      }

      activeInPlaceEditor = { overlay: inPlaceOverlay, finish };

      area.addEventListener('input', autoAdjustHeight);

      area.addEventListener('keydown', (evt) => {
        evt.stopPropagation();
        if (evt.key === 'Enter' && !evt.shiftKey) {
          evt.preventDefault();
          finish(true);
        } else if (evt.key === 'Escape') {
          evt.preventDefault();
          finish(false);
        }
      });

      area.addEventListener('blur', () => {
        setTimeout(() => {
          finish(true);
        }, 120);
      });

      inPlaceOverlay.addEventListener('mousedown', (evt) => evt.stopPropagation());
      inPlaceOverlay.addEventListener('click', (evt) => evt.stopPropagation());
    });

    function closeModal() {
      closeActiveInPlaceEditor(true);
      overlay.remove();
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      NLM.PanelManager?.deactivate('mermaidModal');
      NLM.PanelManager?.unregister('mermaidModal');
    }

    NLM.PanelManager?.register('mermaidModal', { close: closeModal });
    NLM.PanelManager?.activate('mermaidModal');

    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      closeModal();
    });

    modal.addEventListener('click', (e) => e.stopPropagation());
    modal.addEventListener('mousedown', (e) => e.stopPropagation());

    function onKeyDown(e) {
      if (e.key === 'Escape') {
        if (activeInPlaceEditor) {
          closeActiveInPlaceEditor(false);
          return;
        }
        if (document.activeElement === textarea) {
          textarea.blur();
          return;
        }
        closeModal();
      }
    }
    document.addEventListener('keydown', onKeyDown);

    viewport.addEventListener('wheel', (e) => {
      closeActiveInPlaceEditor(true);
      e.preventDefault();

      const factor = e.deltaY < 0 ? 1.15 : 0.85;
      const newScale = Math.min(Math.max(scale * factor, 0.15), 5.0);
      if (newScale === scale) return;

      const vpRect = viewport.getBoundingClientRect();
      const cursorX = e.clientX - (vpRect.left + vpRect.width / 2);
      const cursorY = e.clientY - (vpRect.top + vpRect.height / 2);

      const ratio = newScale / scale;
      translateX = cursorX - (cursorX - translateX) * ratio;
      translateY = cursorY - (cursorY - translateY) * ratio;
      scale = newScale;
      updateTransform();
    }, { passive: false });

    viewport.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      if (e.target.closest('.nlm-mermaid-inplace-overlay')) return;
      closeActiveInPlaceEditor(true);
      isDragging = true;
      startX = e.clientX - translateX;
      startY = e.clientY - translateY;
      viewport.style.cursor = 'grabbing';
      e.stopPropagation();
    });

    viewport.addEventListener('dragstart', (e) => {
      e.preventDefault();
    });

    function onMouseMove(e) {
      if (isResizing) {
        const deltaX = e.clientX - resizeStartX;
        const bodyRect = body.getBoundingClientRect();
        const minW = 220;
        const maxW = Math.max(minW, Math.min(bodyRect.width - 250, bodyRect.width * 0.75));
        const newW = Math.min(Math.max(initialPanelWidth + deltaX, minW), maxW);
        editorPanel.style.width = `${newW}px`;
        editorPanel.style.flex = `0 0 ${newW}px`;
        return;
      }
      if (isDragging) {
        translateX = e.clientX - startX;
        translateY = e.clientY - startY;
        updateTransform();
      }
    }

    function onMouseUp() {
      if (isResizing) {
        isResizing = false;
        modal.classList.remove('is-resizing');
        resizer.classList.remove('active');
        const finalW = Math.round(editorPanel.getBoundingClientRect().width);
        try {
          localStorage.setItem('nlm_mermaid_editor_width', String(finalW));
        } catch (e) {}
      }
      if (isDragging) {
        isDragging = false;
        viewport.style.cursor = 'grab';
      }
    }

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  }

  return {
    open: openMermaidModal,
    PRESETS: MERMAID_PRESETS,
    parseConfig: parseMermaidConfig,
    updateConfig: updateMermaidConfigInCode
  };
})();
