# Luma

单人笔记和多维表。使用 Node 22 和 pnpm 12。在仓库根目录运行 `pnpm install --frozen-lockfile` 和 `pnpm dev` 即可本地使用。数据存在当前浏览器的 IndexedDB，清理站点数据前请在设置中导出备份。导入时先核对预览，确认后替换本地工作区。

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

一个实例对应一个所有者。分享链接可匿名访问，撤销前持有者均能读取分享内容。在设置中创建独立令牌，通过同源 /mcp 的 Streamable HTTP 连接，使用 Authorization Bearer 请求头。客户端可列出、读取资源和新建笔记。写入重试需复用 mutationId。用完可在设置撤销。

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
- MCP 提供 preview_formula、draft_formula、list_workflows、simulate_workflow、draft_workflow。草稿写入需要编辑授权、expectedRevision 和 mutationId。AI 客户端可以提议草稿，用户在 Luma 内确认应用公式或模拟后发布工作流。list_workflows 返回最近运行和投递状态。单个来源最多保存 100 次运行摘要，每次最多展示 100 项变化，单值截取前 500 个字符。

## 笔记地图与 POI

在笔记空行输入 `/地图` 或 `/map` 选择地图块。点击标题重命名。在搜索框输入公开地点名称并按回车，选择候选位置后点「添加地点」，填写名称和备注再保存。也可以输入 WGS84 坐标，如 `30.246, 120.142`（纬度在前），或选择「标点」后点击地图。标点模式下可拖动图钉，确认保存后生效。点击编号列表中的地点跳转，箭头在 Google 地图打开该坐标。

- 每个地图块最多 200 个地点。坐标、地址、备注随笔记保存和同步，公开分享仅显示私有地图占位。Markdown 导出包含地点明文及坐标，重新导入不会还原交互地图。完整迁移使用 Luma 备份。
- 无需地图 API 密钥。打开地图时浏览器向 OpenStreetMap 请求可视区域瓦片。地点搜索会将查询词发送给 Photon，禁止提交隐私内容。公共服务仅适合个人偶发使用，不保证可用性。网络不可用时仍可查看已保存的列表和按坐标增改地点，未提供离线底图包。
- [Photon 公共实例说明](https://github.com/komoot/photon#demo-server)和 [OSM 瓦片政策](https://operations.osmfoundation.org/policies/tiles/)限制批量请求及瓦片预下载。面向较大规模使用，请换用自托管实例。在构建 Web 前设置 VITE_PHOTON_URL 为 Photon 搜索接口、VITE_MAP_TILES 为兼容 OSM 署名的瓦片模板（含 `{z}/{x}/{y}`）。在 Worker 设置 LUMA_PHOTON_URL 供 MCP 使用。默认底图及 POI 数据来自 © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)，ODbL。
- MCP 操作面向已同步的工作区。用 list_maps 查询笔记 id 对应的地图、地点和 revision，search_places 按用户要求查询一次 POI。若没有地图，先用 create_map 追加地图，再将选定的候选地点作为 place 交给 add_place。update_place 使用 changes 部分更新，移动时同时给出 lat 和 lng。delete_place 删除指定地点。mapId 对应地图的 block_id，placeId 对应地点 id。写入需要编辑令牌、当前 expectedRevision 和 UUID mutationId，每次使用响应里的最新 revision，重复请求复用相同参数。操作可在 AI 操作记录里核对。

## 许可证

Luma 使用 [GNU Affero General Public License v3.0](./LICENSE)（AGPL-3.0-only）。第三方依赖和资源保留各自的许可证。
