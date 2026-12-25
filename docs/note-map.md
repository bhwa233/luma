# 笔记地图

## 设计原稿

- [桌面原稿](https://stitch.withgoogle.com/projects/240401153725006838?node-id=af5c2a498d124745b8a673e15b5a9fd2) · [原图](design/Luma-note-map-desktop.png)
- [390px 手机原稿](https://stitch.withgoogle.com/projects/240401153725006838?node-id=e93e59244a4e4e00959b614eba94d7a3) · [原图](design/Luma-note-map-mobile.png)

以上由 Stitch MCP 在现有 Luma 项目使用示例数据生成。不替换原导航、现有移动目录选择器、编辑器或工作台。保留 Excalidraw 原生选择、平移、文本、绘图、形状、箭头和视图缩放工具；移动目录与自由拖动明确分离。

## 技术架构与数据安全

- 新增按需加载的 `#/note-map`，从当前工作区的未回收资源（笔记、文件夹、表格、快捷方式）生成稳定卡片和父子线，画布不是目录数据源。父子关系以 `Resource.parent` 和 `order` 为准。打开资源使用原工作区路由，明确的「移动资源」调用已有目录选择器、合法性校验、修订和提交机制。
- Excalidraw MIT 0.18.1 提供可平移缩放的无限画布。卡片通过受限的 `renderEmbeddable` 仅渲染本工作区已知资源的标题、摘要和数量；不加载任意 iframe、远程网页或外部图片，卡片 URL 仅作内部标识。第一阶段不在卡片内挂载多个 Tiptap/VTable 编辑器；打开时走原编辑器，保持数据一致与低开销。
- 文件夹路由为 `#/folder/{id}/list`、`cards`、`board`。三视图共用目录排序。按账号记住每个文件夹的视图，标签页按白板和窗口宽度保存视口。
- 全局和每个文件夹分别使用独立修订记录。全局 ID 为 `luma-global-map`，文件夹 ID 派生自文件夹标识。记录使用内部 note 存储格式、空正文和独立的 `pageStyle.noteMap` 场景。校验保留 ID 和所属目录，目录索引、普通搜索及公开笔记排除场景。父文件夹回收后白板随目录隐藏，恢复后重新显示。无需生产迁移。旧 PR 未发布，测试分支默认工作台中的试验场景不自动迁移。
- 浏览器首次修改才创建记录。HTTP v1 和 MCP 用 `ensure_note_map` 初始化或取得已有版本，指定可选 folderId 和 mutationId。list_blocks 读取，set_page_style 按版本写入整张场景，必须使用新的幂等键。真实目录移动通过 update_resource 完成。权限、历史、审计、IndexedDB、同步沿用资源仓库。
- 场景限制为 20,000 个坐标、1,000 个注释、单段文字 20,000 字符、整体 450,000 字符。写入延迟 500ms，标签页草稿按账号和目录隔离。IndexedDB 成功后更新内存，失败可重试。版本冲突保留可导出的草稿。超限暂停写入，支持导出和确认回退。草稿超出会话存储配额时尝试立即下载。
- 当前不提供跨目录引用、任意白板、公开分享、图片导入或卡片内编辑。首屏按分支折叠，摘要仅计算可见分支。大规模展开仍受浏览器渲染性能限制。Excalidraw 在线字体可能使用 esm.sh 回退。

## 验证

Chrome 用例见 tests/folder-views.spec.ts、tests/note-map.spec.ts、tests/tree.spec.ts、tests/sidebar-selection.spec.ts 和 tests/directory-journal.spec.ts。隔离 Worker 双入口及双浏览器验证见 integration/coverage.mjs 和 integration/board-sync.mjs。设计稿与实际差异见 [UI 索引](ui-review.md)。
