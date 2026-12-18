# NLM Enhancer 项目核心规范与架构守则 (AGENTS.md · 单一真相源)

本文件是 **NLM Enhancer** 项目的最高级别架构健康与代码开发准则。在本项目进行的**任何对话、新功能开发、缺陷修复或重构**中，必须**无条件、严格遵守**以下规范。

---

## 核心法则一：SRP（单一职责原则 - Single Responsibility Principle）

### 1. 代码规模硬性约束
- **文件行数红线**：原则上单个业务模块源码文件不超过 **500 行**；若超过 **800 行**，必须立即触发职责拆分与子模块解耦，严禁单文件膨胀为 1000+ 行的巨石代码。
- **函数行数红线**：单个函数/方法长度原则上不超过 **60 行**；超过者必须拆分提炼为独立命名的纯函数或内部辅助方法。

### 2. 职责解耦与关注点分离架构
- **DOM 操作与业务状态解耦**：
  - 涉及 Google NotebookLM 底层混淆类名、DOM 探测启发式算法、模拟点击、DOM 轮询的逻辑，必须封装在专用的 DOM 子模块中（例如 `src/features/sources/sourceDom.js` 中的 `NLM.SourceDOM`），业务与交互层只调用其暴露的语义化接口。
- **UI 视图/弹窗与底层算法/引擎解耦**：
  - 复杂模态窗、全屏编辑器（如 Mermaid Studio）必须独立成专有模块（如 `mermaidEditorModal.js`），与底层图像处理/导出算法（如 `svgExport.js`）及页面拦截渲染器（如 `mermaidRender.js`）严格分离。
- **轻量协调者模式 (Coordinator Pattern)**：
  - 复合功能入口必须作为高层协调者（如 `batchDeleteSources.js`、`mermaidRender.js`），仅负责子模块装配、事件路由与生命周期编排，自身严禁混入具体的 DOM 遍历、复杂正则清洗或算法计算。

---

## 核心法则二：DRY（不要重复你自己 - Don't Repeat Yourself）

### 1. 零容忍代码拷贝
- 严禁在不同功能文件中复制、粘贴相同或逻辑相似的代码片段。
- 凡在 2 处及以上出现的通用逻辑，必须立即下沉至基础工具层或公共组件层。

### 2. 强制复用公共基础设施
- **DOM 与交互基础设施 (`src/utils/dom.js` -> `NLM.DOM`)**：
  - 查找聊天滚动区域必须调用 `NLM.DOM.findChatScrollContainer()`，严禁自行编写递归选择器。
  - 面板拖拽缩放必须调用 `NLM.DOM.makeResizable()`。
  - HTML 字符转义必须调用 `NLM.DOM.escapeHtml()`。
  - 剪贴板写入与成功反馈必须调用 `NLM.DOM.copyToClipboard()`。
- **聊天输入框联想组件 (`src/components/chatAutocomplete.js` -> `NLM.ChatAutocomplete`)**：
  - 任何涉及在输入框中触发浮层联想（如 `@` 引用数据源、`/` 提示词库等）的功能，必须统一接入 `NLM.ChatAutocomplete`，严禁私自监听 `keydown` 绘制浮窗。
- **存储与配置单一事实源 (`src/utils/storage.js` -> `NLM.Storage`)**：
  - 配置读取与写入必须统一通过 `NLM.Storage`，禁止散落硬编码的配置默认值字典；Popup 页面必须与主注入脚本共用同一套配置源。
- **多语言国际化 (`src/utils/i18n.js` -> `NLM.i18n`)**：
  - 所有用户可见文案必须在 `_locales/*/messages.json` 注册，并统一通过 `NLM.i18n.get()` 读取，严禁硬编码或在组件内部私自请求 json 词表。
- **数据源提取复用 (`src/features/sources/sourceDom.js` -> `NLM.SourceDOM`)**：
  - 任何模块需要获取侧边栏数据源列表或模拟选中，必须直接复用 `NLM.SourceDOM.getVisibleSources()`，严禁重写私有解析逻辑。

