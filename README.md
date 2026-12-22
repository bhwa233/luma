# Luma

单人笔记和多维表。使用 Node 22 和 pnpm 12。在仓库根目录运行 `pnpm install --frozen-lockfile` 和 `pnpm dev` 即可本地使用。数据存在当前浏览器的 IndexedDB，清理站点数据前请在设置中导出备份。恢复备份时先核对预览，确认后替换本地工作区。常规导入会追加内容。

## 启动与离线使用

在生产构建首次联网完成 Service Worker 安装后，可以断网刷新、编辑本地笔记和打开表格。静态缓存只包含应用文件。账号登录、云归档、分享和 MCP 仍需联网。新版本下载完成后，右下角会显示「发现新版本，点击刷新」。点击后只刷新当前标签页，其他标签页可稍后刷新。本地写入未完成、保存失败或存在未处理的冲突时刷新按钮不可用。首次从不带提示的旧版本升级时，请关闭所有 Luma 标签页和独立应用窗口后重新打开。清理站点数据可能同时删除离线缓存和本地工作区，操作前请导出备份。

生产构建完成后运行 `node integration/update.mjs` 可在 Chrome 验证跨版本更新、保存保护和多标签页行为。

使用 `pnpm build` 后运行 `pnpm --filter @luma/web exec vite preview --port 5199 --strictPort`，访问 http://localhost:5199/#interview 验证离线刷新。Vite 开发服务器保留热更新，不注册 Service Worker。不同端口的 IndexedDB 相互独立。登录同一账号可同步云端工作区，本地访客数据需要导出再导入。

刷新优先使用地址中的资源 ID，没有指定时使用当前标签页上次访问的页面。首屏通过独立目录表恢复侧栏，使用 Tiptap Static Renderer 从已提交的笔记生成只读富文本，按标签页恢复阅读位置。编辑器接管后即可输入，后台读取其余资源不会覆盖新输入。表格先显示标题和字段，等关联资源就绪后再挂载网格。

首次打开旧工作区时会自动升级 IndexedDB 到 v5，保留已有资源和目录，新增本机模板表。业务备份格式不变。旧版本不能直接打开升级后的数据库。

## 从模板创建

点击侧栏「新建」旁的箭头或文件夹旁的加号，选择「从模板创建」。任务管理、项目管理、读书清单都预设了表格、看板和月历视图。

打开笔记或表格，通过右上角「更多 → 保存为模板」保存当前内容，也可以在模板列表中保存当前页。笔记保留正文，嵌入内容和附件仍引用原资源。表格保留字段和视图，不复制业务记录和自动化。在「我的模板」中可以重命名或删除模板，已创建的页面不受影响。

自定义模板仅保存在本机当前工作区，不参与云同步或备份。清除站点数据前，请将需要保留的模板创建为普通页面并备份。

## 本地同步

1. 在已忽略的 `apps/worker/.dev.vars` 中设置 `BETTER_AUTH_SECRET`，使用密码管理器生成独立的高熵随机值，至少 32 个字符。同时设置独立的 `LUMA_TOKEN_KEY`，用 32 个随机字节编码成 64 个十六进制字符。两者仅服务端使用。
2. 运行 `pnpm build` 和 `pnpm --filter @luma/worker exec wrangler d1 migrations apply luma --local`。
3. 运行 `pnpm preview:worker --port 8788`，打开 http://localhost:8788 ，从左下角工作区菜单进入登录同步或个人设置。新实例首位注册者成为管理员，随后关闭注册。首次注册应在受控网络完成。其他设备用同一邮箱和密码登录。开发服务器也可代理至 8788。

一个实例对应一个所有者。分享链接可匿名访问，撤销前持有者均能读取分享内容。

## 最近编辑

左侧目录上方显示最近 5 篇新建、修改标题或修改正文的笔记，可折叠。浏览、收藏和移动不改变顺序，回收站、表格及记录详情不显示。MCP 和 HTTP API 可调用 `list_recent_notes` 查询已同步的笔记，`limit` 默认为 5，最多为 100，`editedAt` 使用毫秒时间戳。

## MCP 与 HTTP API 本地测试

在独立测试浏览器中连接本地 Worker，进入「个人设置 → MCP 与 API 密钥」，选择密钥权限后创建令牌。两个入口都只访问已同步到当前实例的工作区。请勿在测试实例导入正式数据。

迁移 `0005_keys_and_accent.sql` 保留旧密钥及权限。历史密钥只存有哈希，需重新生成才能查看，原密钥随即失效。新密钥加密保存，密码验证窗口为 2 分钟，显示 15 秒后自动隐藏。先撤销再删除，审计记录保留。单独备份 `LUMA_TOKEN_KEY`，直接替换会导致已保存的密钥无法再次显示，轮换前需安排重新加密或重新签发。

