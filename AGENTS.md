# Luma 协作约定

## 架构变更

[技术架构文档](https://note.bhwa233.com/notes/memo_8182ec50e5c849809ca831232c95761b) 是长期维护的设计依据。涉及框架选型、核心依赖、模块职责、领域契约、存储、同步、扩展边界或部署拓扑的改动，必须在同一轮同步到这份文档。

使用 EdgeEver MCP 读取最新 Markdown 和 revision，只修改对应章节，明确已实现、计划和迁移影响。用 expectedRevision 更新并回读验证；若版本冲突，重新读取并保留他人的修改。若无法写入，保留待同步内容并说明原因。不要把凭据写入仓库。

## 实施与验证

当前优先单人 Web 笔记的编辑与数据可靠性。自定义主题和 CSS 扩展暂缓。复杂交互先用 Google Stitch 设计，沿用 DESIGN.md 和 shadcn/ui。浏览器回归仅使用 Chrome，CHROMIUM_PATH 可指定本地 Chrome 可执行文件。