---

## 核心法则三：性能与稳定性防御（P0 级红线）

1. **防多 Frame 注入雪崩**：
   - 所有 Content Scripts 业务逻辑入口必须前置判定 `window.top === window.self`，阻断在无关第三方 iframe 中重复挂载。
2. **严禁无休止轮询**：
   - 严禁使用未设退出机制的 `setInterval` 长期轮询 DOM；必须优先采用节流防抖的 `MutationObserver` 响应式监听。
3. **精准 MutationObserver 监听**：
   - 监听 DOM 树时，严禁滥用 `characterData: true` 或全文档全深度的深度监听；必须限制在目标容器节点，且回调必须施加防抖（Debounce）处理。
4. **内存防泄漏约束**：
   - 凡提供 `init()` 的功能模块，必须对称实现 `destroy()` 方法，及时解绑 window/document 全局事件监听器并断开 MutationObserver。

---

## 核心法则四：自动化 4 位版本管理规范（免讨论机制）

### 1. 4 位版本号层级规范 (`X.Y.Z.D`)
- **第 1 位 (X - 大版本)**：大版本升级，仅用于重大架构重写、整体技术栈跃迁或核心主流程功能增加。
- **第 2 位 (Y - 小版本)**：小版本升级，用于业务子模块增加或中等规模功能扩展。
- **第 3 位 (Z - 发布版)**：正式发布版本号，用于对外公开发布、提交商店审核或里程碑稳定版本。
- **第 4 位 (D - 调试版)**：调试版本号，日常调试、缺陷修复、细节微调时自动递增该位。

### 2. 自动化自增与回复格式
- **前置探知当前版本（跨对话强同步铁律）**：在任何会话或对话开始交付前，Agent **必须首先主动读取 `manifest.json`**，确认当前最新版本号基准（如 `1.9.5.13`），严禁凭历史短期记忆猜测，坚决杜绝版本号倒退回旧版本。
- **免讨论机制**：严禁在对话中与用户反复讨论版本号的确认与命名方式；日常开发中凡涉及代码改动交付，必须在当前实际版本号基础上**自动递增第 4 位调试版本号**（例如从 `1.9.5.13` 递增至 `1.9.5.14`），除非用户明确指示升级大版本、小版本或发布版本。
- **首行强制输出**：向用户回复的**第一行**，必须统一且醒目地打印：`本次更新版本：vX.Y.Z.D`。

---

## 核心法则五：Google 原生 RPC 资产与通信体系 (对标逆向最佳实践)

为了保证插件不受 NotebookLM 前端混淆 DOM 改版的影响，优先采用对标插件（Notebook Clipper、KORTEX）逆向提取的 Google 原生 `batchexecute` 内部 RPC 体系：

### 1. 架构分层
- **Background Service Worker**：作为唯一网络执行实体，直接持有与管理会话 Cookie，通过 `NLM.RpcCore`（`src/utils/nlmRpcCore.js`）中的 `fetchFreshTokens()` 从主页 HTML 解析 `cfb2h`（buildToken）与 `SNlM0e`（authToken）并缓存在内存中（TTL 5分钟），由 `NLM.Rpc`（`src/utils/nlmRpc.js`）及扩展模块 `src/utils/nlmRpcCollections.js`、`src/utils/nlmRpcStudio.js` 封装业务接口。
- **Content Scripts**：通过 `NLM.Rpc` 消息通道（`NLM_EXEC_RPC`）向 Background 派发请求，严禁在页面端直接伪造跨域请求。

