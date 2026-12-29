import { oneTimeToken } from "better-auth/plugins/one-time-token";
import { passkey } from "@better-auth/passkey";
import { oauthProvider } from "@better-auth/oauth-provider";
import { jwt } from "better-auth/plugins/jwt";
import { security, hash, event } from "./security";
import { emailOTP } from "better-auth/plugins/email-otp";
import { isAPIError } from "better-auth/api";
import { betterAuth } from "better-auth";
import { hashPassword } from "better-auth/crypto";
import { digest } from "@luma/contracts";
import { Hono, type Context } from "hono";
import { z } from "zod";
import type { Env } from "./env";
import type { Trace } from "./activity";

export type AppEnv = {
  Bindings: Env;
  Variables: {
    trace: Trace;
    session: {
      id: string;
      expires: number;
      userId: string;
      name: string;
      email: string;
    };
  };
};
type C = Context<AppEnv>;
const credentials = z.object({
  email: z.string().trim().email().max(254).toLowerCase(),
  password: z.string().min(1).max(128),
  rememberMe: z.boolean().default(true),
});
const signup = credentials.extend({
  password: z.string().min(8).max(128),
  name: z.string().trim().min(1).max(80),
});
export function auth(c: C) {
  return betterAuth({
    appName: "Luma",
    database: c.env.DB,
    secret: c.env.BETTER_AUTH_SECRET,
    baseURL: new URL(c.req.url).origin,
    telemetry: { enabled: false },
    socialProviders: c.env.GOOGLE_CLIENT_ID
      ? { google: { clientId: c.env.GOOGLE_CLIENT_ID, disableSignUp: true } }
      : {},
    account: {
      accountLinking: {
        disableImplicitLinking: true,
        allowDifferentEmails: true,
        allowUnlinkingAll: true,
      },
    },
    plugins: [
      oneTimeToken({
        storeToken: "hashed",
        expiresIn: 1,
        disableClientRequest: true,
      }),
      passkey({
        rpName: "Luma Account",
        rpID: new URL(c.req.url).hostname,
        origin: new URL(c.req.url).origin,
        authenticatorSelection: {
          residentKey: "required",
          userVerification: "required",
        },
      }),
      jwt({
        disableSettingJwtHeader: true,
        jwks: { keyPairConfig: { alg: "ES256" } },
      }),
      oauthProvider({
        loginPage: "/account",
        consentPage: "/account",
        scopes: ["openid", "email", "offline_access", "collection"],
        grantTypes: ["authorization_code", "refresh_token"],
        accessTokenExpiresIn: 900,
        refreshTokenExpiresIn: 2592000,
        refreshTokenReuseInterval: 0,
        storeTokens: { hash },
        prefix: { opaqueAccessToken: "la_", refreshToken: "lr_" },
        customTokenResponseFields: ({ user, scopes }) =>
          user && scopes.includes("email")
            ? { sub: user.id, email: user.email }
            : {},
      }),
      emailOTP({
        changeEmail: { enabled: true },
        expiresIn: 300,
        allowedAttempts: 3,
        storeOTP: "hashed",
        async sendVerificationOTP({ email, otp }) {
          if (!c.env.ACCOUNT_MAIL) throw Error("发信服务未配置");
          await c.env.ACCOUNT_MAIL.send({
            from: "account@bhwa233.com",
            to: email,
            subject: "Luma Account 登录验证码",
            text:
              "你的验证码是 " +
              otp +
              "，5 分钟内有效。请勿转发。若非本人操作，请忽略。",
          });
        },
      }),
    ],
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: 8,
    },
    session: { disableSessionRefresh: true, expiresIn: 604800 },
    logger: { disabled: true },
  });
}
export function forwardCookies(c: C, response: Response) {
  for (const value of response.headers.getSetCookie())
    c.header("Set-Cookie", value, { append: true });
}
async function mode(env: Env) {
  const member = await env.DB.prepare(
    "SELECT user_id FROM workspace_members WHERE workspace_id='personal'",
  ).first();
  if (member) return "login";
  if (
    await env.DB.prepare(
      "SELECT 1 FROM auth_upgrade UNION ALL SELECT 1 FROM user LIMIT 1",
    ).first()
  )
    return "migration";
  const r = await env.WORKSPACE.getByName("personal").fetch(
    "https://workspace/initialized",
  );
  if (!r.ok) throw Error("Workspace unavailable");
  if ((await r.json<{ initialized: boolean }>()).initialized)
    return "migration";
  // A partial restore may leave only private attachments or archives.
  return (await env.FILES.list({ limit: 1 })).objects.length
    ? "migration"
    : "register";
}
export async function limit(c: C, bucket = "") {
  const now = Date.now();
  const row = await c.env.DB.prepare(
    "INSERT INTO attempts VALUES(?,1,?) ON CONFLICT(ip) DO UPDATE SET counter=CASE WHEN until<=? THEN 1 ELSE counter+1 END,until=CASE WHEN until<=? THEN excluded.until ELSE until END RETURNING counter",
  )
    .bind(
      digest(bucket + (c.req.header("CF-Connecting-IP") ?? "local")),
      now + 60000,
      now,
      now,
    )
    .first<{ counter: number }>();
  return !row || row.counter > 10;
}
async function signIn(c: C, register: boolean) {
  if (await limit(c)) return c.json({ error: "请稍后重试" }, 429);
  const raw = await c.req.json().catch(() => null);
  const parsed = credentials.safeParse(raw);
  if (!parsed.success) return c.json({ error: "请输入有效的邮箱和密码" }, 400);
  if (register) {
    const info = signup.safeParse(raw);
    if (!info.success)
      return c.json({ error: "请填写昵称、有效邮箱和至少 8 位密码" }, 400);
    if ((await mode(c.env)) !== "register")
      return c.json({ error: "注册已关闭，请登录" }, 409);
    const id = crypto.randomUUID(),
      now = new Date().toISOString(),
      db = c.env.DB;
    const hash = await hashPassword(info.data.password);
    // Better Auth's normal sign-up is closed. D1 batches roll back the entire
    // credential and user if another registration wins the personal seat.
    try {
      await db.batch([
        db
          .prepare(
            "INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,0,?,?)",
          )
          .bind(id, info.data.name, info.data.email, now, now),
        db
          .prepare("INSERT INTO workspace_members VALUES('personal',?,'owner')")
          .bind(id),
        db
          .prepare(
            "INSERT INTO account(id,accountId,providerId,userId,password,createdAt,updatedAt) VALUES(?,?,'credential',?,?,?,?)",
          )
          .bind(crypto.randomUUID(), id, id, hash, now, now),
      ]);
    } catch (e) {
      if ((await mode(c.env)) !== "register")
        return c.json({ error: "注册已关闭，请登录" }, 409);
      throw e;
    }
  }
  const res = await auth(c).api.signInEmail({
    body: parsed.data,
    headers: c.req.raw.headers,
    asResponse: true,
  });
  if (!res.ok)
    return c.json(
      { error: register ? "管理员已创建，请重新登录" : "邮箱或密码错误" },
      401,
    );
  forwardCookies(c, res);
  const { user } = await res.json<{ user: { id: string } }>();
  await event(c, user.id, "密码登录", false);
  const mfa = !!(await c.env.DB.prepare(
    "SELECT 1 FROM identity_security WHERE user_id=? AND secret IS NOT NULL",
  )
    .bind(user.id)
    .first());
  return c.json({ ok: true, mfa });
}
async function disconnect(env: Env, id: string) {
  await env.WORKSPACE.getByName("personal").fetch(
    "https://workspace/disconnect?session=" + encodeURIComponent(id),
    { method: "POST" },
  );
}
export async function disconnectOthers(env: Env, except = "") {
  await env.WORKSPACE.getByName("personal").fetch(
    "https://workspace/disconnect?except=" + encodeURIComponent(except),
    { method: "POST" },
  );
}
export const accounts = new Hono<AppEnv>();
accounts.use("*", async (c, next) => {
  if (!c.env.BETTER_AUTH_SECRET || c.env.BETTER_AUTH_SECRET.length < 32)
    return c.json({ error: "服务端尚未配置账号认证" }, 503);
  await next();
});
accounts.get("/auth/status", async (c) => c.json({ mode: await mode(c.env) }));
accounts.post("/register", (c) => signIn(c, true));
accounts.post("/login", (c) => signIn(c, false));
accounts.use("*", async (c, next) => {
  const data = await auth(c).api.getSession({ headers: c.req.raw.headers });
  if (!data) return c.json({ error: "请登录工作区" }, 401);
  const { user, session } = data;
  const gate = await security(c, user.id, session.id);
  if (gate.disabled || gate.pending)
    return c.json({ error: "请在 Luma Account 完成两步验证" }, 401);
  const member = await c.env.DB.prepare(
    "SELECT 1 FROM workspace_members WHERE workspace_id='personal' AND user_id=? AND role='owner'",
  )
    .bind(user.id)
    .first();
  if (
    !member ||
    (c.req.header("x-luma-user") && c.req.header("x-luma-user") !== user.id)
  )
    return c.json({ error: "请重新登录" }, 401);
  c.set("session", {
    id: session.id,
    expires: session.expiresAt.getTime(),
    userId: user.id,
    name: user.name,
    email: user.email,
  });
  await next();
});
accounts.get("/account", async (c) => {
  const { name, email, userId, id } = c.get("session");
  let sessions;
  try {
    sessions = await auth(c).api.listSessions({ headers: c.req.raw.headers });
  } catch (error) {
    if (isAPIError(error) && error.body?.code === "SESSION_NOT_FRESH")
      return c.json({ error: "请重新登录" }, 403);
    throw error;
  }
  return c.json({
    name,
    email,
    userId,
    devices: sessions.map((s) => ({
      current: s.id === id,
      agent: s.userAgent,
      at: s.createdAt,
    })),
  });
});
accounts.post("/logout", async (c) => {
  const response = await auth(c).api.signOut({
    headers: c.req.raw.headers,
    asResponse: true,
  });
  if (!response.ok) return c.json({ error: "退出失败" }, 500);
  forwardCookies(c, response);
  await disconnect(c.env, c.get("session").id);
  return c.json({ ok: true });
});
accounts.post("/account/revoke", async (c) => {
  const headers = c.req.raw.headers,
    api = auth(c).api;
  await api.revokeOtherSessions({ headers });
  await disconnectOthers(c.env, c.get("session").id);
  return c.json({ ok: true });
});
accounts.post("/account/password", async (c) => {
  if (await limit(c)) return c.json({ error: "请稍后重试" }, 429);
  const data = z
    .object({
      currentPassword: z.string().min(1).max(128),
      newPassword: z.string().min(8).max(128),
    })
    .safeParse(await c.req.json().catch(() => null));
  if (!data.success) return c.json({ error: "密码长度应为 8 至 128 位" }, 400);
  const headers = c.req.raw.headers,
    api = auth(c).api;
  const response = await api.changePassword({
    headers,
    body: { ...data.data, revokeOtherSessions: true },
    asResponse: true,
  });
  if (!response.ok) return c.json({ error: "修改失败，请检查当前密码" }, 400);
  forwardCookies(c, response);
  await disconnectOthers(c.env, c.get("session").id);
  return c.json({ ok: true });
});