「个人设置 → 外观」可选预设色或自定义 HEX。离线工作区保存在本机，登录后按账号同步。密钥和偏好管理仅通过所有者登录会话提供。

| 密钥权限 | 可执行操作 |
| --- | --- |
| 只读（默认） | 查询、导出、下载附件、查看历史和操作记录 |
| 编辑 | 包含只读，可新建和修改内容、批量增改记录、保存公式和自动化草稿 |
| 管理 | 包含编辑，可管理字段和视图、删除记录、操作回收站、恢复版本、应用公式 |
| 管理的额外授权 | 公开分享与撤销、发布与运行自动化、永久移出回收站分别勾选，默认关闭 |

两个入口共用 `Authorization: Bearer <密钥>`。MCP 使用 `/mcp` 的 Streamable HTTP。HTTP 客户端用 `GET /api/v1` 获取操作名、权限和输入结构，再将 JSON 参数直接发往 `POST /api/v1/{操作名}`。例如向 `/api/v1/list_resources` 发送 `{}`。身份凭据和令牌管理仅供已登录的所有者使用。

字段操作 `create_field` 和 `update_field` 需要管理权限。提交完整的 `field` 定义，单选的 `defaultValue` 为一个选项名称，多选可填写 `"设计，开发"`。中英文逗号均可，选项必须存在于 `options`。改名时保留对应的 `optionIds`，默认值同步使用新名称。清除默认值可省略 `defaultValue`。默认值仅在新记录未填值时生效，已有记录保持原值。

修改既有资源时传入 `id`、`expectedRevision` 和唯一的 UUID `mutationId`。同一写入重试复用参数及 UUID，版本冲突时重新读取资源。单次 `batch_records` 最多处理同一表的 200 条操作，包含删除时需管理权限。永久移出回收站须确认标题，旧历史和归档仍保留。云端模板与浏览器本机模板分别保存。

应用 `0004_scopes.sql` 后，旧令牌按原有编辑标志映射到只读或编辑，管理和额外授权默认关闭。旧只读令牌不再允许创建笔记。生产构建完成后运行 `node integration/update.mjs` 可在 Chrome 验证跨版本更新、保存保护和多标签页行为。

使用 `pnpm build` 后运行 `pnpm test:operations`，测试在临时的本地 Worker 和数据库中执行，不连接生产工作区。

### 本地与云端数据

访客空间继续使用原 IndexedDB。登录后使用按来源、账号 ID 和 personal 工作区隔离的数据库。示例内容未改动时，新设备会直接下载已有云端内容。首次连接空云端会上传笔记、表格、附件和历史。有两份数据时可合并、使用云端或保留独立本地入口。历史分叉时保留整组本地副本并重写内部引用，可能出现重复目录。三种模式均保留原访客库。选择独立入口后可直接从左上菜单退出并切回本地。

退出默认保留本机账号数据，仍可离线编辑。重新登录原账号可继续同步。共用设备请选择清除本机账号数据，并单独检查访客空间和下载的备份。导入备份前先切换到本地工作区，以免替换已绑定的同步队列。

### 旧实例迁移与密码重置

1. 在受控维护窗口暂停旧服务，导出并验证内容备份、D1 及关联的 WorkspaceDO 和 R2 数据，保留旧代码和回滚点。先在副本演练。旧会话表在 0003 迁移中删除，回滚要恢复旧 D1 与对应的应用版本。
2. 配置服务端密钥，应用 D1 迁移，保留原有 personal 对象和私有桶。旧登录密钥停用。检测到旧数据时，远程注册关闭。
3. 在 `apps/worker` 目录，用具有目标 D1 管理权限的终端核对原所有者邮箱。用下列 Bash 命令绑定，密码仅经标准输入传入。远端操作需明确将 `--local` 改成 `--remote`。仅在确认所有旧 MCP 令牌仍可信时追加 `--bind-tokens`，默认旧令牌无法使用，可登录后重新创建。

```bash
read -rsp 'New password: ' owner_password
printf '%s' "$owner_password" | node owner.mjs bind --local owner@example.org
unset owner_password
```

4. 忘记密码时，在维护窗口关闭现有连接，将上面的 `bind` 换为 `reset` 并使用已绑定邮箱。重置将删除该账号的全部 D1 会话。登录后复核资源、历史、附件、分享和 MCP 授权，再恢复对外服务。没有邮件找回入口。

## 主分支自动部署

Cloudflare Workers Builds 的 Luma Production 监听 bhwa233/luma 的 main 分支，仓库根目录为构建目录。构建使用 package.json 指定的 pnpm，执行 `pnpm build` 完成类型检查和 Web 构建。部署命令 `pnpm deploy:production` 依次执行 Worker 打包检查、远程 D1 增量迁移和 Worker 发布，使用 apps/worker/wrangler.jsonc 的 production 环境与独立构建令牌，保留现有 Worker 变量和密钥。应用地址为 https://luma.bhwa233.com 。