### 2. 官方 RPC 接口清单 (RPC ID Registry)
- `wXbhsf`：拉取用户全量笔记本列表（包含标题、ID、图标、数据源列表与数据源标题，用于跨本穿透检索）。
- `rLM1Ne`：拉取指定笔记本内所有数据源清单（ID、标题、类型代号）。
- `hizoJc`：静默读取单个数据源完整正文文本（无需在页面中点击打开来源抽屉）。
- `tGMBJ`：批量删除指定数据源。
- `b7Wfje`：重命名指定数据源（支持批量打标签与批量重命名，彻底取代 DOM 模拟点击）。
- `izAoDd`：静默追加数据源（文本、Markdown、网页 URL、YouTube 视频等无感剪藏核心）。
- `hPTbtc` + `khqZz`：全量对话拉取（`hPTbtc` 获取会话 convId，`khqZz` 分页拉取所有问答轮次，彻底取代前端滚动探测）。
- `ZwVcOc`：拉取账户配额上限（笔记本数、数据源上限、单源字符上限）。
- `CCqFvf`：创建新笔记本。
- `te3DCe`：云端复制/克隆笔记本。
- `WWINqb`：删除指定笔记本。
- `FLmJqe`：Google Drive 关联文件静默同步。
- `s0tc2d`：重命名笔记本（替代首页卡片 DOM 模拟点击）。
- `J7Gthc`：清空/删除当前笔记本对话历史（用于归档清屏优先原生 RPC，失败回退 DOM）。
- `yR9Yof`：批量检测 Google Drive 关联数据源是否过期（配合 `FLmJqe` 仅同步过期源）。
- `hT54vc`：切换 NotebookLM 全局输出语言（用于页内语言快捷切换胶囊）。
- `I3xc3c` / `agX4Bc` / `le8sX` / `GyzE7e`：Google 原生云端合集/标签的列表、创建、成员增删改与删除。
- `gArtLc` / `v9rmvd` / `rc3d8d` / `V5N4be`：Studio 产物（音频概览、闪卡、测验等）的列举、详情读取、重命名与删除。
- `Ljjv0c` / `QA9ei` / `e3bVqc` / `LBwxtb`：Fast / Deep Research 联网研究启动、任务轮询与候选来源一键导入。
- `MUAZcd` (Gemini)：Gemini 对话标题云端重命名（Payload: `[null, [["title"], ["c_<convId>", newTitle]], null, "generic"]`，彻底杜绝侧边栏 DOM 模拟点击失效）。
- `MaZiqc` (Gemini)：拉取指定笔记本下的过往对话列表（Payload: `[30, cursor, [null, null, 1, "notebooks/<notebookId>", 1]]`，`source-path: /notebook/<notebookId>`，用于顶部归属笔记本胶囊的过往对话下拉浮层）。

---

## 核心法则六：导出预览与清洗安全标准

1. **预览弹窗独立内嵌化（杜绝原生阻塞）**：
   - 预览窗口内严禁调用浏览器的原生 `alert()` / `confirm()`，避免跨域归属至母页面造成母页面被模态弹窗拦截卡死；所有交互提示必须使用预览窗口自身挂载的悬浮轻量 Toast（`.nlm-preview-toast`）。
2. **正文角标智能预包装与双重物理清洗**：
   - 提取正文时，必须通过正则预包装将 `[1, 2]`、`[1]`、`[3-5]` 等角标字符封装为 `<span class="citation-marker" data-citation="...">`。
   - 界面预览通过 CSS 类名 `body.nlm-clean-citations .citation-marker` 瞬间隐藏；
   - 导出为 Markdown/Word/Obsidian/PDF 时，执行 DOM 移除与正则字符串替换双重物理剥离，彻底杜绝角标残留。

---

## 核心法则七：极限节省 Token 与高效输出规范

1. **禁止废话和客套回复**：
   - 严禁任何形式的开场寒暄、客套用语与冗余过渡句，直接输出核心结论、代码或操作结果。
2. **限制长对话死循环思考**：
   - 严禁在长对话中陷入重复自我推演的死循环；明确任务目标后必须快速收敛思考，直接进入有效行动。

---

## 核心法则八：数学公式抓取、转译与 MathType 兼容性工程规范

为保证从 NotebookLM 对话流复制的数学公式在粘贴至 Microsoft Word、Markdown 编辑器或通过 MathType “Convert Equations” 转译时 100% 稳定可靠，必须严格遵守以下工程规范：

