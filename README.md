# Luma

单人笔记和多维表。使用 Node 22 和 pnpm 12。在仓库根目录运行 `pnpm install --frozen-lockfile` 和 `pnpm dev` 即可本地使用。数据存在当前浏览器的 IndexedDB，清理站点数据前请在设置中导出备份。恢复备份时先核对预览，确认后替换本地工作区。常规导入会追加内容。

## 启动与离线使用

在生产构建首次联网完成 Service Worker 安装后，可以断网刷新、编辑本地笔记和打开表格。静态缓存只包含应用文件。账号登录、云归档、分享和 MCP 仍需联网。关闭所有旧标签页再打开可启用已安装的新版本。清理站点数据可能同时删除离线缓存和本地工作区，操作前请导出备份。

使用 `pnpm build` 后运行 `pnpm --filter @luma/web exec vite preview --port 5199 --strictPort`，访问 http://localhost:5199/#interview 验证离线刷新。Vite 开发服务器保留热更新，不注册 Service Worker。不同端口的 IndexedDB 相互独立。登录同一账号可同步云端工作区，本地访客数据需要导出再导入。

刷新优先使用地址中的资源 ID，没有指定时使用当前标签页上次访问的页面。首屏通过独立目录表恢复侧栏，使用 Tiptap Static Renderer 从已提交的笔记生成只读富文本，按标签页恢复阅读位置。编辑器接管后即可输入，后台读取其余资源不会覆盖新输入。表格先显示标题和字段，等关联资源就绪后再挂载网格。

首次打开旧工作区时会自动升级 IndexedDB 到 v5，保留已有资源和目录，新增本机模板表。业务备份格式不变。旧版本不能直接打开升级后的数据库。

## 从模板创建

点击侧栏「新建」旁的箭头或文件夹旁的加号，选择「从模板创建」。任务管理、项目管理、读书清单都预设了表格、看板和月历视图。

打开笔记或表格，通过右上角「更多 → 保存为模板」保存当前内容，也可以在模板列表中保存当前页。笔记保留正文，嵌入内容和附件仍引用原资源。表格保留字段和视图，不复制业务记录和自动化。在「我的模板」中可以重命名或删除模板，已创建的页面不受影响。

自定义模板仅保存在本机当前工作区，不参与云同步或备份。清除站点数据前，请将需要保留的模板创建为普通页面并备份。

## 本地同步

1. 在已忽略的 `apps/worker/.dev.vars` 中设置 `BETTER_AUTH_SECRET`，使用密码管理器生成独立的高熵随机值，至少 32 个字符。仅服务端使用。
2. 运行 `pnpm build` 和 `pnpm --filter @luma/worker exec wrangler d1 migrations apply luma --local`。
3. 运行 `pnpm preview:worker --port 8788`，打开 http://localhost:8788 ，从左下角工作区菜单进入登录同步或个人设置。新实例首位注册者成为管理员，随后关闭注册。首次注册应在受控网络完成。其他设备用同一邮箱和密码登录。开发服务器也可代理至 8788。

一个实例对应一个所有者。分享链接可匿名访问，撤销前持有者均能读取分享内容。

## 最近编辑

左侧目录上方显示最近 5 篇新建、修改标题或修改正文的笔记，可折叠。浏览、收藏和移动不改变顺序，回收站、表格及记录详情不显示。MCP 和 HTTP API 可调用 `list_recent_notes` 查询已同步的笔记，`limit` 默认为 5，最多为 100，`editedAt` 使用毫秒时间戳。

## MCP 与 HTTP API 本地测试

在独立测试浏览器中连接本地 Worker，进入「个人设置 → 远程 MCP」，选择密钥权限后创建令牌。两个入口都只访问已同步到当前实例的工作区。请勿在测试实例导入正式数据。

| 密钥权限 | 可执行操作 |
| --- | --- |
| 只读（默认） | 查询、导出、下载附件、查看历史和操作记录 |
| 编辑 | 包含只读，可新建和修改内容、批量增改记录、保存公式和自动化草稿 |
| 管理 | 包含编辑，可管理字段和视图、删除记录、操作回收站、恢复版本、应用公式 |
| 管理的额外授权 | 公开分享与撤销、发布与运行自动化、永久移出回收站分别勾选，默认关闭 |

