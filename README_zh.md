<div align="center">
  <h1>📓 NLM Enhancer</h1>
  <p>
    <b>Google NotebookLM 的生产力增强补丁。</b><br>
    完美 MathML/LaTeX 公式导出、纯净 Markdown 下载、以及对话时间轴导航。
  </p>

  <p>
    <a href="https://chrome.google.com/webstore/detail/YOUR_EXTENSION_ID" target="_blank">
      <img src="https://img.shields.io/badge/Chrome_Web_Store-Pending-4285F4?style=flat-square&logo=googlechrome&logoColor=white" alt="Chrome">
    </a>
    <img src="https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square" alt="License">
    <img src="https://img.shields.io/github/stars/komazhou/NLM-Enhancer?style=flat-square&logo=github" alt="GitHub stars">
  </p>
  
  <p>
    <a href="./README.md">English</a> • 
    **简体中文**
  </p>
</div>

---

## 👋 为什么需要 NLM Enhancer?

Google 的 NotebookLM 是一款极其出色的文档分析工具，但对于研究人员、学生和专业人士来说，它存在一个令人沮丧的瓶颈：**导出复杂的数学公式。**

当你从 NotebookLM 复制极限、积分或矩阵并粘贴到 Microsoft Word 或 Markdown 编辑器时，格式会完全崩坏。

**NLM Enhancer** 正是为了解决这个问题而诞生的。通过深度 DOM 逆向解析技术，它能够无损地提取 NotebookLM 渲染的公式，并将其转换为标准的 LaTeX 或 MathML。不再有乱码，只有完美的公式，随时可用于您的论文、专利或研究报告。

---

## ✨ 核心功能 (v1.9.9)

### 📐 完美公式提取与 Mermaid 图表
- **点击即复制**：点击 NotebookLM 中的任何公式，支持 LaTeX、MathML（Word 原生公式）、MathType 混合模式一键复制。
- **Mermaid 工作室**：内嵌离线 Mermaid 渲染与交互式编辑器，支持 SVG/PNG 高清导出。

### 💾 全格式导出与整本打包
- **纯净导出**：一键将对话导出为 Markdown、PDF、Obsidian 笔记或 Anki 记忆卡（`.apkg`）。
- **整本 ZIP 打包 & Studio 工具箱**：通过原生 RPC 静默导出整本笔记本来源与 Studio 产物（音频概览、闪卡、测验等）。
- **对话存为来源**：一键将当前对话沉淀为笔记本来源，形成知识闭环。

### 🔗 NotebookLM + Gemini 双端深度增强
- **Gemini 归属胶囊与一键归入**：顶部显示归属笔记本并支持下拉查看过往对话，未归属时提供 `+` 按钮一键唤起原生「添加到笔记本」；标题栏支持自由拖拽调宽与双击恢复，重命名弹窗内置快捷状态与模块标签。
- **侧边栏对话分组与用量胶囊**：通用 5 大模块 + 任意「模块|主题」前缀动态自动分组，支持自定义显示数量与多余收缩；输入框下方双侧展示 5h/周限额胶囊并后台静默同步。
- **全功能跨端复用**：Gemini（含新版 Neon 界面与 Canvas 场景）全面支持划词引用（默认 Markdown `>` 引用块、浮条一键切样式）、右侧对话时间轴与全文检索、提示词库（含定制命名预设）、Mermaid Studio、公式复制、草稿防丢、默认模型锁定与排版增强。
- **来源卡片直达**：NotebookLM 侧边栏 Gemini 对话来源卡片支持一键直达原对话。

### 🗂️ 笔记本与来源高效管理
- **云端合集与模板复制**：支持原生云端合集分类、笔记本命名模板克隆、跨本快速切换与整本合并。
- **来源批量治理**：批量删除、去重、合并、打标签、长标题悬停完整预览，以及批量导入与网页右键剪藏选择器。

### 📍 时间轴导航与效率工具
- **对话时间轴 & 全文检索**：可视化侧边栏时间轴节点、Q&A 预加载全文检索、置顶问题与防自动滚动。
- **提示词库 & 输出语言切换**：输入 `#` / `/` / `$` / `!` 快捷联想提示词，支持页内一键切换 NotebookLM 输出语言与视频无水印下载。

---

## 🔒 隐私与安全 (零数据收集)

本扩展 **100% 本地运行**。
- 🚫 **无** 外部网络请求。
- 🚫 **无** 用户数据收集。
- 🚫 **无** 远程追踪代码。
您的敏感文档和对话历史严格保留在您的浏览器和 Google 服务器之间。

---

## 📥 安装说明

### 选项 1: Chrome 网上应用店
*(审核中，链接即将到来！)*

### 选项 2: 手动安装 (开发者模式)
1. 从 [Releases](#) 页面下载最新的 `NLM-Enhancer-main.zip` 或克隆本仓库。
2. 解压文件到文件夹。
3. 在浏览器地址栏输入 `chrome://extensions/`。
4. 开启右上角的 **“开发者模式”**。
5. 点击 **“加载已解压的扩展程序”** 并选择解压后的文件夹。

---

## 🙏 致谢与声明

本项目深度启发自 [**Gemini Voyager**](https://github.com/Nagi-ovo/gemini-voyager)。

虽然 Voyager 彻底改变了 Google Gemini 的 UI 和文件夹组织方式，但 **NLM Enhancer** 是从零开始（在 AI 的深度协助下）构建的，旨在解决一个完全不同的、高度特定的技术挑战：逆向工程 NotebookLM 复杂的 DOM 以提取无损公式。

我们采用了 Voyager 一些优雅的 UI 概念（如时间轴和提示词库），以提供熟悉且高效的体验。衷心感谢 Voyager 开发团队和开源社区在 AI 工作空间增强方面的开拓性贡献！

---

## ☕ 支持开发者

这个工具诞生于个人爱好，旨在解决现实工作流中的痛点。如果 NLM Enhancer 帮您解决了排版上的困扰，考虑请我喝杯咖啡。您的支持是我持续更新的动力！❤️

<div align="center">
  <p><b>通过微信 / 支付宝支持：</b></p>
  <table align="center" border="0" cellpadding="0" cellspacing="0">
    <tr>
      <td align="center" width="200">
        <img src="docs/wechat.png" alt="WeChat Pay" height="160"><br>
        <sub><b>微信支付 (WeChat Pay)</b></sub>
      </td>
      <td align="center" width="200">
        <img src="docs/alipay.png" alt="Alipay" height="160"><br>
        <sub><b>支付宝 (Alipay)</b></sub>
      </td>
    </tr>
  </table>
</div>