### 1. 单一事实源与集中归一化 (DRY)
- 所有的 LaTeX/MathML 归一化清洗逻辑必须收敛于 `src/features/formulaCopy.js` 中的 `FormulaNormalizer` 与 `cleanExtractedText`，严禁在其他模块散落私有正则表达式或私自执行公式字符串替换。

### 2. MathType 语法降维与兼容矩阵 (MathType Compatibility Matrix)
- **字体降维**：`\mathtt{...}` 降维映射为 `\mathrm{...}`（MathType 核心 TeX 字典仅支持 `\mathrm`, `\mathbf`, `\mathit`, `\mathsf` 等，不支持 Typewriter 等宽字体）。
- **逻辑箭头宏降维**：
  - `\impliedby` 降维映射为标准 `\Longleftarrow`；
  - `\implies` 降维映射为标准 `\Longrightarrow`；
  - `\iff` 降维映射为标准 `\Longleftrightarrow`（彻底杜绝 MathType 报红或在 Word 中渲染为字符缺失的黑底问号菱形 `◆`）。
- **希腊字母变体降维**：`\varkappa` $\to$ `\kappa`，`\varpi` $\to$ `\pi`，大写变体（`\varDelta`, `\varTheta`, `\varLambda` 等）统一降维为标准大写字母。
- **AMS 多行环境降维**：`align`, `alignat`, `gather`, `split`, `dcases` 统一转译降维为 MathType 通用支持的 `matrix` 与 `cases` 环境。
- **Plain TeX 宏与间距**：`{n \choose k}` $\to$ `\binom{n}{k}`，微观间距 `\hskip`, `\hspace` 统一降维为 `\quad`，连续句号 `...` 自动归一化为 `\dots`。
- **修饰符与边框剥离**：`\fbox`, `\boxed`, `\cancel`, `\color`, `\colorbox` 物理剥离包裹外壳，保留核心公式正文。

### 3. 跨段落吞噬与乱码防御三道红线 (Anti-Mojibake & Cross-paragraph Guard)
- **红线一（反引号代码区优先隔离与转义保护）**：
  - 在清洗任何公式定界符之前，必须最前置抽离反引号代码块（````...```` 和 `` `...` ``）为独立占位符；
  - 若行内代码中出现非公式属性的展示性 `$`（如说明语法中的 `` `$...$` `` 或 `` `$$...$$` ``），必须自动将其内部的 `$` 转义为 `\$`，彻底阻断 MathType 在 Word 扫描时将代码演示中的 `$` 误当成公式定界符而跨段落吞噬后续中文与正文公式。
- **红线二（非公式汉字阻断守卫）**：
  - 行内公式正则匹配时，严格校验候选内容：凡夹带汉字（`[\u4e00-\u9fa5]`）的文本一律阻断，坚决不得作为公式归一化或包装，防止中文段落被误当成 LaTeX 代码编译。
- **红线三（剪贴板 HTML UTF-8 强制注入）**：
  - 无论用户选择何种复制格式，凡写入系统剪贴板的 `text/html` 富文本，必须统一经由 `wrapMathMLForWordHtml` 注入带有 `<meta charset="utf-8">` 的完整文档头，杜绝 Windows 剪贴板在 ANSI 与 GBK 之间发生 Latin-1 乱码降级（如 `µl © ä Ö...`）。

### 4. 紧凑排版防御（防空行残留）
- 自动消除“冒号标签与紧随其后的块级公式”、“Markdown 标题与首个列表项”、“列表项与块级公式”之间的多余双换行，确保粘贴至 Word 中排版紧凑。

