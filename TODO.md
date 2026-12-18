# 🚀 NLM Enhancer 轻量化演进路线图

坚持**纯原生 JS、零构建、零重库、SRP/DRY、原生 RPC 优先、页内增强为主**的架构底线，构建覆盖 **NotebookLM + Gemini** 的统一轻量化增强套件。

---

## ✅ 历史里程碑（v1.9.7 ~ v1.9.8.1 已完成）
- [x] **阶段 1–3（NotebookLM 深度治理）**：SRP 拆分 RPC 底座、一键清空对话/重命名/Drive 过期检测/输出语言快切、Google 原生云端合集、网页右键剪藏与批量 URL 导入、Studio 工具箱、整本 ZIP 打包（`miniZip.js`）、Fast/Deep Research 自动化。
- [x] **Gemini 联动首发**：顶部会话标题与原生 RPC 重命名（`MUAZcd`）、归属笔记本双端跳转胶囊与过往对话浮层（`MaZiqc`）、移动对话即时搜索、Gemini 划词引用回复。

---

## 🚧 Phase 1：站点适配层 + 存量核心引擎双端复用（替代 Voyager 日常高频能力）
- [x] **新增轻量站点适配层 `NLM.Site`**：新建 `src/utils/siteAdapter.js`、`src/utils/adapters/nlmAdapter.js`、`src/utils/adapters/geminiAdapter.js`，并由 `NLM.DOM` 在 Gemini 端自动委派，实现 DOM 选择器与业务引擎解耦。
- [x] **双端复用 8 大核心模块**：将 `FormulaCopy`、`Timeline + TimelineSearch`、`PromptVault`（双端共享词库 + JSON 导入导出兼容 Voyager）、`MermaidRender`、`DraftSave`、`SendBehavior`、`PreventScroll`、`PinnedQuestion` 接入 `gemini.google.com`。
- [x] **Popup Gemini 独立开关面板**：在 Gemini Tab 中提供独立模块开关，保持与 NotebookLM 端隔离且偏好共享。

## 🚧 Phase 2：Gemini 独有高频刚需补齐
- [x] **Gemini 用量指示条（5h + 周配额）**：升级 `usageTracker.js` 实现双端复用（NLM 显示 `日 / 周`，Gemini 显示 `5h / 周` + 重置倒计时 + 75%/90% 阈值告警），支持点击同步官方用量面板与跨标签页本地缓存。
- [x] **版面宽窄与字号调节（`geminiLayoutTweaks.js`）**：纯 CSS 变量注入，支持对话宽度（40%–100%）与正文/代码字号（80%–150%）实时调节。
- [x] **Markdown 粗体渲染修复（`geminiMarkdownFix.js`）**：自动修复 Gemini 偶发的 `**加粗**` 未渲染问题。
- [x] **默认模型锁定（`geminiModelLock.js`）**：支持记忆并在新对话自动切换至常用模型。
- [ ] **Gemini 对话导出增强**：复用 `src/features/export/`，补充 Gemini 专用解析器与 Deep Research 思考过程/参考链接提取。

## ⏸️ 明确暂缓 / 不做的范围
- AI 生成图去水印（官方已原生提供选项，不再重复建设）。
- 侧边栏多级文件夹 / 批量删除对话（暂缓，优先依托原生 Notebook + 归属胶囊与过往对话浮层）。
- 跨平台（ChatGPT / Claude / DeepSeek / Kimi）、JSON 插件引擎、飘雪/樱花特效、Google Drive OAuth 同步。
