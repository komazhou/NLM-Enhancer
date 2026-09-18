# NLM Enhancer 项目核心规范与约束 (GEMINI.md)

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

## 检查与验证关卡 (Checklist for every task)

在完成任何编码任务后、交付用户前，必须执行以下验证：
1. **DRY 审查**：本次修改是否有与现有模块重叠的逻辑？是否优先使用了 `NLM.DOM`、`NLM.Storage`、`NLM.i18n`、`NLM.ChatAutocomplete`、`NLM.SourceDOM`？
2. **SRP 审查**：修改或新建的文件是否超过 500 行？函数是否超过 60 行？是否混合了 DOM 与业务逻辑？
3. **语法与格式校验**：必须通过 Node.js AST 校验（`node -e "new (require('vm').Script)(fs.readFileSync(...))"`）确保零语法错误。
4. **清单注册**：若新增了拆分子模块，必须在 `manifest.json` 的 `content_scripts` 中按依赖拓扑注册。