排查失败请查看 Cloudflare 控制台中 luma 的构建记录和提交 SHA。任一步失败会阻止后续命令。数据库迁移与 Worker 发布是独立操作，已成功的迁移不会随代码回滚。迁移应兼容旧版本，删除或重命名字段需分阶段处理。在发布时若需恢复旧代码，请先核对数据库兼容性，再从 Worker 部署历史回滚。

## 验证和部署准备

- `pnpm test` 运行 UI 回归，`pnpm test:cloud` 构建并在隔离的本地 Cloudflare 模拟器验证同步、R2、分享及 MCP。可用 CHROMIUM_PATH 指定 Chrome。单独执行 `pnpm test:accounts` 可验证并发首位注册、旧库迁移和重置。
- 发布前为每个环境单独创建 D1 和私有 R2，替换 apps/worker/wrangler.jsonc 中的占位数据库 ID 和桶名，确认 WorkspaceDO 迁移。通过 Worker Secrets 为目标环境分别设置独立的 `BETTER_AUTH_SECRET` 和 `LUMA_TOKEN_KEY`，应用远程 D1 迁移。仅使用 HTTPS。
- 本地检查可运行 `pnpm --filter @luma/worker exec wrangler deploy --dry-run`。本地数据、密钥及绑定不会自动迁移到正式环境。

## 恢复演练

在云同步设置中创建归档。归档按每 128 条操作压缩，未变的日志段在 R2 复用，附件按哈希独立保存。查看归档并下载时会核对清单、分段、附件和版本链。请定期将下载的 .luma 备份保存在独立位置。只保留 R2 中的清单无法恢复数据。

在空白浏览器配置中打开「存储与备份」，导入归档并检查预览，确认恢复后核对版本和附件。恢复后为本地模式。可连接新的空实例初始化云端。连接已有实例会提示使用该实例的数据。不要覆盖仍有未备份改动的浏览器。登录会话、MCP 令牌和公开链接不在内容备份中。

## 使用和扩展

- 在「个人设置」切换简体中文或 English。语言偏好保存在本机。切换后保留已经创建的内容、字段标题及选项名称。
- 点击平铺的视图标签切换视图，点击当前标签管理视图，用加号新建视图。新增视图和字段留空时按类型自动命名，重名时追加序号。单选和多选支持搜索并创建选项，多选点击「完成」提交。看板使用单选字段，月历使用日期字段。拖放卡片会修改对应单元格。筛选保留隐藏行的位置，排序或分组时禁用行号拖动。
- 公式支持四则运算、比较、SUM、IF、CONCAT、TODAY 和 DATE_DIFF。例如 `DATE_DIFF({截止日期}, TODAY())`。引用以字段 ID 保存。查找列通过关联记录读取对应目标列的值。笔记与表格附件单个最大 200 MiB。
- Markdown 交换保留单独成行的 Luma 资源链接。目标和附件需要已存在于工作区。跨实例完整迁移使用 .luma 或 ZIP。
- 内置扩展经 apps/web/src/contributions.ts 注册，支持命令、菜单位置、编辑器扩展、字段格式化和主题。只在构建时装入可信模块。注册表不提供第三方代码沙箱。
- 桌面回归使用 Google Chrome for Testing。将 CHROMIUM_PATH 指向本机 Chrome 可执行文件，依次运行 `pnpm test` 和 `pnpm test:cloud`。输入法用例通过 Chrome DevTools Protocol 发送组合输入。

## 公式和工作区自动化

在表格里新增「公式」字段，点「编辑公式」使用补全、模板和三行预览。工作流条件使用相同表达式，结果必须是布尔值。界面用字段名，MCP 公式用字段 ID。

从侧栏「工作区自动化」或表格「自动化 → 工作流」进入。编辑时从左侧步骤列表选择触发器或动作，窄屏使用顶部横向步骤栏。可在底部保存草稿或模拟执行，修改配置后需重新模拟。可试用「完成时填写日期」，先模拟，再确认发布。模拟以当前记录为样本，跳过真实触发时机，不写数据、不调用外部服务。每步的条件和公式读取触发时的记录。复用会复制当前绑定，发布前请核对目标。原有快捷规则继续单独运行。

