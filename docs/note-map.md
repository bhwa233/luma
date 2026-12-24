# 笔记地图（功能分支）

## 设计原稿

- [桌面原稿](https://stitch.withgoogle.com/projects/240401153725006838?node-id=af5c2a498d124745b8a673e15b5a9fd2) · [原图](design/Luma-note-map-desktop.png)
- [390px 手机原稿](https://stitch.withgoogle.com/projects/240401153725006838?node-id=e93e59244a4e4e00959b614eba94d7a3) · [原图](design/Luma-note-map-mobile.png)

以上由 Stitch MCP 在现有 Luma 项目使用示例数据生成。不替换原导航、现有移动目录选择器、编辑器或工作台。保留 Excalidraw 原生选择、平移、文本、绘图、形状、箭头和视图缩放工具；移动目录与自由拖动明确分离。

## 技术架构与数据安全

- 新增按需加载的 `#/note-map`，从当前工作区的未回收资源（笔记、文件夹、表格、快捷方式）生成稳定卡片和父子线，画布不是目录数据源。父子关系以 `Resource.parent` 和 `order` 为准。打开资源使用原工作区路由，明确的「移动资源」调用已有目录选择器、合法性校验、修订和提交机制。
- Excalidraw MIT 0.18.1 提供可平移缩放的无限画布。卡片通过受限的 `renderEmbeddable` 仅渲染本工作区已知资源的标题、摘要和数量；不加载任意 iframe、远程网页或外部图片，卡片 URL 仅作内部标识。第一阶段不在卡片内挂载多个 Tiptap/VTable 编辑器；打开时走原编辑器，保持数据一致与低开销。
- `NoteMap` 版本 1 使用 `pageStyle.noteMap` 保存到私人默认工作台 `luma-default-board`。只含资源 ID 与用户坐标、折叠 ID、白板注释（限定本地形状、文本、箭头与手绘，去除链接和任意嵌入数据）。无需新表和迁移；使用已有 IndexedDB、历史、同步、revision 和冲突机制。服务端禁止其他笔记存入笔记地图，公开工作台仍然仅使用白名单 `style.board`。复制普通笔记不会复制笔记地图。
- 现有 `list_blocks` 与 `set_page_style` 操作提供相同 MCP 和 HTTP v1 合同。编辑调用指定默认工作台 ID、expectedRevision、UUID mutationId 及 `style.noteMap`；真实移动资源仍使用 `update_resource` 的 parent/order。无额外凭据或接口，无公开地图分享。
- 草稿防护：在保存去抖窗口将当前画布写入当前账号、当前标签页的 sessionStorage 草稿；刷新时仅在原场景未变更的情况下自动恢复，发生冲突则保留可导出的草稿，不静默覆盖另一端；服务端创建的精简原生注释在浏览器补齐字体等显示默认值，打开地图的被动渲染绝不写回或删除已有注释；已有恢复中心和冲突副本也将私人地图配置保留为普通笔记中的 JSON。Web 构建显式为 Node 提供 4 GiB 堆上限（默认 2 GiB 实测 OOM），PWA 缓存继续沿用原策略。
- 限制：不支持导入任意 Excalidraw 文件、贴图或 SVG/PNG 复合导出。只移动坐标不会写入资源层级，删除自动卡片不删除笔记。复杂场景的性能上限需进一步专项验证；当前数据合同上限 20,000 个坐标、1,000 个独立注释及 450,000 字符。

## 后续

如需画布内编辑原始笔记或多维表，复用现有 Tiptap/VTable，单一激活卡片、隔离快捷键与 IME，再验证保存与冲突。跨端大规模渲染需按视口虚拟化/折叠与性能评估。长文档架构说明待通过 EdgeEver MCP 按最新 revision 同步，本分支记录待同步内容，不伪造远程更新。
