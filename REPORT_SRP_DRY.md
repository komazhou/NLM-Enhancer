# NLM Enhancer 架构健康度与代码规范审计报告 (SRP & DRY)

> **审计日期**：2026-09-18  
> **审计对象**：NLM Enhancer 代码库 (`manifest.json` v1.9.0 对应工作区)  
> **审计目的**：深入排查近期用户卸载（5位用户连续卸载）背后的代码异味、性能瓶颈与稳定性隐患；全面扫描 SRP（单一职责原则）与 DRY（不要重复你自己）违规项，提供可落地的重构与解耦建议。  
> **审计准则**：本次审计遵循只读分析原则，未直接篡改或重构任何业务源代码。

---

## 目录
1. [执行摘要与卸载根因诊断 (Executive Summary)](#1-执行摘要与卸载根因诊断-executive-summary)
2. [SRP（单一职责原则）深度审计](#2-srp单一职责原则深度审计)
   - 2.1 整体文件体量与臃肿度分布
   - 2.2 TOP 严重臃肿文件剖析与职责分离方案
   - 2.3 极端超长函数 (God Functions) 清单
3. [DRY（不要重复你自己）深度审计](#3-dry不要重复你自己深度审计)
   - 3.1 跨文件高度重复与“复制粘贴”代码块
   - 3.2 跨模块状态与配置双轨脱节
   - 3.3 样式层 (CSS) 重复与堆叠问题
4. [导致用户卸载的“性能与稳定性”硬伤专项诊断](#4-导致用户卸载的性能与稳定性硬伤专项诊断)
5. [重构实施建议与架构解耦路线图 (Roadmap)](#5-重构实施建议与架构解耦路线图-roadmap)

---

## 1. 执行摘要与卸载根因诊断 (Executive Summary)

### 1.1 核心审计指标概览
- **源码文件总行数**：JavaScript 业务代码约 16,800 行，CSS 样式表 7,255 行。
- **超标文件分布**：全项目共 **24 个文件超过 200 行**；其中 **7 个核心文件突破 1,000 行**；最臃肿的业务文件高达 **4,072 行** (`src/features/batchDeleteSources.js`)。
- **极端超长函数**：单函数超过 100 行的达 18 处，最长单函数达 **1,194 行** (`openMermaidModal`) 及 **984 行** (`extractVisibleMathText`)。
- **DRY 复制重灾区**：在输入联想、面板拖拽调整、弹窗构建、容器查找、吐司通知、剪贴板写入等 12 个维度存在成百上千行的“复制粘贴”代码。

### 1.2 为什么用户会卸载？（性能与稳定性根因锁定）
在深入分析代码后，发现用户的流失极大概率由以下 **4 项致命的架构与性能隐患叠加** 导致，在日常使用 NotebookLM 时会表现为 **浏览器严重掉帧卡顿、打字延迟、风扇狂转甚至标签页崩溃**：

1. **`manifest.json` 盲目注入全 Frame (`all_frames: true`)**：
   扩展在所有匹配规则下启用了 `all_frames: true`，且在 `document_start` 运行。但全项目 17 个特性模块中，仅有 2 个做了 `window.self !== window.top` 拦截！这意味着 NotebookLM 页面内的每个 `iframe`（如音视频播放器、认证框架、Google 内部组件）都会全量加载全部 27 个脚本（包含 2MB+ 的 Mermaid 引擎和 300KB+ 的 Temml 引擎），并启动所有监听器，内存与 CPU 开销呈倍数级爆炸。
2. **12 个并发 `MutationObserver` 无防抖全局监听**：
   `batchDeleteSources.js`、`mermaidRender.js`、`contextHealth.js`、`stashCart.js` 等模块均在 `document.body` 上挂载了 `{ childList: true, subtree: true }` 的深度观察者，且**几乎都没有做防抖 (Debounce)**。当 NotebookLM 正在流式打字输出（Streaming response）时，每秒触发几十次 DOM 变动，各模块在主线程疯狂执行 DOM 递归树遍历、正文字符统计、正则匹配，导致渲染管线严重阻塞（Jank）。
3. **永久激活的后台轮询定时器 (`setInterval`)**：
   例如 `mermaidRender.js` 内部设定了 `setInterval(processCodeBlocks, 2000)`，即使用户根本没在看 Mermaid 图表、甚至把标签页切到后台，主线程依然每 2 秒无休止地进行全局 `querySelectorAll` 扫描。
4. **主线程高负载同步计算**：
   Mermaid 模块在生成图片时，通过 Canvas 2D 接口逐像素遍历 (`getImageData` 扫描数十万到上百万像素点) 来检测边界，这属于纯 CPU 密集型同步计算，直接导致 UI 界面冻结。

---

## 2. SRP（单一职责原则）深度审计

SRP 原则要求：**“一个类或模块应该有且仅有一个引起它变化的原因。”**  
目前本项目的大部分功能文件充当了“全功能巨石（God Objects）”，将 **DOM 探测、网络/模拟点击、UI 弹窗构建、CSS 注入、业务状态机、算法解析、本地持久化** 全揉在同一个文件甚至同一个函数中。

### 2.1 超过 200 行的文件清单统计

| 排名 | 文件路径 | 代码行数 | 文件大小 (KB) | 职责严重超载等级 |
| :--- | :--- | :--- | :--- | :--- |
| 1 | `src/content.css` | 7,255 | 165.4 KB | 🔴 极危 (所有功能样式无模块化混杂) |
| 2 | `src/features/batchDeleteSources.js` | 4,072 | 169.2 KB | 🔴 极危 (单文件承载8大不同业务) |
| 3 | `src/features/mermaidRender.js` | 2,670 | 102.8 KB | 🔴 极危 (渲染、1200行IDE、图片引擎全混合) |
| 4 | `src/features/export.js` | 2,155 | 94.8 KB | 🔴 极危 (全量、暂存、卡片、笔记4种导出混杂) |
| 5 | `src/features/formulaCopy.js` | 1,283 | 53.0 KB | 🔴 极危 (984行超长函数 + 废弃代码) |
| 6 | `src/features/sourceCitation.js` | 1,102 | 38.8 KB | 🟠 严重 (面板、自动补全、右键菜单注入) |
| 7 | `src/features/contextHealth.js` | 1,043 | 39.2 KB | 🟠 严重 (统计、自动操作、弹窗配置混合) |
| 8 | `src/features/stashCart.js` | 837 | 31.0 KB | 🟠 严重 (卡片收集、抛物线动画、弹窗面板) |
| 9 | `src/features/promptVault.js` | 766 | 31.6 KB | 🟠 严重 (库面板、拖拽、输入框补全混合) |
| 10 | `src/features/usageTracker.js` | 527 | 19.6 KB | 🟡 警告 (官方抓取逻辑与自绘UI混合) |
| 11 | `src/utils/dom.js` | 495 | 15.7 KB | 🟡 警告 (工具函数与面板状态管理混杂) |
| 12 | `processing/processor.js` | 487 | 18.0 KB | 🟡 警告 (音视频提取与主进程交互混杂) |
| 13 | `popup/style.css` | 429 | 7.6 KB | 🟢 关注 |
| 14 | `src/features/timelineSearch.js` | 416 | 14.1 KB | 🟡 警告 (搜索匹配逻辑与UI布局耦合) |
| 15 | `src/features/videoWatermark.js` | 415 | 14.5 KB | 🟡 警告 (水印处理逻辑与弹窗耦合) |
| 16 | `src/features/quoteReply.js` | 415 | 13.8 KB | 🟡 警告 (划词探测、格式化与输入框交互) |
| 17 | `processing/index.html` | 366 | 10.5 KB | 🟢 关注 |
| 18 | `popup/index.html` | 353 | 13.5 KB | 🟢 关注 |
| 19 | `src/features/pinnedQuestion.js` | 333 | 10.0 KB | 🟢 关注 |
| 20 | `popup/main.js` | 277 | 9.6 KB | 🟡 警告 (包含重复的完整 i18n 引擎) |
| 21 | `src/features/draftSave.js` | 269 | 6.8 KB | 🟢 关注 |
| 22 | `src/features/questionHistory.js` | 250 | 9.1 KB | 🟢 关注 |
| 23 | `src/features/timeline.js` | 224 | 6.7 KB | 🟢 关注 |
| 24 | `src/content.js` | 216 | 7.5 KB | 🟢 关注 (包含重复度极高的开关监听) |

---

### 2.2 TOP 严重臃肿文件剖析与职责分离方案

#### ① `src/features/batchDeleteSources.js` (4,072 行)
- **所在行数分布**：
  - 第 16~45 行：悬浮进度条 UI (`showFloatingProgress`)
  - 第 69~430 行：庞大的 DOM 探测与模拟点击器（查找删除、确认、添加按钮）
  - 第 440~640 行：来源卡片类型解析与标题清洗
  - 第 648~990 行：批量删除原生交互执行器 (`executeBatchDeleteSequence`)
  - 第 993~1250 行：单源改名逻辑 (`renameSource`)，通过复杂 DOM 模拟注入输入框
  - 第 1252~1702 行：**完整的标签提取、统计与多标签管理弹窗 (`showTagManagerModal`)**
  - 第 1704~1870 行：批量重命名模态框 (`showBatchRenameModal`)
  - 第 1782~1870 行：文本相似度算法（Levenshtein/Jaccard）与智能查重分组
  - 第 1874~2550 行：**智能查重与批量删除主控制台弹窗 (`showDeleteSourcesModal` - 677 行)**
  - 第 2552~3310 行：**来源正文自动阅读与合成器（“来源合并”功能 - 750 行）**：通过自动模拟点击一个个点开来源并抓取 viewer 正文，甚至调用网络/上传接口 (`autoUploadMergedText`)
  - 第 3315~3900 行：左侧边栏增强（搜索框、打标签栏、标签气泡、统计药丸）
  - 第 3904~4070 行：原生全选监听定时器、自身实现的 `showToast`、无防抖 Observer
- **风险原因**：
  文件名叫“批量删除来源”，实际却包含了 **删除、改名、打标签、文本查重算法、来源正文自动化点击爬取、来源合并上传、侧边栏搜索栏注入** 7 到 8 个完全独立的庞大业务。任何一个小功能的调整都可能打破这个 4,000 行的脆弱巨石。
- **重构建议（模块拆分规划）**：
  建议将该文件拆分为独立的特性子包 `src/features/sources/`：
  1. `sourceDomHeuristics.js`：专职负责 NotebookLM 侧边栏 DOM 探测与安全点击模拟。
  2. `sourceBatchDelete.js`：仅负责批量删除确认与删除执行队列。
  3. `sourceTagManager.js`：专职负责来源标题 Tag 正则提取、标签色彩、标签管理弹窗。
  4. `sourceDeduplicator.js`：负责相似度计算与查重弹窗。
  5. `sourceSynthesizer.js`：负责正文抓取、合并内容与回传上传。
  6. `sourceSidebarUI.js`：负责侧边栏的快捷按钮与搜索过滤挂载。

---

#### ② `src/features/mermaidRender.js` (2,670 行)
- **所在行数分布**：
  - 第 80~178 行：Mermaid 代码安全清洗与校验
  - 第 179~360 行：专利图 SVG 深度清洗与黑白矢量化 (`cleanPatentSvg`)
  - 第 364~450 行：`<foreignObject>` 转原生 SVG `<text>` 与 `<tspan>` 节点
  - 第 456~580 行：**基于 Canvas 2D 逐像素扫描画布以校准 ViewBox (`calibrateSvgWithPixelScan`)**
  - 第 619~810 行：基于离屏 Canvas 的高倍率 PNG 生成与 Blob 剪贴板复制
  - 第 1018~2211 行：**一个长达 1,194 行的完整全屏 IDE 弹窗 (`openMermaidModal`)**，内含代码高亮、模板库、字体微调面板、画布拖拽缩放、原位文本点击直改引擎 (`applyTextChange`)
  - 第 2215~2520 行：消息流中的 Mermaid 节点检测与 Code/Chart 双模态切换
  - 第 2530~2585 行：悬浮触发按钮
  - 第 2589~2670 行：永久每 2 秒一次的 `setInterval` 扫描与 Observer
- **风险原因**：
  把“语法解析器”、“底层 SVG/Canvas 渲染内核”、“全功能独立图表 IDE”和“消息流 DOM 劫持器”绑死在一起。1,194 行的弹窗构建函数让代码无法维护；Canvas 像素遍历和无休止的 2 秒轮询直接对浏览器性能造成严重拖累。
- **重构建议**：
  1. `src/features/mermaid/mermaidEngine.js`：负责核心配置、代码清洗与 `mermaid.render` 调用。
  2. `src/features/mermaid/svgPostProcessor.js`：负责 SVG 矢量净化、foreignObject 降级转换与 Canvas 导出。
  3. `src/features/mermaid/mermaidEditorModal.js`：独立承载全屏编辑弹窗及原位直改逻辑。
  4. `src/features/mermaid/codeBlockWatcher.js`：负责消息流代码块拦截，**移除 `setInterval` 轮询**，改用带防抖的变动监听。

---

#### ③ `src/features/export.js` (2,155 行)
- **所在行数分布**：
  - 第 112~180 行：自研 HTML 转 Markdown 递归解析器 (`htmlToMarkdown`)
  - 第 217~360 行：Blob 下载器与 Word 伪装导出 (HTML-to-Doc 命名空间)
  - 第 365~475 行：来源引用元数据提取器
  - 第 610~1026 行：**全量导出预览窗口 (`openExportPreview` - 417 行)**
  - 第 1176~1449 行：**暂存购物车导出预览窗口 (`openStashPreview` - 274 行)**
  - 第 1507~1808 行：**抽认卡/问答卡导出组件 (`showCardExportModal`)**：内含洗牌算法、选项选择器、离线交互 HTML 卡片生成
  - 第 1897~2151 行：**Studio 笔记导出预览窗口 (`openArtifactExportPreview` - 255 行)**
- **风险原因**：
  违反 DRY 和 SRP。`openExportPreview`、`openStashPreview` 和 `openArtifactExportPreview` 本质是在重复做三遍“打开全屏预览窗口、挂载 Markdown/Word/PDF 按钮、监听鼠标光标精准删除消息段落”。此外，抽认卡离线 HTML 模板生成也直接硬编码在此文件中。
- **重构建议**：
  1. `src/features/export/converters/`：
     - `markdownConverter.js`（纯文本转换）
     - `wordConverter.js`（Word XML/MIME 封装）
  2. `src/features/export/ui/previewStageModal.js`：统一的“预览台 (Preview Stage) 核心控制器”，三处导出统一复用同一个预览舞台，仅传入数据源不同。
  3. `src/features/export/flashcards/`：抽认卡专用生成器。

---

#### ④ `src/features/formulaCopy.js` (1,283 行)
- **所在行数分布**：
  - 第 30~1013 行：**单函数超长达 984 行的 `extractVisibleMathText`**，内置 600 行递归 `walk()`。
  - 第 253~313 行：MathML 转 LaTeX 转换器
  - 第 449~553 行：MathML 转 OMML (Word 专用 MathML) 转换器
  - 第 777~839 行：`replaceFormulasWithLatexOld`（明显的历史废弃代码未清理）
  - 第 844~940 行：剪贴板 DOM 克隆与富文本封装
  - 第 945~1010 行：复制事件拦截
- **风险原因**：
  984 行的超大函数包含了大量的穷举分支，并且存在废弃的 Old 函数。负责了 KaTeX 逆向工程、MathML 逆向工程、Office OMML 协议转换以及浏览器原生 Clipboard DataTransfer 操作，职责界限模糊。
- **重构建议**：
  1. 将公式转换引擎剥离至 `src/features/math/mathAST.js`。
  2. 将 OMML 转换与 Word 命名空间处理剥离至 `src/features/math/ommlConverter.js`。
  3. 清除 `replaceFormulasWithLatexOld` 等未引用死代码。

---

### 2.3 极端超长函数 (God Functions) 清单

在重构时，以下函数应被列为第一批重构拆解对象（按代码行数倒序）：

| 函数名 | 所在文件及行号 | 代码行数 | 内部混杂职责简述 |
| :--- | :--- | :--- | :--- |
| `openMermaidModal` | `src/features/mermaidRender.js:1018-2211` | **1,194 行** | 包含整套 IDE UI 构建、事件绑定、SVG 拖拽缩放、原位文本点击直接修改、字体调节 |
| `extractVisibleMathText` | `src/features/formulaCopy.js:30-1013` | **984 行** | 包含 600 行 KaTeX 类名递归 AST 遍历，MathML 解析与 Office OMML 拼装 |
| `showDeleteSourcesModal` | `src/features/batchDeleteSources.js:1874-2550` | **677 行** | 包含查重控制台、搜索过滤、卡片多选反选、批量删除确认、Markdown 清单生成 |
| `openExportPreview` | `src/features/export.js:610-1026` | **417 行** | 预览窗口 DOM 拼装、样式注入、三端导出触发、精准悬浮删除逻辑 |
| `showTagManagerModal` | `src/features/batchDeleteSources.js:1350-1702` | **353 行** | 双 Tab 弹窗构建、快速打标签计算、批量改名预览与交互更新 |
| `openStashPreview` | `src/features/export.js:1176-1449` | **274 行** | 几乎完全复制 `openExportPreview` 的预览窗口与精准删除交互 |
| `injectSidebarEnhancements` | `src/features/batchDeleteSources.js:3376-3643` | **268 行** | 侧边栏按钮组拼装、搜索框注入、统计药丸与事件绑定 |
| `openArtifactExportPreview` | `src/features/export.js:1897-2151` | **255 行** | 第三次复制预览窗口、精准悬浮删除和三端导出逻辑 |
| `renameSource` | `src/features/batchDeleteSources.js:1006-1247` | **242 行** | 寻找来源菜单、模拟点击更多、模拟点击重命名、注入输入框、监听确认 |
| `showMergeConfirmDialog` | `src/features/batchDeleteSources.js:3081-3310` | **230 行** | 来源合并确认向导、字符上限进度计算、预览文本查看 |
| `renderDupResultsView` | `src/features/batchDeleteSources.js:2055-2267` | **213 行** | 查重结果卡片渲染、分组展开折叠、复选框策略应用 |
| `fetchSingleSourceContent` | `src/features/batchDeleteSources.js:2700-2905` | **206 行** | 自动化点开来源卡片、等待 viewer 渲染、抓取文本、模拟返回列表 |

---

## 3. DRY（不要重复你自己）深度审计

DRY 原则强调：**“系统中的每一项知识或逻辑都必须具有单一、明确、权威的表述。”**  
经全量对比扫描，项目中充斥着跨文件的代码直接复制。一旦某处修复了 bug，其他重复处由于未同步修改，极易导致功能行为不一致甚至崩溃。

### 3.1 跨文件高度重复与“复制粘贴”代码块

#### 🔴 重复项 1：聊天框自动补全下拉引擎（近 400 行几乎 1:1 复制）
- **重复位置**：
  - `src/features/sourceCitation.js`: 第 620~861 行
  - `src/features/promptVault.js`: 第 452~686 行
- **重复证据对比**：
  两处各自定义了一整套完全相同的私有函数与逻辑结构：
  ```javascript
  // 两个文件内部均完全一模一样地实现了：
  getTriggerInfo(input);               // 捕获光标前触发符号与关键词
  isChatInput(el);                     // 判断是否为聊天输入框
  handleInput(e);                      // 监听输入并触发浮层
  triggerAutocomplete(input, info);    // 浮层定位
  renderAutocompleteDropdown(...);     // 渲染下拉菜单 DOM
  updateActiveAutocompleteItem();      // 键盘高亮上下切换
  closeAutocompleteDropdown();         // 关闭下拉
  handleOutsideAutocompleteClick(e);   // 点击外部销毁
  handleKeydown(e);                    // 监听 ArrowUp, ArrowDown, Enter, Tab, Escape
  applySelection(input, text, info);   // 将补全内容替换/插入输入框
  ```
- **重构建议**：
  提取至通用的 UI 组件：`src/components/chatAutocomplete.js`。该组件仅暴露 `{ triggerChars: ['@', '#', '$'], onQuery: (char, query) => Promise<items[]>, onSelect: (item) => void }` 配置项，供两个功能统一调用。

---

#### 🔴 重复项 2：悬浮面板鼠标拖拽缩放手柄（4个文件复制）
- **重复位置**：
  - `src/features/sourceCitation.js`: 第 538~564 行 (`setupResizeHandler`, `onMouseMove`, `onMouseUp`)
  - `src/features/stashCart.js`: 第 483~507 行 (`setupResizeHandler`, `onMouseMove`, `onMouseUp`)
  - `src/features/promptVault.js`: 第 218~243 行 (`setupResizeHandler`, `handleMouseMove`, `handleMouseUp`)
  - `src/features/questionHistory.js`: 第 130~151 行 (`setupResizeHandler`, `onMouseMove`, `onMouseUp`)
- **重复证据**：
  4 个文件都在监听左上角/右上角 handle 的 `mousedown` 事件，记录 `startX`, `startY`, `startWidth`, `startHeight`，然后绑定 `window.addEventListener('mousemove')` 并在 `mouseup` 时移除，代码重复度 95% 以上。
- **重构建议**：
  下沉至 `src/utils/dom.js`，提供 `NLM.DOM.makeResizable(panelElement, { handle: 'left'|'right', minWidth, maxWidth })`。

---

#### 🔴 重复项 3：悬浮触发按钮构建与绝对位置吸附更新（3个文件复制）
- **重复位置**：
  - `src/features/sourceCitation.js`: 第 66~120 行 (`createTriggerButton`, `updateBtnPosition`)
  - `src/features/promptVault.js`: 第 83~118 行 (`createTriggerButton`, `updateBtnPosition`)
  - `src/features/questionHistory.js`: 第 71~105 行 (`createTriggerButton`, `updateBtnPosition`)
- **重复证据**：
  3 个文件均在输入框右下方通过 `getBoundingClientRect()` 计算绝对坐标，挂载一个带有图标的触发按钮，并在滚动或窗口 resize 时更新 `style.top` 和 `style.left`。
- **重构建议**：
  在输入框容器内部建立统一的**工具条插槽 (Action Toolbar Slot)**，各模块只需 `NLM.Toolbar.registerButton({ id, icon, tooltip, onClick })`，由统一容器负责布局排版，彻底消除绝对定位漂移、重叠与互相遮挡。

---

#### 🔴 重复项 4：聊天滚动主容器查找逻辑（4个文件独立编写）
- **重复位置**：
  - `src/features/export.js`: 第 477 行 (`findChatScrollContainer`)
  - `src/features/contextHealth.js`: 第 190 行 (`findChatScrollContainer`)
  - `src/features/timelineSearch.js`: 第 25 行 (`findChatScrollContainer`)
  - `src/features/pinnedQuestion.js`: 第 27 行 (`findChatScrollContainer`)
- **重复证据**：
  4 个文件各自在内部维护了一套长达 20 行的选择器探测链：
  `document.querySelector('.chat-panel-content') || document.querySelector('infinite-scroller') || ...`。
- **重构建议**：
  统一收拢在 `src/utils/dom.js` 的 `NLM.DOM.findChatScrollContainer()` 中，避免每次 NotebookLM DOM 改版时需要改动 4 个不同文件。

---

#### 🟡 重复项 5：Toast 提示组件造轮子（3处独立实现）
- **重复位置**：
  - `src/utils/dom.js`: 第 392 行 (`NLM.DOM.showToast`)
  - `src/features/batchDeleteSources.js`: 第 3938 行 (私有 `showToast`)
  - `src/features/mermaidRender.js`: 第 1737 行 (私有 `showToast`)
- **重复证据**：
  `src/utils/dom.js` 已经封装了高质量的 Toast 工具函数，但 `batchDeleteSources.js` 和 `mermaidRender.js` 仍然在自己内部重新创建 `div`，手动设置 `fixed` 定位、`border-radius`、渐变动画与定时销毁。
- **重构建议**：
  删除两个模块中的私有实现，全面统一调用 `NLM.DOM.showToast()`。

---

#### 🟡 重复项 6：HTML 实体转义函数（5处重复）
- **重复位置**：
  - `src/features/sourceCitation.js`: 第 603 行 (`escapeHtml`)
  - `src/features/stashCart.js`: 第 765 行 (`escapeHtml`)
  - `src/features/promptVault.js`: 第 583 行 (`escapeHtml`)
  - `src/features/questionHistory.js`: 第 224 行 (`escapeHtml`)
  - `src/features/export.js`: 第 1454 行 (`escapeHtmlForPreview`)
- **重构建议**：
  提取至 `src/utils/dom.js`，统一命名为 `NLM.DOM.escapeHtml(str)`。

---

#### 🟡 重复项 7：剪贴板写入与降级代码（8处重复）
- **重复位置**：
  `batchDeleteSources.js:2359`, `batchDeleteSources.js:3059`, `batchDeleteSources.js:3525`, `mermaidRender.js:1317`, `mermaidRender.js:1671`, `contextHealth.js:616`, `stashCart.js:357`, `quoteReply.js:307`。
- **重复证据**：
  都在直接调用 `navigator.clipboard.writeText(...)` 并在 `.catch()` 中处理或忽略异常，而 `formulaCopy.js` 中则维护了一套复杂的 `execCommand('copy')` 降级方案。
- **重构建议**：
  封装统一工具函数 `NLM.DOM.copyToClipboard(text)`，集中处理权限校验、成功 Toast 提示与失败降级。

---

### 3.2 跨模块状态与配置双轨脱节

#### ① i18n 多语言解析逻辑的完全重复
- **文件**：`src/utils/i18n.js` vs `popup/main.js` (第 8~64 行)
- **风险原因**：
  `popup/main.js` 由于没有直接引用 `i18n.js`，在文件头部完整地把 `fetchJson`, `resolveLocale`, `getMsg`, `applyI18n` 重新写了一遍！导致两套 i18n 逻辑并存。一旦将来需要增加新语言或修改占位符替换规则，极易遗漏其一。

#### ② 默认配置 `DEFAULTS` 双重声明
- **文件**：`src/utils/storage.js` (第 12~35 行) vs `popup/main.js` (第 94~120 行)
- **风险原因**：
  两处各自硬编码了一份功能开关和默认配置列表。新功能上线时，若开发者在 `storage.js` 中增加了字段却忘记更新 `popup/main.js`，Popup 界面上的开关就会读取失败或显示异常。

#### ③ `src/content.js` 中监听设置变更的重复样板代码
- **文件**：`src/content.js` (第 127~209 行)
- **重复证据**：
  在 `NLM.Storage.onChange` 内部，针对每一个模块的开关监听，写了足足 15 段一模一样的条件判断：
  ```javascript
  if (changes.someFeatureEnabled) {
    if (changes.someFeatureEnabled.newValue) safeChange('SomeFeature', () => NLM.SomeFeature.init());
    else safeChange('SomeFeature', () => NLM.SomeFeature.destroy());
  }
  ```
- **重构建议**：
  采用声明式模块配置表驱动：
  ```javascript
  const FEATURE_MAP = [
    { key: 'quoteReplyEnabled', module: NLM.QuoteReply, name: 'QuoteReply' },
    { key: 'formulaCopyEnabled', module: NLM.FormulaCopy, name: 'FormulaCopy' },
    // ...
  ];
  FEATURE_MAP.forEach(({ key, module, name }) => {
    if (changes[key]) {
      if (changes[key].newValue !== false) safeChange(name, () => module?.init());
      else safeChange(name, () => module?.destroy());
    }
  });
  ```

---

### 3.3 样式层 (CSS) 重复与堆叠问题

`src/content.css` 当前已膨胀至 **7,255 行**（且排查中发现包含因编码保存异常导致的乱码注释，如 `/* === 瀵硅瘽鏃堕棿杞村鑸?=== */`）。  
其主要的 DRY 违规包括：
1. **模态弹窗遮罩层定义了 6 套不同的类名**：
   `.nlm-delete-sources-modal-overlay`, `.nlm-mermaid-modal-overlay`, `.nlm-preview-overlay`, `.nlm-export-modal-overlay`, `.nlm-prompt-vault-overlay`, `.nlm-watermark-overlay`。每套都写一遍相同的 `position: fixed; inset: 0; background: rgba(0,0,0,0.4); backdrop-filter: blur(8px);`。
2. **毛玻璃面板样式重复书写超 15 次**：
   各个浮动卡片都在手动声明相同的毛玻璃质感与圆角阴影。
3. **未做模块化拆分**：
   7,000 多行的 CSS 单文件加载对每次样式重计算（Recalculate Style）都会造成性能负担。

---

## 4. 导致用户卸载的“性能与稳定性”硬伤专项诊断

为了彻底解答“为什么昨天突然有 5 个用户卸载？”，必须跳出纯粹的语法层面，聚焦于**高风险运行时代价**：

```mermaid
flowchart TD
    A["用户在 NotebookLM 提问"] --> B["AI 开始流式返回回答 (Token Streaming)"]
    B --> C["DOM 产生高频局部变动 (每秒数十次)"]
    C --> D["触发 12 个全局无防抖 MutationObserver"]
    D --> E["batchDeleteSources: 扫描所有列表与按钮"]
    D --> F["contextHealth: 深度克隆消息树、递归计算文本与Token"]
    D --> G["stashCart: 遍历所有消息注入按钮"]
    D --> H["mermaidRender: 正则匹配所有 code 节点"]
    E & F & G & H --> I["JavaScript 主线程长期处于 100% 满载"]
    I --> J["浏览器掉帧 (Jank) / 页面冻结 / 输入卡顿"]
    J --> K["多 Iframe 重复加载加剧雪崩"]
    K --> L["用户感知极差 -> 认定插件导致卡顿 -> 立即卸载"]
```

### 痛点 1：`manifest.json` 中全 Frame 注入且缺乏 Top Guard
- **定位**：`manifest.json` 第 37 行 `"all_frames": true`。
- **现状**：除 `export.js` 和 `videoWatermark.js` 外，其余 15 个功能模块均未做 `if (window.self !== window.top) return;` 判定。
- **危害**：NotebookLM 页面内部包含若干 Google 原生 iframe，每个 iframe 都重复运行一遍 `content.js`，实例化全套功能，加剧内存与 CPU 压力。

### 痛点 2：12 个并发 `MutationObserver` 缺乏防抖
- **典型代码**：
  - `src/features/batchDeleteSources.js:4017`
  - `src/features/mermaidRender.js:2637`
  - `src/features/contextHealth.js:1014`
  - `src/features/stashCart.js:778`
- **危害**：全部直接以 `{ childList: true, subtree: true }` 监听全局 `document.body`。在用户提问流式生成的瞬间，主线程被疯狂占满，出现肉眼可见的卡死。

### 痛点 3：永久未停止的后台轮询
- **典型代码**：
  - `src/features/mermaidRender.js:2633`：`const pollTimer = setInterval(processCodeBlocks, 2000);`
  - `src/features/batchDeleteSources.js:3914`：`const interval = setInterval(...)`
- **危害**：定时器没有退出机制，即便没有相关 DOM，依然持续消耗资源。

### 痛点 4：`mermaidRender.js` Canvas 像素扫描引起的主线程卡死
- **典型代码**：
  `src/features/mermaidRender.js:528-545` 及 `683-689`
- **危害**：在导出图片或自适应校准时，使用双重 for 循环遍历全画布像素数据（几十万次循环）。如果图表尺寸较大，将直接阻塞页面 300ms~1000ms。

### 痛点 5：自动化模拟点击引起的状态竞争
- **典型代码**：
  `src/features/batchDeleteSources.js:2700-2905` (`fetchSingleSourceContent`)
- **危害**：通过模拟点击一个个点开来源卡片以抓取文本，如果此时用户正好在进行鼠标操作，或者网络稍有波动导致 viewer 加载延迟，会导致页面跳转混乱、弹窗频闪或流程死锁。

---

## 5. 重构实施建议与架构解耦路线图 (Roadmap)

针对上述审计结果，提出分阶段实施建议：

### 阶段 0：稳定性与性能止血方案 (P0 应急优化 - 遏制卸载)
*预计耗时极短，可立竿见影改善卡顿与掉帧：*
1. **加装 Top 顶层窗口守卫**：
   在 `src/content.js` 入口处（或各非 iframe 模块头部）增加判定：
   ```javascript
   if (window.self !== window.top) {
     // 子 iframe 仅按需加载特定模块，默认终止主扩展逻辑
     return;
   }
   ```
2. **全面替换 Observer 为防抖观察者**：
   将 `batchDeleteSources.js`, `mermaidRender.js`, `contextHealth.js`, `stashCart.js` 中的裸 `new MutationObserver(...)` 全面替换为已有工具 `NLM.DOM.createDebouncedObserver(fn, 300)`。
3. **拔除 `mermaidRender.js` 的永久轮询**：
   删除 `setInterval(processCodeBlocks, 2000)`，仅依赖带防抖的变动监听。

---

### 阶段 1：基础设施与公共组件下沉 (DRY 重构)
1. **补全 `src/utils/dom.js` 工具链**：
   - 下沉统一的 `findChatScrollContainer()`
   - 下沉统一的 `escapeHtml(str)`
   - 下沉统一的 `copyToClipboard(text)`
   - 下沉通用的 `makeResizable(element, options)`
2. **提取公用组件 `src/components/`**：
   - `chatAutocomplete.js`：收口 `sourceCitation.js` 与 `promptVault.js` 的自动补全下拉代码。
   - `modalBase.js`：提供标准的毛玻璃模态窗口框架，统一处理 Backdrop、ESC 按键关闭与拖拽居中。
3. **收口统一配置与 i18n**：
   - 让 `popup/index.html` 直接加载 `src/utils/i18n.js` 和 `src/utils/storage.js`，彻底删除 `popup/main.js` 中复制的 60 行冗余代码，并统一维护 `DEFAULTS` 字典。

---

### 阶段 2：拆解三大巨石模块 (SRP 重构)
1. **拆解 `batchDeleteSources.js` (4,072 行 -> 5 个子文件)**：
   - `sources/domSelectors.js` (~300 行)
   - `sources/batchDelete.js` (~400 行)
   - `sources/tagManager.js` (~600 行)
   - `sources/deduplicator.js` (~500 行)
   - `sources/merger.js` (~400 行)
2. **拆解 `mermaidRender.js` (2,670 行 -> 3 个子文件)**：
   - `mermaid/engine.js` (~400 行)
   - `mermaid/svgExporter.js` (~500 行)
   - `mermaid/editorModal.js` (~800 行)
3. **拆解 `export.js` (2,155 行 -> 3 个子文件)**：
   - `export/markdownEngine.js` (~300 行)
   - `export/wordEngine.js` (~200 行)
   - `export/previewStage.js` (~600 行，统一复用于全量导出、暂存导出与卡片导出)
4. **拆分清理 `formulaCopy.js`**：
   - 提取 MathML 与 OMML 转换子模块，彻底移除 `replaceFormulasWithLatexOld` 等历史遗留废弃代码。

---

### 阶段 3：样式表模块化 (CSS 体系重构)
将 7,255 行的单体 `src/content.css` 拆分为模块化结构：
- `css/base.css`（变量、公共动效、毛玻璃混入类）
- `css/components.css`（统一的弹窗、Toast、iOS开关、药丸按钮）
- `css/features/*.css`（各独立业务模块专用样式）

---
*报告生成完毕。遵循铁律约束：未对任何业务源代码进行修改。*
