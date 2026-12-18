# NLM-Enhancer 跨工具交接单 (HANDOFF)

> 更新时间：2026-12-18 | 维护方式：每次跨工具切换前覆盖更新，控制在 60 行内。

## 1. 当前状态
- **分支 / 版本**：`main` | `manifest.json` 当前版本：`v1.9.9.7`
- **最近一次提交**：`0a23bcd` (2026-12-09) 移除未使用 `notifications` 权限 (v1.9.8.1)
- **工作区状态**：已于 2026-12-18 建立 Git 检查点存档，当前工作区干净（v1.9.9.7 源码与合并后的 AGENTS.md 均已入库）。

## 2. 进行中 / 未完成
- 规范文件已完成三合一：唯一真相源已统一至根目录 `AGENTS.md`，`GEMINI.md` / `CLAUDE.md` 已改为指向指针。
- 积压的 v1.9.9.x 业务代码尚未做 Git 存档点提交。

## 3. 关键决策与防回退（勿破坏）
- 修改 `manifest.json` 绝对禁止覆盖或删除 `gemini.google.com` 的 `host_permissions`、`content_scripts` 与 `web_accessible_resources`。
- 每次代码交付前必须先读 `manifest.json` 确认当前版本，并自动递增第 4 位调试版本号，首行输出 `本次更新版本：vX.Y.Z.D`。
- 规则统一只改 `AGENTS.md`，不要在 `GEMINI.md` / `CLAUDE.md` 中另起炉灶。

## 4. 下一步指令（Next Action）
1. 在继续开发新功能前，先执行 `git status` 检查当前 55 项改动，确认无多余临时文件后按里程碑做一次 `git commit` 存档。
2. 后续所有功能开发/修复以 `AGENTS.md` 与 `TODO.md` 为准，收工前更新本文件并提交。
