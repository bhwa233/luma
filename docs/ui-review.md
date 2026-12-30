# Luma 复杂界面审查

基于提交 `792bb15` 的静态审查。按业务流程核对 `apps/web/src` 下 89 个顶层 TSX 文件，归入 34 组。表内省略文件扩展名。另检查了公开页的服务端模板 `public-page.ts`、`shared-board.ts`。9 个通用 UI 封装随使用场景核对，未按独立页面计数。

[Google Stitch 项目](https://stitch.withgoogle.com/projects/240401153725006838) · [本轮 37 张补稿的节点](#stitch-原稿)

## 笔记正文文件（2026-12-28）

- 采用 Stitch [桌面与手机附件块](https://stitch.withgoogle.com/projects/240401153725006838?node-id=920bb5bda10b4d46bc6f7fba8c89a5ba) · [原图](design/Luma-note-files.png)。从笔记粘贴、选择或拖入附件，References 通过 Attachment 使用 NoteFile。表格保留原来的附件入口。
- Chrome 对照桌面和 390px 手机稿。采用整宽播放器、紧凑文件信息、窄屏双按钮和文件类型图标。播放进度、音量、全屏由浏览器原生控件负责，音频沿用系统进度条，视频按素材比例显示。操作常显，文件名过长时省略，下载仍保留原名。PDF 复用现有阅读器，普通文件整行可下载。无新增权限。

## 笔记正文图片（2026-12-28）

- 采用 Stitch [桌面悬停态](https://stitch.withgoogle.com/projects/240401153725006838?node-id=1bd082460b0742d7bf0eb007aba46f1f) · [原图](design/Luma-note-image.png) 和 [手机触控态](https://stitch.withgoogle.com/projects/240401153725006838?node-id=29e286a0c88f4e57ae679c6b96e45202) · [原图](design/Luma-note-image-mobile.png)。入口为笔记中粘贴、拖入或选择图片，References 调用 Attachment 的 NoteImage，表格附件仍使用缩略图。
- 桌面稿中的灯塔素材未加载，按同一节点的布局定义核对居中、75vh 上限、右上角双按钮与两侧手柄。手机依据适配稿常显双按钮，隐藏手柄。仅采用图片块，保留原有编辑器和设置对话框。小图的控件移至上方，避免遮挡。图片边缘使用原生 separator 处理指针捕获和键盘调节，工具按钮复用 shadcn/ui。

## 目录工具栏与表格变更日志（2026-12-25）

- DirectoryTools 和 main 采用 [Stitch 目录工具栏与文件夹菜单](https://stitch.withgoogle.com/projects/240401153725006838?node-id=f2961bb071a948ba82f46b6ac6039eb3)（[原图](design/dirs.png)）。保留原目录标题行高度、字体、全部笔记入口及移到回收站语义。手机沿用侧栏抽屉。
- Automation 与 JournalEditor 采用 [Stitch 变更日志表单](https://stitch.withgoogle.com/projects/240401153725006838?node-id=37355d4dab8a4cd0ba0ba44e28c66fc1)（[原图](design/logdesign.png)）。沿用快捷规则弹窗尺寸和主题，手机端字段、位置改为两行。已用 Chrome 核对深色菜单、变量和预览、375px 侧栏与表单。

## 多维表格视图标签（2026-12-24）

TableControls 的 Views 与 Grid 采用 [Stitch 菜单与确认状态](https://stitch.withgoogle.com/projects/240401153725006838?node-id=7f348ca13c56482ca91aa0d0001a0815)（[原图](design/stview.png)）和[带链接的菜单](https://stitch.withgoogle.com/projects/240401153725006838?node-id=225d4683f73f4086a2a8a10b2e16b528)（[原图](design/stlink.png)）。Chrome 深色模式核对目标标题、操作排序、边界禁用和红色删除项。保留现有胶囊标签、主题色及确认弹窗，沿用 shadcn 输入框与保存按钮，不展示稿件旁的状态说明。

## 表格选区与历史（2026-12-24）

Grid 沿用 [Stitch 表格菜单](https://stitch.withgoogle.com/projects/240401153725006838?node-id=6e26a7c3ae3d4347b09817f022e69830) 和原确认框，菜单显示选中行列数。Versions、RecordDetail 沿用[历史原稿](design/Luma-history.png)的布局，改为按变更类型和字段名展示。Chrome 示例表已核对选区、确认弹窗、版本对比及恢复预览。

## 独立电子表格

[Stitch 设计稿](https://stitch.withgoogle.com/projects/240401153725006838?node-id=05a1af6251e74f40bd1944e117c6d0cf) · [采用原图](design/Luma-workbook.png)

核对导入导出入口、全屏表格、未保存提示及 375px 深色布局。编辑区沿用 VTableSheet 公式栏、行列编号、右键菜单和多表标签。外层用 shadcn 弹窗管理本地文件，使用专用 JSON 扩展名，避免把文件误认作 Excel。

## 对照阅读

[Stitch 设计稿](https://stitch.withgoogle.com/projects/240401153725006838?node-id=d3c23a68a632464cae565eca487e0281) · [采用原图](design/Luma-compare.png)

[行详情设计稿](https://stitch.withgoogle.com/projects/240401153725006838?node-id=e188ee44d5b941c58a769e76207537f3) · [采用原图](design/Luma-master-detail.png)

未合并且未转置时首列小三角展开字段和值。Chrome 核对常规视图相邻值跨行展示、转置后跨列展示、375px 窄屏字段列固定和空结果。弹窗根据数据量收缩高度，滚动时保留合并标签。

## 网格快速插入与扩列粘贴

[Stitch 设计稿](https://stitch.withgoogle.com/projects/240401153725006838?node-id=d9932de01231471481d130240ced6829) · [采用原图](design/Luma-quick-insert.png)

桌面网格使用 VTable 边缘蓝点、加号和位置线。插列打开已有字段编辑器，扩列复用 shadcn 确认框，说明字段名和新增数量。Chrome 核对插入位置与刷新后的顺序，触控设备沿用原有新增入口。

## 多维表格附件、趋势与选区

[Stitch 设计稿](https://stitch.withgoogle.com/projects/240401153725006838?node-id=5c6e1e6e9fbb4b52bb211cde54b86781) · [存档原图](design/Luma-grid-media.png)。采用紧凑行高、无轴折线、轻量列标题高亮和单附件预览。网格文字字段通过已有 shadcn 字段用途选择器启用趋势图。Chrome 核对了深色工作区、浅色分享和 390 像素触屏滚动。趋势线跟随主题强调色。图片与视频使用 VTable 自带预览，音频使用原生图标，文件名和播放控件在原有附件面板内显示。多附件与无法预览的文件保留文件名，未增加稿件中的时长、计数徽标或额外菜单。

## 多维表格原生单元格

[Stitch 原稿](design/Luma-native-cells.png) · 节点 `ec75de59179c4ab1bdc805659fb3e2e5`。采用居中的布尔控件、右侧带数值的进度条和带边框的操作按钮。字段显示方式沿用现有 shadcn 选择器，配色跟随主题。单选标记按行独立切换。此次未接入稿中的迷你图。Chrome 核对了深色工作区、浅色可编辑和只读分享，以及缩至 375 像素后的控件位置。

## 本轮采用范围

本轮依据 37 张 Stitch 稿调整现有入口。沿用已确认的侧栏方向 A、单行快捷入口、当前强调色和中英文文案。各稿仅用于对应业务区域。没有新增发送权限、访问范围、存储行为或自动化步骤。下方表格按入口关联设计稿，代号与文末节点一一对应。

| 采用区域 | 实现与取舍 |
| --- | --- |
| 图表、时间线、树形记录 | 仪表盘使用分组卡片，下钻保留现有独立弹窗。设置采用单图稿的字段与真实数据预览双栏，窄屏纵排。排期与详情布局在桌面右侧打开。图表独立设置 SVG 尺寸，甘特图依赖线随原生画布缩放。 |
| 地图、日历与画册 | 展开的地图配置在宽屏右侧、窄屏上方。地点导入按名称与坐标分列。日历聚焦当天和事件，画册强化封面。沿用聚合、限额、筛选和原表操作。 |
| 选区、校验、转移与交换 | 改动前后值分列，重复项选择保留记录，目标字段与导入样例并列。保留现有确认步骤和冲突校验。 |
| 笔记、引用与模板 | 调整块多选、同步编辑、嵌入搜索、组件、模板库、模板配置和 PDF 阅读区域。PDF 继续使用已有阅读和搜索能力。 |
| 工作区、记录与自动化 | 调整目录选择、视图选项、关联记录、备注、回收站、恢复及通知。工作流保留步骤与检查面板，AI 组件草稿显示目标工作台。恢复、权限与公开状态均来自原有逻辑。 |
| 手机与访客 | 单选与多选、默认记录详情采用底部面板，显式全屏与侧边打开仍有效。访客记录支持返回原列表，搜索条件保留。公开页沿用既有原生 dialog，以兼容独立入口和浏览器模态焦点管理。手机编辑栏反馈格式状态。表单区分填写、成功、关闭和错误。 |

验收以 Chrome 业务回归和关键入口截图为依据，未对所有主题、语言与状态逐像素比对。新状态若无对应设计，仍需交由 Stitch 补稿。

## 工作区与导航

| 流程 | 组件 | 原图 | 核对重点 |
| --- | --- | --- | --- |
| 侧栏多选与批量拖放 | `main`、`RecentNotes` | [Stitch 深浅双主题](https://stitch.withgoogle.com/projects/240401153725006838?node-id=cdde3c53789747e2b29ae8e6f637e0ac) · [采用原图](design/Luma-sidebar-selection.png) | Chrome 核对多选、右键、移动和回收。高亮保留当前页标记，复用 shadcn 菜单、选择目标和确认对话框。拖动数量使用浏览器原生拖影。回收说明按实际恢复能力展示，省略稿中未经确认的保留期限。 |
| 侧栏拖放 | `main`、`RecentNotes` | [Stitch 深浅双主题](https://stitch.withgoogle.com/projects/240401153725006838?node-id=099fbb82d2b44fa093185174e4595748) · [采用原图](design/Luma-sidebar-drop.png) | Chrome 核对移入蓝框、同级插入线与来源淡化。保留实际侧栏的快捷入口、计数和原生拖影，600 ms 为交互时长，不额外显示说明标签。 |
| 侧栏、面包屑、最近编辑 | `main`、`Brand`、`Breadcrumbs`、`RecentNotes`、`SidebarStatus` | [workspace](design/Luma-workspace.png) · [local-switch](design/Luma-local-switch.png) · [补稿 · navigation](design/review/navigation.png) | 以已选方向 A 为准。保持横排快捷入口和迷你侧栏可恢复。 |
| 搜索与查找替换 | `SearchDialog`、`FindText` | [search](design/Luma-search.png) · [note-tools](design/Luma-note-tools.png) | 检查排序选择器及键盘切换。 |
| 全部笔记、收藏与回收站 | `ResourceLibrary`、`Recycle` | [workspace](design/Luma-workspace.png) · [补稿 · recycle](design/review/recycle.png) · [补稿 · movepage](design/review/movepage.png) | 基础系统视图另见 DESIGN.md。区分工作区内容与表内已删数据。 |
| 收件箱与通知 | `Inbox`、`Channels` | [notify](design/Luma-notify.png) · [补稿 · channels](design/review/channels.png) | 区分设备权限和邮件投递。 |
| 手机首页、快速记录 | `Mobile` | [pwa](design/Luma-pwa.png) · [补稿 · phonenote](design/review/phonenote.png) · [补稿 · phonedark](design/review/phonedark.png) · [补稿 · phonegrid](design/review/phonegrid.png) | 首页稿不能代替编辑稿。 |

## 账号与数据

| 流程 | 组件 | 原图 | 核对重点 |
| --- | --- | --- | --- |
| 账号、登录与同步 | `Account`、`Cloud` | [owner-login](design/Luma-owner-login.png) · [owner-register](design/Luma-owner-register.png) · [owner-sync](design/Luma-owner-sync.png) · [owner-settings](design/Luma-owner-settings.png) · [owner-signout](design/Luma-owner-signout.png) · [cloud](design/Luma-cloud.png) | 保留本地与云端工作区身份。 |
| 设置与外观 | `SettingsLayout`、`Appearance` | [settings](design/Luma-settings.png) · [settings-all](design/Luma-settings-all.png) · [settings-find](design/Luma-settings-find.png) · [appearance](design/Luma-appearance.png) | 检查明暗主题及选中色。 |
| 版本更新 | `UpdateNotice` | [补稿 · updates](design/review/updates.png) | 版本与更新失败提示。 |
| 密钥管理 | `Keys` | [keys](design/Luma-keys.png) · [new-key](design/Luma-new-key.png) · [key-preview](design/Luma-key-preview.png) | 敏感值只临时展示。 |
| 存储、迁移与恢复 | `Storage`、`ImportCenter`、`Recovery` | [backup](design/Luma-backup.png) · [migrate](design/Luma-migrate.png) · [补稿 · recovery](design/review/recovery.png) | 恢复为副本与覆盖操作必须区分。 |
| 附件与阅读 | `Attachment`、`PdfReader` | [attachments](design/Luma-attachments.png) · [补稿 · pdf](design/review/pdf.png) | 阅读器和附件管理分别验收。 |

## 笔记与分享

| 流程 | 组件 | 原图 | 核对重点 |
| --- | --- | --- | --- |
| 正文、块与普通表格 | `Note`、`BlockBatch`、`NoteTable` | [writing](design/Luma-writing.png) · [blocks](design/Luma-blocks.png) · [table-editors](design/Luma-table-editors.png) · [补稿 · blocks](design/review/blocks.png) | 核对多选、分栏和行列操作。 |
| 引用与嵌入 | `References`、`EmbedPicker`、`SyncEditor` | [note-tools](design/Luma-note-tools.png) · [补稿 · embed](design/review/embed.png) · [补稿 · blocks](design/review/blocks.png) | 区分原块修改和只读引用。 |
| 笔记组件 | `NoteWidget`、`WidgetPanel` | [补稿 · widgets](design/review/widgets.png) | 正文目录、提醒、公式与按钮各自使用相应配置。 |
| 页面与记录模板 | `Templates`、`RecordTemplates` | [补稿 · templates](design/review/templates.png) | 区分模板创建和覆盖。 |
| 地图与地点导入 | `MapPanel`、`ImportPoints`、`MapActions`、`PlaceMap`、`mapLayer` | [map-Stitch](design/Luma-map-Stitch.png) · [补稿 · map](design/review/map.png) | 鼠标在地图上时直接用滚轮缩放，移出后滚动正文。 |
| 笔记分享与访客阅读 | `NoteShare`、`share`、`share-map` | [Stitch-share-simple](design/Luma-Stitch-share-simple.png) · [Stitch-share-simple-mobile](design/Luma-Stitch-share-simple-mobile.png) · [Stitch-share-simple-wide](design/Luma-Stitch-share-simple-wide.png) · [share-grid](design/Luma-share-grid.png) · [share-mgrid](design/Luma-share-mgrid.png) · [补稿 · phonerecord](design/review/phonerecord.png) | 嵌表默认随笔记只读展示，手机品牌不折行。 |
| 变更、历史与差异 | `Activity`、`ChangeFeed`、`Versions`、`TextDiff` | [activity](design/Luma-activity.png) · [history](design/Luma-history.png) · [changes-0](design/Luma-changes-0.png) · [changes-1](design/Luma-changes-1.png) · [changes-2](design/Luma-changes-2.png) · [mcp-history](design/Luma-mcp-history.png) · [补稿 · recovery](design/review/recovery.png) | 区分来源和恢复范围。 |

## 表格

| 流程 | 组件 | 原图 | 核对重点 |
| --- | --- | --- | --- |
| 表格主视图与菜单 | `Grid`、`CanvasGrid`、`GridTools`、`GridMenu`、`TableControls` | [grid](design/Luma-grid.png) · [grid-dark](design/Luma-grid-dark.png) · [grid-tools](design/Luma-grid-tools.png) · [tables](design/Luma-tables.png) · [补稿 · viewtools](design/review/viewtools.png) | 画布与工具栏分别检查焦点。 |
| 字段设置与校验 | `FieldSettings`、`FieldRules`、`RichFields` | [field](design/Luma-field.png) · [rich-fields](design/Luma-rich-fields.png) · [补稿 · validate](design/review/validate.png) · [补稿 · range](design/review/range.png) | 检查必填、唯一值和合并冲突。 |
| 选项、日期与关联 | `ChoicePicker`、`OptionColor`、`SortableOptions`、`DateCell`、`LinkedCell` | [table-editors](design/Luma-table-editors.png) · [rich-fields](design/Luma-rich-fields.png) · [field](design/Luma-field.png) · [补稿 · link](design/review/link.png) | 复用现有编辑器和选择器。 |
| 公式和派生字段 | `FormulaEditor` | [derived](design/Luma-derived.png) · [补稿 · formula](design/review/formula.png) | 试算和错误定位。 |
| 底栏数字统计 | `NumericSummary`、`ColumnSummary` | [Stitch 桌面分组和 375px 手机明细](https://stitch.withgoogle.com/projects/240401153725006838?node-id=b48dde73e19d48dcb1a36305ed4fdd65) · [采用原图](design/Luma-column-aggregation.png) | Chrome 深色桌面和浅色窄屏验证。沿用原有底栏文字按钮，顶部选择统计方式，列表固定表头与汇总行。长小数提供原生溢出提示。 |
| 数字色阶 | `ViewStyle`、`Grid` | [Stitch 桌面和 375px 窄屏](https://stitch.withgoogle.com/projects/240401153725006838?node-id=83da77239eb54efd8a368ab2ce6a2cfe) · [采用原图](design/Luma-numeric-scale.png) | Chrome 实测两种宽度。保留现有多条件弹窗入口、主题色和列分组编辑器。沿用双列选择和色板，色阶下方显示渐变预览与筛选范围提示。空表沿用原有单行居中提示。 |
| 视图与样式 | `Layouts`、`ViewStyle` | [views](design/Luma-views.png) · [view-style](design/Luma-view-style.png) · [补稿 · calendar](design/review/calendar.png) · [补稿 · gallery](design/review/gallery.png) | 检查日历、看板、画册、分组和着色。 |
| 记录日历 | `Layouts`、`RecordCalendar` | [Stitch 补稿](https://stitch.withgoogle.com/projects/240401153725006838?node-id=4086583b5c9d42b4a58da00657f9fd0f) · [采用原图](design/Luma-calendar-events.png) | Chrome 核对月历、周历、同日记录弹层及 375px 横滚。沿用月周切换按钮，桌面右侧、窄屏下方展示未排期记录。原生事件列表只展示记录标题，不假定存在优先级字段。 |
| 甘特图、时间线 | `Timeline`、`ScheduleGrid` | [Stitch 采用稿](https://stitch.withgoogle.com/projects/240401153725006838?node-id=a7accb07c8d445e38173be37e5c9f032) · [原图](design/Luma-native-gantt.png) | Chrome 桌面与 375px 窄屏验证。沿用现有排期设置和日期导航，窄屏缩窄任务栏、工具栏换行，画布采用 VTable 原生任务条和依赖线。独立甘特图支持导出 PNG。 |
| 时间线 | `Timeline`、`ScheduleSettings` | [补稿 · timeline](design/review/timeline.png) | 排期设置与依赖。 |
| 透视图 | `Charts`、`Pivot`、`PivotBars` | [Stitch 原稿](https://stitch.withgoogle.com/projects/240401153725006838?node-id=6fdbafef6eda44b3b35c76fe7a37cca6) · [采用原图](design/Luma-pivot-chart.png) | Chrome 核对浅色、深色和 375px 横滚布局。保留现有设置对话框、联动筛选和下钻入口。采用 VChart 居中柱与右侧数值，悬停提示沿用 VTable 主题。 |
| 透视表 | `Charts`、`Plot`、`Pivot` | [Stitch 原稿](https://stitch.withgoogle.com/projects/240401153725006838?node-id=82d7c5b1630449c682a5cec9e11dd6b6) · [采用原图](design/Luma-pivot.png) | Chrome 核对深色仪表盘、浅色预览、375px 横滚与翻页。采用冻结行标题、加粗合计和主题选框。沿用现有图表入口和下钻弹窗，保留行列独立翻页。 |
| 图表 | `Charts`、`Plot` | [补稿 · charts](design/review/charts.png) · [补稿 · chartsettings](design/review/chartsettings.png) | 检查指标、分组与下钻。 |
| 树形记录与详情 | `TreeGutter`、`DetailLayout`、`RecordDetail`、`RecordComments` | [record](design/Luma-record.png) · [补稿 · tree](design/review/tree.png) · [补稿 · comments](design/review/comments.png) | 区分行层级和详情配置。 |
| 地图视图 | `MapView` | [补稿 · mapview](design/review/mapview.png) | 字段配置独立于笔记地图。 |
| 批量操作 | `RangeTools` | [补稿 · paste](design/review/paste.png) · [补稿 · range](design/review/range.png) | 粘贴与查找替换预览，合并见字段规则。 |
| 数据交换与跨表转移 | `Exchange`、`TransferRecords` | [补稿 · exchange](design/review/exchange.png) · [补稿 · transfer](design/review/transfer.png) | 导入新表与转移已有记录分开验收。 |
| 表单 | `FormStudio` | [forms](design/Luma-forms.png) · [补稿 · publicform](design/review/publicform.png) | 核对发布和访客填写。 |

## 工作流、AI 与工作台

| 流程 | 组件 | 原图 | 核对重点 |
| --- | --- | --- | --- |
| 规则、工作流与运行管理 | `Automation`、`AutomationManager`、`Flows`、`ExternalStep` | [workflow-editor](design/Luma-workflow-editor.png) · [ai-flow](design/Luma-ai-flow.png) · [补稿 · automation](design/review/automation.png) · [补稿 · flow](design/review/flow.png) | 管理、草稿、试运行与实际发送分开核对。 |
| Agent 模式和操作 | `AIPanel`、`Approval` | [Stitch](https://stitch.withgoogle.com/projects/240401153725006838?node-id=bce1856c787d422681bc85bea072c171) · [原图](design/Luma-agent.png) | Chrome 核对桌面侧栏与 390px 手机。采用输入区模式菜单、行内选项和进度，复用现有审批卡，转换时并列展示保留和回收选项。未采用偏好面板。 |
| AI 变更审批 | `AIPanel`、`Approval` | [Stitch 桌面和手机](https://stitch.withgoogle.com/projects/240401153725006838?node-id=7155393d992f48f1a264d760901778b0) · [采用原图](design/Luma-ai-approval.png) | Chrome 核对 400px 侧栏和 390px 手机，沿用 Luma 主题和现有输入框。单条进度压缩成一行，差异与批量修改放在同一卡片。聊天不再弹出发送确认。 |
| AI 会话与授权 | `AIPanel`、`AIMessage`、`AIConsent`、`AISettings`、`AIActivity` | [聊天桌面](design/Luma-chat-desktop.png) · [聊天手机](design/Luma-chat-mobile.png) · [原版](design/Luma-ai-panel.png) · [ai-settings](design/Luma-ai-settings.png) · [ai-activity](design/Luma-ai-activity.png) · [补稿 · consent](design/review/consent.png) | 不得从稿件推断新增授权。 |
| 工作台编辑与数据映射 | `Workbench`、`BoardCanvas`、`BoardSelect`、`BoardSettings`、`BoardAI` | [board/01-compact](design/board/01-compact.png) · [board/02-edit](design/board/02-edit.png) · [board/03-widgets](design/board/03-widgets.png) · [board/04-mapping](design/board/04-mapping.png) · [board/05-food](design/board/05-food.png) · [补稿 · boardai](design/review/boardai.png) | AI 生成只追加到布局草稿。 |
| 工作台分享 | `share-board` | [board/06-share](design/board/06-share.png) · [board/07-guest](design/board/07-guest.png) · [board/08-phone](design/board/08-phone.png) | 与笔记分享分别验收。 |

## 已迁移的原生下拉框

下表行号基于改动前的 `792bb15`，共 13 个文件、23 处。现通过 `FieldSelect` 复用工作台 shadcn Select 与可搜索的 Combobox。8 个选项以内使用普通选择器，更多选项支持搜索。原有 option 仅作为数据，页面不再渲染原生 select。

| 文件 | 行号 | 数量 |
| --- | --- | --- |
| `Attachment.tsx` | 285 | 1 |
| `Charts.tsx` | 79、100、113、136、151、179、197 | 7 |
| `DetailLayout.tsx` | 47 | 1 |
| `MapView.tsx` | 103、127 | 2 |
| `RangeTools.tsx` | 305、366 | 2 |
| `RecordDetail.tsx` | 310 | 1 |
| `Recovery.tsx` | 245 | 1 |
| `ScheduleSettings.tsx` | 37 | 1 |
| `SearchDialog.tsx` | 541、561 | 2 |
| `Timeline.tsx` | 195 | 1 |
| `TransferRecords.tsx` | 58、78 | 2 |
| `WidgetPanel.tsx` | 146 | 1 |
| `share-map.tsx` | 168 | 1 |

## Stitch 原稿

以下节点包含本轮采用的补稿和已采用的三张笔记分享稿。工作台原图另存于 design/board。

| 代号 | Stitch 节点 |
| --- | --- |
| automation | [Luma 工作台 - 工作区自动化管理（深色版）](https://stitch.withgoogle.com/projects/240401153725006838?node-id=3e52ce09324a4f54b4bf5ecb7560861f) |
| blocks | [Luma 笔记工作台 - 多块分栏、同步块冲突与反向链接（深色桌面端）](https://stitch.withgoogle.com/projects/240401153725006838?node-id=3be391177edb4bba84594f72f30533f7) |
| chat-desktop | [Luma AI 桌面](https://stitch.withgoogle.com/projects/240401153725006838?node-id=d53cf2d93876403b958960987fd7ca12) |
| chat-mobile | [Luma AI 手机](https://stitch.withgoogle.com/projects/240401153725006838?node-id=696629f3441d4b7ba48425adaf5436e1) |
| boardai | [Luma 工作台编辑布局 - AI 添加组件（深色版）](https://stitch.withgoogle.com/projects/240401153725006838?node-id=6e206afd672243469de3cee1aebfe1a8) |
| calendar | [Luma 多维表格 - 日历月视图（未排期记录与同日多条记录）](https://stitch.withgoogle.com/projects/240401153725006838?node-id=cc7fabbe5a464de7946e3493c4b80ce9) |
| channels | [Luma 工作台 - 收件箱通知设置（深色版）](https://stitch.withgoogle.com/projects/240401153725006838?node-id=fd110cabea144786a7a6b941f1b6fc11) |
| charts | [Luma 多维表仪表盘 - 图表配置与下钻记录（深色版）](https://stitch.withgoogle.com/projects/240401153725006838?node-id=eef0b94ce4b84906baf160a77f99ef07) |
| chartsettings | [Luma 多维表格 - 单个图表设置浮层（深色版）](https://stitch.withgoogle.com/projects/240401153725006838?node-id=2408c1e5b2514c5c8d07dffc01ffda6b) |
| comments | [Luma 多维表格 - 记录详情侧栏（备注编辑与附件上传状态）](https://stitch.withgoogle.com/projects/240401153725006838?node-id=8b27f9929cd04257a6bda6de151ae6c9) |
| consent | [Luma 工作台 - AI 发送前确认弹窗（深色版）](https://stitch.withgoogle.com/projects/240401153725006838?node-id=fc41a96a272246ad98a5070d667affad) |
| embed | [Luma 笔记工作台 - 关联已有多维表格选择器（深色版）](https://stitch.withgoogle.com/projects/240401153725006838?node-id=88ffded0f2174947bf066e88e405210b) |
| exchange | [Luma 多维表 - 数据交换（Excel 导入预览与导出）](https://stitch.withgoogle.com/projects/240401153725006838?node-id=25ef467fa58048fbabaabf7e3b5b0e44) |
| flow | [Luma 多维表工作流编辑器（触发器、试运行预览与外部发送确认）](https://stitch.withgoogle.com/projects/240401153725006838?node-id=e0bf6572132548309d6495d2bb9a3dd4) |
| formula | [Luma 多维表 - 公式编辑器（深色模式 · 字段引用/校验报错/试算）](https://stitch.withgoogle.com/projects/240401153725006838?node-id=c1017e133cea4be190a941a699f30a57) |
| gallery | [Luma 多维表格 - 画册视图与封面设置（深色桌面端）](https://stitch.withgoogle.com/projects/240401153725006838?node-id=ba61fcc6cf364ba4aa8a8e23da794011) |
| link | [Luma 多维表 - 关联记录选择器（搜索/新建/反向关联/单选替换）](https://stitch.withgoogle.com/projects/240401153725006838?node-id=3e21a7303ebb43b08eeaaf5a51ef6f44) |
| map | [Luma 笔记工作台 - 地图块高级操作（聚合、导入校验与转为多维表格）](https://stitch.withgoogle.com/projects/240401153725006838?node-id=b555ef382af6464995c8da4a0f04a50a) |
| mapview | [Luma 多维表格 - 地图视图设置（深色桌面端）](https://stitch.withgoogle.com/projects/240401153725006838?node-id=431b730e80714f5ab3e465b380f84fd4) |
| movepage | [Luma 笔记工作台 - 移动目录选择器（深色版）](https://stitch.withgoogle.com/projects/240401153725006838?node-id=4a19d33b525546278da4bdf89c9a3859) |
| navigation | [Luma 方向 A 导航交互稿（面包屑同级搜索浮层与迷你侧栏）](https://stitch.withgoogle.com/projects/240401153725006838?node-id=9436e070ada24bb8855cca6662c9244d) |
| paste | [Luma 多维表 - 选区粘贴预览与批量查找替换（深色版）](https://stitch.withgoogle.com/projects/240401153725006838?node-id=856395bb4dbb4b4c9da7aec06020c63e) |
| pdf | [Luma 笔记附件 - PDF 阅读器（深色版）](https://stitch.withgoogle.com/projects/240401153725006838?node-id=0ec2e9efb76544698e72b9619f26bb35) |
| phonedark | [Luma 手机端笔记编辑器（深色 · 正文选区工具与块菜单）](https://stitch.withgoogle.com/projects/240401153725006838?node-id=57a43eb0d1f8460a961cf0522808cdb8) |
| phonegrid | [Luma 手机端 - 多维表格编辑（记录列表、视图切换与字段编辑）](https://stitch.withgoogle.com/projects/240401153725006838?node-id=db4e609df50648469ae3a9d2c73be88b) |
| phonenote | [Luma 手机端笔记编辑器（深色 · 块操作与快速记录）](https://stitch.withgoogle.com/projects/240401153725006838?node-id=be9980625a534df2921276d8a3ad4652) |
| phonerecord | [Luma 公开只读笔记 - 餐厅记录纯文本详情（移动端深色）](https://stitch.withgoogle.com/projects/240401153725006838?node-id=91fb8429e2a946a6830200232711ed3d) |
| publicform | [Luma 公开只读站点 - 访客表单填写与多状态（深色版）](https://stitch.withgoogle.com/projects/240401153725006838?node-id=eb74893a912d4b1abe5a23c2cbf48db6) |
| range | [Luma 多维表 - 批量选区与重复记录合并冲突处理（深色桌面端）](https://stitch.withgoogle.com/projects/240401153725006838?node-id=fb2a67595a6644238beba3d314be4c07) |
| recovery | [Luma 工作台 - 安全恢复中心（深色版）](https://stitch.withgoogle.com/projects/240401153725006838?node-id=a7d0c653fcd84ea9a2573d5b30c6ed6f) |
| recycle | [Luma 工作区回收站 - 批量恢复与预览（深色版）](https://stitch.withgoogle.com/projects/240401153725006838?node-id=88f7dc17f23644fbaf5ae504ba68ded9) |
| share-simple | [Luma 笔记工作台 - 简化版分享设置（深色桌面端）](https://stitch.withgoogle.com/projects/240401153725006838?node-id=bf81fa5e65034346903978726cb6edae) |
| share-simple-mobile | [Luma 公开只读笔记 - 全国美食交流群友推荐餐厅地图（移动端深色）](https://stitch.withgoogle.com/projects/240401153725006838?node-id=cbe0229e0e63478da158c41166faf363) |
| share-simple-wide | [Luma 公开只读分享页 - 全国美食交流群友推荐餐厅地图（电脑端深色修订版）](https://stitch.withgoogle.com/projects/240401153725006838?node-id=4a258002699f49049c746801ca8b588e) |
| templates | [Luma 页面模板库与记录模板保存（深色双状态）](https://stitch.withgoogle.com/projects/240401153725006838?node-id=74fd169af0a0492aa5cde32997baa80c) |
| timeline | [Luma 多维表 - 时间线甘特视图、任务依赖与排期设置（深色版）](https://stitch.withgoogle.com/projects/240401153725006838?node-id=006f95c01d5a466fbb64ce5ec3866bf9) |
| transfer | [Luma 多维表 - 跨表转移记录（字段映射与预览）](https://stitch.withgoogle.com/projects/240401153725006838?node-id=3af1ee0f668b4faf87a9d2ff27f7729f) |
| tree | [Luma 多维表格 - 树形分级记录、父子汇总与详情页布局配置（深色版）](https://stitch.withgoogle.com/projects/240401153725006838?node-id=5de7d9ffdcc94f5fbd420321f318b447) |
| updates | [Luma 个人设置 - 关于 Luma 与检查更新（深色多状态）](https://stitch.withgoogle.com/projects/240401153725006838?node-id=d57395d1df494d2dab974fa1d0d511fe) |
| validate | [Luma 多维表 - 字段规则面板与新建记录校验失败（深色版）](https://stitch.withgoogle.com/projects/240401153725006838?node-id=a82170588ca34b358b41f3460e3593d7) |
| viewtools | [Luma 多维表格视图设置（筛选条件组、排序分组与字段显隐多浮层）](https://stitch.withgoogle.com/projects/240401153725006838?node-id=11b394968ff2454d83c69d1e0b8a3e3e) |
| widgets | [Luma 笔记工作台 - 笔记组件设置（按钮手动自动化与网页加载确认）](https://stitch.withgoogle.com/projects/240401153725006838?node-id=d29897abf0c248819eb2f3ff8b9d6da3) |

### 地图地点交互

[Stitch 项目](https://stitch.withgoogle.com/projects/240401153725006838) 的地图区域适用于笔记、表格、工作台和公开分享。沿用各入口现有权限与页面框架，示例商户信息不写入产品。

| 交互状态 | Stitch 节点 |
| --- | --- |
| [单点预览](design/poi/hover.png) | [618df96a08fc414cb3eef05ac236cce2](https://stitch.withgoogle.com/projects/240401153725006838?node-id=618df96a08fc414cb3eef05ac236cce2) |
| [聚合预览](design/poi/cluster.png) | [fcae27345f934ebeb09d8aba7fea2588](https://stitch.withgoogle.com/projects/240401153725006838?node-id=fcae27345f934ebeb09d8aba7fea2588) |
| [固定详情](design/poi/pin.png) | [73a7c6542e2e4bf68f14df74e696ac90](https://stitch.withgoogle.com/projects/240401153725006838?node-id=73a7c6542e2e4bf68f14df74e696ac90) |
| [重叠地点](design/poi/overlap.png) | [b504f58fa593486f969ad473f789f103](https://stitch.withgoogle.com/projects/240401153725006838?node-id=b504f58fa593486f969ad473f789f103) |
| [列表联动](design/poi/search.png) | [d725fc936da8488f845a21801403b676](https://stitch.withgoogle.com/projects/240401153725006838?node-id=d725fc936da8488f845a21801403b676) |
| [旧稿，已停用轻触激活](design/review/map-touch.png) | [21979cedecaa4fc7aeac58949641d245](https://stitch.withgoogle.com/projects/240401153725006838?node-id=21979cedecaa4fc7aeac58949641d245) |
| [手机摘要](design/poi/phonepeek.png) | [b53b71ea967942a482923b1bfd4b09f0](https://stitch.withgoogle.com/projects/240401153725006838?node-id=b53b71ea967942a482923b1bfd4b09f0) |
| [手机详情](design/poi/phonefull.png) | [c8f643449c7942e3a03240fadbe42ea0](https://stitch.withgoogle.com/projects/240401153725006838?node-id=c8f643449c7942e3a03240fadbe42ea0) |
| [标点编辑](design/poi/edit.png) | [f4319ea92c944d9782efaa7fa010d709](https://stitch.withgoogle.com/projects/240401153725006838?node-id=f4319ea92c944d9782efaa7fa010d709) |

按用户确认，笔记、分享、独立视图和全屏均从第一次单指拖动开始平移。Chrome 390px 已验证双指缩放和图外正文滚动。

### 多维表格列宽

| 已采用原图 | Stitch 节点 | 入口 |
| --- | --- | --- |
| [字段菜单](design/Luma-width-menu.png) | [右键菜单](https://stitch.withgoogle.com/projects/240401153725006838?node-id=2a683594a814420fb0cd385a20eb8b46) | GridMenu 的列宽操作分组 |
| [批量操作](design/Luma-width-view.png) | [视图设置](https://stitch.withgoogle.com/projects/240401153725006838?node-id=7b244b4e1d774439ab32759ee7e2eed3) | ColumnTools 中的 WidthSettings |
| [像素输入](design/Luma-width-size.png) | [设置列宽](https://stitch.withgoogle.com/projects/240401153725006838?node-id=2e628ed5ea394a8f983bf794cf1d15ac) | 桌面 WidthDialog |
| [手机面板](design/Luma-width-mobile.png) | [长按表头](https://stitch.withgoogle.com/projects/240401153725006838?node-id=73bb439b10e2472a80f20b3800ec7096) | 手机网格 WidthDialog |

Chrome 桌面和 390px 模拟触屏截图已对照。保留现有主题配色和行高选择器，手机确认与取消按钮单独成行，给数字输入留足宽度。屏幕外内容、双击、右键、多列、重载、撤销及长按交互见 tests/column-widths.spec.ts。

### 选项配色

| 已采用原图 | Stitch 节点 | 入口 |
| --- | --- | --- |
| [城市筛选](design/Luma-color-filter.png) | [公开表格及筛选](https://stitch.withgoogle.com/projects/240401153725006838?node-id=61eb9177674a4b1aa65811b5df8db179) | share.tsx 的嵌入表格、筛选浮层和详情 |
| [选项调色板](design/Luma-color-palette.png) | [单项颜色](https://stitch.withgoogle.com/projects/240401153725006838?node-id=061008fa378a4cf69729cf28ec55c03f) | 字段编辑器 OptionColor |

已在 Chrome 对照深色桌面和浅色手机截图。保留分享页现有只读框架与已选筛选条件区域。调色板按每行八色排列，保留现有的自定义色值、单项恢复默认及原位改名。网格分组和工作台沿用紧凑色点，多选标签按各自的选项颜色显示。

### 关联清单

| 采用的原图 | Stitch | 代码入口 |
| --- | --- | --- |
| [分享设置](design/Luma-directory-settings.png) | [字段与链接](https://stitch.withgoogle.com/projects/240401153725006838?node-id=d66c7b69371246289df91bc869b17351) | Cloud / DirectorySettings |
| [协作记录](design/Luma-directory-review.png) | [审核](https://stitch.withgoogle.com/projects/240401153725006838?node-id=5bdda86d58d6437692bef0a81a547d06) | DirectorySettings |
| [访客清单](design/Luma-directory-visitor.png) | [桌面](https://stitch.withgoogle.com/projects/240401153725006838?node-id=74fa778d3cf44e47b68e22030a778729) | share-links |
| [批量添加](design/Luma-directory-mobile.png) | [手机](https://stitch.withgoogle.com/projects/240401153725006838?node-id=489e466b26444d09bd730fabda127516) | share-links |

Chrome 用示例数据核对桌面和 390px 模拟手机。权限用互斥选项避免矛盾组合。审核列表置于现有分享面板内。桌面标注复用 Dialog，移动端改为底部展示。保留主题配色，不展示无数据来源的股票代码、行情或认证标识。

### 通用实时表格

采用 Google Stitch 项目 240401153725006838 的以下三个稿件。

- [分享设置](design/Luma-live-settings.png) e9e3cfb4b1da48929fa27c5dde98a9ab。工作区表格分享入口使用 LiveSettings，含权限、警告、只读 API、映射和撤销。
- [桌面访客](design/Luma-live-visitor.png) ee18d1f285e94b1f8873d9e68a4d8462。LiveTable 复用 VTable 和 ChoicePicker，已选区支持拖动或左右键排序。
- [手机访客](design/Luma-live-mobile.png) 9640d72dac454d91913e1a533a8be5f5。搜索、筛选、排序、新增和底部面板。

Chrome 1320px 浅色、390px 深色对照已检查。桌面多选用共用弹窗承载，避免表格边缘裁切。视图只支持普通表格，超宽选项列表显示剩余数量，打开记录可看全部。没有增加稿件之外的看板或访客授权管理。

## 编辑与分享确认（2026-12-24，已采用）

[Stitch 原稿](https://stitch.withgoogle.com/projects/240401153725006838?node-id=78089cb0727a4939b5613bca321b18b9) · [原图](design/Luma-confirm-changes.png)

表单设置关闭时的草稿保护、视图菜单删除、关联清单保留链接更新，共用 ConfirmChange 和现有 shadcn Dialog、Button。Chrome 桌面实测三条路径。与深色样稿相比，浏览器实测采用浅色主题，沿用产品字体、遮罩与按钮尺寸。动态显示真实视图名，更新说明补充了 API 地址和别名的影响。手机沿用同一弹窗，未另加导航。

### 实时分享复用工作区表格

沿用「通用实时表格」的 Stitch 分享外壳及工作区既有「字段类型与多选」「视图和记录详情」稿件。原稿独立新增入口已由 Grid 底部新增行替代。Chrome 桌面和 390px 窄屏验证行内编辑，393px 触屏验证列表与 RecordDetail。访客只显示授权字段及操作。

## 表头拖动与删除字段（2026-12-24，已采用）

[Stitch 设计稿](https://stitch.withgoogle.com/projects/240401153725006838?node-id=10c984517afd4f2785564543e9f98097) · [原图](design/Luma-column-drag.png)

Grid 使用 VTable 的表头拖动和落点指示线，拖动表头边界仍调宽。GridMenu 最末一组使用 shadcn 危险操作样式，ConfirmChange 标出字段名、整列数据和全部视图的影响。Chrome 实测拖动、菜单、确认和撤销。与稿件的差异是沿用表格主题的插入线和原生拖动反馈，不额外叠加浮动标签。删除可撤销，确认框没有使用稿件中的不可恢复提示。

## 笔记与表格页内查找

[Stitch 设计稿](https://stitch.withgoogle.com/projects/240401153725006838?node-id=717663bfb55a4dc5b38c8388d6f0fcee) · [原图](design/Luma-page-find.png)

PageFind 复用 shadcn 输入框与按钮。右上角单行显示查询词、计数与跳转，编辑笔记时可展开替换。网格通过 VTable 选中当前匹配单元格。

已采用并在 Chrome 核对展开状态和窄屏宽度。按钮沿用工作区主题色，网格采用原生选区边框，未在画布内逐字标黄。手机列表沿用现有搜索筛选。桌面网格隐藏列表切换入口。

## 工作台标签切换

[Stitch 设计稿](https://stitch.withgoogle.com/projects/240401153725006838?node-id=7470fe625164416882e1cbcc453ec7fa) · [原图](design/Luma-desk-tabs.png)

已采用。我的首页和独立工作台共用 shadcn Tabs，标签全部展开并自动换行。Chrome 在 1280px 和 390px 下核对。强调色沿用主题，按用户要求去掉启动偏好下拉，保留卡片和标题内容，未增加日期与趋势图。

## 网格提示和选区统计

采用 [Stitch 网格状态](https://stitch.withgoogle.com/projects/240401153725006838?node-id=9e140443290343e09357e6577ab46c73) 的[设计原图](design/Luma-grid-summary.png)。工作区、嵌入及实时表格共用 Grid。Chrome 核对截断文本、短表浮层和选区统计。延续当前明暗主题和左侧字段统计，右侧显示选区计数、求和及平均值。VTable 根据空间选择浮层方向，手机无悬停时保留详情入口。

## 网格双侧冻结

采用 [Stitch 双侧冻结稿](https://stitch.withgoogle.com/projects/240401153725006838?node-id=5e12998d15c14af782142f98d2c6eb1a) 的[原图](design/Luma-freeze.png)中字段列表、左右图标及状态说明。入口为多维表格的「视图设置」。Chrome 核对 1280px 桌面和 375px 触屏，字段操作保持单行。沿用原有 shadcn 弹层、行详情选择器和主题强调色，手机沿用原弹层容器，未替换为底部抽屉。

### 2026-12-24 自适应行高、列分组和查找

采用 [Stitch 网格布局](https://stitch.withgoogle.com/projects/240401153725006838?node-id=c2e08688d70f4a6a9d499dc9a3cb1834) 的[设计原图](design/Luma-grid-height.png)。工作区和实时分享共用 Grid。Chrome 核对桌面双层表头、长文本、行号和搜索高亮，以及 375 px 手机网格的换行与底栏。保留当前主题强调色、列组折叠按钮、原有汇总菜单和查找框。手机默认仍为列表，用户切到网格后应用这些设置。

### 2026-12-24 逐行调高、长文本与填充柄

采用 [Stitch 行高与填充](https://stitch.withgoogle.com/projects/240401153725006838?node-id=cac08b2f01154d2d8ead55f61ac0b2b6) 的[原图](design/Luma-row-resize.png)和 [Stitch 单元格编辑器](https://stitch.withgoogle.com/projects/240401153725006838?node-id=6eb3b29258fe4637aca3fc88597f858e) 的[原图](design/Luma-grid-editors.png)。Chrome 对照桌面拖动指示线、行号、填充选择与多行编辑。沿用 VTable 原生尺寸提示和主题色、现有 GridMenu 与视图设置弹层。为保留短行可编辑空间，快捷键通过辅助属性和使用说明提供。日期和选项保留原 shadcn 面板。


## 笔记地图与文件夹

[桌面 Stitch 原稿](https://stitch.withgoogle.com/projects/240401153725006838?node-id=af5c2a498d124745b8a673e15b5a9fd2) · [原图](design/Luma-note-map-desktop.png)；[手机 Stitch 原稿](https://stitch.withgoogle.com/projects/240401153725006838?node-id=e93e59244a4e4e00959b614eba94d7a3) · [原图](design/Luma-note-map-mobile.png)。保留方向 A 与现有目录选择器，Excalidraw 原生工具，不另造手绘操作。画布坐标与目录修改分离。手机沿用同一份持久化坐标而非独立目录结构，选中操作放在底部。

Chrome 已核对 1440px 桌面与 390px 手机，浅色/暗色、目录卡片、父子线、定位和选中操作按稿实现；差异是原页头保留同步状态，原生 Excalidraw 工具栏和网格位置保持组件默认响应式行为，手机不复制独立坐标或重做工具栏。缩放总览时文字变小，定位后可打开原资源。详细验收见 [笔记地图架构](note-map.md)。

已采用 Stitch [桌面三视图](https://stitch.withgoogle.com/projects/240401153725006838?node-id=c93d08c2b1d447b581adcc9383e49fd5) · [原图](design/Luma-DESKTOP.png)、[手机三视图](https://stitch.withgoogle.com/projects/240401153725006838?node-id=12855a3f136a4022b4f293adbee31752) · [原图](design/Luma-MOBILE.png)、[深色与异常补稿](https://stitch.withgoogle.com/projects/240401153725006838?node-id=6443be923a2f48dca27900e3ed30f54f) · [原图](design/Luma-folder-states.png)。入口为侧栏文件夹名称、悬浮按钮及菜单。Chrome 核对桌面 1440 和手机 390。保留现有侧栏入口、页头和移动底栏，新增按钮与视图切换同行，手机只显示加号。目录树从左向右排布以支持深层展开，工具栏采用原生位置。超限回退使用浏览器确认。

## 2026-12-25 单选、多选及状态

已采用 Stitch [深色](https://stitch.withgoogle.com/projects/240401153725006838?node-id=40df427fa00d4483b3b8f39a20018a34)（[原图](design/Luma-tags-dark.png)）、[浅色](https://stitch.withgoogle.com/projects/240401153725006838?node-id=4fc95cf77efe496ba5ad2d8d46d3c4cc)（[原图](design/Luma-tags-light.png)）和[字段配置及选项菜单](https://stitch.withgoogle.com/projects/240401153725006838?node-id=aa7a404272a049d1a4b09d00a650dac8)（[原图](design/Luma-tags-statusmock.png)）。

Chrome 对照迭代计划、状态选择器、字段编辑器及分组标题。状态采用带色点的 20px 胶囊，普通标签用 4px 圆角，多选间距 4px。根据评审提亮暗色背景，保留现有表头、行高、拖动柄和选项颜色菜单。菜单内继续提供清空及创建，不改变已保存配色。

## 全部笔记属性和命名视图

- [桌面原稿](https://stitch.withgoogle.com/projects/240401153725006838?node-id=7325ea987f9d484997f2c9dadc7ea17a) · [存档](design/Luma-note-library-desktop.png)
- [390px 手机原稿](https://stitch.withgoogle.com/projects/240401153725006838?node-id=663c94fdaf9f472bb0c1a124c39f636d) · [存档](design/Luma-note-library-mobile.png)

ResourceLibrary 保留现有系统入口、资源类型切换、行选择和批量操作。命名视图单独一行；列名与筛选复用原组件。属性定义管理浮层和单元格浮层按稿实现；窄屏沿用单列 Canvas 和行操作入口，底部编辑弹窗与稿件一致。省略未经确认的拖拽属性排序、彩色标签样式、嵌入其他笔记。

Chrome for Testing 161 headless-shell 实测 1440×900 与 390×780：标题、系统类型标签、命名视图、原有列和紫色焦点保持原设计，桌面属性单元格点击后定位浮层，移动端编辑弹窗贴底、滚动与保存按钮可用；样本使用仓库内置演示笔记。两端未要求像素级照搬参考稿，现有侧栏和资源行菜单不改动。


## Note Base V1 扩展稿

- [属性桌面原图](design/Luma-note-metadata-desktop.png) · [Stitch](https://stitch.withgoogle.com/projects/240401153725006838?node-id=bdb54879d10d4807983e8c3f323e94ff)；[手机底部弹层](design/Luma-note-metadata-mobile.png) · [Stitch](https://stitch.withgoogle.com/projects/240401153725006838?node-id=b426547f9b3b42d4aadcd79faf1d6cfc)。笔记正文顶部可折叠卡片、字段编辑复用现有表单；默认不替换原目录和移动导航。
- [画册与管理原图](design/Luma-note-metadata-base.png) · [Stitch](https://stitch.withgoogle.com/projects/240401153725006838?node-id=dbe2bdb70b8745c396671abf4f06e136)；[手机列表原图](design/Luma-note-metadata-base-mobile.png) · [Stitch](https://stitch.withgoogle.com/projects/240401153725006838?node-id=09825f05b463434bbb5070ad89c06ecd)。侧栏标签可收起/展开；目录和标签范围使用现有选择器；列表/画册使用同一查询结果、行操作入口和属性表单，标签管理使用 shadcn dialog（窄屏贴底）。


### AI 工具确认与页面转换（2026-12-25）

沿用已采用的 [Stitch 审批卡](https://stitch.withgoogle.com/projects/240401153725006838?node-id=7155393d992f48f1a264d760901778b0) 和 [原图](design/Luma-ai-approval.png)。在 Luma AI → Agent 中输入「整理一下笔记格式」或「改为纯多维表格」，检查预览、取消、确认和回执。在线通用工具沿用相同卡片，差异区展示操作名、权限和实际 JSON 参数，敏感操作需再次确认。Chrome 回归覆盖本地转换和登录态新建笔记，模型响应使用测试数据。

Chrome 1440×900 与 390×780 实测（目录内置演示笔记与虚构标签）：桌面画册卡片、标签计数和现有工具栏正常，手机列表不横滚且底栏保留。手机属性编辑弹层贴底，显示别名、筛选标签及保存入口。与 Stitch 的差异：现有 Luma 的命名视图、资源类型、布局/范围分别成行，密度更适合窄屏；标签管理复用现有居中 Dialog（手机贴底）而不是独立悬浮窗口；属性卡沿用可共享的统一编辑表单，未复刻评分星形和额外配色。无权限或数据范围扩展。

空属性笔记将入口放在已有正文工具栏，不新增空白占位；有属性的笔记默认折叠，启动快照仅在已有元数据时从 IndexedDB 显示相同高度的属性摘要占位，不向 Web Storage 复制数据。

## 笔记链接与局部语义关系（V2）

采用 Google Stitch 240401153725006838：
[桌面笔记关系/选择器](https://stitch.withgoogle.com/projects/240401153725006838?node-id=35a950795264483292b5ffcad144ee93)、
[桌面局部语义图](https://stitch.withgoogle.com/projects/240401153725006838?node-id=16e301da03a942fbbd8547942c78427b)、
[390px手机笔记](https://stitch.withgoogle.com/projects/240401153725006838?node-id=9dbf43329c8f4a13a9a304258205614a)、
[手机关系图](https://stitch.withgoogle.com/projects/240401153725006838?node-id=8eb1ffbb7f0548ce941007e927492324)。
原图：`docs/design/Luma-note-links-desktop0.png`、`Luma-note-links-map0.png`、`Luma-note-links-mobile0.png`、`Luma-note-links-mobile1.png`。
保留已有工作区、笔记属性与地图工具；浮层改用单列两级选择以适应手机，关系三标签与原文来源卡片照稿实现。局部图只读布局采用可访问卡片与 SVG 连线；不复制 Excalidraw 的可写目录画布。语义与目录关系及写入状态隔离，未添加未确认范围。

Note Base 关联范围采用现有 V1「查询范围」Popovers 与 BoardSelect（按条目数量切换为可搜索 Combobox），沿用原 Stitch 画册/标签范围稿，不新增复杂界面；区分正文/手工关联与目录父子。

### 日记与统一任务 V3（采用稿）

| 入口 | Stitch 原稿 | 实现核对 |
| --- | --- | --- |
| `#/daily` 日记与任务 | [桌面](https://stitch.withgoogle.com/projects/240401153725006838?node-id=563b023af119474781afb576dce122ba) · [原图](design/Luma-daily-desktop.png) | 现有侧栏与紫色设计体系；今日速记、日记日期导航、轻量回顾、原任务双栏。 |
| 快速记录 | [移动端](https://stitch.withgoogle.com/projects/240401153725006838?node-id=7d216ebaa09848fda3f1c6b1465a0546) · [原图](design/Luma-daily-mobile.png) | 手机使用底部弹层、今日/普通笔记/原表记录三页签，显式选择字段、剪贴板按需读取。 |
| 日记设置、任务筛选 | [设置](https://stitch.withgoogle.com/projects/240401153725006838?node-id=ebe7c21cb19f4a8e805e9dd1f6c138b1) · [原图](design/Luma-daily-settings.png) | 现有对话框/选择器；保留日期字段、表格映射与任务属性，不复制任务、无用户脚本。 |

## Chrome 网页剪藏（V4）

- 采用 [Google Stitch 390×600 主剪藏与设置态](https://stitch.withgoogle.com/projects/240401153725006838?node-id=2e5af21eae624e53a107d457aa5ecfdd) · [存档原稿](design/Luma-web-clipper.png)。入口为 Chrome 工具栏图标；现有「个人设置 → MCP 与 API 密钥」新增专用剪藏权限，沿用已有密钥 Dialog 和列表。
- Chrome for Testing 161 以实际弹出窗源码运行 390×600，核对标题/网址、范围分段、文本预览、标签、目标选择、设置字段与固定底部保存按钮。区别：原网址可以展开供安全检查，目标与已选标签是原生可访问选择器，追加和离线重试显示在可滚动草稿区域。为确保扩展按钮打开即可运行且无外部依赖，保留轻量 HTML/CSS/JS；无新业务视图组件或读取权限扩展。已验证真实网页抽取与受控 Chrome API；原生扩展加载受当前运行环境 POSIX socket 限制，未验证真实工具栏/权限弹框。

### 多步任务审批与执行回执（2026-12-25）

已采用 [Stitch 多步审批](https://stitch.withgoogle.com/projects/240401153725006838?node-id=3b59d77a143e47e5958385f9e187a43c) · [原图](design/Luma-agent-multi.png)。Luma AI → Agent → 提交关联操作。沿用现有 Confirmation 卡，依序展示编号、动作名称和可展开的参数，完成后逐项标记。Chrome 集成测试验证确认前零写入、第二步失败后的恢复、回执和版本保护下的撤销。与示例稿的差异是同一条审批消息原位切换为回执，避免同一组操作重复出现。另保留「查看变更」与「撤销」入口。

更新进度沿用[关于与更新](https://stitch.withgoogle.com/projects/240401153725006838?node-id=d57395d1df494d2dab974fa1d0d511fe)（[原图](design/review/updates.png)）。Chrome 验证工作区菜单 → 关于 Luma → 检查更新。现有状态行内显示文件完成百分比，失败复用检查按钮重试。

### 独立多维表格全页滚动（已采用）

- [Stitch 初始状态](https://stitch.withgoogle.com/projects/240401153725006838?node-id=76eea4f3be444f2492c340c75f9ac9c4) · [原图](design/review/fullgrid-one.png)
- [Stitch 滚动吸顶](https://stitch.withgoogle.com/projects/240401153725006838?node-id=bc4433ee88484af6867f68a0191a073e) · [原图](design/review/fullgrid-scroll.png)

工作区独立表格及实时分享页共用 Grid。Chrome 1380 × 920 深色对照短表和一万行长表，保留工作区侧边栏、原有视图操作与统计口径，横向溢出才显示滚动条。标题滚走后视图栏和列头吸顶，序号与记录同步，新增行紧跟末行，底栏在移动导航上方。看板、日历分别沿用 views 与 calendar 稿，按可用高度适配。手机默认列表和笔记内嵌表格保持原布局。

### 组件联动（已采用）

- 页面设置和工作台编辑布局使用 [Stitch 桌面设置](https://stitch.withgoogle.com/projects/240401153725006838?node-id=ee46153c7072415cb21a5a66c6f037c6)（[原稿](design/review/linkage0.png)）。Chrome 对照采用三档标签、规则卡、方向与滚动开关。沿用 shadcn 的主题色和 Select，触发条件随组件确定。
- 分享页采用 [Stitch 手机联动](https://stitch.withgoogle.com/projects/240401153725006838?node-id=99d62a82e1cb4a3485531c9904c34db7)（[原稿](design/review/linkage1.png)）。Chrome 390px 验证高亮、编号、定位和详情。保留实际底图和分享页框架，按当前筛选提示显示被挡住的记录，未增加编辑工具栏。

### 笔记地图尺寸（已采用）

- [Stitch 高度拖动](https://stitch.withgoogle.com/projects/240401153725006838?node-id=ed023f04f8ae4388bac0dc3067d3ef81)（[原图](design/review/resizemap.png)）及 [宽度拖动](https://stitch.withgoogle.com/projects/240401153725006838?node-id=76f4f1511107474fb98ae073142e077f)（[原图](design/review/widthmap.png)）用于普通地图块及表格地图视图。
- Chrome 深色 1500 × 1000 对照了分隔线、边缘抓手和双击提示。保留现有筛选及编辑工具栏。宽度百分比在拖动时显示，避免常驻遮挡。390px 下固定铺满正文。与内嵌网格相同使用可聚焦 separator，项目的 shadcn 封装没有双轴地图调节手柄。尺寸为本机展示偏好，无业务写入。

## 地图编辑器和地点面板（2026-12-25）

入口为笔记地图块和多维表格地图视图。Stitch 工具与面板原稿如下。

| 状态 | 设计节点 | 原图 |
| --- | --- | --- |
| 采用，绘制工具、图层与属性 | [图层](https://stitch.withgoogle.com/projects/240401153725006838?node-id=ab3b08cab18943229332c998fd7b76b8) | [PNG](design/review/geoLayers.png) |
| 采用，驾驶、步行、骑行与结果 | [路线](https://stitch.withgoogle.com/projects/240401153725006838?node-id=44d4b23e446b4bd79e10957eb43210f2) | [PNG](design/review/geoRoutes.png) |
| 采用，桌面并排和收起 | [A](https://stitch.withgoogle.com/projects/240401153725006838?node-id=e613d4b64c6146aa969d7ad4d5244301) · [C](https://stitch.withgoogle.com/projects/240401153725006838?node-id=eeeb766a23b746e5a2a63be4c03e97d8) | [A](design/review/A-split.png) · [C](design/review/C-collapsed.png) |
| 采用，窄屏三档抽屉 | [D](https://stitch.withgoogle.com/projects/240401153725006838?node-id=33513d423b834e9f8995ec631bae8cee) | [PNG](design/review/D-mobile.png) |
| 候选，浮层会遮挡 POI | [B](https://stitch.withgoogle.com/projects/240401153725006838?node-id=bad5481a1f01493d903dea0e81795d1d) | [PNG](design/review/B-overlay.png) |
| 候选，手机补稿返回桌面构图，沿用 D | [补稿](https://stitch.withgoogle.com/projects/240401153725006838?node-id=65a78b193a9849a4b9a5e862a4c750dc) | [PNG](design/review/geoMobile.png) |

Chrome 对照 tests/maps.spec.ts 中的宽屏和手机截图。地图容器至少 900px 时列表停靠右边，较窄时在地图下方。实际界面沿用原有地图标题、搜索栏和主题。属性表单复用地点对话框，图层与路线使用侧栏。颜色和连续数值沿用原生颜色与范围输入，选择和菜单复用 BoardSelect、shadcn/ui。嵌入地图仍可调整整体尺寸，分享页仅展示允许的图形和列表。

## 页面图标（2026-12-28）

Stitch 项目 240401153725006838 的[桌面选择器](https://stitch.withgoogle.com/projects/240401153725006838?node-id=fd37b613781b4506bce24918d577a9da)（[存档](design/Luma-icon-picker.png)）及[确认与手机状态](https://stitch.withgoogle.com/projects/240401153725006838?node-id=c051f56efce54919acdb7a98a2ac2731)（[存档](design/Luma-icon-states.png)）。

按现有侧栏密度保留单行快捷导航。桌面使用 336px 的 shadcn Popover，手机使用底部 Dialog。笔记、表格、文件夹和工作台共享 IconPicker 与 PageIcon，紧凑页面将添加入口放在顶部，避免挤压正文。tests/page-icons.spec.ts 覆盖 AI 推荐、取消和确认、刷新、移动端移除、图片预览及公开页。

## 图标中心 v2（2026-12-28）

沿用 Stitch 项目 240401153725006838。下列三份原稿均已采用。

- [桌面图标中心](https://stitch.withgoogle.com/projects/240401153725006838?node-id=05fdc1cf94f54933a015092ecc7b931a) 对应目录图标和标题入口，[原图](design/Luma-icon-center.png)。
- [移动端品牌选择](https://stitch.withgoogle.com/projects/240401153725006838?node-id=eade1be956104a3088d33c367662a0e6) 对应手机底部 Dialog，[原图](design/Luma-icon-mobile.png)。
- [批量确认和菜单](https://stitch.withgoogle.com/projects/240401153725006838?node-id=3a385141d0ec45a5b9847bf2f4159598) 对应目录、文件夹及多选入口，[原图](design/Luma-icon-batch.png)。

Chrome 对照 390px 与桌面宽度，检查双色图标、候选状态、未勾选页面、品牌搜索、滚动和刷新。保留现有 shadcn 关闭按钮、AI 数据范围提示和九色顺序，品牌图标采用原色和对比背景。复用 shadcn Tabs、Select、Popover、Dialog 和 Button。项目没有 Checkbox 封装，勾选项使用 Base UI Checkbox。虚拟网格按固定行高限制挂载量，避免上万按钮同时渲染。

### 独立分享链接（采用，2026-12-29）

| 入口 | Stitch | 原图 |
| --- | --- | --- |
| 笔记与表格的分享弹窗、权限配置 | [桌面](https://stitch.withgoogle.com/projects/240401153725006838?screen-id=c93d90c87ca84fd1b79180120cfe102c) | [原稿](design/Luma-links0.png) |
| 个人设置 → 分享管理 | [设置](https://stitch.withgoogle.com/projects/240401153725006838?screen-id=0c20d51b06ed4cf5ac10e72912e29d5c) | [原稿](design/Luma-links1.png) |
| 访客密码、笔记与冲突提示 | [访客](https://stitch.withgoogle.com/projects/240401153725006838?screen-id=14f6e1af316f4742915313a821ebca82) | [原稿](design/Luma-links2.png) |
| 手机分享抽屉 | [手机](https://stitch.withgoogle.com/projects/240401153725006838?screen-id=ab0cc772e95f4559bc1e62e7f3f681f9) | [原稿](design/Luma-links3.png) |

Chrome 对照使用隔离的示例工作区。桌面沿用现有主题及弹窗，列表与新建表单切换。390 px 手机使用底部抽屉。设置使用可换行的列表，访问时间从单条链接菜单展开，未采集访客设备和 IP 作为访问记录。密码验证前隐藏文档标题。访客仅操作受支持的文本块，表格沿用 Grid。草稿在当前页面保留，未写入共享设备的持久存储。

MVP 调整沿用上述桌面列表与手机抽屉稿。普通笔记和表格只显示链接列表和新建链接，移除原配置区和协作与 API 按钮。固定快照位于新建链接表单。工作台继续使用独立分享稿。

## 多维表格列排序

沿用 [Stitch 字段菜单](https://stitch.withgoogle.com/projects/240401153725006838?node-id=2a683594a814420fb0cd385a20eb8b46)（[原图](design/Luma-width-menu.png)）和[工具栏](design/Luma-grid-tools.png)。GridMenu 在插入列与列宽之间复用现有菜单项显示升序、降序，有规则时可取消此列排序。工具栏保留独立的排序入口。Chrome 已核对暗色菜单和优先级列降序。工作区沿用视图保存逻辑，分享访客的多列排序仅在当前浏览中生效。

## 全屏版本历史（第一期，已采用）

| 入口 | Stitch 原稿 | 核对项 |
| --- | --- | --- |
| 表格 → 版本历史 | [桌面表格与悬浮变更详情](https://stitch.withgoogle.com/projects/240401153725006838?node-id=af9ac5d8f67f4beb9854e8950e4d3314) · [原图](design/Luma-version-grid.png) | 只读 VTable、日期分组、变更定位 |
| 笔记 → 版本历史，记录详情 → 正文历史 | [富文本与整版恢复](https://stitch.withgoogle.com/projects/240401153725006838?node-id=c8cd50c3ad1f45f58d62f82de5f0e0bf) · [原图](design/Luma-version-note.png) | 行内增删、影响范围、恢复确认 |
| 手机 → 版本历史 | [375px 历史抽屉](https://stitch.withgoogle.com/projects/240401153725006838?node-id=cc8ce023b69440b79360dce7bf30b426) · [原图](design/Luma-version-mobile.png) | 双行顶栏、底部时间线、版本切换 |

替代早期居中弹窗。Chrome 已对照桌面与手机稿。沿用用户主题色和 VTable 原生提示，底部额外显示当前变更说明，时间线仅展示可确认的身份与来源。恢复时使用当前内容与目标快照重新计算差异，原表引用和行详情的独立历史不随之回滚。

## PWA 系统分享与任务链接（2026-12-29）

| 入口 | Stitch 采用稿 | Chrome 验收 |
| --- | --- | --- |
| 分享到 Luma，今日笔记 | [移动底部弹层](https://stitch.withgoogle.com/projects/240401153725006838?node-id=760353d7e4ca46fc965d37b8f0520cf9) · [原图](design/Luma-share-target-1.png) | 390px 与 320px，检查深浅色、长网址、链接编辑和取消。普通快速记录保留原工具栏。 |
| 统一任务中的分享链接 | [移动列表](https://stitch.withgoogle.com/projects/240401153725006838?node-id=63c0ac5508b14ea095ec3ed9ab3d1e03) · [原图](design/Luma-share-target-2.png) | 采用独立链接胶囊、来源和行分割线。使用 Luma 紫色，保留现有筛选方式和导航。 |
| 桌面分享草稿 | [桌面弹窗](https://stitch.withgoogle.com/projects/240401153725006838?node-id=ce60ef0e11c94bab9879064995fb693a) · [原图](design/Luma-share-target-3.png) | 1280px 下居中，复用同一个编辑表单和保存流程。 |

## 收集箱

用户确认收集与转存方向。[桌面 Stitch](https://stitch.withgoogle.com/projects/15765051880403181157?node-id=b2d65249cd8e4ac99fc2dc9b183be2de) 对应 [列表与详情](design/Collect-0.png)、[转为笔记](design/Collect-convert.png)；[移动 Stitch](https://stitch.withgoogle.com/projects/9255996924054520013?node-id=7d4c1bf8920046e3b3114fa94cfbb7ae) 对应 [移动列表](design/Collect-1.png)、[Pocket 分享](design/Collect-share.png)。

保留 Luma 现有导航，桌面左右分栏，窄屏按列表、详情分步浏览，底部提供快捷操作。收集内容和预览仅使用用户提交的文字、链接和图片。系统选图使用文件控件。Chrome Stable 验收新增、星标、归档、恢复、手机分享草稿、转存与追加。

## Luma Account

采用已确认的 [Stitch 独立账号中心](https://stitch.withgoogle.com/projects/1186500157521101923)。[概览](design/Luma-Account-0.png) 对应 /account.html，[邮箱登录](design/Luma-Account-1.png) 和 [Pocket 授权](design/Luma-Account-2.png) 使用同一入口，[本机同步选择](design/Luma-Account-3.png) 由 Android 在授权后显示。

Chrome Stable 本地验证登录、桌面概览、专属邀请码和手机授权。未上传头像时展示昵称首字。保留旧密码过渡入口。Google 按钮由 Google Identity Services 渲染。未绑定或无活动时按真实数据展示空状态。

### Luma Account 安全设置与用户管理（2026-12-29）

采用 [Stitch 桌面与手机补稿](https://stitch.withgoogle.com/projects/1186500157521101923?node-id=379215c7c13a4fc4875ba6f87c3b86b3) · [原图](design/Luma-Account-security.png)。从 /account 的登录与安全、个人资料和管理员专属用户管理进入。使用 Chrome Stable 对照桌面和 390px 手机布局，保留紫色卡片、侧栏和手机折叠菜单。验证码改用单个可粘贴输入框，二维码按需显示，恢复码只在开启成功时展示。无 Google 配置的本地测试显示未配置提示。登录和 Pocket 确认沿用上方已确认稿件。

## 多维表格编辑后更新视图

Grid 与手机列表采用 [Stitch 桌面和 375px 局部稿](https://stitch.withgoogle.com/projects/240401153725006838?node-id=a5d710205e6a48d7a4e39b528ac47f4e)（[原图](design/held-grid.png)）。Chrome Stable 已核对桌面和窄屏。工具栏预留按钮位置，避免首次修改使表格下移。沿用现有主题色和工具栏顺序，普通文本淡化，状态标签保留原色。底部统计按当前筛选结果计算，暂留数显示在更新按钮中。

### Luma Account 主题切换（2026-12-29）

[Stitch 深色桌面与手机对照稿](https://stitch.withgoogle.com/projects/1186500157521101923?node-id=ab0d2dc51e4441f6b7f3e1f10fd95a32) · [原图](design/Luma-Account-Dark.png)。Chrome Stable 核对桌面与 390px 手机布局，沿用现有侧栏及手机折叠菜单，应用深灰卡片、紫色按钮与浅色文字。页头右侧主题菜单可选跟随系统、浅色、深色，默认跟随系统。偏好按浏览器来源保存，登录、账号管理与 Pocket 授权页共用，同源标签页同步。

### 2026-12-30 收集详情

[Stitch 原稿](https://stitch.withgoogle.com/projects/15765051880403181157?node-id=f3d6e031ba6648d8902bbc2dd406d71d) · [归档图片](design/Pocket-LumaInbox0.png)

桌面端沿用列表与详情双栏，窄屏单独显示详情。正文和链接分开，列表有快捷复制，详情提供逐条复制、打开和格式菜单，编辑时拆分正文与链接。用 Chrome 正式版检查多链接、编辑、原始内容及 390px 宽度，备注采用独立容器，避免继承侧栏布局。

### 2026-12-30 收集链接预览

[Stitch 原稿](https://stitch.withgoogle.com/projects/15765051880403181157?node-id=18e58271acfb4c1ca14558521dbdfedb) · [设计图](design/collection-rich.png)

入口为收集箱右侧详情，窄屏沿用详情单栏。保留紧凑中栏，标题下展示一次封面、作者和摘要，不重复原稿下方的第二张相同图片。Chrome 测试使用模拟预览数据验证时长、作者、窄屏布局和复制。预览不可用时保留原始记录及操作。

## 工作区统一登录与首次同步（2026-12-30）

沿用 [Luma Account](https://stitch.withgoogle.com/projects/1186500157521101923) 的[登录](design/Luma-Account-1.png)、[安全](design/Luma-Account-security.png)和工作区[账号](design/Luma-owner-settings.png)、[同步选择](design/Luma-owner-sync.png)、[退出](design/Luma-owner-signout.png)、[存储](design/Luma-backup.png)、[同步状态](design/Luma-cloud.png)。Stitch 组合状态补稿两次超时，未采用新布局。

Chrome Stable 对照桌面个人设置、选择同步方式和 390px 账号页。复用现有设置行与对话框，工作区登录改由账号中心接管。桌面弹窗，移动端、独立应用及弹窗被拦截时同页返回。空云端只列上传和独立保留，默认保留。退出返回本地工作区，清除本机账号数据移至存储与备份。