- 本地支持记录新增、字段变化、首次满足条件、笔记变化与手动触发。动作包括更新当前字段、向另一张表新增一条单字段记录、创建笔记和向另一篇笔记追加段落。联动默认关闭，最多向下四层。跨资源操作分别保留版本，同时清空当前撤销和重做栈。
- 每日整点任务和 Webhook 需要连接云端。部署者可在 Worker 上设置 HTTPS 地址 LUMA_WEBHOOK_URL。禁止重定向。接收端应按 Idempotency-Key 去重。未配置时不会发送，结果不明时不会自动重发。请避免把敏感内容写入发送值。
- MCP 提供 preview_formula、draft_formula、list_workflows、simulate_workflow、draft_workflow。草稿写入需要编辑授权、expectedRevision 和 mutationId。应用公式需要管理权限，发布或运行工作流还需单独的自动化授权。list_workflows 返回最近运行和投递状态。单个来源最多保存 100 次运行摘要，每次最多展示 100 项变化，单值截取前 500 个字符。

## 笔记地图与 POI

在笔记空行输入 `/地图` 或 `/map` 选择地图块。点击标题重命名。在搜索框输入公开地点名称并按回车，选择候选位置后点「添加地点」，填写名称和备注再保存。也可以输入 WGS84 坐标，如 `30.246, 120.142`（纬度在前），或选择「标点」后点击地图。标点模式下可拖动图钉，确认保存后生效。点击编号列表中的地点跳转，箭头在 Google 地图打开该坐标。

