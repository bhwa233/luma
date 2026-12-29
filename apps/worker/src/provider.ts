import { Hono } from "hono";
import { auth, forwardCookies, limit, type AppEnv } from "./auth";
import { security, event } from "./security";

export const provider = new Hono<AppEnv>();
const open = new Set([
  "/.well-known/openid-configuration",
  "/.well-known/oauth-authorization-server",
  "/jwks",
  "/oauth2/token",
  "/oauth2/revoke",
  "/oauth2/userinfo",
  "/passkey/generate-authenticate-options",
  "/passkey/verify-authentication",
]);
const protectedRoutes = new Set([
  "/oauth2/authorize",
  "/oauth2/consent",
  "/passkey/generate-register-options",
  "/passkey/verify-registration",
  "/passkey/delete-passkey",
  "/passkey/list-user-passkeys",
  "/get-session",
]);
provider.all("*", async (c, next) => {
  if (c.req.path === "/api/auth/status") return next();
  const path = c.req.path.slice("/api/auth".length);
  if (!open.has(path) && !protectedRoutes.has(path)) return next();
  if (!c.env.BETTER_AUTH_SECRET || c.env.BETTER_AUTH_SECRET.length < 32)
    return c.notFound();
  const url = new URL(c.req.url);
  if (
    path.startsWith("/oauth2/") &&
    url.protocol === "https:" &&
    !["account.bhwa233.com", "luma.bhwa233.com"].includes(url.hostname)
  )
    return c.notFound();
  const server = auth(c);
  if (
    path.startsWith("/passkey/") &&
    path !== "/passkey/list-user-passkeys" &&
    (await limit(c))
  )
    return c.json({ message: "请稍后重试" }, 429);
  async function handle() {
    const result = await server.handler(c.req.raw);
    if (path === "/oauth2/authorize" && result.ok) {
      const data = await result
        .clone()
        .json<{ redirect?: boolean; url?: string }>();
      if (
        data.redirect &&
        data.url &&
        (/^\/account\?/.test(data.url) ||
          data.url.startsWith("dev.bhwa.pocket:/callback?"))
      )
        return c.redirect(data.url);
    }
    return result;
  }
  if (path === "/passkey/verify-authentication") {
    const result = await handle();
    if (!result.ok) return result;
    const data = await result.json<{
      user: { id: string };
      session: { id: string };
    }>();
    forwardCookies(c, result);
    await event(c, data.user.id, "通行密钥登录", false);
    return c.json({
      session: { id: data.session.id },
      user: { id: data.user.id },
    });
  }
  if (open.has(path)) return handle();
  const current = await server.api.getSession({ headers: c.req.raw.headers });
  if (!current) {
    if (path === "/get-session") return c.json(null);
    if (path === "/oauth2/authorize") return handle();
    return c.json({ message: "请先登录" }, 401);
  }
  const { session, user } = current;
  const gate = await security(c, user.id, session.id);
  if (gate.disabled || gate.pending) {
    if (!gate.disabled && path === "/oauth2/authorize")
      return c.redirect("/account?resume=" + encodeURIComponent(url.search));
    return c.json({ message: "请先完成登录验证" }, 403);
  }
  if (path === "/get-session")
    return c.json({
      user,
      session: {
        id: session.id,
        userId: user.id,
        expiresAt: session.expiresAt,
      },
    });
  if (
    path.startsWith("/passkey/") &&
    path !== "/passkey/list-user-passkeys" &&
    !gate.fresh
  )
    return c.json({ message: "请先验证主邮箱" }, 403);
  const res = await handle();
  if (res.ok) {
    if (path === "/passkey/verify-registration")
      await event(c, user.id, "添加通行密钥");
    if (path === "/passkey/delete-passkey")
      await event(c, user.id, "移除通行密钥");
    if (path === "/oauth2/consent")
      await event(c, user.id, "处理 Pocket 授权请求", false);
  }
  return res;
});
