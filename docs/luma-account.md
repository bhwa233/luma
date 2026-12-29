# Luma Account

从个人设置打开账号中心，或访问 /account.html。原工作区所有者首次先用原密码登录，在「登录与安全」验证邮箱。之后可使用邮箱验证码，或显式绑定同邮箱的 Google 账号。Google Identity Services 使用 Web 客户端的公开 ID，需要在控制台允许 https://luma.bhwa233.com 作为 JavaScript 来源。无需将 Google 客户端密钥交给浏览器。

只有原工作区所有者能在「个人资料」为指定邮箱生成七天有效的邀请码。请私下交给该邮箱的持有人。重新生成会替换原码。受邀者使用邀请码和邮箱验证码注册，不能进入所有者的笔记、表格、密钥管理或原有同步通道。已有用户可在 Luma 的登录弹窗使用已登录的账号中心会话。受邀用户当前只开通独立的 Pocket 收集空间。

验证码由 Cloudflare ACCOUNT_MAIL 从 account@bhwa233.com 发送，同一地址一分钟一次，五分钟过期，最多三次尝试。D1 0007 只新增邀请、授权设备、轮换记录和活动表。原账号、密码和 API 密钥继续保留。可在「已授权应用」逐台撤销 Pocket，在「登录设备」退出其他浏览器。

## Pocket 接入

目前只接受第一方客户端 pocket。使用系统浏览器打开账号页，携带 client_id、state、code_challenge 和 code_challenge_method=S256。固定回调 dev.bhwa.pocket:/callback。90 秒一次性授权码，POST /api/identity/token 使用 authorization_code 和 code_verifier 交换，访问令牌 15 分钟，刷新令牌 30 天滚动有效，刷新会轮换，重放旧刷新令牌撤销该设备。断开连接使用 /api/identity/disconnect。所有 POST 均需要 X-Luma 请求头为 1。

仅允许 Bearer 访问 /api/identity/collection/ 下的 list_resources、read_resource、create_note、update_resource、upload_attachment 和 download_attachment。使用与已有 HTTP 和 MCP 对应的收集业务契约，限制到收集条目和条目直接关联的图片。原所有者使用原工作区，其他账号使用分离的 Durable Object 和 R2 前缀。登录、邀请和授权属于交互式身份操作，不提供给代理或 MCP。尚未开放第三方应用注册或 OIDC 发现。

本地回归使用 pnpm test:identity、pnpm test:accounts。生产发信需在 Cloudflare 开通并验证发送域，测试环境使用本地模拟邮件。
