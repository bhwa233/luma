# Luma

单人笔记和多维表。使用 Node 22 和 pnpm 12。在仓库根目录运行 `pnpm install --frozen-lockfile` 和 `pnpm dev` 即可本地使用。数据存在当前浏览器的 IndexedDB，清理站点数据前请在设置中导出备份。恢复备份时先核对预览，确认后替换本地工作区。常规导入会追加内容。

## 启动与离线使用

关于 Luma 按已缓存文件数显示更新进度，最多并行处理六个文件。下载失败自动重试一次，安装失败后可以再次检查更新。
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
3. 运行 `pnpm preview:worker --port 8788`，打开 http://localhost:8788 ，从左上角工作区菜单进入登录同步或个人设置。新实例首位注册者成为管理员，随后关闭注册。首次注册应在受控网络完成。其他设备用同一邮箱和密码登录。开发服务器也可代理至 8788。

一个实例对应一个所有者。分享链接可匿名访问，撤销前持有者均能读取分享内容。

## 目录操作与变更日志

侧栏目录标题旁可定位当前页面（Ctrl/⌘ + Shift + L）或收起全部层级（Ctrl/⌘ + Shift + U）。更多菜单可新建根文件夹、展开目录、设置手动排序、名称升序、最近编辑或创建时间倒序，以及页数、自动定位和文件夹优先。设置与折叠状态按工作区保存在本机。非手动排序下仍可拖入文件夹。右键文件夹可新建笔记、表格及子文件夹，或只展开和收起这个分支。

表格「自动化 → 快捷规则 → 新建变更日志」可监听任意或多个指定的可写字段。选择普通文本列作为目标，按字段顺序每个变化生成一行，整组插入开头或追加到末尾。自动排除自己的日志列、系统字段、按钮、公式和查找字段，跳过同值写入。其他日志在同次执行生成的内容不会触发连锁追加。注意目标列的分享范围，日志可能保留来源列的历史值。

HTTP v1 和 MCP 使用现有 save_rule（publish 权限、expectedRevision 和 mutationId）。rule 指定 name、enabled、trigger 为 change、watch 为 __journal__、equals 为空字符串、target 为文本字段 ID、journal.fields 为 all 或非空字段 ID 数组、journal.position 为 start 或 end。value 是模板，支持 {{操作时间}}、{{变更字段}}、{{变更前的值}}、{{变更后的值}}、{{操作来源}}。时间为北京时间到分钟，区分手动编辑、MCP、API、自动化。已有 @history 保留到秒，不自动改动任何表格配置。

## 侧栏与工作区状态

搜索和新建并排，下方一行是工作台、收件箱和收藏。「最近编辑」默认显示最近 5 篇笔记和相对时间，点击标题可折叠整组。目录标题旁可进入全部笔记。底部从左到右是 AI 记录、工作区自动化、回收站和个人设置。

桌面端收起后保留迷你侧栏。点击 Logo 下的双箭头恢复原宽，点击时钟可直接切换最近编辑的笔记。底部省略号可打开 AI 变更记录和自动化，账号图标可查看同步状态。手机端仍使用抽屉。

顶部 Luma 标志旁显示工作区名称、账号、网络与同步状态。在线或离线跟随浏览器的网络提示，云端同步结果单独显示。「仅本机」表示数据留在本地工作区。点击工作区名称可查看详情、切换最近编辑的显示状态。已登录时还可查看最近成功同步时间并手动同步。登录失效时，重新登录可恢复同步。

## 侧栏拖放

桌面端可从「最近编辑」或目录拖动笔记。文件夹整行出现蓝框时松手即可移入，拖到另一篇笔记上可成为子页。悬停约 600 毫秒展开折叠项。拖到行上沿或下沿，看到带圆点的蓝线再松手可按同级排序。拖到「目录」标题移回根目录，按 Esc 取消。移动后「最近编辑」仍指向同一篇笔记。

按住 Ctrl（Mac 上为 ⌘）点击笔记可逐篇选择或取消。Shift 点击以当前页或上次点击的笔记为起点，选中同一区域内当前可见的连续笔记，跳过文件夹和表格。跨文件夹可继续点选。拖动任意选中笔记即可整批移动，右键可批量移动、收藏、取消收藏或确认移到回收站。按 Esc 或点击空白清除选择。移动后可用 Ctrl/⌘ + Z 一次撤销，刷新后不保留撤销栈。

「最近编辑」和目录中同一篇笔记只计一次。父子同时选中时，移动或回收只处理最外层笔记，子页跟随父页。批量移动时若有锁定笔记，需先解锁。MCP 和 HTTP API v1 均可用 `batch_resources`，提交 `mutationId` 和去重后的 `targets`（每项含 `id` 和 `expectedRevision`），用 `patch.parent` 指定目标或用 `null` 移至根目录。要保留父子关系，请只传最外层笔记。收藏和回收分别指定 `patch.favorite` 与 `patch.deleted`。

通过 MCP 或 HTTP API v1 移动资源可用 `update_resource`，传入资源 ID、`expectedRevision`、`mutationId`，指定 `parent` 和需要的 `order`。

## 最近编辑

左侧目录上方默认显示最近 3 篇新建、修改标题或修改正文的笔记，可展开至 5 篇，也可折叠或隐藏。浏览、收藏和移动不改变顺序，回收站、表格及记录详情不显示。MCP 和 HTTP API 可调用 `list_recent_notes` 查询已同步的笔记，`limit` 默认为 5，最多为 100，`editedAt` 使用毫秒时间戳。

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

Workers Builds 在工作区、离线清单和账号页构建完成后运行 `scripts/retain-assets.mjs`，从正式域名的 `/release-assets.json` 读取前两版的资源列表。首次没有清单时，从公开的 `/sw.js` 和 `/account` 提取文件名。仅补齐缺失的带哈希 JS、CSS 和 WOFF2 文件，不覆盖当前入口或扩充离线预缓存。入口页和更新清单使用 `no-store`。历史文件只用于兼容已打开的旧页面，不能依赖其永久可用。

校验历史文件时检查同源、文件名、类型和清单中的 SHA-256。旧站不可用、校验失败或超出 60 秒、100 MiB 的补齐预算时，构建日志会提示缺失，允许新版继续发布以恢复服务。发布后对照 `/release-assets.json` 检查新旧版本文件，并在发布前打开的标签页验证延迟加载。运行 `node --test scripts/retain-assets.test.mjs` 可用模拟文件验证轮换，无需构建发布包。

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
- 在「视图设置」的字段行点击左侧或右侧冻结图标，固定从该侧到当前列的可见字段。再次点击边界解除该侧冻结。隐藏、折叠后按可见列数收缩，优先保留左侧并留出至少一列。手机切换到网格查看效果。实时分享页按公开列数显示，访客不能修改冻结设置。
- 在未按行分组的可编辑工作区网格里，拖动单元格下边缘可单独调整该条记录的行高。手动值优先于自动或固定行高。「视图设置 → 恢复默认行高」清空本视图所有手动值，继续使用原有行高模式。分享页展示指定高度，访客无法改动。
- MCP 与 HTTP v1 的 create_view、update_view 支持 view.rowHeights，以记录 ID 为键，高度为 32 至 640 的整数像素值。用 list_views 读取后修改，传空对象可重置。沿用视图管理权限、版本与幂等校验。
- 双击长文本原地编辑，Shift+Enter 换行，Enter 保存，Esc 取消。拖动数字、日期或同前缀编号文本的选区填充柄向上或向下扩展时，可选「复制单元格」或「填充序列」。数字按趋势延续，日期按日计算，编号保留前导零。其他类型重复原值。MCP 与 HTTP v1 可通过 preview_range、edit_range 的 sequence 指定步长，或 paste 一次写入给定矩阵。
- 网格的「视图设置 → 行高 → 自适应内容」按内容换行并增高。选固定高度即可退出。通过「视图样式 → 列分组」显示双层表头。Ctrl/Cmd + F 查找，Enter 和 Shift + Enter 切换结果。底栏可横向滚动。
- MCP 和 HTTP v1 的 create_view、update_view 支持可选的 view.autoRowHeight（默认 false），开启时优先于固定 height。view.columnGroups 沿用 title、fields 和 collapsed。实时分享仅展示成员字段全部公开的列组。
- MCP 和 HTTP v1 的 create_view、update_view 接受 view.frozen（左侧）和 view.rightFrozenColCount（右侧），均为非负整数，默认 0。先通过 list_views 读取完整配置，再携带版本和幂等键替换目标视图。
- 点击平铺的视图标签切换视图，点击当前标签管理视图，用加号新建视图。新增视图和字段留空时按类型自动命名，重名时追加序号。单选和多选支持搜索并创建选项，多选点击「完成」提交。看板使用单选字段，月历使用日期字段。拖放卡片会修改对应单元格。筛选保留隐藏行的位置，排序或分组时禁用行号拖动。
- 月历与周历按本地日期从周一开始。用日期旁的加号新建记录，点击事件打开详情，点击「更多」展开当天记录。将事件拖到其他日期即可改期，拖到「未排期」会清空日期，可撤销。手机可横向滚动日历，未排期记录在下方。
- MCP 和 HTTP v1 通过 create_view 或 update_view 设置 layout 为 calendar，layoutField 指向日期字段。通过 update_record 设置该字段为 YYYY-MM-DD 或空字符串。月周切换只影响当前浏览器的展示。
- 公式支持四则运算、比较、SUM、IF、CONCAT、TODAY 和 DATE_DIFF。例如 `DATE_DIFF({截止日期}, TODAY())`。引用以字段 ID 保存。查找列通过关联记录读取对应目标列的值。笔记与表格附件单个最大 200 MiB。
- Markdown 交换保留单独成行的 Luma 资源链接。目标和附件需要已存在于工作区。跨实例完整迁移使用 .luma 或 ZIP。
- MCP 与 HTTP v1 的 `import_resource`（`format: "markdown"`，正文传 `data`）和 `replace_note`（`format: "markdown"`，正文传 `text`）共用 Markdown 解析，支持标题、行内样式、HTTP(S) 链接、嵌套列表、引用、代码块和 GFM 表格。替换全文需传 `id`、`expectedRevision` 和 `mutationId`，省略格式或指定 `text` 仍按纯文本处理。已有笔记不会自动重排。全文替换会生成新的块 ID，原块引用不再定位到新内容。需要保留块引用时请使用 `replace_note_text` 局部替换。
- 内置扩展经 apps/web/src/contributions.ts 注册，支持命令、菜单位置、编辑器扩展、字段格式化和主题。只在构建时装入可信模块。注册表不提供第三方代码沙箱。
- 桌面回归使用 Google Chrome for Testing。将 CHROMIUM_PATH 指向本机 Chrome 可执行文件，依次运行 `pnpm test` 和 `pnpm test:cloud`。输入法用例通过 Chrome DevTools Protocol 发送组合输入。

