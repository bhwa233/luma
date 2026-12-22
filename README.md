# Luma

单人笔记和多维表。使用 Node 22 和 pnpm 12。在仓库根目录运行 `pnpm install --frozen-lockfile` 和 `pnpm dev` 即可本地使用。数据存在当前浏览器的 IndexedDB，清理站点数据前请在设置中导出备份。导入时先核对预览，确认后替换本地工作区。

## 本地同步

1. 在 apps/worker/.dev.vars 中设置 OWNER_KEY，使用密码管理器生成独立随机长密钥。文件已忽略。
2. 运行 `pnpm build` 和 `pnpm --filter @luma/worker exec wrangler d1 migrations apply luma --local`。
3. 运行 `pnpm preview:worker --port 8788`，打开 http://localhost:8788 ，用同一密钥在各浏览器的同步设置中登录。开发服务器也可代理至 8788。

一个实例对应一个所有者。分享链接可匿名访问，撤销前持有者均能读取分享内容。在设置中创建独立令牌，通过同源 /mcp 的 Streamable HTTP 连接，使用 Authorization Bearer 请求头。客户端可列出、读取资源和新建笔记。写入重试需复用 mutationId。用完可在设置撤销。

## 验证和部署准备

- `pnpm test` 运行 UI 回归，`pnpm test:cloud` 构建并在隔离的本地 Cloudflare 模拟器验证同步、R2、分享及 MCP。可用 CHROMIUM_PATH 指定系统 Chromium。
- 发布前为每个环境单独创建 D1 和私有 R2，替换 apps/worker/wrangler.jsonc 中的占位数据库 ID 和桶名，确认 WorkspaceDO 迁移。通过 Wrangler secret put OWNER_KEY 交互设置密钥，应用远程 D1 迁移。仅使用 HTTPS。
- 本地检查可运行 `pnpm --filter @luma/worker exec wrangler deploy --dry-run`。本地数据、密钥及绑定不会自动迁移到正式环境。

## 恢复演练

在云同步设置中创建归档。归档按每 128 条操作压缩，未变的日志段在 R2 复用，附件按哈希独立保存。查看归档并下载时会核对清单、分段、附件和版本链。请定期将下载的 .luma 备份保存在独立位置。只保留 R2 中的清单无法恢复数据。

在空白浏览器配置中打开「存储与备份」，导入归档并检查预览，确认恢复后核对版本和附件。恢复后为本地模式。可连接新的空实例初始化云端。连接已有实例会提示使用该实例的数据。不要覆盖仍有未备份改动的浏览器。登录会话、MCP 令牌和公开链接不在内容备份中。
