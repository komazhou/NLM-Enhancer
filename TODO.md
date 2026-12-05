# 🚀 NLM Enhancer 轻量化演进路线图

基于 4 款竞品（Ultra Exporter / Notebook Clipper / NLM Tools / Kortex）深度对比与 `/grill-me` 决策收敛，本项目坚持**纯原生 JS、零构建、零重库、页内增强为主**的轻量化架构演进：

---

## ✅ 阶段 1：SRP 拆分 RPC 底座 + 高频原生 RPC 直通（已完成 `v1.9.7.10`）
- [x] **RPC 底座 SRP 解耦**：将 `src/utils/nlmRpc.js` 拆分为底层引擎 [nlmRpcCore.js](file:///d:/Dev_Git/NLM-Enhancer/src/utils/nlmRpcCore.js) 与业务客户端 [nlmRpc.js](file:///d:/Dev_Git/NLM-Enhancer/src/utils/nlmRpc.js)。
- [x] **一键清空对话 RPC (`J7Gthc`)**：接入 [contextHealth.js](file:///d:/Dev_Git/NLM-Enhancer/src/features/contextHealth.js)，替代脆弱 DOM 模拟（保留 DOM 兜底）。
- [x] **首页笔记本重命名 (`s0tc2d`)**：接入 [notebookManager.js](file:///d:/Dev_Git/NLM-Enhancer/src/features/notebooks/notebookManager.js)，支持卡片内一键改名。
- [x] **Drive 过期检测 (`yR9Yof`) + 精准同步 (`FLmJqe`)**：接入 [batchDeleteSources.js](file:///d:/Dev_Git/NLM-Enhancer/src/features/batchDeleteSources.js)，同步前自动检测过期状态。
- [x] **AI 输出语言快切 (`hT54vc`)**：新增 [outputLanguage.js](file:///d:/Dev_Git/NLM-Enhancer/src/features/outputLanguage.js) 悬浮胶囊，一键切换输出语言。

## ✅ 阶段 2：云端原生合集与轻量输入增强（已完成 `v1.9.7.12`）
- [x] **Google 原生云端标签/合集同步**：新增 [nlmRpcCollections.js](file:///d:/Dev_Git/NLM-Enhancer/src/utils/nlmRpcCollections.js) 与 [notebookCollections.js](file:///d:/Dev_Git/NLM-Enhancer/src/features/notebooks/notebookCollections.js)，接入 `I3xc3c` / `agX4Bc` / `le8sX` / `GyzE7e`，首页笔记本分类随 Google 账号跨设备同步，向下兼容标题前缀标签。
- [x] **轻量可选权限剪藏增强**：在 [manifest.json](file:///d:/Dev_Git/NLM-Enhancer/manifest.json) 申请 `contextMenus` 与 `optional_permissions: ["tabs"]`，新增 [batchImportModal.js](file:///d:/Dev_Git/NLM-Enhancer/src/features/sources/batchImportModal.js)，支持网页右键发送当前页/链接/划词到 NLM，以及页内一键导入当前窗口已打开标签页与批量 URL / Sitemap。

## ✅ 阶段 3：Studio 产物全量 RPC 化 + 轻量打包 + 研究自动化（已完成 `v1.9.7.13`）
- [x] **Studio 产物原生 RPC 读取与管理**：新增 [nlmRpcStudio.js](file:///d:/Dev_Git/NLM-Enhancer/src/utils/nlmRpcStudio.js)，接入 `gArtLc` / `v9rmvd` / `rc3d8d` / `V5N4be`。
- [x] **零依赖产物导出**：新增 [studioToolkitModal.js](file:///d:/Dev_Git/NLM-Enhancer/src/features/studio/studioToolkitModal.js)，支持音频概览一键离线下载、测验导出为 CSV/Markdown、闪卡导出为 TSV/Markdown。
- [x] **轻量整本打包 ZIP**：新增零依赖纯原生 [miniZip.js](file:///d:/Dev_Git/NLM-Enhancer/src/utils/miniZip.js)（~73 行），实现整本来源 + 对话记录 + Studio 产物一键打包下载。
- [x] **Fast / Deep Research 自动化**：接入 `Ljjv0c` / `QA9ei` / `e3bVqc` / `LBwxtb`，支持页内快捷发起联网研究并自动入库。

## ⏸️ 已剥离暂缓的重型能力（避免体积膨胀与架构变重）
- Chrome SidePanel / 独立 React Dashboard 工作台。
- 重型二进制生成库（原生 `.docx` / `.pptx` / `pdf-lib` / `sql.js` 真 `.apkg`）。
- 将 `clipper/` 全网 15 站点脚本合并进主扩展、多 Google 账号切换（`cookies` 敏感权限）与第三方云端后端（托管分享/播客 RSS/Notion·MCP）。