## 独立分享链接

在已同步的笔记或表格点「分享 → 新建链接」。同一页面可以同时保留多个仅查看和匿名编辑地址。固定快照只能查看。新建链接默认仅查看，选择可编辑后持有链接及所设密码的访客可直接修改原文或增删整条记录。整表的完全编辑还支持增加字段、重命名字段和配置视图。笔记提供普通文字段落、标题和代码的文字编辑，修改区间按纯文本写回。表格和普通笔记统一使用新建链接。工作台保留单独的分享入口。已发布的地址仍可在分享管理中查看。

「个人设置 → 分享管理」支持搜索、筛选和一次撤销最多 100 条独立链接。暂停可恢复，重置会生成新地址，撤销无法恢复。每条链接只显示最近 20 次成功打开的时间，访问次数包含重复打开和预览。匿名昵称由访客自行填写。遇到笔记版本冲突，保留当前页草稿，复制后打开最新版本核对。没有实时合并。

### HTTP v1 与 MCP

通过 POST /api/v1/操作名或同名 MCP 工具调用，均要求 share 权限。AI 复用相同操作。独立链接不改变旧的 list_shares 和 live_table_status。

- list_public_links 可传 id 限定资源。links 返回独立链接及各自的 slug、version、访问统计和 protected 标记。legacy 返回原实时表格与关联清单的链接。原只读分享另用 list_shares 查询。
- manage_public_link 接收 id、expectedRevision、mutationId 和 operation。创建传 op=create 与 options。修改传 op=update、target 和完整 options，禁止切换快照类型或分享视图。其他操作为 pause、resume、rotate、revoke，均需 target。target 包含 slug 和 version。重试相同请求必须沿用同一 mutationId。
- options 包含 name、mode（read、edit、full）、snapshot 和 expires（毫秒时间戳或 null）。可选 view 限定表格视图，full 仅允许整表，snapshot 仅允许 read。修改时省略 password 保留原密码，null 移除密码，设置时使用 6 至 128 个字符。
- revoke_public_links 接受 mutationId 和 targets 数组。任意版本失配会中止整批操作。
- 访客地址 /s/links/g-{slug}。访客接口 /api/public/links/g-{slug} 仅返回可分享内容。密码以 URL 编码后通过 X-Link-Password 请求头传递。保存使用 POST、X-Luma 请求头值 1、expectedRevision、mutationId、可选 nickname 和 change。笔记提交 texts 段落数组和 append 追加段落。表格使用已有实时表格的变更格式。视图链接仅允许修改匹配记录及可见普通字段，视图或字段结构变化后需重新创建。删除记录将删除整行，包括未显示的数据。

## 公式和工作区自动化

在表格里新增「公式」字段，点「编辑公式」使用补全、模板和三行预览。工作流条件使用相同表达式，结果必须是布尔值。界面用字段名，MCP 公式用字段 ID。

从侧栏底部的闪电图标「工作区自动化」或表格「自动化 → 工作流」进入。编辑时从左侧步骤列表选择触发器或动作，窄屏使用顶部横向步骤栏。可在底部保存草稿或模拟执行，修改配置后需重新模拟。可试用「完成时填写日期」，先模拟，再确认发布。模拟以当前记录为样本，跳过真实触发时机，不写数据、不调用外部服务。每步的条件和公式读取触发时的记录。复用会复制当前绑定，发布前请核对目标。原有快捷规则继续单独运行。

- 本地支持记录新增、字段变化、首次满足条件、笔记变化与手动触发。动作包括更新当前字段、向另一张表新增一条单字段记录、创建笔记和向另一篇笔记追加段落。联动默认关闭，最多向下四层。跨资源操作分别保留版本，同时清空当前撤销和重做栈。
- 每日整点任务和 Webhook 需要连接云端。部署者可在 Worker 上设置 HTTPS 地址 LUMA_WEBHOOK_URL。禁止重定向。接收端应按 Idempotency-Key 去重。未配置时不会发送，结果不明时不会自动重发。请避免把敏感内容写入发送值。
- MCP 提供 preview_formula、draft_formula、list_workflows、simulate_workflow、draft_workflow。草稿写入需要编辑授权、expectedRevision 和 mutationId。应用公式需要管理权限，发布或运行工作流还需单独的自动化授权。list_workflows 返回最近运行和投递状态。单个来源最多保存 100 次运行摘要，每次最多展示 100 项变化，单值截取前 500 个字符。

## 工作台

在侧边栏点击「工作台」进入默认首页，也可访问 `#/desk`。首次打开时，Luma 会在当前工作区初始化固定 ID 为 `luma-default-board` 的首页。完成布局编辑会原地保存，已连接的工作区会同步布局。该页面不能删除，旧版已另存的工作台继续保留。也可以从「新建工作台」选择个人首页、项目管理、数据分析、美食地图、旅行计划、知识管理或空白模板。直接打开 Luma 时始终进入默认首页。创建或切换工作台不会改变启动页，直达链接仍打开指定页面。

- 点击「编辑布局」，拖动卡片标题或使用前移、后移。拖动右下角调整宽高，也可在「设置」输入尺寸与手机顺序。组件支持复制、隐藏、全屏和删除。编辑期间可撤销、重做，点「完成」保存。取消或离开页面会放弃布局草稿。已保存的工作台沿用笔记的收藏、复制、版本历史、回收站和完整备份。
- 在「数据源」选择原表和已保存视图，按列映射标题、日期、状态、分组、分类、数值和位置。最多 10 张表、40 个组件。一个工作台共用这些来源。数据按行合并，不会复制原记录。勾选任务会写回原表，单选状态需检查完成和取消时的目标值。只读视图不能写回。日期统计按本地日期和映射的日期字段计算。
- 餐厅地图示例：先将笔记地图转换为表格，再新建美食地图工作台。分组选择城市，分类选择菜系，位置选择地理位置，日期选择推荐日期。点击城市可同时筛选图表、列表和地图。点击列表中的餐厅定位地图，点「详情」打开原记录。地图展示筛选后的前 1,000 个有效地点。
- 公开前先在「编辑布局 → 公开范围」排除私密字段和组件，点「完成」后检查「访客预览」，再点页面顶栏「分享」。公开数据组件需要浏览器按行联动，访客可读取所有获准的映射值，即使只显示统计卡、关闭摘要或关闭下载。地图公开坐标，默认隐藏地址和备注。个人组件禁止公开。更改公开布局、授权、映射或源视图配置会使已有授权失效，需要重新保存分享。原表增删改记录可在访客刷新后看到。
- 「AI 添加组件」需先配置模型。生成后仅把建议组件加入草稿，默认不公开。模型输入包含需求、已有组件标题及尺寸、映射角色，不会自动发送表格记录。

### 工作台 HTTP v1 与 MCP

两套入口共用以下操作和权限。使用 create_board 创建工作台。已有页面用 set_page_style 写入 style.board 和 style.fullWidth。该编辑操作替换整份工作台配置，写入需要 id、expectedRevision 和 UUID mutationId。query_board 只读，接受 id、offset 和 limit，返回 revision、board、total 和合并后的 rows。记录增改通过原表的记录操作，使用原表 revision。create_share 和 revoke_share 单独要求分享权限，创建布局不会自动公开。

### 工作台和编辑操作

MCP 工具名与 `POST /api/v1/{操作名}` 一致。写入提供 UUID mutationId，同一次重试保持参数和 UUID 不变。修改已有资源时提供 id、expectedRevision。只在本机保存的内容需要先同步到账号，接口才能访问。

| 操作 | 权限 | 参数和行为 |
| --- | --- | --- |
| ensure_default_board | edit | 只传 mutationId，已有首页返回原 id 和 revision。首次通过接口访问旧工作区时，先初始化再用 query_board 查询 |
| create_board | edit | title、可选 parent，提供 template 或完整 board，省略两者时创建空白布局。模板可选 home、project、analytics、food、travel、knowledge、blank |
| duplicate_board | edit | sourceId、expectedRevision、title、可选 parent。复制布局和引用，原表仍共用，分享链接独立 |
| edit_board_tiles | edit | edits 按顺序执行 1 至 80 项。add 提供 tile，update 提供 tileId 和 patch，两者可指定从零开始的 index。delete 提供 tileId。失败时整批回滚 |
| reset_board_layout | edit | 恢复默认组件，保留数据源和公开范围 |
| preview_note_replace | read | id、query、replacement，可选 caseSensitive、occurrence、offset、limit。返回版本、匹配数和位置 |
| replace_note_text | edit | 沿用预览版本和匹配参数。occurrence 从 1 开始，省略时替换全部。正文按字面匹配，可跨行内样式，继承首段格式，不跨段落、硬换行或嵌入块 |
| fit_columns | manage | viewId、可选 fieldIds，默认处理当前网格全部可见列。服务端按字符估算，复用浏览器列宽限制，可能与字体实测值略有差异 |
| set_table_options | manage | 可更新 primary、detailMode 和 viewOrder。排序需要提供全部视图 ID |
| ensure_record_detail | edit | recordId，返回详情页 detailId 和 detailRevision |
| save_rule、delete_rule | publish | 保存快捷规则传 rule，更新及删除指定 ruleId。trigger 为 change、watch 为单选、target 为普通文本、value 为 @history 时，在原文末尾逐行追加北京时间 YYYY-MM-DD HH:mm:ss 和旧值 → 新值。含首次赋值、清空，跳过同值。 |

### 操作覆盖检查

`pnpm typecheck` 同时检查操作注册、名称、集成用例引用、Change 类型和可静态识别的 Web 命令标签。新增操作要同步更新脚本映射和集成用例。动态命令、同名操作的参数分支仍需补充业务用例。

