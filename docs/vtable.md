# VTable 复用审计

2026-12-24，依据当前锁定的 @visactor/vtable、@visactor/vtable-search、@visactor/vtable-plugins 和 @visactor/vtable-editors 1.26.9、[官方组件目录](https://github.com/VisActor/VTable) 和本地实现。范围是共享 Grid、表格适配器及相邻业务模块。这里只列已核对的行为，未逐项验证整个插件生态。

视图标签属于 Grid 外层的多布局导航。VTable 1.26.9 的 ListTable 管理单个画布，未提供跨看板、日历、表格的视图管理。Views 复用 shadcn DropdownMenu 与 Popover，使用原生标签拖放，维护目标视图 ID 和展示顺序。回归见 view-menu.spec、review-regressions.spec 和 live-table.spec。

## 已接入和保留项

| 能力 | 当前路径和取舍 | 升级时重点检查 |
| --- | --- | --- |
| 画布、主题、输入 | CanvasGrid 创建 ListTable，table-adapter 继承 InputEditor。选项、关联、附件需要跨资源选择和校验，继续复用应用编辑器 | grid.spec 中文输入法、live-table.spec 访客编辑 |
| 表头、分组、冻结 | Grid 使用 dragOrder、groupBy、frozenColCount 和 rightFrozenColCount。Luma 维护视图顺序及不可见字段，分享端仅能调整已投影的字段 | column-widths.spec 拖动和撤销、live-table.spec 隐藏列 |
| 列宽 | column-widths 已调用 VTable 内部 computeColWidth。公开双击不能直接提供按字段分段测量后一次保存的流程。保留多列捕获、取消过期请求和上限。Worker 无画布，fit_columns 只估算宽度 | 内部路径升级易变，跑多列双击、屏外文本、窄屏、手调和重载 |
| 文件导出 | Exchange 和 table-files 按需加载 @visactor/vtable-export 1.26.9。核对单层表头、列顺序、行数和记录 ID 后用 exportVTableToExcel 或 exportVTableToCsv。formatExportOutput 使用点击时的显示值。downloadCsv 和 downloadExcel 负责下载 | table-files.spec 检查筛选、隐藏、中文、日期、Excel 列宽、首张表和整表。升级检查 CSV 末尾多出的分隔符与 BOM |
| 数据交换边界 | 1.26.9 CSV 回调只在字符串外加引号，每行末尾多一个逗号。仅处理单行常规值，其他交给 Papa 处理转义与公式前缀。分组、非网格、整表导出用原有矩阵路径，避免把虚拟行写入文件 | 维护矩阵回退，服务端 export_resource、import_resource 继续使用独立的共享数据实现 |
| Excel 导入 | 实测 ExcelImportPlugin.importExcelToVTableData 将「店铺、城市、城市」合并为两列，末列全空时无法推断原始列数。保留 ExcelJS 读取原始表头与首张表，沿用预览和整批校验 | 升级复测末尾重名、空表头、日期与稀疏记录，再决定是否切换 |
| 剪贴板格式 | keyboardOptions.getCopyCellValue.value 读取显示值，特殊单元格用 Papa 按 TSV 引用。formatCopyValue 统一行分隔符。VTable 负责选区与监听生命周期 | table-files.spec 复测多行多列往返，live-table.spec 验证只读复制，native-cells.spec 验证布尔值 |
| 定位 | 新增和查找结果共用 getCellAddress，校验返回记录 ID。分组时原始记录索引不等于展开后的可见行号，按 getTableIndexByField 和可见行校验，折叠记录不误选 | 新增行、列重排、分组、过滤后定位 |
| 溢出提示 | 采用 tooltip.isShowOverflowTextTooltip、tooltipStyle 与原生纯文本渲染。只在支持悬停的设备上显示。挂到 body 避免短表裁切 | column-widths.spec 与 live-table.spec 长文本和短表 |
| 选区、复制、填充 | VTable 提供选区、剪贴板复制和填充柄。统计读取首个矩形选区，计数排除空值，求和与平均值只用数字及数值型计算结果。写入仍需权限校验、批量原子保存和撤销 | grid.spec 粘贴与复制、live-table.spec 零值、取消选区和无写入 |
| 对照阅读 | CompareTable 按需挂载只读 ListTable，沿用网格筛选、字段顺序与显示值。transpose 对调坐标，customMergeCell 按单字段连续值预建区间，跳过空值。textStick 保持长区间滚动时的标签可见。comparison.spec.ts 验证空分享、窄屏滚动、转置和本机偏好。 |
| 排序、筛选、公式、树 | 共享查询结果同时供工作台、分享和 API 使用。树形层级使用稳定记录 ID、父子关系和折叠状态。仅在画布再次排序会导致行定位与导出不一致 | 保留投影与视图逻辑，检查跨端同一筛选的记录 ID、顺序和权限 |
| 迷你趋势图 | 文本列的 sparkline 开关通过动态 cellType 和 sparklineSpec 选用原生折线。只将完整有限的数字序列交给画布，其他值回退文本。原文仍供编辑、筛选、复制和导出 | grid-media.spec 覆盖深色选区、字面值编辑、读写分享 |
| 附件 | grid-media 按可见行列和冻结列读取工作区单附件，按记录 ID 关联。ListTable 内置 image、video 和 audio 显示本地 Blob，关闭原生 clickToPreview，统一使用 AssetLink。两个并发读取，按原文件体积估算单项 8 MiB、总计 32 MiB，超限用名称。多附件保留名称列表。共享网格禁用本地读取 | 验证滚动后释放 URL、滚回重绘、复制文件名、卸载和音频入口。预算只约束保留的文件字节，不代表渲染器内存总量 |
| 表头高亮 | 首次选择时加载 HighlightHeaderWhenSelectCellPlugin。由网格转发初始化、选中和清空，并在主题改变时更新，避免插件默认每次鼠标移动都重绘。销毁时解除订阅 | 复测连续框选、跨列和切换主题 |
| 触摸和上下文菜单 | 1.26.9 的 eventOptions 只控制上下文菜单。关闭整块选区的额外单元格快照，继续用原生范围。右键命中多行选区时，通过 getSelectedCellRanges 和 getCellOriginRecord 取得可见记录 ID，去重并跳过分组标题。复制、删除、跨表移动使用同一组选中记录，列头菜单按可见列映射字段 ID。grid-selection.spec 覆盖批量复制、删除、取消、撤销和主字段保护。确认后复用批量删除，Delete 键仍只清空单元格。触摸滚动由 VTable 监听，overscrollBehavior 取 auto，保留边界处的外层滚动 | 长按列宽和多列右键由 column-widths.spec 验证。grid-media.spec 用触屏事件检查边界未取消、行滚动和无意外写入 |
| 数值进度条、环 | ListTable 内置 progressbar 以 0–100 绘制，右侧保留百分数，空值隐藏。进度环继续用 SVG | 原始数值、空值和窄列 |
| 布尔控件 | checkDisplay 选择原生 checkbox、switch 或 radio。radioCheckType 使用 cell，勾选范围为当前记录。fieldFormat 给画布传 checked，复制使用 ☑ 或 ☐。通过已有写入路径保存 | native-cells.spec 覆盖切换样式、复制、只读分享与尺寸变化。1.26.9 自动列宽变化后用 renderWithRecreateCells 重新定位控件 |
| 手动自动化 | 使用内置 button，指针只响应 BUTTON_CLICK，键盘沿用原有入口。runButton 校验当前记录和已启用的手动流程 | 按钮外点击、重复触发、只读 |

| 查找 | @visactor/vtable-search 1.26.9 SearchComponent 替代手写双层遍历、匹配数组与循环跳转。queryMethod 复用显示值规则，跳过表头。PageFind 管焦点，selectCell 同步选区 | grid.spec 反向循环、输入焦点，live-table.spec 跨屏查找 |
| 拖动行高 | resize.rowResizeMode 使用 body。RESIZE_ROW_END 按记录 ID 保存像素值，优先于默认高度。1.26.9 在画布内拖动时 RESIZE_ROW 不能覆盖所有移动，AFTER_RENDER 读取 stateManager.isResizeRow 同步行号 | stateManager 属于版本敏感边界，升级复测拖动中行号对齐、重排、树折叠、分享只读和重置 |
| 文本与选择 | 多行文本复用 TextAreaEditor，DOM 由插件维护，沿用网格主题与输入法保护。DateInputEditor 仅有浏览器日期输入，ListEditor 创建原生 select，均无法完整覆盖现有面板交互。保留 DateCell 和 ChoicePicker | 维护现有 shadcn 面板与校验，回归日期错误、取消、选项查找、长文本 Enter 与分享权限 |
| 填充 | 原生 fillHandle 配合按需加载的官方 numberRule。日期用 UTC 日序号，编号沿用共享 sequence。1.26.9 的 forecast 舍入到五位小数，更高精度等差值走共享计算。AutoFillPlugin 与 WpsFillHandlePlugin 会直接改写画布，不能在写入前完成整批验证，故只调用纯规则，用 GridMenu 选择模式 | 升级复测规则导出、精度、向上填充、闰日、补零、撤销、分享整批仅一次请求 |
| 自动行高 | autoWrapText、defaultRowHeight 和 customComputeRowHeight 测量。GridGutter 与 TreeGutter 从 getBodyVisibleRowRange、getCellRelativeRect 同步可见行，保留拖动和层级操作 | 升级检查长文本、滚动、第二行编辑和固定高度回退 |
| 多级表头 | columnGroups 映射为原生嵌套 columns，按连续可见列分段，不改存储顺序。列组不整组拖动，叶列继续按字段重排 | 回归表头层数、折叠、重载、分享字段白名单 |
| 底部统计 | 主表保留 sticky 汇总菜单和共享 aggregate 计算。明细弹窗按需加载官方 React ListTable，以 aggregation 添加真实统计行后再用 bottomFrozenRowCount 固定它，避免将主表最后一条记录冻结或将汇总行当作可编辑数据 | 维护滚动容器和浮层，检查选区、分组汇总、查找跳转后的可见性 |

## 后续评估

- Charts 的透视表由 Plot 按需加载 @visactor/react-vtable 1.26.9 的 PivotTable。官方组件管理实例、重绘和卸载。行列树使用内部序号，headerFormat 显示标签，防止用户字段名与合计或对象属性冲突。指标保留原值，dataConfig 采用 NONE。Sheet 独立评估。
- ColumnSummary 只传当前数字列或分组小计的展示副本。记录数使用原生 SUM，数值用 CUSTOM 调用共享 aggregate，避免空值计入均值或对组均值二次平均。主表保留原生实例以管理编辑器、输入法和拖放，React 明细表随弹窗卸载。升级验证 tests/column-summary.spec.ts 的滚动、切换、完整值、分组和只读访客。query_records 的 stats 在分页前使用相同计算，通过 MCP 和 HTTP v1 校验。
- Grid 和资源列表使用 ListTable 的 emptyTip 绘制纯文字提示，保留读屏副本。1.26.9 的 updateTheme 不更新空态文字颜色，空表时使用公开的 updateOption。回归工作区和分享页空表、宽度、主题切换和恢复数据。
- 条件格式通过 customCellStyle 与 customCellStyleArrangement 将匹配结果应用到画布。每次投影按规则调用共享 selectRows 一次，按记录和字段 ID 取色，覆盖两层分组和表头。数字色阶仅计算当前投影内匹配的有限数字，文字和背景各取第一条命中规则。共享链接继续使用字段白名单，排除工作区条件表达式。回归 tests/cell-style.spec.ts 和 tests/live-table.spec.ts 的编辑、撤销、筛选、持久化及权限。
- Timeline 按需加载 ScheduleGrid，使用 @visactor/vtable-gantt 1.26.9 的 Gantt 替换手写时间轴、任务条拖动和 SVG 依赖线。只传可见任务的展示副本。工作日、调休、父任务汇总、循环依赖、撤销和权限由 Luma 共享排期层负责。ExportGanttPlugin 导出完整当前画布，超限提示缩小范围。
- 1.26.9 会把 ISO 日期按 UTC 解析，且调整工期时把恰好落在右边界的终点算到下一天。适配层使用本地日历字符串，按指针位移与滚动距离校正右端日期，平移时保留日历天数。升级需用 tests/schedule.spec.ts 回归负时区拖动、边缘调整、撤销、里程碑连线、月缩放、窄屏和 PNG。

### 记录日历

Layouts 按需加载 RecordCalendar。采用 @visactor/vtable-calendar 1.26.9 的 Calendar、内置列表事件、日期格几何和自定义单元格样式。月视图展示六周，周视图一周。按日期建索引，只提交窗口内能显示的事件。溢出时 shadcn Popover 展开该日全部记录。原生日历没有 HTML 拖放与可聚焦的事件按钮，按 getCellRelativeRect 和 getCellCustomEventByLocation 对齐透明交互层，使用共享的新增、编辑和记录详情流程。

锁定版本按周日开始，getCellLocation 对周六多进一行。MondayCalendar 覆写日期映射，用本地日历日计算，避免夏令时偏差。原生滚动定位和 _updateMonthCustomStyle 假设完整月份，固定周窗口中会越界读取 Sun。适配器仅在此处关闭两者，使用 registerCustomCellStyle 标记今天和其他月份。升级时复查该内部方法、日期偏移、事件行高与命中区域。tests/calendar.spec.ts 覆盖纽约夏令时、上海本地日、跨月周末、溢出、改期、撤销、拖放来源校验、重载与新增。tests/grid.spec.ts 核对跨视图数据。integration/operations.mjs 对照两种接口的日期写入与清除。

### 透视图与图表单元格

PivotBars 仅在选择透视图时加载官方 React PivotChart 和 VChart 2.1.3。锁定版本的 PivotChart 模块已调用 registerChartCell，复用 registerChartModule 注册柱图、坐标轴和标签。竖直柱用行指标，保留指标路径以供 VTable 解析坐标轴。VChart 的 ESM 子路径与 VTable 依赖的渲染引擎版本须在升级时一起验证。

行列分页、数据源、键盘和下钻共用 Pivot。每页最多 12 × 8 个图表单元格，数轴按完整的可展示分组集合确定。空指标映射为带空值标记的零高度柱，只在画布显示破折号。交点是否可下钻取决于原始聚合结果。tests/charts.spec.ts 直接测量画布正负比例，覆盖空值、联动筛选、刷新、主题与窄屏。integration/operations.mjs 对比 MCP 和 HTTP 查询结果。

### 透视表边界

VTable 在当前页重新聚合会改变 limit、去重和加权平均的结果。保留 aggregateChart 生成的行、列及全局合计，按 60 行和 20 列切页，每页显式添加合计行列。透视实例仅接收维度代号与可见指标，不接收来源记录。点击已有交点或行合计时由 Charts 根据授权记录下钻。无记录的交点和数值为空的交点都显示破折号，只有后者能下钻。

Canvas 缺少语义表格，保留共用同一页矩阵的读屏表格和键盘入口。升级时检查单层表头偏移、合计映射、空值、主题和焦点。tests/charts.spec.ts 覆盖跨页去重、同名分组、375px 横滚、嵌入、键盘与画布点击。integration/operations.mjs 对照两个接口查询限组的透视数据。
- 双侧冻结按视图保存，旧视图缺少 rightFrozenColCount 时默认关闭右侧冻结，无需数据迁移。选区不是共享视图状态。

## 验证

运行 pnpm typecheck 和 pnpm test tests/grid.spec.ts tests/column-widths.spec.ts tests/detail.spec.ts tests/live-table.spec.ts。对照 [Stitch 原稿](design/Luma-grid-summary.png) 和 [采用记录](ui-review.md#网格提示和选区统计)。

## 独立工作簿与升级检查

工作区通过 Exchange 打开本地副本，Workbook.tsx 负责文件校验和关闭确认，workbook.html 在独立的同源 iframe 内运行 @visactor/vtable-sheet 1.26.9。该边界用于生命周期管理，不能作为权限边界。workbook-file.ts 仅接受数据、公式和允许的展示配置，插件、菜单、渲染器始终由应用提供。工作簿按 Sheet 激活时同步公式结果与画布，直接读写记录表的流程保持原样。

VTableSheet 内部使用 TableSeriesNumber、ContextMenuPlugin、FilterPlugin 和历史管理器。原网格仍需树形行号、共享筛选及字段权限。禁用 ExcelEditCellKeyboardPlugin，避免同一个工作簿内多工作表键盘监听残留。文档级事件由 iframe 卸载统一回收。Chrome 验证转表头、筛选开关、跨表公式重载、宽度、撤销重做及错误文件保护。公式与布局保存到本地文件，未承诺任意 Excel 样式或宏往返。

- 在依赖升级前运行 `node scripts/vtable-declarations.mjs --save /tmp/before.json`，升级后运行 `node scripts/vtable-declarations.mjs --compare /tmp/before.json`。检查新增、修改、移除的声明文件，差异会返回非零退出码。仓库基线 [vtable-1.26.9.json](vtable-1.26.9.json) 覆盖 9 个包的 617 个 ES 声明文件，比较粒度为文件。另需检查运行时行为。
- `pnpm exec playwright test tests/vtable-baseline.spec.ts` 记录主页面 JS 传输、首个网格、5000 行导入和滚动、8 次打开关闭工作簿后的回收堆。开发服务器 Chrome 单次隔离前为 43 至 69 MiB，隔离后为 39 至 40 MiB。断言画布回到初始数且第 8 次和第 2 次堆差小于 12 MiB。时间和传输量受缓存、机器与网络影响，不作为硬性门槛。
- `tests/workbook.spec.ts` 和 `tests/comparison.spec.ts` 覆盖新入口，现有 grid、charts、schedule、calendar、live-table 和 operations 测试覆盖主表、透视、排期和权限。

## 交互插件评估（1.26.9）

以下为本轮对照发布包源码和现有交互的评估，按插件分别决定接入范围。

| 插件 | 取舍及原因 | 保留能力与验证 |
| --- | --- | --- |
| ExcelEditCellKeyboardPlugin | 注册 document 键盘事件使用 bind(this)，release 卸载时传入另一个函数引用。多次切换视图存在监听残留风险，删除还会直接改画布 | 继续用 keyboardOptions 和网格作用域的按键处理。验证切换视图、中文输入、查找框焦点和撤销 |
| PasteAddRowColumnPlugin | 添加回调后会直接调用 changeCellValues，不能在新增字段、校验和写入间等候用户确认 | 在隔离对象上执行插件计算新增行列，确认扩列后走原有校验和单次保存。quick-insert.spec.ts 覆盖取消、错误值、撤销、重做和三种分享权限 |
| FilterPlugin | filter-engine 直接调用 updateFilterRules，产生仅画布可见的第二套筛选结果 | 保留共享条件与 selectRows，核对编辑、工作台、分享及 API 结果 |
| TableSeriesNumber | 组件会管理选区状态，无法直接承载树缩进、折叠、指标与拖放位置 | 保留 GridGutter 与 TreeGutter，复用 VTable 可见行几何，回归树形和行高 |
| ContextMenuPlugin | 创建独立 DOM 菜单和全局点击处理，与现有 shadcn 菜单重叠。优先保留已验证的键盘操作与权限控制 | VTable CONTEXTMENU_CELL 提供命中，GridMenu 复用列宽、填充及行操作，验证窄屏和撤销 |
| MasterDetailPlugin | 插件会扩展表格私有行高方法，需要另外处理可见行、详情正文权限和拖动 | 在隔离的对照阅读实例中接入 MasterDetailPlugin，仅向子表传可见字段的展示值，转置和合并时不注册。记录正文编辑仍由 RecordDetail 管理 |
| AddRowColumnPlugin | 支持回调，采用独立的 document.body 悬停控件 | grid-insert.ts 按权限启用边缘控件，复用 FieldEditor 和新增记录。滚动时隐藏，切换实例释放。嵌入网格禁用插列，排序、分组和树形禁用行插入 |

## 2026-12-25 选项与状态标签

共享 Grid 使用 VTable 1.26.9 的 customLayout、groupTitleCustomLayout、CustomLayout.Group 和 Tag。普通 icon 只在整段文字旁留出图标位，无法给每个多选值独立铺底。Tag 挂载到画布前的包围盒宽度为 0。布局回调使用公开的 table.measureText 按绘制字体测量文字，加上内边距和可选状态圆点的占位。横排、换行和自适应列宽共用这一尺寸。编辑、剪贴板、命中、行高和列宽计算仍由表格管理。升级时检查 Tag 的文字测量、默认内边距、Group.add 类型和 forComputation 提供的矩形。回归覆盖 status-tags、grid、column-widths、live-table 和 table-interactions。

## 全部笔记属性视图

ResourceLibrary 继续使用 CanvasGrid、ListTable 列定义、原生单元格点击及位置接口、GridGutter 和筛选排序组件。通过共享 selectRows 投影真实笔记属性，不创建虚拟业务表或复制笔记。原生表格行编辑器面向表记录修改，笔记属性编辑需调用资源版本提交，所以使用同一套 shadcn 输入/选择浮层而不直接写入 VTable 内部记录。回归见 library.spec.ts 及 integration/coverage.mjs；移动端保留行操作和底部表单。

V1 继续复用已有 VTable 表格、原生单元格事件、共享投影和旧行操作。仅列表/画册使用语义化卡片（VTable 不是卡片布局组件），以真实资源 ID 为键并逐页渲染，分组只影响卡片展示。无独立表结构。

### 全页表格与虚拟滚动

VTable 1.26.9 以画布为滚动容器，原生滚动条无法贴到页面底部，画布高度直接设为全部行高会失去可视区域限制。独立页由 grid-viewport.ts 根据 getAllRowsHeight 和工具栏、底栏的实测尺寸分配页面滚动距离，只给可见区域创建画布。纵向滚轮交给 main，底部横向滚动条与原生 scrollLeft 联动。公开 scrollTop、SCROLL 和 AFTER_RENDER 事件同步键盘、拖选与行高变更，复用 VTable 的绘制、选区、冻结和命中测试。内嵌表格沿用原生滚动。

升级库时用 tests/grid-viewport.spec.ts 验证一万行、拖选、末行、切换视图和调整窗口，用 grid.spec.ts 和 live-table.spec.ts 核对列宽、横向滚动、行高、共享表格首屏接管和编辑位置。新增工具栏或移动端导航时复核可用高度。

### 组件联动

嵌入视图通过公开的 CLICK_CELL、getCellOriginRecord、scrollToCell 与 selectCells 联动。地图编号由记录 ID 投影，在现有 GridGutter 复用可见行几何和滚动偏移，仅普通未分组网格显示。它依赖同页地图，不属于基础字段，不能参与编辑、复制或写回。升级时运行 tests/note-sharing.spec.ts 检查跨页定位、编号、双向选择、关闭联动和访客投影。

资源列表通过 VTable 的 IconPosition.contentLeft 展示自定义矢量图标和图片，Emoji 使用 fieldFormat 格式化。保留原始标题用于搜索和排序。

### 只读历史预览

VersionPreview 复用 useCanvasGrid、gridTags 和共享视图投影。用 VTable 的 rowSeriesNumber、customComputeRowHeight、单元格样式、showTooltip 和 scrollToCell 呈现历史，未绑定编辑或写入事件。比较时按记录 ID 与字段 ID 对齐，变更项可临时显示在筛选范围外。关闭高亮可单独查看所选版本。写入画布和提示前应用历史字段遮罩。回归见 tests/version-preview.spec.ts 和 tests/grid-selection.spec.ts。

## 编辑后暂留记录

ListTable 1.26.9 的 setRecords 可替换显示记录，updateFilterRules 会重新筛选数据源。Luma 在 Grid 外层通过共享查询计算实际结果，另用 held-rows 保存当前视图本地编辑行的序号和分组，交给现有 setRecords 渲染。这样可以保留多行位置，同时让统计读取实际结果。无内部 API 依赖。维护时需同步视图条件的重置范围，回归批量编辑、改回、删除、跨组、排序、新增及可编辑分享页。
