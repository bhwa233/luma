# Luma Account

账号中心位于 https://account.bhwa233.com/account 。Luma 个人设置保留 /account 兼容入口和原有浏览器会话。两个域名分别使用主机专属 Cookie。工作区所有者可以从 Luma 的账号页打开独立账号中心，在确认后通过 Better Auth 的一次性凭证登录。凭证在一分钟内有效，使用固定来源和窗口传递，不能重复兑换。工作区连接仍由用户决定是否合并本地内容。

## 登录与安全

- 原所有者首次使用原密码登录，在「登录与安全」验证主邮箱。登录验证码和主邮箱复核使用不同用途，均由 Cloudflare ACCOUNT_MAIL 从 account@bhwa233.com 发送，五分钟有效，最多三次尝试。
- 绑定 Google 前验证主邮箱，选择 Google 账号并确认。允许邮箱不同，保留原用户 ID、主邮箱和个人资料。Google 身份不可重复绑定，关闭自动合并和 Google 自助注册。Google Identity Services 沿用独立项目 luma-account，登录按钮在已授权的 https://luma.bhwa233.com 来源加载。独立域名通过限定双方来源、窗口和 nonce 的弹窗返回凭证。
- 修改主邮箱需要先验证旧邮箱，再验证新邮箱。敏感操作要求当前会话在五分钟内通过主邮箱复核。头像在客户端裁切为 160 像素正方形。通行密钥按域名注册，设备须支持用户验证。
- 开启两步验证后，密码、邮箱、Google 和通行密钥登录都要完成身份验证器校验。恢复码仅显示一次，每个只能使用一次。更改两步验证设置会退出其他浏览器。密钥使用 Better Auth 对称加密保存，恢复码只保存摘要。妥善保留 BETTER_AUTH_SECRET。
- 账号中心提供登录设备、退出其他设备、已授权应用、安全活动。绑定或移除登录方式、主邮箱和两步验证变更等操作发送安全提醒。用户管理仅限工作区所有者，可生成指定邮箱的七天邀请码、禁用与恢复受邀账号。禁用会清除登录会话及 Pocket 授权。用户管理和认证接口不向业务令牌、MCP、AI 或 HTTP v1 开放。

## Pocket 授权

Better Auth OAuth Provider 的签发地址为 https://account.bhwa233.com/api/auth 。发现文档位于其下的 /.well-known/openid-configuration 和 /.well-known/oauth-authorization-server。若独立域名在当前网络不可用，Pocket 可在授权前选择 https://luma.bhwa233.com/api/auth ，后续交换、刷新和撤销均固定在所选入口。只预置公开客户端 pocket，关闭动态注册。授权通过外部浏览器、state、S256 PKCE 和固定回调 dev.bhwa.pocket:/callback 完成，使用 /oauth2/authorize、/oauth2/token、/oauth2/revoke。访问令牌有效期 15 分钟，刷新令牌 30 天并轮换。Android 使用 Keystore 保护令牌。新授权按应用撤销，旧版 /api/identity/token 仍可按设备轮换和撤销，已有连接无需迁移数据。

访问令牌仅用于 /api/identity/collection 下的六项收集操作。服务端检查授权、资源类型、附件引用与版本。所有者使用 personal，受邀者使用独立 WorkspaceDO 和 R2 前缀，不能进入所有者的笔记或多维表。同步范围由用户在 Pocket 选择。

## 构建与验证

apps/account 使用独立的 React 19、Better Auth UI 数据接口及共享 shadcn/ui 组件。编辑器继续使用 React 18。自动构建先构建 Web，再写入账号页及其独立资源。D1 0008 追加通行密钥、OIDC、授权和安全状态表，保留 0007 的旧授权表。

本地使用 pnpm test:identity、pnpm test:federation、pnpm test:account-browser 和 pnpm test:accounts。联合登录回归使用独立的本地 Worker 入口、临时签名密钥及模拟收件箱，不接触真实 Google 账号或发送外部邮件。浏览器回归使用 Chrome Stable 的独立测试配置和虚拟认证器。