`pnpm test:coverage` 使用临时本地工作区，比对 HTTP 与 MCP 的操作名称、说明、权限、参数名及必填项，逐项验证非法参数被拒绝。另测上述业务写入、权限、重试、冲突和跨浏览器同步。配合 `pnpm test:operations` 回归其他业务流程。账号凭据与会话管理、未同步本地数据和界面临时状态不属于业务令牌的访问范围。

| 配置项 | 内容 |
| --- | --- |
| sources | 每项指定 table 和可选 view。title、date、status、group、category、value、place 对应原字段 ID，done 和 pending 是状态标签 |
| tiles | 每项指定唯一 id、type、title、w 和 h。w 为 1 到 12 列，h 为 1 到 24 格。数组顺序决定桌面排列，mobile 指定手机顺序 |
| 数据组件 | metric、filter、tasks、calendar、map、list、bar、line、pie、rank、pivot、timeline。by 控制分组，method 控制统计 |
| 其他组件 | links、recent、favorites、inbox、quick、note、text、image、web、button。可选 target、flow、block 和 body |
| 公开范围 | excluded 记录不公开的映射角色。组件 hidden 为真或 public 为假时不公开。address、notes、navigation、download 和 details 控制地点展示和操作 |

## 笔记地图与 POI

在笔记空行输入 `/地图` 或 `/map` 选择地图块。点击标题重命名。在搜索框输入公开地点名称并按回车，选择候选位置后点「添加地点」，填写名称和备注再保存。也可以输入 WGS84 坐标，如 `30.246, 120.142`（纬度在前），或选择「标点」后点击地图。标点模式下可拖动图钉，确认保存后生效。点击编号列表中的地点跳转，箭头在 Google 地图打开该坐标。

