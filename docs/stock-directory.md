# 股票题材与关联清单

## 数据与迁移

以 [stock-json](https://github.com/bhwa233/stock-json/tree/d578216397fd4ecefdc7bb799d4598d42dbfa9e8) 为样本。脚本读取 topics-json 和 topics 目录中的源文件，不执行源仓库脚本。按显式别名展开并逐键比对 stockGroup.json，包含顺序。样本含 81 个主标签、12 个别名、351 条关联、316 个去重名称或代码。相同字符串复用股票记录，不推断证券代码、市场或同名公司的身份。相同列表不自动合并。名称冲突时停止。

运行 `node scripts/stock-groups.mjs /path/to/stock-json` 只打印导入请求，统计写到标准错误。部署支持该操作的服务后，指定 LUMA_URL 和具备 edit 权限的 LUMA_API_TOKEN 并追加 `--apply` 可导入两张私有表。同一份数据重复执行复用 mutationId。源数据改变会生成新批次并新建表，不能用作覆盖更新或双向同步。原仓库、自动化和调用程序保持原样。切换消费者前请核对新地址的键值与股票列表，保留旧地址作为回退。

题材表的股票列关联股票库，别名列隐藏，按行输入别名。编辑者可在关联选择器粘贴多行，重名或未匹配项跳过，拖动已选项排序。访客可批量添加最多 50 个候选。新股票可单独提出建议，仅限导入生成的单字段股票库。未通过审核前不会写入。撤销只恢复关联，不删除库中的股票。

## 发布范围

在已同步的表格中选择「分享 → 关联清单 · 协作与 API」。选择文本标签、正向多条关联和可选的文本别名。名称须唯一，关联目标的主字段必须是文本。字段类型、目标或主字段变化导致配置失效时重新配置。

**公开范围覆盖整张表，包括视图外的记录和将来新增的记录。** 只发布映射后的名称、别名和关联项。允许添加时，协作页会向持有者提供整个关联库的主字段名称，包括尚未引用的候选。请使用独立的公开库。只读 JSON 与协作页使用不同的随机令牌，均可设到期时间。新建默认仅查看，股票协作可选「允许直接添加，移除需审核」。重新生成或撤销会停用两条旧链接。重新生成会开启新的协作记录，请先处理待审核项。

协作者可对标签、单只股票或二者的关联添加说明和来源网址。标注可被其他协作者查看，昵称未经认证。只读数据接口不返回标注、昵称、内部 ID、配置或协作令牌。浏览器每 15 秒刷新，编辑期间暂停，关闭编辑框或成功提交后刷新。仅支持受限添加、标注、建议和审核，不能匿名修改表结构、任意行或标签本身。工作区所有者可在协作记录中审核、解决标注和撤销关联变化。撤销要求关联列表仍与操作后的列表完全一致。冲突时刷新后核对。每个链接最多 5000 条协作事件。协作配置与事件驻留工作区 Durable Object 的 SQLite 内，不随普通资源备份迁移。

### 保留现有链接（2026-12-24）

「保存更改」更新已有链接的权限、别名字段或到期时间。确认后，对所有旧链接持有者立即生效，包括由只读提升到可编辑。旧标注与审核记录继续保留。更换标签字段、关联字段、关联表或目标主字段时必须重新生成。重新生成与撤销仍会使旧地址失效。

## HTTP 与 MCP

认证 HTTP v1 使用 Bearer 密钥，POST 到 /api/v1/操作名。MCP 同名操作共享校验、权限及业务实现。写入携带唯一 UUID mutationId，重试使用原参数和原 ID。

| 操作 | 权限 | 参数 |
| --- | --- | --- |
| import_directory | edit | title、library、groups。每组包括 label、aliases 和 items 两个有序字符串数组及其标签。原子创建两表，返回 id、library、revision、rows 和 items。 |
| directory_status | share | id。获取 revision、version、配置、链接令牌和协作记录。 |
| set_directory | share | id、expectedRevision、version、config。可选 keepLink 为 true 时仅更新已有配置，保留协作地址、只读地址及历史。默认重新生成。config 包含 label、relation、可选 aliases 字段 ID，mode 取 read、comment、suggest 或 edit，可选 expires 为毫秒时间戳。传 null 撤销。 |
| review_directory | manage | id、expectedRevision、version、event 和 decision。event 为协作事件 mutationId，decision 取 approve、reject、undo 或 resolve。 |

协作页路径为 /s/links/{slug}。只读 GET /api/public/links/{reader} 默认返回原有的标签到数组映射，别名同样可查。支持 tag 多标签逗号分隔、stock 精确反查、q 模糊搜索。format=rows 将主标签和别名合并成组，返回 cursor。相同查询加 since=上次的游标，未变化时返回空列表和 unchanged=true，变化时返回完整匹配结果。

协作页通过同源 GET /api/public/links/{slug} 读取，POST 在同一路径提交并要求 X-Luma 为 1。参数包括 mutationId、actor、row、items、kind、可选 text 和 url。kind 取 add、remove、create 或 note。标注 scope 取 label、stock 或 relation，标签标注的 items 为空，另两种传一个已关联项目。每 IP 每分钟最多 20 次写入、180 次读取。相同请求重试不重复添加。编辑模式只允许直接追加已有候选，移除和创建股票需要审核。

## 验证

将只读脚本输出保存为 JSON，设置 STOCK_FIXTURE 为该文件的绝对路径后执行 pnpm test:operations。集成测试仅操作隔离的本地工作区。浏览器测试见 tests/directory.spec.ts。

## 单表实时协作

新表在「分享 → 实时表格 · 协作与 API」发布。普通分享快照、实时表格、只读 API 的访问地址各自独立。保存才会公开。默认可编辑，允许任何持有者增删记录和创建选项，不要求登录或审核。完全编辑还可以新建基础字段、重命名字段、新建表格视图和调整名称、搜索词、首列排序。访客不能管理分享。撤销分享同时停用协作地址和只读 API，重置更换两条地址。关闭 API 单独废止读地址。

公开范围覆盖所有记录，包含被筛掉的行、隐藏的基础字段及将来的新增数据。支持文本、单选、多选、数字、日期、网址和复选框。系统字段、附件、关联、计算字段、自动化配置和行评论不下发。删除记录会删除完整原行，包括未展示的列。分享前检查公开范围和链接持有人。视图按钮仅应用搜索词与首列排序，不作为权限边界。访客保存后重新加载，其他打开的页面约每 15 秒刷新。并发冲突需重新打开原记录核对，避免覆盖其他人的修改。

### 接口

MCP 与 POST /api/v1/{操作名} 使用同一契约。以下操作要求管理级令牌和 share 授权。

- live_table_status 接受 id，返回 revision、version、协作配置和已开启的地址令牌。legacy 为真说明仍使用旧清单。
- set_live_table 接受 id、expectedRevision、version、mutationId、config 和可选 rotate。config 为 null 表示撤销。mode 为 read、edit 或 full，api 为 off、records、map 或 csv。map 需指定文本字段 key、值字段 value，可传多选字段 aliases，均填字段 ID。键及所有别名必须非空且全局唯一。多选按已选顺序输出数组。已有链接默认保留，rotate 为真时更换链接。
- flatten_directory 接受 id、expectedRevision、version、libraryRevision、mutationId、aliasTitle。仅支持已开启编辑且无过期时间、无待审核建议的三字段清单。转换前核对两张表的版本及历史标注。操作将旧链接直接升级为可增删原表记录的协作链接，执行前需明确授权。保留主表 ID、行 ID、原有两条地址和原关联库，别名与关联值变为有序多选，迁移后旧库不再同步。旧清单的标注和审核历史不会显示在新表中。

浏览器访问 /s/links/{slug}。独立只读地址 GET /api/public/links/{reader} 返回按列名组织的记录数组、键值 JSON 或 CSV。映射支持 key 精确查询键及其别名、value 反查值、q 模糊查询，兼容原有 tag 和 stock 参数。访客写入只在协作地址的令牌下生效，要求版本和幂等键。常规记录、字段和视图的受权业务操作继续使用原有 MCP 与 HTTP v1 接口。

### 共用表格编辑器

实时分享使用工作区同一个 Grid、字段编辑器和记录详情。桌面在底部新增行，触屏沿用列表和记录详情。映射模式下，新行在键字段有值前只保留在当前页面。表格写入按顺序提交，冲突时重新读取服务端数据并提示核对。仅查看可以在本页筛选、排序。跨表、私人正文、自动化和工作区历史不进入访客编辑器。

访客提交仍使用分享链接和原版本校验。save、field 和 view 创建时可携带 createId 指定新 UUID。batch 接收 1 到 500 个非嵌套的 changes，整批校验且只递增一次版本，受请求体大小限制。授权调用方继续通过 MCP 和 HTTP v1 的记录、字段、视图及批量操作写入。

映射型只读地址可加 `?format=groups`，每条匹配记录返回一个含 `key`、`aliases`、`value` 的对象，保留表内顺序。仍支持 tag、stock 和 q 筛选，只使用 set_live_table 选定的映射字段。未指定格式时继续返回展开别名的字典。