两个入口共用 `Authorization: Bearer <密钥>`。MCP 使用 `/mcp` 的 Streamable HTTP。HTTP 客户端用 `GET /api/v1` 获取操作名、权限和输入结构，再将 JSON 参数直接发往 `POST /api/v1/{操作名}`。例如向 `/api/v1/list_resources` 发送 `{}`。身份凭据和令牌管理仅供已登录的所有者使用。

修改既有资源时传入 `id`、`expectedRevision` 和唯一的 UUID `mutationId`。同一写入重试复用参数及 UUID，版本冲突时重新读取资源。单次 `batch_records` 最多处理同一表的 200 条操作，包含删除时需管理权限。永久移出回收站须确认标题，旧历史和归档仍保留。云端模板与浏览器本机模板分别保存。

应用 `0004_scopes.sql` 后，旧令牌按原有编辑标志映射到只读或编辑，管理和额外授权默认关闭。旧只读令牌不再允许创建笔记。使用 `pnpm build` 后运行 `pnpm test:operations`，测试在临时的本地 Worker 和数据库中执行，不连接生产工作区。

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

## 验证和部署准备

- `pnpm test` 运行 UI 回归，`pnpm test:cloud` 构建并在隔离的本地 Cloudflare 模拟器验证同步、R2、分享及 MCP。可用 CHROMIUM_PATH 指定 Chrome。单独执行 `pnpm test:accounts` 可验证并发首位注册、旧库迁移和重置。
- 发布前为每个环境单独创建 D1 和私有 R2，替换 apps/worker/wrangler.jsonc 中的占位数据库 ID 和桶名，确认 WorkspaceDO 迁移。通过 `wrangler secret put BETTER_AUTH_SECRET` 交互设置密钥，应用远程 D1 迁移。仅使用 HTTPS。
- 本地检查可运行 `pnpm --filter @luma/worker exec wrangler deploy --dry-run`。本地数据、密钥及绑定不会自动迁移到正式环境。

## 恢复演练

在云同步设置中创建归档。归档按每 128 条操作压缩，未变的日志段在 R2 复用，附件按哈希独立保存。查看归档并下载时会核对清单、分段、附件和版本链。请定期将下载的 .luma 备份保存在独立位置。只保留 R2 中的清单无法恢复数据。

在空白浏览器配置中打开「存储与备份」，导入归档并检查预览，确认恢复后核对版本和附件。恢复后为本地模式。可连接新的空实例初始化云端。连接已有实例会提示使用该实例的数据。不要覆盖仍有未备份改动的浏览器。登录会话、MCP 令牌和公开链接不在内容备份中。

## 使用和扩展

- 在「个人设置」切换简体中文或 English。语言偏好保存在本机。切换后保留已经创建的内容、字段标题及选项名称。
- 点击平铺的视图标签切换视图，点击当前标签管理视图，用加号新建视图。新增视图和字段留空时按类型自动命名，重名时追加序号。单选和多选支持搜索并创建选项，多选点击「完成」提交。看板使用单选字段，月历使用日期字段。拖放卡片会修改对应单元格。筛选保留隐藏行的位置，排序或分组时禁用行号拖动。
- 公式支持四则运算、比较、SUM、IF、CONCAT、TODAY 和 DATE_DIFF。例如 `DATE_DIFF({截止日期}, TODAY())`。引用以字段 ID 保存。查找列通过关联记录读取对应目标列的值。附件单个最大 20 MB。
- Markdown 交换保留单独成行的 Luma 资源链接。目标和附件需要已存在于工作区。跨实例完整迁移使用 .luma 或 ZIP。
- 内置扩展经 apps/web/src/contributions.ts 注册，支持命令、菜单位置、编辑器扩展、字段格式化和主题。只在构建时装入可信模块。注册表不提供第三方代码沙箱。
- 桌面回归使用 Google Chrome for Testing。将 CHROMIUM_PATH 指向本机 Chrome 可执行文件，依次运行 `pnpm test` 和 `pnpm test:cloud`。输入法用例通过 Chrome DevTools Protocol 发送组合输入。

## 公式和工作区自动化

在表格里新增「公式」字段，点「编辑公式」使用补全、模板和三行预览。工作流条件使用相同表达式，结果必须是布尔值。界面用字段名，MCP 公式用字段 ID。

从侧栏「工作区自动化」或表格「自动化 → 工作流」进入。可试用「完成时填写日期」，先模拟，再确认发布。模拟以当前记录为样本，跳过真实触发时机，不写数据、不调用外部服务。每步的条件和公式读取触发时的记录。复用会复制当前绑定，发布前请核对目标。原有快捷规则继续单独运行。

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