- 每个地图块最多 200 个地点。坐标、地址、备注随笔记保存和同步，公开分享仅显示私有地图占位。Markdown 导出包含地点明文及坐标，重新导入不会还原交互地图。完整迁移使用 Luma 备份。
- 无需地图 API 密钥。打开地图时浏览器向 OpenStreetMap 请求可视区域瓦片。地点搜索会将查询词发送给 Photon，禁止提交隐私内容。公共服务仅适合个人偶发使用，不保证可用性。网络不可用时仍可查看已保存的列表和按坐标增改地点，未提供离线底图包。
- [Photon 公共实例说明](https://github.com/komoot/photon#demo-server)和 [OSM 瓦片政策](https://operations.osmfoundation.org/policies/tiles/)限制批量请求及瓦片预下载。面向较大规模使用，请换用自托管实例。在构建 Web 前设置 VITE_PHOTON_URL 为 Photon 搜索接口、VITE_MAP_TILES 为兼容 OSM 署名的瓦片模板（含 `{z}/{x}/{y}`）。在 Worker 设置 LUMA_PHOTON_URL 供 MCP 使用。默认底图及 POI 数据来自 © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)，ODbL。
- MCP 操作面向已同步的工作区。用 list_maps 查询笔记 id 对应的地图、地点和 revision，search_places 按用户要求查询一次 POI。若没有地图，先用 create_map 追加地图，再将选定的候选地点作为 place 交给 add_place。update_place 使用 changes 部分更新，移动时同时给出 lat 和 lng。delete_place 删除指定地点。mapId 对应地图的 block_id，placeId 对应地点 id。写入需要编辑令牌、当前 expectedRevision 和 UUID mutationId，每次使用响应里的最新 revision，重复请求复用相同参数。操作可在 AI 操作记录里核对。

## 许可证

Luma 使用 [GNU Affero General Public License v3.0](./LICENSE)（AGPL-3.0-only）。第三方依赖和资源保留各自的许可证。

### 资源视图与删除恢复

侧栏的「全部笔记」「收藏」「回收站」分别打开 `#/all`、`#/favorites`、`#/trash`。列宽、列显隐、行高与规则按工作区和视图保存在本机。收藏切换到自定义排序后，在「全部」下清除搜索和筛选即可拖动左侧手柄。导出下载所选资源的 JSON，附件保留引用。完整备份请使用个人设置。

删除默认可恢复，当前没有自动清空任务。文件夹删除时隐藏其子树，恢复时保留原层级；原目录仍不可用的独立条目恢复到根目录。永久删除需要确认，会清空当前资源并保留同步删除标记，历史和备份可能仍含旧内容。

表格回收站可以单独恢复记录、字段及视图。自动化回收站按来源页面恢复工作流和表格规则，恢复后默认停用。两者从版本增量读取，恢复会产生新版本。正文块、地图标点和附件引用通过页面历史恢复。本机模板从「从模板创建」中的模板回收站恢复，云端模板通过下列接口恢复。

以下操作同时适用于 MCP 和 `POST /api/v1/{操作名}`，写入需提供唯一 `mutationId`。使用 `GET /api/v1` 查看完整输入结构。

| 操作 | 权限与参数 |
| --- | --- |
| `list_resources`、`list_trash` | 读取资源、收藏标志和排序，或分页查看回收站 |
| `batch_resources` | 用 `targets` 列出 1 到 500 个资源的 `id` 和 `expectedRevision`。编辑权限允许 `patch` 指定 favorite、parent 或 reorder，管理权限允许 deleted。reorder 为 true 时按输入顺序排列收藏。整批原子提交 |
| `preview_trash` | 管理权限，传 id 获取资源和含子项版本的 targets |
| `purge_resources` | 单独授权 purge，传完整 targets 及 `confirm` 值 `PURGE`。单项 `purge_resource` 仍需确认标题 |
| `list_removed`、`restore_removed` | 传资源 id 查询可恢复项。管理权限恢复时传 id、expectedRevision、key、event 和 itemId，对应查询结果中的删除类型、事件和条目 ID |
| `list_deleted_templates`、`restore_template` | 查询已删除云端模板。管理权限恢复时传 templateId 和 expectedRevision |

## 导入与导出

在「个人设置 → 存储与备份 → 导入与导出」选择导入或导出。

- 导入支持 Notion 的 Markdown + CSV ZIP、Excel XLSX、单篇或目录内的 Markdown。先显示资源、字段推断、重复项和转换警告，确认后写入本地。多工作表分别建表。可以撤销上一次导入，已修改项及其上级目录会保留。撤销项进入回收站，重新导入相同文件时仍会跳过，请从回收站恢复。
- 导出整个工作区或一个目录为 ZIP。笔记转为 Markdown，表格可选 Excel 或 CSV，附件放在 `_assets`，包内引用使用相对路径。公式和关联字段导出当前结果，地图转为地点清单。通用格式会简化富文本与表格配置。要完整保留历史、工作流和回收站，请使用「导出备份」。
- 浏览器导入上限为 64 MiB，单个解包文件上限 20 MiB，最多 2,000 个资源和 250,000 个表格单元格。加密压缩包、多层压缩包和外部平台授权连接未支持。导出前的文件总量限制为 64 MiB。

## 移动端与公开表单

安装 PWA 后从移动首页进入，底栏可选默认目录、快速新建、拍照或选取照片。断网保存在本机，联网后由现有同步队列重试。触屏窄屏默认列表，可切换到 Canvas 网格。

在表格中新建表单视图，打开「表单设置」，保存并完成同步后发布。访问者使用 `/#/respond/{token}`，浏览器通过 `GET /api/forms/public/{token}` 获取公开字段，通过同地址 POST 提交 `version`、UUID `request`、`values` 及可选 `files`，写请求携带 `X-Luma: 1`。公开配置变化后需要重新发布。可暂停、恢复或撤销，撤销后重新发布会更换地址。

匿名提交按链接和 IP 每分钟限 10 次，每个附件字段一份 PNG、JPEG 或 PDF，文件最大 2 MiB，整个请求最大 3,000,000 字节。可同时配置 `TURNSTILE_SITE_KEY` 和 Worker 密钥 `TURNSTILE_SECRET`。隐藏值由服务端写入，提交生成收件箱消息，匿名提交不会启动跨资源工作流或 Webhook。

## 收件箱与通知

新建提醒时选择笔记、表格或具体记录。纯本地模式可在下次打开时查看到期提醒。每日、每周、每月和日期偏移工作流需要同步到云端调度。提前一天填写 -1，当天填写 0。每月没有指定日期时跳过该月。

设备推送和个人邮件独立开关，默认关闭。登录同步后从收件箱启用已配置的渠道。

- 推送使用生产构建的 Service Worker、HTTPS 和浏览器授权。Worker 设置 `VAPID_SUBJECT`、`VAPID_PUBLIC_KEY` 与密钥 `VAPID_PRIVATE_KEY`。支持 Chrome FCM、Mozilla 和 Apple 的推送端点。退出登录会移除该会话的推送订阅。
- 邮件使用 Worker 的 `MAIL` 发送绑定，设置 `MAIL_FROM` 与固定个人收件地址 `MAIL_TO`。请先在邮件服务端完成发件和收件配置。推送会显示提醒标题，邮件还包含来源标题。
- WorkspaceDO 自动建表 `form_links`、`form_hits`、`form_answers`、`notification_devices` 和 `notification_receipts`，复用 jobs 队列，无需升级 D1 或 IndexedDB。回滚前暂停公开表单并关闭通知，清理 jobs 中的 notice: 任务，保留新表和工作区备份。链接、订阅和投递回执不随内容备份迁移。

## 新增 MCP 与 HTTP v1 操作

以下操作使用同一注册表。写入传 UUID `mutationId`，修改现有资源传 `id` 和 `expectedRevision`。

| 操作 | 授权 | 参数与结果 |
| --- | --- | --- |
| preview_import | read | files 为 path 和 base64 data 数组，可选 parent。返回 batch、items、warnings、assets 和 skipped |
| commit_import | edit | 重传文件、parent 和预览 batch，可选 exclude 资源 ID 数组。总计最多 600 万个 base64 字符，最多 500 个资源 |
| export_workspace | read | root 为目录 ID 或 null，format 为 xlsx 或 csv。返回 ZIP 文件名和 base64 data |
| form_status、set_form_link | share | 指定 id、viewId，写操作 state 为 published、paused 或 revoked。先用 create_view 或 update_view 配置 view.form |
| list_reminders | read | 可选 id、offset、limit，返回来源、版本、时间和状态 |
| change_reminder | edit | patch.action 可选 create、read、unread、archive、snooze、cancel。创建用 title、due 和可选 row，后续用 patch.id 指定提醒，稍后提醒传新 due。时间为毫秒时间戳 |

批量已读使用 batch_resources 的 readThrough，撤销导入用 undoImport 指定批次并提交未改动目标及版本，撤销需要 manage。工作流 daily 支持 dateField、offsetDays、weekday（周日为 0）或 monthday。动作 notify、remind 和 cancel 分别发送通知、延迟 delay 分钟提醒和按同来源同标题取消。发布工作流仍需 publish。匿名提交及设备订阅独立于业务令牌。

## 表格字段、视图规则与附件

在字段编辑器中选择「数字 → 数字格式」设置进度条、进度环、星级、爱心、百分比或货币。进度按 0–100 输入，评分为整数，满分可设 1–10。百分比按比率存储，0.25 显示为 25%。「文本 → 字段用途」可选只读的创建人和修改人。「高级」中的地理位置复用地图选点，按钮绑定本表已发布并启用的手动工作流。按钮限定触发行，工作流内配置的跨资源动作仍会执行。

「视图样式」可创建命名列组，折叠后保留数据。条件格式支持整行或单列、文字颜色或背景色、多条件且或关系。文字与背景各自采用首条匹配规则。例如选「文字颜色」和「涨跌幅」列，添加大于 0 为绿色、小于 0 为红色两条规则，零值与空值保持原色。锁定保护视图配置，仍可写记录。只读同时阻止从该视图编辑记录。两者都可在原处解除，作用范围仅限当前视图。记录详情支持新增、修改、删除单人备注。

公式沿用字段 ID 和受限表达式。示例使用 API 中的字段 ID，界面中可插入字段名称。

- `REGEX_EXTRACT({code}, "[0-9]+")` 提取数字，正则遵循 RE2 语法。同组还有 REGEX_MATCH 和 REGEX_REPLACE。
- `SPLIT({labels}, ",").filter(current != "").map(UPPER(current)).join(" / ")` 串联列表操作。index 从 0 开始。SLICE 的结束位置不包含在结果内。MID、FIND 从 1 开始。
- `DATE_PARSE("2026/12/22", "yyyy/MM/dd")` 按 date-fns 格式解析。TIMEZONE 和 DATE_FORMAT 接受 IANA 时区，无偏移的 ISO 时间按 UTC 解读。
- `ROLLUP({orders}, "amount", "sum")` 按关联记录聚合。目标字段支持 ID 或当前名称，优先用 ID 避免改名失效。支持 sum、avg、min、max、count、values、unique。工作流可引用该公式字段。逻辑函数含 SWITCH、COALESCE、XOR 和 ISEMPTY。

设置中的「附件管理」支持搜索、未引用筛选和跳转到引用页面。删除引用保留附件以便历史恢复。笔记与表格附件格支持拖放、粘贴及多选。图片可放大，PDF 支持搜索文本层、翻页与缩放，视频格式受浏览器解码支持限制。大附件同步自动重试并复用已上传分片。公开表单仍为每个附件字段 2 MiB，迁移 ZIP 仍受 64 MiB 总量限制。

### AI 变更记录与操作审计

侧栏「AI 变更记录」汇总已同步的 MCP/API 资源变更、本机应用的 AI 提案、当前资源中保留的自动化写入。只读、失败、拒绝、重试、未应用提案与无变更请求不显示。后续步骤失败时仍展示已经写入的部分。旧快照可能只记录日期，新快照记下各字段实际变化。自动化沿用运行记录的数量和文本长度上限。搜索覆盖已加载的变更，点击「加载更早的变更」继续查找。

在「个人设置 → 开发者 → 操作审计」查看完整调用、AI 回合和运行日志。未连接云同步时仍可看本地历史。审计和变更均只读，查看详情不会自动回滚。

部署前应用 D1 迁移 `0006_change_groups.sql`，保留原有审计数据。写操作可附加 UUID `operationGroupId`。同一密钥发起的同一次任务可复用组 ID，列表按已加载的操作合并。每次写入仍需独立 `mutationId`，组 ID 不参与幂等校验，不赋予额外权限，不构成跨请求事务。未传组 ID 的历史请求单独显示。

### MCP 工具与 POST /api/v1/{operation}

两个入口共用参数与审计。写操作携带资源 id、expectedRevision、UUID mutationId。每次新写入使用新 UUID，重试复用同一请求。

| 操作 | 权限 | 参数与结果 |
| --- | --- | --- |
| list_activity | read | 默认返回请求审计数组，可选 tool、before。传 changesOnly=true 返回实际资源变更 {items, before}，按 seq 降序，每页最多 25 项，使用返回的 before 继续，null 表示末尾。每项含 count 与可空 operation_group_id |
| activity_detail | read | 传 seq，按版本历史返回资源、记录及字段或段落前后值。重试指向原始变更 |
| create_field、update_field | manage | field 的 display 可取 progress、ring、stars、hearts，另有 ratingMax、currency、system、flowId、buttonLabel、buttonColor、buttonIcon。位置使用 location 类型与序列化的 Place |
| create_view、update_view | manage | view 中保存 locked、readOnly、columnGroups 和 highlights。每条规则含 conditions、color，可选 any、目标列 target 和 mode（text 或 background，省略时为 background） |
| comment_record | edit | recordId 和 text 新增备注，带 commentId 修改，带 commentId 和 remove=true 删除。read_record 返回 row.comments |
| run_workflow | publish | flowId 和可选 recordId。省略记录 ID 仍按整表运行 |
| attachment_inventory | read | offset、limit、unused，返回文件元数据和引用资源 refs |
| upload_attachment_part | edit | data 是纯 Base64，单片至多 4194304 字符，非末片不能有填充。partId 使用 digest(data)，即对 JSON 字符串的 UTF-8 字节求 SHA-256，结果为小写十六进制。暂存不增加资源版本 |
| complete_attachment | edit | parts 按顺序列出 partId。assetId 为拼接后整个 Base64 字符串的 digest。传 name、type，表格同时传 recordId 和 fieldId。校验后一次写入引用和历史 |
| download_attachment | read | id 与 assetId 必须对应有效引用。小文件返回原数据，大文件先返回 parts，再以从零开始的 part 序号读取 data |

## Luma AI 与外部数据

登录后在「个人设置 → AI → 模型与权限」选择默认服务并测试连接。模型调用按 UTC 日计数，默认每天 50 次，连接测试和工作流摘要也计入。Worker 使用 `AI` 绑定。用 `pnpm preview:worker --port 8788` 连接真实 Workers AI，需先登录 Wrangler。即使在本地调用也可能计费。使用 `--local` 进行不访问远程绑定的回归。可用 `LUMA_AI_MODELS` 指定逗号分隔的 Workers AI 模型 ID，默认 `@cf/deepseek-ai/deepseek-v4.1-flash-1214`。OpenAI 兼容服务的 Base URL 必须与 `LUMA_AI_BASES` 中某个 HTTPS 地址精确匹配，默认包含 OpenAI、DeepSeek 和 OpenRouter。凭据只通过登录后的账号接口设置，保存在工作区 Durable Object 的 SQLite 中。请只授权你信任的服务。

用 ⌘J 或 Ctrl+J 打开面板。也可以选中文字后点 AI、输入 /ai、从搜索进入「问 AI」。手机端从底部导航栏中间的 AI 按钮打开，桌面端从页面右上角打开。面板随当前视图和网格选区更新，保留输入的问题。筛选掉的记录与隐藏列不进入当前视图引用。发送确认框可展开实际载荷。对话最多携带最近四轮的截取内容，每份笔记取前 18,000 字符，表格最多取 50 行（优先包含选区，按视图顺序排列），填充列在有选区时只处理选中的目标单元格，单元格取前 300 字符。@ 可选页面、工作区目录的前 100 项和本地附件。附件最多 3 个，每个 8 MB，提取前 16,000 字符，PDF 最多读取前 25 页文本。请求总长上限 48,000 字符。

对话和内置操作记录保存在当前浏览器按工作区隔离的 IndexedDB。清空本机历史不删除已写入的版本、MCP/API 审计和自动化执行记录。只读、先确认再应用、自动追加三种偏好只控制本机面板。自动追加仅用于明确选择追加且没有启用工作流的笔记。公式提案存为草稿，在自动化中确认建列。公式编辑器内生成的表达式直接进入编辑器预览，仍需应用并保存字段。工作流提案一律停用，模拟并确认后才能发布。

### 行情与财报工作流

先启用云同步。内置连接 `GET · bhwa-stock` 接受一个参数 `symbol`，绑定存放六位股票代码的文本列（保留前导零）。例如输入 600519 后请求 `https://api.bhwa233.com/api/command?command=s%20600519`。映射 `$.price` 到价格数字列，`$.name` 到名称文本列，`$.changePercent` 到涨跌幅数字列（+1.94% 写入 1.94）。校验返回代码和格式后才会写入。数据源不返回时间戳，无法据此确定行情时效。此连接不需要模型参与报价解析，启用 AI 总结后才调用模型。

其他数据源在 Worker Secret `LUMA_HTTP_CONNECTIONS` 中按连接名配置固定 HTTPS 服务。以下为占位示例，需换为自己的数据服务，凭据请勿放入工作流或提交到 Git。

```json
{
  "quotes": {
    "url": "https://data.example.org/quote",
    "method": "GET",
    "params": ["symbol"]
  },
  "reports": {
    "url": "https://data.example.org/latest",
    "method": "POST",
    "params": ["symbol"],
    "headers": {"Authorization": "Bearer REPLACE_ON_SERVER"},
    "body": {"period": "latest"}
  }
}
```

1. 新建「代码」文本列、「价格」数字列和「AI 简报」文本列。工作流选手动或定时，使用条件公式缩小行范围。每批最多 20 行，超出会整批拒绝。每天定时可改成按分钟或小时，间隔范围 1 至 1440 分钟。遵循数据源授权与调用频率限制。
2. 选 HTTP 请求，连接 quotes，参数 symbol 绑定代码列，响应路径如 `$.data[0].price` 映射到价格列。GET 使用查询参数，POST 使用 JSON 对象。输入仅限 params 列出的键，不能覆盖连接的固定参数。不跟随跳转，超时 10 秒，GET 网络错误和 5xx 最多重试一次，POST 发送 Idempotency-Key，接收端应据此去重。
3. 另建 reports 工作流，启用「AI 总结」，选择关联笔记列，填写报告正文路径，例如 `$.report`，也可以直接返回 application/pdf 并使用 `$`。JSON 最大 512,000 字节，PDF 最大 4,000,000 字节，PDF 转换需要 Workers AI。不会追踪返回值中的远程链接。摘要使用序列化内容的前 38,000 字符。按表、工作流、行及正文摘要去重。新报告创建笔记，关联列指向最新笔记，旧笔记保留。也可以用独立的 AI 动作总结指定列。
4. 手动或定时工作流可按顺序运行 1 至 4 个 HTTP 和 AI 步骤。后一步从同一行读取前一步的结果。整条链使用统一条件，不与普通动作混排，不级联。AI 总结选择文本列即可直接写回，不会创建笔记。模拟不发请求。每一步以整批记录为单位，失败时丢弃当前步骤并停止，保留之前已完成的步骤。结束时复核来源和快照目标版本，冲突时整次不写入。远端已收到的请求无法撤销。
5. 在 HTTP 或 AI 动作开启「每日快照」，选择另一张多维表格、日期字段及列映射。按来源表、工作流、来源行、目标表和规则时区的执行日期匹配同一条快照，同日重复执行只更新映射列。日期是采集日期，接口未提供行情时间时不能当作交易日期。
6. 左侧「工作区自动化」集中查看、搜索、启停工作流和快捷规则，可查看失败步骤、运行记录和云端下次调度时间。定时规则按时区精确到分钟，可选周一至周五，不排除法定节假日。手动测试 GET 会发送所选参数，确认后展示最多 50 条路径样例，每个值最多 200 字符，点击即可添加映射。只配置可信服务，不要让服务在响应中返回敏感数据。

### MCP 与 HTTP v1

list_automations 返回工作区可见来源、工作流、快捷规则、最近运行和 nextAt（毫秒）。preview_http_request 接受 connection 和 params，限 GET，要求 publish。set_rule_enabled 接受 id、ruleId、enabled、expectedRevision、mutationId，要求 publish。原有 draft_workflow、update_workflow 的 definition 新增 minute（0–59）、weekdaysOnly 和动作级 snapshot（table、date、fields，每项含 from、to）。外部步骤的 external.summary.field 可指向文本列或关联笔记列。list_workflows 的 runs 可包含 failedStep、reason。旧配置默认整点，原有关联笔记配置不变。

两个入口共用注册表。通过 tools/list 或 GET /api/v1 获取参数定义。list_http_connections 只返回连接名、方法及参数名。ai_suggest 需要 publish 授权，传入 prompt 和 UUID mutationId，只处理显式传入的文本，不自动读取或改写工作区。成功结果保留 24 小时供幂等重试。令牌无法管理模型服务和账号凭据。编辑使用已有笔记、记录、preview_formula、draft_formula 和 draft_workflow 等操作。写入携带 expectedRevision 和 mutationId。发布和执行工作流另需 publish。

simulate_workflow、draft_workflow、update_workflow 共用定义。下面的 daily 定义按小时更新价格，字段引用使用实际字段 ID。发布后用 list_workflows 查询执行状态，target 为 external 的条目仍在排队。

```json
{
  "name": "更新行情",
  "trigger": "daily",
  "interval": 60,
  "actions": [{
    "kind": "http",
    "value": "",
    "external": {
      "connection": "quotes",
      "inputs": [{"key": "symbol", "field": "symbol"}],
      "outputs": [{"path": "$.data[0].price", "field": "price"}]
    }
  }]
}
```
