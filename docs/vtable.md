# VTable 复用审计

2026-12-24，依据当前锁定的 @visactor/vtable、@visactor/vtable-search 和 @visactor/vtable-editors 1.26.9、[官方组件目录](https://github.com/VisActor/VTable) 和本地实现。范围是共享 Grid、表格适配器及相邻业务模块。这里只列已核对的行为，未逐项验证整个插件生态。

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

| 查找 | @visactor/vtable-search 1.26.9 SearchComponent 替代手写双层遍历、匹配数组与循环跳转。queryMethod 复用显示值规则，跳过表头。PageFind 管焦点，selectCell 同步选区 | grid.spec 反向循环、输入焦点，live-table.spec 跨屏查找 |
| 自动行高 | autoWrapText、defaultRowHeight 和 customComputeRowHeight 测量。GridGutter 与 TreeGutter 从 getBodyVisibleRowRange、getCellRelativeRect 同步可见行，保留拖动和层级操作 | 升级检查长文本、滚动、第二行编辑和固定高度回退 |
| 多级表头 | columnGroups 映射为原生嵌套 columns，按连续可见列分段，不改存储顺序。列组不整组拖动，叶列继续按字段重排 | 回归表头层数、折叠、重载、分享字段白名单 |
| 底部统计 | bottomFrozenRowCount 会冻结真实数据行。保留可交互的汇总菜单及共享 aggregate 计算，使用 sticky 固定在滚动区域底部，窄屏可横向滚动 | 维护滚动容器和浮层，检查选区、分组汇总、查找跳转后的可见性 |

## 后续评估

- Charts 和 Plot 已有透视结果。试用 PivotTable、PivotChart 前须核对空值、聚合、钻取、数据权限和按需加载。Gantt、Sheet、导出插件独立评估，未引入新依赖。
- 双侧冻结按视图保存，旧视图缺少 rightFrozenColCount 时默认关闭右侧冻结，无需数据迁移。选区不是共享视图状态。

## 验证

运行 pnpm typecheck 和 pnpm test tests/grid.spec.ts tests/column-widths.spec.ts tests/detail.spec.ts tests/live-table.spec.ts。对照 [Stitch 原稿](design/Luma-grid-summary.png) 和 [采用记录](ui-review.md#网格提示和选区统计)。