### 5. 双轨文本基准比对测试法 (Dual-Track Pure Text Benchmark Diffing)
- **摒弃多层间接转换排查**：坚决摒弃“Word转换 -> 截图比对 -> 视觉猜测”的低效排查路径，杜绝因第三方软件（Word/MathType）字体、转换器兼容差异或图像识别误差带来的多层混淆。
- **纯文本双轨对照标准流程**：
  1. **基准文本 (Raw Ground Truth)**：在**关闭/无插件**状态下，直接从 NotebookLM 复制出的原始渲染纯文本（未经任何插件脚本拦截清洗）。
  2. **处理文本 (Enhanced Cleaned Text)**：在**开启插件**状态下，点击复制或提取出的处理文本。
  3. **Diff 驱动精准微观修复**：通过文本比对工具（如 `git diff`, `code --diff` 或专用脚本）直接比对两份文本，精确检验：
     - 公式定界符是否完整闭合、无丢失无冗余；
     - LaTeX 语法转译是否准确且具备最强兼容性；
     - 标点、空白符、中文字符与代码块是否 100% 保真；
     - 确保输出的“处理文本”是符合工业级标准的最高兼容度黄金 LaTeX 文本。

---

## 核心法则九：对标 Notebook Clipper 的知识剪藏输入流与多端协同架构规范 (Clipper Ingestion Architecture)

为构建完整的“全网信息剪藏 $\to$ 结构化清洗 $\to$ 静默入库 $\to$ 深度对话与工作台消费”闭环，项目全面借鉴并吸收了 **Notebook Clipper** 的知识输入端最佳实践：

### 1. 双星协同架构与定位隔离
- **知识工作台 (NLM Enhancer - 主干)**：聚焦于 NotebookLM 站内的阅读、思考过程提炼、对话导出、公式转译、图表渲染与数据源重构（消费与深度加工层）。
- **知识输入端 (GN Clipper - `clipper/`)**：聚焦于全网多端多模态数据的抓取、清洗与静默送入 NotebookLM（输入流层）。
- **跨端轻量 Bridge 协议 (`clipper/utils/bridge.js`)**：
  - 在外部网页/内容平台中，通过扩展消息通道直接与活跃的 NotebookLM 标签页或 Background Service Worker 通信；
  - 达成“无需手动复制粘贴、一键无感直达 NotebookLM 来源抽屉”的秒级静默入库体验；
  - 若用户未打开 NotebookLM 页面，提供优雅降级：格式化复制到剪贴板并快捷唤起官方主页。

### 2. 多模态与多平台提取器矩阵 (Extractors Registry)
- **通用网页正文 (`pageExtractor.js`)**：基于 Readability 算法深度清洗正文，剔除广告、导航与浮层，结构化提取元数据（URL、作者、发布日期、Markdown 标题树）。
- **YouTube 深度抓取 (`youtubeExtractor.js` / `youtubeSniffer.js`)**：提取视频元数据、UP 主信息，并精准捕获时间轴字幕（Transcript），方便 NotebookLM 一键生成音频概览或研读书签。
- **社交媒体长文与线程 (`xExtractor.js` / `redditExtractor.js`)**：抓取 X/Twitter 完整长推文 Thread 与 Reddit 帖子正文及高赞嵌套讨论。
- **主流 AI 对话流沉淀 (`aiChatExtractor.js`)**：无缝适配 ChatGPT、Claude、DeepSeek、Perplexity，将多轮问答结构化导出为 Markdown 数据源。

### 3. 数据源静默注入与智能路由
- **直连底层上传管道**：依托原生 RPC `izAoDd`（添加文本/URL 数据源），绕过前端脆弱的 DOM 模拟点击，实现静默注入。
- **笔记本选择与快速路由 (`notebookSelectorModal.js`)**：本地缓存最近使用的笔记本列表，支持快捷拼音/模糊检索，支持一键在目标笔记本创建新数据源。

---

## 核心法则十：已知技术边界与降维妥协 (Technical Boundaries & Degradation)

