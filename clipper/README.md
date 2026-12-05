# 📌 GN Clipper (Web Clipper for NotebookLM)

**GN Clipper** 是专为 Google NotebookLM（Gemini Notebook）打造的全网知识剪藏扩展。作为 NLM Enhancer 的姊妹项目，它专注于**知识输入流（Ingestion）**，帮助你随手将全网优质内容沉淀到 NotebookLM。

---

## ✨ 核心特性

1. **📑 任意网页/文章深度剪藏 (Readability)**
   - 自动识别正文主容器，去除广告、导航、侧边栏和无关干扰；
   - 支持**全文模式**与**选中文本模式**；
   - 自动生成结构化 Markdown、附带标题、原始 URL 与日期标签。

2. **📺 YouTube 视频 & 字幕抓取 (YouTube to NotebookLM)**
   - 在 YouTube 视频播放页一键抓取：视频标题、UP主/频道、描述简介；
   - 自动捕获视频时间轴字幕与解说文本（Transcript），轻松让 NotebookLM 生成音频概览或研读指南。

3. **💬 多平台 AI 对话一键沉淀 (AI Chats)**
   - 适配 **ChatGPT**、**Claude**、**DeepSeek**、**Perplexity**；
   - 将与 AI 的深度问答对一键转为标准 Markdown 来源，导入 NotebookLM 进行长期检索与知识链接。

4. **🚀 与 NLM Enhancer 无缝静默入库**
   - 如果浏览器已打开任意 NotebookLM 笔记本，点击 **“一键送入 NotebookLM”**，GN Clipper 将通过本地扩展桥接自动调用后台来源上传管道，**无需复制粘贴，实现真正的一秒入库**！
   - 如果未打开 NotebookLM，将自动格式化复制并一键唤起官方主页。

---

## 📥 安装与使用指南

1. 打开 Chromium 内核浏览器（Chrome / Edge / Brave / Arc）；
2. 访问 `chrome://extensions/` 并开启右上角 **"开发者模式" (Developer mode)**；
3. 点击 **"加载已解压的扩展程序" (Load unpacked)**；
4. 选择本项目根目录下的 **`clipper/`** 文件夹即可立即启用！

---

## 🔒 隐私与安全性

- **100% 本地运算**：正文提取算法全部在浏览器本地沙箱内运行；
- **零外部请求**：绝不向任何第三方服务器上传你的网页内容、账号或 Cookie；
- 数据直接在你浏览的网页和 Google NotebookLM 之间直连。
