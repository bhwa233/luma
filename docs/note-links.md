# 笔记链接 2.0 与局部关系图（V2）

## 数据模型

- 正文内联 Tiptap `noteLink` mark 保存稳定的 Resource ID `target`，可选 `targetBlock`（已有 block_id）。可见文本由作者编辑，不随改名而改写正文；点击链接及查询面板使用当前目标标题和路径。
- `Resource.noteRelations?: string[]` 记录用户主动创建的有向语义关联，源资源持有稳定目标 ID；不使用 PageStyle、笔记地图坐标或目录 parent。添加、移除保留版本历史；删除源笔记保留归档，恢复即可重建索引。
- 现有 resourceEmbed / 同步块继续沿用原机制，普通笔记嵌入也作为正文关系来源。表格引用仍允许从反链面板跳往原表，不参与局部笔记关系图。私有内部地图、工作台首页、记录详情不是笔记关系目标。
- 资源 JSON、工作区备份和版本历史保留链接与手工关系。Markdown 为便携导出，Web 内联链接序列化为 `luma://resource/<id>[/block/<id>]`；跨工作区恢复应使用完整备份，Markdown 导入并不保证原 ID 重绑定。合并两份不相关的工作区历史时，如果本地资源必须复制并重分配 ID，正文链接、手工关系与嵌入统一使用副本 ID 映射；块 ID 和不在映射中的目标保持不变。普通备份恢复仍保存原 ID。

## 交互

- 输入 `[[`，按名称、别名、完整目录路径查找，显示路径与短 ID 以消除重名歧义；↑↓导航、Enter 插入、→选择内容块、←返回、Esc 关闭。已有正文斜杠菜单也可以打开选择。普通点击链接打开原笔记/原块；目标失效时明确提示，并不会创建副本。
- 笔记正文下方折叠关系面板分出链、反链、未链接提及。每个来源块单独显示其上下文；点击跳转来源块。提及用原标题及别名的规范化子串匹配，跳过代码和已加链接的文本，只做建议不静默改文。旧块无 block_id 时退回打开原笔记；超长建议上下文截为短摘要。
- 笔记地图新增「目录地图 / 语义关系」模式。目录地图保持 Excalidraw 原布局与备注保存；语义关系图以选中笔记为中心，一至两跳、来源（正文/手工/全部）、标签筛选，显示有向蓝线和手工紫色虚线，可从列表查询中心、打开任何节点、选择关系删除或确认新增手工关联。最多 80 节点、200 条可见边；确定性分列布局，支持滚动、缩放和适应，不进行全局力导向，也不让拖动改变目录。

## 存储与权限

浏览器按不可变 Resource 对象缓存正文链接与提及段落的衍生投影；关系视图打开后计算局部图，不做后台轮询。服务端的工作区 Durable Object SQLite 首次查询时事务内回填 `note_link_edges`、`note_link_passages`，之后资源写入同一事务更新该资源索引。边按 source 和 target 建索引；一至两跳只请求邻接边，不扫主资源正文。提及按标题/别名查询规范化段落摘要；超长段落分窗，最多返回 2,000 个建议。目录可见性、删除和被删除祖先按现有轻量 note_catalog 投影过滤，源正文仍是唯一权威数据。无 Cloudflare D1 迁移或定期任务。

公开分享的静态 HTML 仅渲染作者可见的链接文本，不投影内部目标 ID、目标块、关系边、反链上下文和提及；访客不提供私人选择、关系面板或查询。MCP/HTTP/AI 通过同一操作注册表，写入使用 id、expectedRevision、mutationId 和编辑权限；目标可见性、稳定目标块、锁定状态及内部地图资源校验，手工关联必须由用户明确选择。

## Note Base 关联范围

复用已采用的 Note Base 标签/目录「查询范围」Stitch 控件与现有 BoardSelect 增加「关联笔记」选择，不创建新弹窗或重复数据模型。保存视图的 `linkedTo` 为稳定笔记 ID，筛选直接出链/反链（含正文引用与手工关联，不含目录父子）。标签、目录、属性、关键词条件按现有规则相交；目标改名/移动后范围不变，删除时为空，恢复同一 ID 后恢复匹配。Worker 只查询该目标的链接索引邻接边，与浏览器共用语义，`query_note_library` 可显式传 `linkedTo` 覆盖保存视图的范围。

## MCP / HTTP v1

| 操作 | 参数 | 说明 |
| --- | --- | --- |
| `query_note_links` | `id`, `direction=outgoing\|incoming\|mentions`, `offset`, `limit` | 只读分页，外链与反链返回源上下文和可见标题/路径，未链接提及仅建议。 |
| `query_note_relationships` | `id`, `hops=1\|2`, `source=all\|body\|manual`, `tagId?` | 只读局部关系图，`nodes` 及 `edges`；过滤、节点边上限同浏览器。 |
| `insert_note_link` | `id`, `expectedRevision`, `mutationId`, `target`, `targetBlock?`, `sourceBlock?`, `label?` | 将内联链接追加到指定来源文本块，或创建新段落；返回来源 block_id。 |
| `set_note_relation` | `id`, `expectedRevision`, `mutationId`, `target`, `linked` | 添加/移除手工关系，不改变目录/正文。 |

AI 按现有共享注册发现操作，Ask 只读、Plan 生成方案、Agent 写入单独确认；转换独立表格时连接到原笔记的文档引用和手工关系都阻止误回收。

## 设计

采用 Google Stitch 项目 240401153725006838 的 [桌面笔记关系及选择器](https://stitch.withgoogle.com/projects/240401153725006838?node-id=35a950795264483292b5ffcad144ee93)、[桌面局部关系图](https://stitch.withgoogle.com/projects/240401153725006838?node-id=16e301da03a942fbbd8547942c78427b)、[手机笔记](https://stitch.withgoogle.com/projects/240401153725006838?node-id=9dbf43329c8f4a13a9a304258205614a)、[手机关系图](https://stitch.withgoogle.com/projects/240401153725006838?node-id=8eb1ffbb7f0548ce941007e927492324) 原稿。原图存于 docs/design/Luma-note-links-*.png。保留原侧栏、编辑器、属性与原地图。下方关系面板折叠、结果按来源卡片显示。选择器使用可滚动单层及明确的「选择内容块」进入二层，手机没有额外固定底栏。图采用只读 SVG 边与可访问 HTML 原笔记卡片而非另起 Excalidraw 可写场景，只为局部关系服务，与目录地图拖拽/备注状态完全隔离。

## 架构文档待同步

领域契约、工作区本地 SQLite 投影、MCP/HTTP/AI 及公开分享安全边界需同步至 AGENTS.md 指定的 EdgeEver 技术架构文档。当前没有该 EdgeEver MCP 授权写入连接，待后续按 expectedRevision 更新并回读，不使用 Luma MCP 替代。