### 1. 跨笔记本数据源迁移的“纯文本降维”限制
由于 Google 官方未提供跨本直接复制/移动数据源的原生接口，我们通过底层双向 RPC（`hizoJc` 读取正文 $\to$ `izAoDd` 目标本写入新正文）实现跨本复制时，必须遵守以下格式降维事实：
- **无法保留原始二进制结构**：跨本复制的 PDF、Google Docs 文档在目标笔记本中将不可逆地转换为纯**文本 (Text)** 类型的来源。
- **视图与同步丢失**：原 PDF 的排版/图片视图，以及 Google Drive 的动态同步绑定属性将在迁移后永久丢失。
- 只有在明确告知用户并接受此“降维事实”的前提下，才可着手开发跨本迁移等涉及原始附件属性转变的功能。

---

## 核心法则十一：NotebookLM + Gemini 双星架构与 Manifest 终极保护红线

本插件已升级为支持 **Google NotebookLM** 与 **Google Gemini** 双平台的统一增强套件：
1. **架构隔离（SRP）**：
   - NotebookLM 逻辑位于 `src/features/*`，由 `src/content.js` 统一引导；
   - Gemini 逻辑收敛于 `src/features/gemini/*`，由专有入口 `src/geminiContent.js` 引导；
   - 两套逻辑互相独立运行，严禁相互穿透导致跨域污染。
2. **Manifest 终极保护红线（跨对话防覆盖铁律）**：
   - 无论在哪个对话或任务中更新 `manifest.json`，**绝对禁止移除或覆盖 Gemini 相关的配置块**：
     1. `host_permissions` 中的 `"https://gemini.google.com/*"`；
     2. `content_scripts` 针对 Gemini 的独立规则块（包含 `i18n.js`, `storage.js`, `dom.js`, `geminiChatTitle.js`, `geminiContent.js` 及对应 css）；
     3. `web_accessible_resources` 对 `"https://gemini.google.com/*"` 的授权匹配。
   - 每次修改 `manifest.json` 后，必须执行双平台注册完整性复核。

---

## 检查与验证关卡 (Checklist for every task)

在完成任何编码任务后、交付用户前，必须执行以下验证：
1. **DRY 审查**：本次修改是否有与现有模块重叠的逻辑？是否优先使用了 `NLM.DOM`、`NLM.Storage`、`NLM.i18n`、`NLM.ChatAutocomplete`、`NLM.SourceDOM`、`NLM.Rpc`？
2. **SRP 审查**：修改或新建的文件是否超过 500 行？函数是否超过 60 行？是否混合了 DOM 与业务逻辑？
3. **4 位版本号自增**：`manifest.json` 是否已自动递增第 4 位调试版本号？
4. **语法与格式校验**：必须通过 Node.js AST 校验（`node -e "new (require('vm').Script)(fs.readFileSync(...))"`）确保零语法错误。
5. **清单注册与双平台保护**：若新增了拆分子模块，必须在 `manifest.json` 的 `content_scripts` 中按依赖拓扑注册；且**绝对保证 NotebookLM 与 Gemini 双平台配置同时存在**。
6. **版本首行输出**：回复第一行是否打印了 4 位版本号？（规范持久化改由用户按需调用系统自带 `/learn`，不再在文末主动询问。）

---

## 核心法则十二：核心实现模式与代码风格（合并自原 CLAUDE.md）

1. **统一预览与导出机制（Preview Stage Pattern）**：无论是全量导出还是知识购物车（`stashCart.js`），均先渲染至标准 HTML 预览窗供用户编辑（删消息、改 `<h1>` 标题），再由预览窗 DOM 实时转换为 Markdown / Word（HTML-to-Doc）/ PDF（`window.print()`），确保所见即所得与导出引擎复用。
2. **存储分层策略**：
   - `chrome.storage.sync`：用户偏好设置（功能开关、公式格式、界面比例）；
   - `chrome.storage.local`：大规模数据（知识购物车内容、历史提问记录）。
3. **代码模块风格**：采用 IIFE 命名空间模式（`NLM.ModuleName = (() => { ... })()`）避免全局变量污染；正式发布使用 3 位版本号，日常开发调试遵循核心法则四自动递增 4 位版本号（每位独立递增，不逢 10 进位）。