- 每个地图块最多 1,000 个地点。支持标点聚合、分类筛选、列表搜索、全屏和复制坐标。导入 CSV 或 XLSX 首张表时，首行需要「名称」「纬度」「经度」，也可带「地址」「分类」「备注」。每次最多 1,000 行，同名且地址相同或相距约 20 米以内的地点会跳过，可在确认前查看数量。
- 多维表格新建地图视图要先有地理位置字段。可选择名称和分类字段、图标、详情字段及默认范围。在地图中编辑会更新对应记录，移除地点会清空位置。视图按筛选结果展示前 1,000 个有效地点。笔记地图可原位转换为关联的表格地图，保留原有地点。
- 普通笔记由一个开关公开或撤销，原链接继续有效。当前和以后直接嵌入的地图、表格随笔记只读分享，刷新后更新。已有链接也适用，包括原来只显示“私有引用”的表格。保留已有地图的显式隐藏设置。分享前请检查地图坐标、名称、地址、备注和表格可见内容。下载入口默认关闭，访客仍可复制或保存已收到的数据。
- 表格遵循嵌入视图的筛选、排序、列顺序、隐藏列和折叠列组。只公开文本、数字、选项、日期、复选框和网址，排除创建人和修改人。附件、记录引用、其他笔记、失效引用以及表单、图表、仪表盘视图不显示。工作台树形筛选只展示命中记录。独立发布的实时表格地图会核对发布时的筛选摘要，旧授权缺少摘要或筛选发生变化时需重新发布地图。笔记内嵌地图无需单独授权，表格快照沿用原有规则。
- 坐标、地址、备注随笔记保存和同步。Markdown 导出包含地点明文及坐标，重新导入不会还原交互地图。完整迁移使用 Luma 备份。
- 无需地图 API 密钥。打开地图时浏览器向 OpenStreetMap 请求可视区域瓦片。地点搜索会将查询词发送给 Photon，禁止提交隐私内容。公共服务仅适合个人偶发使用，不保证可用性。网络不可用时仍可查看已保存的列表和按坐标增改地点，未提供离线底图包。
- [Photon 公共实例说明](https://github.com/komoot/photon#demo-server)和 [OSM 瓦片政策](https://operations.osmfoundation.org/policies/tiles/)限制批量请求及瓦片预下载。面向较大规模使用，请换用自托管实例。在构建 Web 前设置 VITE_PHOTON_URL 为 Photon 搜索接口、VITE_MAP_TILES 为兼容 OSM 署名的瓦片模板（含 `{z}/{x}/{y}`）。在 Worker 设置 LUMA_PHOTON_URL 供 MCP 使用。默认底图及 POI 数据来自 © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)，ODbL。
- MCP 操作面向已同步的工作区。用 list_maps 查询笔记 id 对应的地图、地点和 revision，search_places 按用户要求查询一次 POI。若没有地图，先用 create_map 追加地图，再将选定的候选地点作为 place 交给 add_place。update_place 使用 changes 部分更新，移动时同时给出 lat 和 lng。delete_place 删除指定地点。mapId 对应地图的 block_id，placeId 对应地点 id。写入需要编辑令牌、当前 expectedRevision 和 UUID mutationId，每次使用响应里的最新 revision，重复请求复用相同参数。操作可在 AI 操作记录里核对。
- HTTP v1 和 MCP 支持 import_places 批量写入、set_map_cluster 设置聚合、convert_map 转换为表格（管理权限）和 query_map 按 viewId 查询。create_share 的 maps 按地图块 ID 或视图 ID 设置 show、name、address、note、navigation、download。笔记不要求提供 maps。MCP 和 HTTP v1 的 create_share 使用 share 权限、id、expectedRevision 和 mutationId，可选 download 控制整篇笔记的地图和表格下载入口。更新笔记分享沿用原链接，revoke_share 取消整个链接。直接分享或撤销表格地图视图时传 mapViewId。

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
| `batch_resources` | 用 `targets` 列出 1 到 500 个资源的 `id` 和 `expectedRevision`。编辑权限允许 `patch` 指定 favorite、parent、reorder 或 icons（每项含 id 和 icon，须与目标一一对应，跳过锁定页请在提交前排除），管理权限允许 deleted。reorder 为 true 时按输入顺序排列收藏。整批原子提交 |
| `preview_trash` | 管理权限，传 id 获取资源和含子项版本的 targets |
| `purge_resources` | 单独授权 purge，传完整 targets 及 `confirm` 值 `PURGE`。单项 `purge_resource` 仍需确认标题 |
| `list_removed`、`restore_removed` | 传资源 id 查询可恢复项。管理权限恢复时传 id、expectedRevision、key、event 和 itemId，对应查询结果中的删除类型、事件和条目 ID |
| `list_deleted_templates`、`restore_template` | 查询已删除云端模板。管理权限恢复时传 templateId 和 expectedRevision |

## 导入与导出

- 表格工具栏的「导入导出」可选择当前视图或全部记录。当前视图使用筛选后的行和可见列，单层表头且未按行分组的网格在 Excel 中保留列宽、行高和样式。整表导出包含隐藏字段和被筛掉的记录。分组、复杂表头和整表按单行表头导出，便于重新导入。
- 网格复制使用制表符分列，包含引号、制表符或换行的文本会自动加引号。导出 CSV 时，对可能被电子表格识别为公式的内容加前导单引号。Excel 导入保留原始表头，重复或空白字段名会阻止导入。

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

## MCP 与 HTTP v1 行为调整（2026-12-24）

- 两个入口共用权限、校验与审计。锁定页面拒绝正文编辑，移动资源必须指定可见的目标目录，记录详情不能通过 `trash_resource` 单独回收。
- `restore_version` 恢复内容时保留当前自动化设置和执行记录，恢复动作不触发工作流。`revoke_share` 可撤销已回收资源的分享。
- `embed_table` 接受隐式默认视图 `default`。`export_resource` 的表格导出包含计算值和可读的关联、附件及地点信息。
- 上传重试请复用原幂等键。`attachment_inventory` 包含已写入对象存储但未提交的附件，工作区同步只返回已提交的附件。工作区本地 SQL 自动建表，无需手工迁移。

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

- 在网格的文本字段中，选择「字段用途 → 迷你趋势图」。输入 2 到 2048 个数字，例如 `1，5，3，8`。支持中英文逗号、分号和空白分隔。单值、无效序列和普通文字按原文显示。双击仍编辑原文，复制和导出保留分隔符。MCP 与 HTTP v1 的 create_table、create_field、update_field 和 list_fields 共用可选的 `sparkline` 布尔配置，仅普通文本字段可开启。
- 选择单元格或矩形范围时，对应的列标题会高亮。触屏上可在网格中滑动，抵达边界后允许外层页面继续滚动。
- 工作区网格会预览单个本地图片、视频首帧或音频图标，点击打开原有附件面板。大文件、多附件、尚未下载或不支持的格式显示文件名。预览按可见区域读取，单个文件约 8 MiB、每张表约 32 MiB 的预览预算只影响内联展示。音频可在附件面板手动播放。实时公开表格不加载工作区附件。

在多维表格网格中，打开复选框字段的「显示方式」可选复选框、开关或单选标记。三种样式共用原有值，每一行独立切换。按钮列点击按钮本身运行当前记录的手动自动化。MCP 和 HTTP v1 的 create_field、update_field、list_fields 共用可选字段 `checkDisplay`，仅用于 `check` 类型，可取 `checkbox`（默认）、`switch` 或 `radio`。

在字段编辑器中选择「数字 → 数字格式」设置进度条、进度环、星级、爱心、百分比或货币。进度按 0–100 输入，评分为整数，满分可设 1–10。百分比按比率存储，0.25 显示为 25%。「文本 → 字段用途」可选只读的创建人和修改人。「高级」中的地理位置复用地图选点，按钮绑定本表已发布并启用的手动工作流。按钮限定触发行，工作流内配置的跨资源动作仍会执行。

点击表格底栏的数字列统计可查看当前筛选结果的明细或分组小计，选择合计、平均值、最小值、最大值或计数。计数和平均值跳过空值，保留零和重复值。分组后的总体按原记录计算。工作区通过视图的 stats 保存统计方式，锁定、只读、嵌入和访客页面仅在当前页面切换。

「视图样式」可创建命名列组，折叠后保留数据。条件格式支持整行或单列、文字颜色或背景色、多条件且或关系。文字与背景各自采用首条匹配规则。数字列可选择「色阶」，在当前筛选结果中按符合规则的数值从低到高着色。空值和非有限数值跳过，相同数值使用相同颜色，只有一种数值时使用中间色。例如选「文字颜色」和「涨跌幅」列，添加大于 0 为绿色、小于 0 为红色两条规则，零值与空值保持原色。锁定保护视图配置，仍可写记录。只读同时阻止从该视图编辑记录。两者都可在原处解除，作用范围仅限当前视图。记录详情支持新增、修改、删除单人备注。

公式沿用字段 ID 和受限表达式。示例使用 API 中的字段 ID，界面中可插入字段名称。

- `REGEX_EXTRACT({code}, "[0-9]+")` 提取数字，正则遵循 RE2 语法。同组还有 REGEX_MATCH 和 REGEX_REPLACE。
- `SPLIT({labels}, ",").filter(current != "").map(UPPER(current)).join(" / ")` 串联列表操作。index 从 0 开始。SLICE 的结束位置不包含在结果内。MID、FIND 从 1 开始。
- `DATE_PARSE("2026/12/22", "yyyy/MM/dd")` 按 date-fns 格式解析。TIMEZONE 和 DATE_FORMAT 接受 IANA 时区，无偏移的 ISO 时间按 UTC 解读。
- `ROLLUP({orders}, "amount", "sum")` 按关联记录聚合。目标字段支持 ID 或当前名称，优先用 ID 避免改名失效。支持 sum、avg、min、max、count、values、unique。工作流可引用该公式字段。逻辑函数含 SWITCH、COALESCE、XOR 和 ISEMPTY。

设置中的「附件管理」支持搜索、未引用筛选和跳转到引用页面。删除引用保留附件以便历史恢复。笔记与表格附件格支持拖放、粘贴及多选。图片可放大，PDF 支持搜索文本层、翻页与缩放，视频格式受浏览器解码支持限制。大附件同步自动重试并复用已上传分片。公开表单仍为每个附件字段 2 MiB，迁移 ZIP 仍受 64 MiB 总量限制。

### AI 变更记录与操作审计

侧栏底部「AI 记录」汇总已同步的 MCP/API 资源变更、本机应用的 AI 提案、当前资源中保留的自动化写入。只读、失败、拒绝、重试、未应用提案与无变更请求不显示。后续步骤失败时仍展示已经写入的部分。旧快照可能只记录日期，新快照记下各字段实际变化。自动化沿用运行记录的数量和文本长度上限。搜索覆盖已加载的变更，点击「加载更早的变更」继续查找。

在「个人设置 → 开发者 → 操作审计」查看完整调用、AI 回合和运行日志。未连接云同步时仍可看本地历史。审计和变更均只读，查看详情不会自动回滚。

部署前应用 D1 迁移 `0006_change_groups.sql`，保留原有审计数据。写操作可附加 UUID `operationGroupId`。同一密钥发起的同一次任务可复用组 ID，列表按已加载的操作合并。每次写入仍需独立 `mutationId`，组 ID 不参与幂等校验，不赋予额外权限，不构成跨请求事务。未传组 ID 的历史请求单独显示。

### MCP 工具与 POST /api/v1/{operation}

两个入口共用参数与审计。写操作携带资源 id、expectedRevision、UUID mutationId。每次新写入使用新 UUID，重试复用同一请求。

| 操作 | 权限 | 参数与结果 |
| --- | --- | --- |
| list_activity | read | 默认返回请求审计数组，可选 tool、before。传 changesOnly=true 返回实际资源变更 {items, before}，按 seq 降序，每页最多 25 项，使用返回的 before 继续，null 表示末尾。每项含 count 与可空 operation_group_id |
| activity_detail | read | 传 seq，按版本历史返回资源、记录及字段或段落前后值。重试指向原始变更 |
| create_field、update_field | manage | field 的 display 可取 progress、ring、stars、hearts，另有 ratingMax、currency、system、flowId、buttonLabel、buttonColor、buttonIcon。位置使用 location 类型与序列化的 Place |
| query_records | read | 可选 stats 将数字字段 ID 映射到 sum、avg、min、max 或 count。响应 stats 使用同一字段 ID 返回字符串结果。按筛选后的全部记录计算，再分页。空集的合计与计数为 "0"，平均值和极值为空字符串 |
| create_view、update_view | manage | view 中保存 locked、readOnly、columnGroups、widths、stats 和 highlights。widths 将字段 ID 映射到像素宽度，省略某个字段即可恢复其默认宽度。每条规则含 conditions、color，可选 any、目标列 target 和 mode（text、background 或 scale，省略时为 background）。scale 必须指定数字字段 target |
| comment_record | edit | recordId 和 text 新增备注，带 commentId 修改，带 commentId 和 remove=true 删除。read_record 返回 row.comments |
| run_workflow | publish | flowId 和可选 recordId。省略记录 ID 仍按整表运行 |
| attachment_inventory | read | offset、limit、unused，返回文件元数据和引用资源 refs |
| upload_attachment_part | edit | data 是纯 Base64，单片至多 4194304 字符，非末片不能有填充。partId 使用 digest(data)，即对 JSON 字符串的 UTF-8 字节求 SHA-256，结果为小写十六进制。暂存不增加资源版本 |
| complete_attachment | edit | parts 按顺序列出 partId。assetId 为拼接后整个 Base64 字符串的 digest。传 name、type，表格同时传 recordId 和 fieldId。校验后一次写入引用和历史 |
| download_attachment | read | id 与 assetId 必须对应有效引用。小文件返回原数据，大文件先返回 parts，再以从零开始的 part 序号读取 data |

## Luma AI 与外部数据

直接提问即可。输入框左侧的 + 可选一次性动作，@ 添加上下文，顶部设置按钮管理模型。消息下方可复制、重新生成、编辑重发或查看来源与耗时。只引用当前笔记时，可以直接说「追加一条待办」「改写选区」「生成标题」。自动识别只生成预览，需确认才写入。模型未返回有效的变更结构时按对话处理。填列、公式和工作流等仍从 + 或编辑器入口发起。

登录态的 `POST /api/ai/chat` 可带 `proposal`（append、replace、title）。该参数仅请求候选文本。OpenAI 兼容模型需支持工具调用，Workers AI 使用结构化文本约定。SSE 仍返回 text、done 或 error。MCP 和 HTTP v1 的业务写入继续共用 insert_block、update_block、update_resource 等操作及其权限、版本与幂等校验。聊天和模型设置不开放给业务令牌。

登录后在「个人设置 → AI → 模型与权限」选择默认服务并测试连接。模型调用按 UTC 日计数，默认每天 50 次，连接测试和工作流摘要也计入。Worker 使用 `AI` 绑定。用 `pnpm preview:worker --port 8788` 连接真实 Workers AI，需先登录 Wrangler。即使在本地调用也可能计费。使用 `--local` 进行不访问远程绑定的回归。可用 `LUMA_AI_MODELS` 指定逗号分隔的 Workers AI 模型 ID，默认 `@cf/deepseek-ai/deepseek-v4.1-flash-1214`。OpenAI 兼容服务的 Base URL 必须与 `LUMA_AI_BASES` 中某个 HTTPS 地址精确匹配，默认包含 OpenAI、DeepSeek 和 OpenRouter。凭据只通过登录后的账号接口设置，保存在工作区 Durable Object 的 SQLite 中。请只授权你信任的服务。

用 ⌘J 或 Ctrl+J 打开面板。也可以选中文字后点 AI、输入 /ai、从搜索进入「问 AI」。手机端从底部导航栏中间的 AI 按钮打开，桌面端从页面右上角打开。面板随当前视图和网格选区更新，保留输入的问题。筛选掉的记录与隐藏列不进入当前视图引用。点发送即向所选模型提交问题、引用和会话摘录。引用笔记时也会包含嵌入表格的可见字段和最多 8 行样例，选区模式只引用选中文本。同一会话按约 6,500 字符的预算携带近期问答和操作结果，每份笔记取前 18,000 字符，表格最多取 50 行（优先包含选区，按视图顺序排列），填充列在有选区时只处理选中的目标单元格，单元格取前 300 字符。@ 可选页面、工作区目录的前 100 项和本地附件。附件最多 3 个，每个 8 MB，提取前 16,000 字符，PDF 最多读取前 25 页文本。请求总长上限 48,000 字符。

对话和内置操作记录保存在当前浏览器按工作区隔离的 IndexedDB。开启云同步后，Cloudflare Agents 按用户在 Durable Object SQLite 中保存最近 100 轮问题、截断回答、来源标题和状态，审批内容与撤销快照只在发起设备可执行。设置中清空历史会同时清空当前已连接的云端会话。清空历史不删除已写入的版本、MCP/API 审计和自动化执行记录。权限偏好只控制本机面板。默认只在写入时显示审批，另可选择只读、自动追加或自动执行。自动执行仅对当前页明确要求的普通新增、更新和追加生效。删除、跨页和结构变更仍需审批。自动追加仅用于明确选择追加且没有启用工作流的笔记。公式提案存为草稿，在自动化中确认建列。公式编辑器内生成的表达式直接进入编辑器预览，仍需应用并保存字段。工作流提案一律停用，模拟并确认后才能发布。

### AI 工作区操作

聊天面板将每轮请求交给 agent-runtime。agent-context 确定当前页、显式引用、选区、嵌入及可见范围。agentCatalog 提供工具排序、快捷命令、步骤引用和权限判断。agent-executor 负责发现、预检、执行、记录进度和安全撤销。多目标请求交给模型规划。保留无需调用模型的明确页面转换和格式整理快捷操作。

例如「创建项目表，包含事项和完成两列，再录入设计、开发、验收」可以在创建时指定字段，三次新增依次使用上一步的版本。工具参数中 $1.id 表示第一个步骤返回的资源 ID，$2.revision 表示第二步返回的修订号。只在 id、parent 和 expectedRevision 绑定。每一步有独立的 mutationId，整组共用 operationGroupId。逐步提交，失败时已完成的写入仍保留。在发起任务的浏览器点「继续执行」从失败步骤重试，关闭或清除会话前请先核对结果。资源版本冲突需要重新读取并规划。

在多维表格中可要求「创建每天 9 点按进度字段总结到简报列的助手草稿」。复用 draft_workflow、AI 动作和已有手动或每日触发器，支持指定名称、指令、输入字段和输出字段，需另行模拟并确认发布。后台规划沿用只读快照，定时执行限已发布的工作流。不会在后台自动批准聊天工具。

`pnpm typecheck` 同时运行离线 Agent 检查。用 `pnpm test:coverage` 验证真实本地 Worker 的执行、故障恢复与跨入口读回。可选 `node scripts/eval-agent.mjs` 使用环境变量 LUMA_API_TOKEN 通过正式服务的 ai_suggest 评测 10 个合成请求的工具选择，每次消耗一次模型请求，只评测选择，不执行生成的操作。该命令不在自动构建中运行。

在已登录并开启同步的完整工作区，AI 可以按名称搜索 MCP 和 HTTP v1 共用的操作目录。通过所有者会话访问 `GET /api/ai/tools` 和 `GET /api/ai/tools/:operation`，无需给模型提供 MCP 密钥。按问题对完整目录排序，突出前 8 项，按需获取参数契约。每次最多审批 5 个有序步骤，管理、删除、分享、批量等敏感操作单独确认。选区、嵌入表、受限视图和本地工作区沿用范围内的工具。

`POST /api/ai/tools/:operation` 用 `preview=true` 校验 args，执行需提供 mode、scope、confirmed 和 args，管理、分享、发布和永久删除还需 confirmName 匹配操作名。Ask 只读，Plan 禁止执行。结果在回执中最多显示 12000 个字符，原始结果不会自动回传模型。云端新建笔记、表格及仅对新资源进行支持的后续增改，可按最终版本确认移至回收站。其他操作的恢复能力取决于各自的版本历史。

MCP 的 `transform_page` 与 `POST /api/v1/transform_page` 需要 edit 权限、id、expectedRevision、mutationId 和 format。format 取 `format` 或 `tasks` 时整理原笔记段落和待办，取 `table` 或 `note` 时在同一目录创建新页面并保留来源，返回 pageId。普通笔记按段落、列表或制表符及竖线分隔的文本提取记录，附件等非文本内容保留在原笔记。表格转笔记按全部字段输出文本。

用 @ 选择页面，或选择工作区目录让模型检索前 100 项并按需读取。默认 Agent 准备修改，Ask 只读，Plan 先出方案，切换到 Agent 再确认修改。登录并开启同步后，多来源或工作区目录的 Plan 交给 Cloudflare Workflows 只读处理。普通对话每轮最多 8 次模型请求，分别计入配额。多页整理可一次预览和确认，启用工作流的资源需分开操作。AI Elements 审批卡可选择目标表、修改待填值、确认或取消。表格新增写入原生字段。同主字段或链接会提示跳过、仍然新增或更新唯一匹配的可见记录。「改为纯多维表格」复用嵌入原表，预览改名和目录调整。含其他正文、引用或受保护设置的原笔记会保留。写入后可定位，当前面板保留最近 20 组无工作流操作的撤销快照，版本变化后拒绝覆盖。跨资源提交在本机使用一个 IndexedDB 事务，云端沿用逐资源同步。

登录态 `POST /api/ai/chat` 支持 `proposal=workspace`，只返回提案，不授予模型写权限。登录会话通过 `/api/ai/session` 管理历史，通过 `/api/ai/plan` 启动、查询或终止只读规划。OpenAI 兼容服务使用 Vercel AI SDK ToolLoopAgent 分操作提供工具，Workers AI 绑定使用同一结构的 JSON。MCP 与 HTTP v1 继续使用现有注册表。读取与查询使用 `list_blocks`、`query_records`，笔记操作使用 `create_note`、`insert_block`、`replace_note_text`、`update_resource`、`trash_resource`，表格操作使用 `batch_records`、`create_field`、`update_field`、`update_view`。外部调用仍需对应授权、修订号与 mutationId，聊天审批不会代替接口鉴权。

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

### 从两边编辑跨表关联

先在任务表建立「所属项目」关联字段，目标表选项目表。再在项目表建立「任务」关联字段，目标表选任务表，关联方向选「反向关联 · 所属项目」。在项目的网格或记录详情中勾选任务并保存，变更会记入任务表历史。已有单选关联改派前需确认。旧反向字段可直接使用，无需迁移。

字段设置中可选候选视图和辅助显示字段。搜索匹配主字段和辅助字段。已关联但不在视图内的记录仍可解除关联。视图删除后需重新选择范围。候选范围只控制选择器展示，不提供访问控制。不限视图时，在搜索框输入新主字段值即可立即创建目标记录并选中。新记录独立保存，关闭选择器不会撤销创建，点「保存关联」写入关系。

MCP 与 HTTP v1 共用以下操作。

- 用 create_field 或 update_field 传入 relation 字段，可选 candidateView（目标视图 ID）和 candidateLabel（目标辅助字段 ID）。通过 list_fields 读取配置，query_records 按目标表和 viewId 查询候选。用 batch_records 新建目标记录。
- 正向用 set_links。反向用 set_inverse_links，id 和 expectedRevision 指向来源表，fieldId 为正向关联字段，targetRecordId 为目标记录，sourceIds 为完整来源记录 ID 列表（最多 200 个，空数组解除全部）。需要 edit 和唯一 mutationId。单选改派需显式传 allowReassign 为 true。操作原子写入来源表，保留多选中其他目标。

### 记录模板与重复创建

打开记录详情，选择「存为记录模板」。可以保留详情正文，或只保存字段，还可以指定哪些日期字段始终使用创建当天。已保存的记录模板属于当前表，随表同步和备份。整页模板仍按「从模板创建」一节的方式管理。

- 在表格工具栏点「记录模板」选择模板或空白记录。点模板右侧的设置图标可重命名、删除、指定全表默认或当前视图默认。视图默认优先。表单、批量导入和普通 API 新建不自动套用模板。
- 通过记录详情再次保存，可选择更新已有模板。新记录拥有独立的正文和块 ID，引用来源记录的嵌入块改为引用新记录，其他嵌入和附件继续引用原资源。公式、系统值、反向关联及备注不复制。
- 开启云同步后，在模板设置点「定时创建」，选每天、每周或每月，设置时间和时区，再点「启用定时创建」。没有指定日期的月份会跳过，同一模板在同一当地日期最多执行一次。隐藏在回收站中的表格或关闭详情正文的含正文模板会跳过本次执行。更新内容和删除模板前需先停止计划。

MCP 与 HTTP v1 的记录模板操作均以表 ID 为 id，写入需 expectedRevision 和 mutationId。每表最多 100 个模板。

| 操作 | 授权 | 参数 |
|---|---|---|
| list_record_templates | read | 返回模板快照、默认设置和表版本 |
| save_record_template | manage | recordId、title，可选 includeBody、dateFields 和覆盖更新的 templateId |
| rename_record_template | manage | templateId、title |
| default_record_template | manage | templateId，传 null 取消，指定 viewId 时只改该视图 |
| delete_record_template | manage | templateId，关联的默认配置一并删除 |
| apply_record_template | edit | templateId，可选 cells 覆盖普通字段、today 指定日期，省略时按 UTC 计算 |
| schedule_record_template | publish | templateId、schedule，计划含 zone、hour、minute，可选 weekday（0 至 6，周日为 0）或 monthday（1 至 31），传 null 停止 |

运行 LUMA_REPEAT_ALARM=1 pnpm test:operations 可在本地 Worker 等待一次实际定时创建。该测试使用独立的临时工作区。

### 树形记录与子记录汇总

在未分组的表格视图中打开「视图样式 → 树形记录」。每个视图独立选择平铺或树形，同一表内共享父子关系。点行号可新建子记录、缩进、提升一级或移至顶层。把行号拖到目标行可更换父记录。详情中可修改父记录、打开父记录和直接子记录。删除记录时，其子记录自动提升到最近保留的祖先。回收站恢复时保留仍然有效的父级。

搜索和筛选保留命中记录的祖先。展开和折叠只影响当前展示。默认显示所有后代的数量，也可在视图样式中选择数值或公式字段，对整棵子树中的末级记录求和或计算平均值，跳过空白和非数值。汇总不随折叠或筛选改变。

- MCP、HTTP v1 的 create_child_record 和 set_record_parent 均需 edit、表 id、expectedRevision 和 mutationId。前者传 parentId 和 cells，后者传 recordId 和 parentId，父级为 null 时移至顶层。
- create_view 和 update_view 支持 tree、treeMetric、treeAverage。query_records 按树形视图返回含父级上下文的记录及当前页 treeStats，read_record 可查看行的 parentId。

### 字段校验与合并重复记录

在字段编辑器的「字段校验」设置约束。已有记录必须先符合新规则。支持普通文本、网址、数值、日期、单选、多选和复选框。必填的复选框必须勾选。新增行时如果默认值未满足约束，会打开填写窗口。批量写入中任一条校验失败，整批拒绝。

- create_field 和 update_field 可传 constraints。required 控制必填，when 的 field 和 equals 指定另一字段等于给定显示值时必填。unique 对去除首尾空白后的非空值查重，区分大小写，按 Unicode NFC 规范化。多选忽略选项顺序。min 和 max 约束数值，minLength 和 maxLength 约束字符数，pattern 使用 RE2JS 全串匹配，最长 256 个字符。
- 点「查找重复值」查看重复组，选择主记录，确认冲突和关联资源后合并。普通字段先补空值，冲突时保留主记录中的值。多选、附件、多条关联去重合并，单选关联发生冲突时保留主记录的关联。追加详情正文和备注，更新指向被合并行的记录关联、笔记嵌入和提醒。确认前请核对冲突字段。跨资源修改各自保留历史。
- find_duplicate_records 使用表 id、fieldId、offset 和 limit 分页，返回重复组和记录 ID。preview_record_merge 传 id、fieldId、keepId、removeIds，返回冲突字段、关联资源 ID 与 token。merge_records 需 manage、原预览参数、token、expectedRevision、mutationId。每次最多合并 200 条到主记录，相关资源变化后请重新预览。

## 页面与正文块

- 普通笔记可以作为父页面。在侧栏菜单里选择「新建子页面」，或在正文输入 `/subpage`。页面菜单提供侧边预览、新标签页、图标、四款渐变封面、全宽和锁定。锁定防止编辑器误改，工作区权限保持不变。
- 块菜单的「转为子页面」会把正文块移入新页面，原位置留下页面引用。在父页面下方点击「转为正文块」并确认，子页内容会并入原位置，没有引用时追加到末尾。原页进入回收站，仍有下级内容时须先移出。
- 在普通笔记顶层正文块菜单复制块链接，粘贴到笔记中生成动态引用。原块菜单可以反查引用页。转为同步块后可编辑源内容，解除同步会保留独立副本。源块被删除时显示引用不可用。
- 将块拖到另一块左侧或右侧的中段即可并排。工具栏「多选块」可勾选不连续的块，批量复制、删除、移到开头或末尾，把二至四块并排或取消分栏。窄屏按栏顺序阅读。
- 输入 `/math` 写 LaTeX 公式，`/toc` 跟踪正文标题，`/bookmark` 或 `/embed` 插入 HTTP(S) 链接。点击「加载网页」后才访问嵌入内容。第三方禁止嵌入时可以打开原链接。图片设置支持对齐、10% 至 100% 宽度、说明和保留原位置替换文件。
- `/date` 插入日期，点击「添加提醒」后收件箱单独管理这条提醒。改动日期块不会改动已有提醒。`/button` 绑定当前笔记启用的手动工作流，点击并确认后运行。公开快照仅显示文本。

### MCP 与 HTTP v1

所有操作共用注册表，写入沿用 mutationId 和 expectedRevision。创建子页面用 create_note 的 parent。set_page_style 增量更新 style。block_to_page 接收 blockId，page_to_blocks 另需 manage 权限、childId 和 childRevision。list_blocks 返回块标识和页面设置。insert_block_reference 传 target、sourceBlock 和 synced，list_block_references 按源页及 blockId 反查，update_block 修改源块，detach_block_reference 以 sourceRevision 校验独立副本的来源。

MCP 的 `embed_table` 和 `POST /api/v1/embed_table` 共用 edit 权限。传入笔记 id、expectedRevision、mutationId 和原表 tableId。可选 viewId 指定已有视图，省略时使用首个视图。可选 index 是从 0 开始的顶层块位置，默认追加。返回笔记 id、revision、blockId、tableId 及可用的 viewId。仅写入动态引用，不复制记录或新增公开授权。

write_note_widget 接收 widget，kind 支持 math、toc、date、button、bookmark 和 embed，更新时传 blockId。提醒和手动运行分别调用 change_reminder 和 run_workflow。set_image_style 按 blockId 设置 style 的 align、width、caption。upload_attachment 或 complete_attachment 指定 replaceBlockId 时原位替换。batch_blocks 对 blockIds 按文档顺序执行 duplicate、delete、top、bottom、columns 或 unstack，一次写入一个版本。

## 记录详情布局

打开一条记录，点击「详情布局」。相同分区名的字段排在一起，分区可以默认收起。置顶字段优先显示，隐藏空值后可以临时展开补录。选择双栏时，窄屏自动改成单栏。关联字段勾选「关联表格」后会列出关联记录，点击主字段打开目标详情。表级默认打开方式可设为居中弹窗、侧边或全屏，查看时也可以临时切换。

MCP 和 HTTP v1 的 list_fields 返回 detailLayout。用 set_detail_layout 提交 layout、id、expectedRevision 和 mutationId，需要 manage 权限。布局按字段 ID 保存，包含 mode、columns、hideEmpty、fields 和 collapsed。fields 中每项包含 id、section、pinned 和 related。默认使用单栏居中弹窗。

## 图表与仪表盘

新建视图时可以选择「图表」或「仪表盘」。后者把同一张表的多个图表放在一起，最多 20 张。点击图形、榜单或透视表的数值查看明细，点击记录打开详情。选择「联动筛选」让其他图表一起缩小范围，顶部可以逐项移除条件。联动条件临时生效。笔记中通过「多维表格」选择相应视图即可嵌入。

图表设置支持指标卡、柱状图、条形图、折线图、面积图、饼图、环形图、透视表、透视图和排行榜。日期可按日、周一开始的周、月、季度和年分组。数值聚合忽略空值，去重计数忽略空字符串。透视表合计从全部筛选结果计算，显示前几组不会改变总计。占比图按可见分组计算，要求非负且合计大于零。

透视表按需加载 VTable PivotTable，冻结行标题，列宽随内容调整。每页最多显示 60 行、20 列。点击交点或行合计可查看来源记录，键盘聚焦后按 Enter 也可打开。合计跨页计算。已有视图无需迁移，访客实时分享仍仅提供获准的网格视图。

选择「透视图」可在每个交点显示同一比例的柱形图。每页最多 12 行、8 列，悬停查看行、列和数值，点击下钻。空指标显示为破折号。通过 MCP 或 HTTP v1 设置 charts 中的 type 为 pivotChart，分组、拆分、筛选和指标参数与 pivot 相同。数值透视表和透视图之间切换会保留列字段。

MCP 与 HTTP v1 共用 create_view 和 update_view，layout 取 chart 或 dashboard，charts 记录各图表的 id、title、type、group、aggregate 和可选 value、bucket、split、order、limit。query_chart 传表 id 和 viewId，可指定 chartId 和临时 filters。结果包含 total、count、分组、透视列与各组来源记录 ID。

## 时间线和甘特图

有日期字段的表可以新建时间线和甘特图视图。拖动任务条调整日期，拖动左右边缘调整工期，点击任务条或进度设置里程碑、前置任务、颜色和进度。标题打开详情。排期设置可映射开始、结束、进度和颜色字段。只映射结束日期时开始日期跟随视图。父任务时间范围来自子任务，进度按末级任务工作日数加权。

独立甘特图可点击「导出 PNG」，导出当前时间范围和筛选、折叠后的任务，包含滚动区域外的内容。时间轴最多显示 1500 天。导出单边上限 16384 像素，总计最多 1600 万像素。超限时可切到月或季度，或先筛选任务。图片在浏览器内生成。

启用顺延后，安排任务或保存排期设置时会检查整表，前置任务结束后的下一工作日为后续任务最早开始时间。已经满足约束的任务保持原日期。直接在网格里编辑日期后点击「按依赖顺延」。默认周一到周五工作，可输入逗号分隔的日期指定节假日和调休工作日。嵌入的排期视图可查看，修改排期需打开原表。

MCP 与 HTTP v1 通过 create_view、update_view 配置 timeline 或 gantt 的 schedule。query_schedule 按 id、viewId、offset、limit 返回任务。schedule_task 接收 task 的 id、start、end 和可选 progress、predecessors、color、milestone。reschedule_tasks 重新检查依赖。写入沿用版本校验和幂等键。

## 笔记内查找和表格列操作

单击笔记页空白处或侧栏当前笔记，按 Delete 将当前笔记移到回收站。可用 Ctrl+Z（Mac 用 Cmd+Z）撤销，或在回收站恢复。编辑标题、正文、表格时保留原有按键行为，锁定笔记和工作台不响应此快捷键。MCP 和 HTTP v1 继续使用 `trash_resource` 和 `restore_resource`。

笔记或记录详情正文中按 Ctrl+F（Mac 按 Cmd+F）打开当前正文查找，再按一次选中查询词。Enter 和 Shift+Enter 跳转，Esc 退出。可编辑笔记可展开替换，锁定笔记只能查找。独立网格中使用相同快捷键逐格定位当前视图内的匹配项，不改变筛选条件。手机窄屏触控设备默认以列表打开网格视图，可在列表和网格之间切换。列表模式下查找会打开现有搜索筛选。

拖动网格表头中间改变当前视图列序，拖动边界调整宽度。隐藏列、折叠列保留位置。工作区表格右键非主字段，选择「删除字段」并确认后删除该列及数据，影响所有视图。仍被依赖的字段不能删除。可用撤销恢复。

单击当前视图或右键任意视图标签可重命名、编辑、复制、移动或删除视图。标签可拖动排序，键盘可用 Shift+F10 打开菜单。复制视图链接生成工作区地址 `#表格ID/view/视图ID`，不授予访问权限。删除需确认，记录保留。默认、锁定、只读和唯一视图禁止删除。分享页仅完整编辑模式允许重命名、创建和复制视图，不能删除或排序。

HTTP v1 和 MCP 可用 `list_views` 读取配置，`update_view` 保留 ID 更新标题，`create_view` 使用新 ID 与标题复制配置，`set_table_options.viewOrder` 传全部视图 ID 调整顺序，`delete_view` 按 ID 删除视图。

框选后在选区内右键可复制、删除多行或跨表移动，在对应列头右键可复制、删除多列。删除前确认范围，包含主字段或依赖未解除时整批取消。Delete 键只清空单元格。表格版本对比、恢复预览和记录历史按字段显示变更，敏感字段按名称及常见凭据格式遮盖。遮盖仅影响显示，历史原文仍保留。

HTTP v1 和 MCP 提供 `duplicate_records`（编辑权限，`recordIds`），以及 `duplicate_fields`、`delete_fields`（管理权限，`viewId` 和 `fieldIds`）。每批最多 500 个 ID。复制行返回 `copySources`，以新记录 ID 指向来源记录 ID。

MCP 与 HTTP v1 通过 `update_view` 的 `view.order` 字段 ID 列表保存顺序，`delete_field` 使用 `fieldId` 指定字段。两者需要管理权限、预期版本和幂等键。实时分享只有完全编辑权限能持久化拖动顺序，访客不能删列。访客的 view 操作提交全部公开字段 ID 的排列，服务端保留未公开列的位置。

悬停网格边缘的蓝点，点击加号可在相邻行或列之间插入。行插入适用于显示全部记录且未排序、未分组的平面网格。插列需要字段管理权限，嵌入表格不提供此入口。直接粘贴超出可见列时，检查新增文本字段和记录数量，确认后整批保存。实时分享需完全编辑权限才能扩列。

MCP 与 HTTP v1 的 `batch_records` 插入可带 `beforeRecordId`，`create_field` 可用 `position.viewId` 和 `position.beforeFieldId` 指定插入位置。无表头粘贴可在 `preview_range` 和 `edit_range` 的 `operation` 传 `expandColumns: true`。预览返回 `addedFields` 和新列的 `newColumnIndex`，提交扩列需管理权限。未启用时保持越界拒绝。

网格工具栏的「对照阅读」打开当前筛选结果与可见列的只读快照视图。未合并且未转置时可点击首列三角展开或收起该行的可见字段。转置后每条记录占一列，字段名保持在左侧。选择一个字段可合并相邻且显示值相同的非空单元格。此操作不修改原表、排序或导出结果。工作区按浏览器和视图记住这两个选项，实时分享访客仅本次有效。

## 独立电子表格

在工作区多维表格中选择「导入导出 → 在电子表格中打开副本」。首行是可见列标题，后续为筛选和排序后的显示值。用底部加号新建工作表，使用公式栏输入公式，表头右键可设置筛选。修改只留在当前窗口，关闭时可下载、放弃或取消。工作簿不回写多维表格，不参与云同步、实时分享、MCP 或 HTTP 写入。

「保存」下载 `.luma-sheet.json`，重新进入同一入口点击「打开」可读回文件。支持多表、公式、跨表引用、行高、列宽、冻结、合并及筛选配置。撤销和重做限当前编辑会话。Excel 与 CSV 继续使用原有入口。工作簿文件最多 16 MB、100 个工作表、总计 200 万个网格位置，每表最多 50000 行和 512 列。数据交换时请保留原表，工作簿仅保存显示值和独立的电子表格公式。

## 表格选区和跨表移动

通过工具栏、字段或记录右键菜单打开选区工具。在网格内按 Ctrl 或 Cmd 加 H 查找替换。可以定位记录、按列批改、填充序列，按顺序或表头粘贴数据，复制带表头的 TSV、CSV 或 JSON。批量提交前检查预览。快速筛选只在当前界面生效。分组表格可隐藏分组字段为空的记录。看板可隐藏没有记录的列，两者使用视图设置 hideEmptyGroups。

移动记录时确认目标表与字段映射。未映射内容归入目标记录正文，已有正文随记录复制，源表历史保留。存在入站关联时先解除或调整关联。回收站可以勾选多个历史项目一并恢复。

MCP 和 HTTP v1 的 preview_range、edit_range 和 copy_range 使用 recordIds 和 fieldIds 指定顺序。写入操作 operation.kind 支持 replace、set、sequence 和 paste。preview_record_transfer 接收 id、destination、recordIds 和 mapping，transfer_records 还需预览 token、版本和幂等键。restore_removed_batch 按 targets 中的 key、id、event 批量恢复。

## 全局搜索

Ctrl 或 Cmd 加 K 打开搜索。在「范围」中指定文件夹、页面或表，限定标题、笔记正文、单元格、记录正文或附件名。常用搜索在本机按工作区保存关键词、范围、类型与排序。点击命中位置跳转到正文块或记录。回车打开表格，记录正文命中则直接打开对应详情。仅检索附件名，文件内容不参与搜索。

MCP 与 HTTP v1 的 search_resources 接收 query 和可选的 within、area、kind、favorite。area 支持 all、title、body、cell、detail、attachment。每个结果的 hits 最多返回 50 个位置，按来源提供 blockId、recordId 和 fieldId。接口基于存储值，浏览器还索引表格的显示值。

## 迁移与再次导入

Notion 的 Markdown 和 CSV 放在同一导出包内时，匹配同名目录与页面，将其还原为父子页面。表格目录下与首列唯一标题匹配的 Markdown 或导出表内 Record details 指向的文件会成为记录正文。相对链接和可识别的 Notion 页面 ID 用于还原笔记链接和同一目标表内的记录关联。只有显示名称或混合指向多个表的列保留原文。导入前检查预览，无法唯一识别的内容需要手工核对。

再次导入同一来源时可勾选「增量导入」。按导入位置、路径和类型匹配资源，首列唯一非空值用于识别记录。保留原资源 ID，跳过相同内容和本地修改。重名、表内记录无法稳定识别、源文件删行、已有字段名称或类型变化均可能触发冲突。此时保留原数据，检查冲突列表后整理来源重试。增量更新可从版本历史恢复，撤销导入只会移走该批新建且未经修改的项目。失败后可使用当前选择重试。

MCP 与 HTTP v1 先调用 preview_import，传 files、parent 和 incremental。增量模式的 commit_import 要求同样的输入、预览返回的 batch、token 和唯一 mutationId，可用 exclude 排除资源。conflicts 列出跳过路径，items 中 revision 大于零表示更新。遇到版本冲突重新预览。请求结果丢失时用相同参数和 mutationId 重试。

## 本机保护与附件修复

- 笔记、记录正文和表格保存期间，在当前工作区的浏览器存储里暂存草稿。写入完成后清除对应草稿。意外退出后可恢复为独立副本、导出 JSON 或确认丢弃。表格草稿只恢复该表，记录正文单独保存，副本不运行原表的自动化计划。草稿受浏览器存储配额限制，超大内容或空间不足时可能无法暂存。仍有待保存内容、错误或冲突时浏览器会收到离开提示请求。
- 在「个人设置 → 存储与备份」创建本机备份或启用每日、每周检查。默认关闭。工作区打开期间检查是否到期，错过时下次打开补做。手动和自动快照合计保留最新五份，可预览、下载和删除。账号空间可下载后切到本地空间恢复。清除站点或账号本地数据会同时清除该空间的快照，请将重要备份下载到独立位置。
- 通过「附件管理」检查缺少文件的引用。从云端补回或选择原文件，校验一致才会放回。同步遇到问题时查看「云同步」中的待发送数和状态。可以立即重试，登录失效时重新登录。表格冲突可以保留两份再继续。删除的表格字段、记录、视图等可在表内回收站按历史事件恢复。
- MCP 与 HTTP v1 的 attachment_inventory 会标出 missing。对已有引用补传时，upload_attachment 或 complete_attachment 指定 repairAssetId、原资源版本和幂等键，文件 ID 必须与原引用相同，补传不增加重复引用。浏览器草稿、自动备份策略和本机快照仅属于该浏览器的对应空间，业务密钥无法访问。

### 多维表格列宽

右键表头或双击表头右边界，按当前视图数据调整列宽。选区跨越多列时，可对选区内的列一起执行。手机切换到网格后长按表头。精确输入范围为 64 至 2000 像素。视图设置提供所有列自适应、均分列宽、适应窗口宽度和恢复默认列宽。操作只影响当前视图的可见列。最小宽度之和超出窗口时保留横向滚动。

按内容调整使用 VTable 的列宽计算逻辑，分批测量当前网格中的格式化值和表头，按字段类型限制宽度。一次操作保存一次，新增或编辑内容不会自动改变结果。升级 VTable 时请运行 tests/column-widths.spec.ts 核对内部测量接口和双击行为。

MCP 和 HTTP v1 共用 list_views、update_view。读取完整视图后保留其他设置及隐藏列的宽度，将调整后的像素值合并到 view.widths，使用当前版本和唯一 mutationId 一次提交。客户端负责字体与可用窗口宽度的测量。

### 选项自动配色

新增单选或多选选项时，系统优先识别常见状态和优先级，普通分类从 16 色中优先选择与已有颜色差异较大的未用色，再按 OKLCH 扩展。不同字段独立分配。手动颜色、已有重复色和历史十色回退保持不变。CSV、Excel 追加到已有选项字段时，新值和导入的记录一起保存。新建表格导入沿用原来的字段类型推断。

MCP 和 HTTP v1 的 create_table、create_field、update_field 共用选项配色规则。更新字段时发送完整字段定义，保留 optionIds，重命名或重排后可省略 colors 以沿用原色。未传 ID 时按同名匹配。手动指定颜色使用与 options 顺序一致的六位十六进制颜色数组。通过 list_fields 读取结果。公开笔记中的嵌入表格仅输出当前可见数据用到的选项名称和色值。

## 股票题材与关联清单

[迁移与接口说明](docs/stock-directory.md)。MCP 和 HTTP v1 的 `set_directory` 可显式传 `keepLink: true` 保留同一来源的协作链接与标注，旧地址持有者同步获得新权限。导入后默认显示「标签」「股票」两列，另有股票库和隐藏的别名字段。同步后在「分享 → 关联清单 · 协作与 API」配置链接。原有只读快照保持独立。只读 JSON 和协作地址使用不同令牌，请勿把协作地址作为公开数据源。

### 通用实时表格

同步表格后打开「分享 → 实时表格 · 协作与 API」。支持免登录查看、直接编辑和完全编辑，另可开启记录、键值映射或 CSV 只读接口。[公开范围、接口契约与旧清单迁移](docs/stock-directory.md#单表实时协作)。原有快照和关联清单不会自动升级。


### 文件夹三视图与笔记地图

点击目录箭头展开，点击文件夹名称在列表、卡片和白板之间切换。悬浮或右键可直达白板。全局笔记地图入口为 `#/note-map`。拖动卡片只改布局，移动资源需单独操作。

MCP 与 HTTP v1 共用 `ensure_note_map`，提供 UUID `mutationId` 和可选 `folderId`，省略文件夹即全局。用返回的 ID 调用 `list_blocks` 读取 `pageStyle.noteMap` 和版本，再以 `set_page_style` 提交 `id`、`expectedRevision`、新 `mutationId` 和 `style.noteMap`。真实移动使用 `update_resource`。详见[白板架构与设计](docs/note-map.md)。

## 多维表格状态与选项

新建字段或编辑单选字段时选择「状态」，可给每个选项指定未开始、进行中或已完成分组。状态选择器按分组展示，组内遵循选项顺序。新状态字段预设灰、蓝、绿三项。改回单选保留记录、选项 ID、颜色及默认值，移除分组配置。已有字段不会批量迁移。历史内置字段 ID 为 status 的单选默认按状态展示。

MCP 与 HTTP v1 的 create_table、create_field、update_field 复用单选存储。字段 type 为 choice，statusGroups 数组与 options 一一对应，取值为 todo、doing、done。传 false 明确切回普通单选。更新字段需提供完整定义，重排时让 optionIds、options、colors、statusGroups 保持同序。筛选、看板、自动化仍按具体选项值工作。公开快照只投影可见选项的分组及颜色。

### 同页组件联动

笔记的「页面设置 → 组件联动」和工作台的「编辑布局 → 组件联动」可选择智能、自定义或关闭。默认同表视图按记录 ID 匹配。地图与表格共享 POI 编号，无坐标的记录显示横线。访客点行定位，点右侧箭头打开详情。在嵌入网格中可点编号定位。手机直接拖动地图，图外滑动正文。

MCP 和 HTTP v1 均可通过 `set_page_style` 写入 `style.linkage`，工作台随完整的 `style.board.linkage` 保存。通过 `read_resource` 回读。模式 `mode` 支持 auto、custom、off，`rules` 最多 64 项。自定义规则的 source、target 为笔记块或工作台组件 ID，action 取 select、filter、navigate，both 和 scroll 为布尔值。跨表等值匹配同时提供 sourceField 与 targetField，忽略空值。笔记分享仅按已公开投影建立关系，不发布原始匹配键。选区和临时筛选留在当前页面。

`embed_table` 可传 replaceBlockId 原位替换顶层表格引用并保留块 ID，不能同时传 index。替换会使用指定的原表视图，旧块局部视图不沿用。写入仍需 edit 权限、expectedRevision 和唯一 mutationId。

### 地图绘制、空间分析和路线

笔记地图和多维表格地图共用绘制工具。选择「添加地点」可标点和移动图钉。折线和测距可点末端完成，多边形点起点闭合。选中图形后在「属性」里修改样式、编辑节点或查看区域内地点。测距不写入。图层锁用于防误编辑，权限仍由笔记、表和视图控制。地图隐藏图层不会在该地图的分享投影中出现，独立分享的表格按各自视图授权。

「地图操作 → 导入地点」或表格地图的「导入地点」支持 CSV、XLSX、GeoJSON、KML 和 GPX。工具栏从当前筛选可见集合导出。GeoJSON 保留几何和扩展属性，导入时按当前地图重新生成 ID，归入默认图层。KML 和 GPX 用于几何交换，圆导出为圆心，GPX 以轨迹表示边界，不保证保留样式、面语义或路线属性。

MCP、HTTP v1 和已连接工作区的 AI 共用操作目录。

- 用 `list_maps` 查笔记地图，在 `add_place`、`update_place`、`import_places` 的地点参数中传 WGS84 的 lat、lng 和可选 geometry。GeoJSON 使用 [经度, 纬度]，支持 Point、LineString、Polygon、MultiLineString、MultiPolygon。圆用 radius（米），文字用 label，样式可用 color、weight、opacity、dashed、icon、layerId。普通地点只需原字段。每张地图最多 1000 个对象。
- `set_map_cluster` 接受 cluster 和可选的完整 layers 列表（最多 64 层，每项包含 id、title、color，可选 hidden、locked）。表格的地理位置字段沿用记录操作，图层存入地图视图的 map.layers。写入照常携带 expectedRevision 和唯一 mutationId。
- `analyze_map` 接受带 id 的 places 和可选 featureId，返回 GeoJSON collection 及所选对象的 metrics（km 或 squareMeters 和 inside）。无需访问外部服务。
- `plan_route` 仅在用户同意后传 consent=true、2 至 20 个有序 stops 和 mode（auto、pedestrian、bicycle）。返回 geometry 和 route，包含 stops、km 和 seconds。需另行保存才写入。访客仅收到已发布的路径几何，不下发原始途经点清单。
- 点击「规划」会把所选坐标和方式发送给 Valhalla。默认使用[公共演示服务](https://github.com/valhalla/valhalla#demo-server)，有频率和路线长度限制，禁止批处理。生产规模使用请在 Cloudflare 配置浏览器构建变量 `VITE_VALHALLA_URL` 和 Worker 变量 `LUMA_VALHALLA_URL` 为自建服务的完整 /route 地址，允许浏览器跨域 POST 及 X-Client-Id。浏览器变量不能包含密钥。服务失败或路径超出单图形限制时不会以直线代替道路。
## 全部笔记：Note Base、属性、标签和保存视图

笔记始终是一个独立 Resource。普通笔记标题下有可折叠的「笔记属性」面板；侧栏标签支持层级、创建、改名、合并及按标签查询（包含子标签）。一篇笔记可绑定多个稳定标签 ID，合并通过保留旧 ID 的重定向完成，不重写正文或批量修改历史笔记。别名和属性值进入检索；笔记引用保存目标资源 ID，在标题变更后仍能定位。锁定、回收、内部白板和记录详情笔记不可编辑属性。

在「全部笔记 → 属性管理」定义文本、数字、日期、单选、多选、复选框、列表与笔记引用属性；支持可选默认值（普通新笔记初始化，既有笔记不回填，清空后不自动恢复）。属性 ID 独立于显示名称，已有值和类型不静默转换。单选/多选可追加选项；移除属性定义保留原笔记中的历史值。桌面点击属性单元格编辑，手机由行操作或正文标题下打开底部属性表单。

命名视图保存目录及标签范围、资源类型、筛选、排序、搜索词、显示列及列宽、表格/列表/画册布局和列表/画册分组。切换不复制原笔记，所有编辑都回写原 Resource；工作区标签入口打开同一查询视图。表格沿用 CanvasGrid/VTable，列表和画册只渲染可见页，避免一次构建大量卡片。

业务契约：普通笔记 Resource 的可选 `noteMetadata` 存放类型化 properties、tagIds、aliases；工作区默认工作台 Resource 的 `noteLibraryConfig` 存放字段、标签和视图定义，不存入 PageStyle。历史旧格式只读兼容，后续修改迁出旧键，历史哈希链不改写。属性和视图使用现有版本、IndexedDB、云同步、历史、完整 JSON 备份；本地目录投影升级 v6 并增量更新元数据，服务端在 Workspace Durable Object 的 SQLite 建立可重建目录投影，一次回填并随资源修改更新；不新增 D1 数据库或周期轮询。普通 Markdown 文件交换不承诺保留 Luma 私有属性与视图，完整迁移使用 Luma 备份。私有属性不自动进入公开分享正文。老客户端应刷新到新版本。

MCP 与 HTTP API v1 共用以下操作（写入使用唯一 UUID 和当前 expectedRevision）：

| 操作 | 权限 | 参数 |
| --- | --- | --- |
| `query_note_library` | read | 可选 `viewId`、`tagId`、`within`、`query`、`offset`、`limit`；返回配置、工作台 revision、列及真实资源 ID、revision、kind、cells、metadata |
| `set_note_library` | edit | `id=luma-default-board`（未创建时先 `ensure_default_board`），`config` 包含 `fields`、`views`、可选 `tags`；标签 `nt-`、属性 `np-`、视图 `nv-` ID 稳定。标签 `parentId` 表示层级、`mergedInto` 表示旧 ID 重定向，不移除已存在标签 ID |
| `set_note_properties` | edit | 原笔记 ID，`properties` 部分映射，支持文本兼容输入或原生数值、布尔、字符串数组；null/空字符串清空，日期 YYYY-MM-DD，笔记引用为有效 Resource ID |
| `set_note_metadata` | edit | 原笔记 ID，`metadata` 包含可选 `properties` 部分映射、`tagIds`、`aliases`；未给出的部分保持不变，填空数组清除标签或别名 |

### 笔记链接与语义关系（V2）

原笔记输入 `[[` 可按标题、别名、目录路径选择笔记及目标内容块，正文内链接使用稳定的资源/块 ID；笔记底部出链/反链/未链接提及可查看来源上下文并跳转。笔记地图提供独立一至两跳语义图及手工关系，按来源和标签筛选，绝不改变目录。MCP/HTTP/AI 共享 `query_note_links`、`query_note_relationships`、`insert_note_link`、`set_note_relation`；详见 [领域契约、权限与操作参数](docs/note-links.md)。

#### 收集箱

[收集箱](docs/collection.md)（`#/collect`）支持保存链接、文字和图片，按收藏夹、星标和归档整理，转为新笔记或追加到已有笔记。原日记保留在笔记目录。

MCP / HTTP v1 / AI 操作：
- `query_daily_notes {from?,to?,offset?,limit?}`：日期范围内日记及配置版本。
- `set_daily_config {id:"luma-default-board",expectedRevision,config,mutationId}`：配置时区、目录、模板来源、速记模板及任务表字段映射。
- `ensure_daily_note {date?,mutationId}`：打开固定日期日记，不覆盖原内容。
- `quick_capture {target,variables,mutationId}`：目标 `{mode:"daily",date?,expectedRevision?}`、`{mode:"note",title,parent?}` 或 `{mode:"record",id,fieldId,expectedRevision,cells?}`；变量 `input/selection/clipboard` 为可选字符串。
- `query_tasks {filter?,offset?,limit?}`：过滤原笔记/表格任务，返回原资源及块/行 ID、版本和属性。
- `update_task {id,expectedRevision,taskId,patch,mutationId}`：原任务属性（`priority,due,start,repeat,completed`），可用 null 清除可选属性。

## Chrome 网页剪藏

[安装与 API 说明](docs/web-clipper.md)。将 `extensions/web-clipper` 作为 Chrome 已解压的 MV3 扩展加载；Luma 个人设置创建期限不超过 7 天的「网页剪藏」专用密钥，扩展仅请求当前用户指定服务来源的可选访问权限。选区或正文在当前网页客户端抽取纯文本，原网址、时间、站点和标签保留在真实笔记中；默认收件箱，可选文件夹或已有笔记，未确认请求排入本地草稿并以同 UUID 重试。同网址相同内容只复用笔记，不同内容保留草稿，明确选择原笔记后才能追加。MCP/HTTP 共用 `list_clip_targets`、`clip_web_page`；没有远端网页抓取、D1 新迁移或后台自动发送。

### 页面图标

MCP、HTTP v1 与 AI 工具共用 `set_page_style` 和 `batch_resources`。单个页面通过 `style.icon` 设置，批量使用 `patch.icons`，均需编辑权限、目标版本和幂等键。图标支持 Emoji、原有的 Lucide 短标识和 PNG/WebP 缩略图（data URL 最长 24576 字符），空字符串清除图标。新图标库在选中时将颜色和图形转成 96px 本地缩略图。批量请求中任一资源不可用、已锁定或版本冲突时整批拒绝。AI 可通过 `ai_suggest` 获取候选，需由用户确认后再提交修改。Simple Icons 品牌标志归对应所有者，使用时请遵循品牌指引，见 [图标许可](apps/web/public/icon-licenses.txt)。
