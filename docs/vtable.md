# VTable 复用审计

2026-12-24，依据当前锁定的 @visactor/vtable 和 @visactor/vtable-editors 1.26.9、[官方组件目录](https://github.com/VisActor/VTable) 和本地实现。范围是共享 Grid、表格适配器及相邻业务模块。这里只列已核对的行为，未逐项验证整个插件生态。

## 已接入和保留项

| 能力 | 当前路径和取舍 | 升级时重点检查 |
| --- | --- | --- |
| 画布、主题、输入 | CanvasGrid 创建 ListTable，table-adapter 继承 InputEditor。选项、关联、附件需要跨资源选择和校验，继续复用应用编辑器 | grid.spec 中文输入法、live-table.spec 访客编辑 |
| 表头、分组、冻结 | Grid 使用 dragOrder、groupBy、frozenColCount 和 rightFrozenColCount。Luma 维护视图顺序及不可见字段，分享端仅能调整已投影的字段 | column-widths.spec 拖动和撤销、live-table.spec 隐藏列 |
| 列宽 | column-widths 已调用 VTable 内部 computeColWidth。公开双击不能直接提供按字段分段测量后一次保存的流程。保留多列捕获、取消过期请求和上限。Worker 无画布，fit_columns 只估算宽度 | 内部路径升级易变，跑多列双击、屏外文本、窄屏、手调和重载 |
| 定位 | 新增和查找结果共用 getCellAddress，校验返回记录 ID。分组时原始记录索引不等于展开后的可见行号，按 getTableIndexByField 和可见行校验，折叠记录不误选 | 新增行、列重排、分组、过滤后定位 |
| 溢出提示 | 采用 tooltip.isShowOverflowTextTooltip、tooltipStyle 与原生纯文本渲染。只在支持悬停的设备上显示。挂到 body 避免短表裁切 | column-widths.spec 与 live-table.spec 长文本和短表 |
| 选区、复制、填充 | VTable 提供选区、剪贴板复制和填充柄。统计读取首个矩形选区，计数排除空值，求和与平均值只用数字及数值型计算结果。写入仍需权限校验、批量原子保存和撤销 | grid.spec 粘贴与复制、live-table.spec 零值、取消选区和无写入 |
| 排序、筛选、公式、树 | 共享查询结果同时供工作台、分享和 API 使用。树形层级使用稳定记录 ID、父子关系和折叠状态。仅在画布再次排序会导致行定位与导出不一致 | 保留投影与视图逻辑，检查跨端同一筛选的记录 ID、顺序和权限 |
| 数值进度条、环 | table-adapter 使用图标与数值并排显示。原生 progressbar 是整格布局，圆环仍需另一种实现 | 保留现有布局，升级需检查主题、空值及极值 |

## 后续评估

- 行高自动适配需同步改造 GridGutter、TreeGutter、行拖动落点以及嵌入高度。当前按固定行高计算，单开 autoHeight 会错位。
- 多级表头会改变视图契约、分享投影和表头行数。现有字段组支持折叠，尚未映射成多级列。扩展前覆盖旧视图、重排和只读访问。
- Charts 和 Plot 已有透视结果。试用 PivotTable、PivotChart 前须核对空值、聚合、钻取、数据权限和按需加载。Gantt、Sheet、导出插件独立评估，未引入新依赖。
- 双侧冻结按视图保存，旧视图缺少 rightFrozenColCount 时默认关闭右侧冻结，无需数据迁移。选区不是共享视图状态。

## 验证

运行 pnpm typecheck 和 pnpm test tests/grid.spec.ts tests/column-widths.spec.ts tests/detail.spec.ts tests/live-table.spec.ts。对照 [Stitch 原稿](design/Luma-grid-summary.png) 和 [采用记录](ui-review.md#网格提示和选区统计)。
