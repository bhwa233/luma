import { Hono, type Context } from "hono";
import { z } from "zod";
import { collectionSchema, isClip, type Resource } from "@luma/contracts";
import { auth, forwardCookies, limit, type AppEnv } from "./auth";
import { extraTools, id } from "./operations";
import { attachments } from "./commands";
import { readPart } from "./asset-parts";
type C = Context<AppEnv>;
export const identity = new Hono<AppEnv>();
const opaque = () => crypto.randomUUID() + crypto.randomUUID();
async function hash(s: string) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(s),
  );
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}
const bad = (c: C, error = "无效请求") => c.json({ error }, 400);
const denied = (c: C) => c.json({ error: "请重新登录" }, 401);
const owner = async (c: C, uid: string) =>
  !!(await c.env.DB.prepare(
    "SELECT 1 FROM workspace_members WHERE user_id=? AND workspace_id='personal'",
  )
    .bind(uid)
    .first());
const event = (c: C, uid: string, label: string) =>
  c.env.DB.prepare("INSERT INTO identity_events VALUES(?,?,?)")
    .bind(uid, label, Date.now())
    .run();
identity.use("*", async (c, next) => {
  if (!c.env.BETTER_AUTH_SECRET || c.env.BETTER_AUTH_SECRET.length < 32)
    return c.json({ error: "认证不可用" }, 503);
  c.header("Cache-Control", "no-store");
  await next();
});
identity.post("/token", async (c) => {
  const b = await c.req.json();
  if (b.client_id !== "pocket") return denied(c);
  const db = c.env.DB,
    now = Date.now(),
    access = opaque(),
    refresh = opaque();
  let row: { user_id: string; id: string } | undefined | null;
  const values = [
    await hash(access),
    now + 900000,
    await hash(refresh),
    now,
    now + 30 * 86400000,
  ];
  if (
    b.grant_type === "authorization_code" &&
    typeof b.code === "string" &&
    /^[A-Za-z0-9_-]{43,128}$/.test(b.code_verifier)
  ) {
    row = await db
      .prepare(
        "UPDATE identity_devices SET code=NULL,access=?,access_until=?,refresh=?,used=?,expires=? WHERE code=? AND challenge=? AND expires>? RETURNING user_id,id",
      )
      .bind(...values, await hash(b.code), await hash(b.code_verifier), now)
      .first<{ user_id: string; id: string }>();
  } else if (
    b.grant_type === "refresh_token" &&
    typeof b.refresh_token === "string"
  ) {
    const old = await hash(b.refresh_token);
    const result = await db.batch([
      db
        .prepare(
          "INSERT OR IGNORE INTO identity_used SELECT refresh,id FROM identity_devices WHERE refresh=? AND expires>?",
        )
        .bind(old, now),
      db
        .prepare(
          "UPDATE identity_devices SET access=?,access_until=?,refresh=?,used=?,expires=? WHERE refresh=? AND expires>? RETURNING user_id,id",
        )
        .bind(...values, old, now),
    ]);
    row = result[1].results[0] as typeof row;
    if (!row)
      await db
        .prepare(
          "DELETE FROM identity_devices WHERE id=(SELECT device FROM identity_used WHERE token=?)",
        )
        .bind(old)
        .run();
  }
  if (!row) return denied(c);
  const user = await db
    .prepare("SELECT email FROM user WHERE id=?")
    .bind(row.user_id)
    .first();
  return c.json({
    access_token: access,
    refresh_token: refresh,
    token_type: "Bearer",
    expires_in: 900,
    scope: "collection",
    sub: row.user_id,
    device: row.id,
    email: user?.email,
  });
});
identity.post("/disconnect", async (c) => {
  const b = await c.req.json();
  if (typeof b.refresh_token !== "string") return bad(c);
  await c.env.DB.prepare("DELETE FROM identity_devices WHERE refresh=?")
    .bind(await hash(b.refresh_token))
    .run();
  return c.json({ ok: true });
});
identity.post("/collection/:op", async (c) => {
  const token = c.req.header("Authorization");
  if (!token?.startsWith("Bearer ")) return denied(c);
  const who = await c.env.DB.prepare(
    "SELECT user_id FROM identity_devices WHERE access=? AND access_until>? AND expires>?",
  )
    .bind(await hash(token.slice(7)), Date.now(), Date.now())
    .first<{ user_id: string }>();
  if (!who) return denied(c);
  return collect(c, who.user_id);
});
async function collect(c: C, uid: string) {
  const op = c.req.param("op"),
    b = await c.req.json();
  const space = (await owner(c, uid)) ? "personal" : "inbox:" + uid;
  const call = (path: string, body?: unknown) =>
    c.env.WORKSPACE.getByName(space).fetch(
      "https://workspace" + path,
      body ? { method: "POST", body: JSON.stringify(body) } : {},
    );
  if (op === "list_resources") {
    const r = await call("/list");
    if (!r.ok) return bad(c);
    return c.json(
      (await r.json<Resource[]>())
        .filter(isClip)
        .map(({ id, title, revision, collection }) => ({
          id,
          title,
          revision,
          collection,
        })),
    );
  }
  if (op === "create_note") {
    const data = z
      .strictObject({
        title: z.string().trim().min(1).max(500),
        text: z.string().max(100000),
        collection: collectionSchema,
        mutationId: z.string().uuid(),
      })
      .safeParse(b);
    if (!data.success) return bad(c);
    return call("/mcp-create", { ...data.data, channel: "api" });
  }
  if (!id.safeParse(b?.id).success) return bad(c);
  const r = await call("/item?id=" + encodeURIComponent(b.id));
  if (!r.ok) return c.notFound();
  const item = await r.json<Resource>();
  if (!isClip(item) || item.deleted) return c.notFound();
  if (op === "read_resource")
    return c.json({
      id: item.id,
      title: item.title,
      revision: item.revision,
      doc: item.doc,
      collection: item.collection,
    });
  if (op === "download_attachment") {
    const data = z
      .strictObject(extraTools.download_attachment.inputSchema)
      .safeParse(b);
    if (!data.success || !attachments(item).some((a) => a.id === b.assetId))
      return c.notFound();
    if (b.part !== undefined) {
      if (space !== "personal") return c.notFound();
      const data = await readPart(c.env, b.assetId, b.part);
      return data ? c.json({ data }) : c.notFound();
    }
    const prefix =
      space === "personal"
        ? ""
        : "spaces/" + c.env.WORKSPACE.idFromName(space).toString() + "/";
    const obj = await c.env.FILES.get(prefix + "assets/" + b.assetId);
    return obj ? c.json(await obj.json()) : c.notFound();
  }
  if (op !== "update_resource" && op !== "upload_attachment")
    return c.notFound();
  const schema =
    op === "update_resource"
      ? z.strictObject({
          id,
          expectedRevision: z.number().int().nonnegative(),
          mutationId: z.string().uuid(),
          collection: collectionSchema,
        })
      : z
          .strictObject(extraTools.upload_attachment.inputSchema)
          .pick({
            id: true,
            expectedRevision: true,
            mutationId: true,
            name: true,
            data: true,
          });
  const value = schema.safeParse(b);
  if (
    !value.success ||
    (op === "upload_attachment" &&
      !/^data:image\/(jpeg|png|webp);base64,/.test(b.data))
  )
    return bad(c);
  return call("/mcp-edit", { ...value.data, action: op, channel: "api" });
}
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
const address = z.string().trim().email().max(254).toLowerCase();
identity.post("/:action", async (c) => {
  const db = c.env.DB,
    action = c.req.param("action"),
    headers = c.req.raw.headers;
  const api = auth(c).api,
    current = await api.getSession({ headers }),
    now = Date.now();
  const b = await c.req.json();
  const uid = current?.user.id;
  const admin = !!uid && (await owner(c, uid));
  if (action === "status") {
    const nonce = opaque();
    setCookie(c, "la_nonce", nonce, {
      path: "/api/identity",
      secure: new URL(c.req.url).protocol === "https:",
      sameSite: "Strict",
      httpOnly: true,
      maxAge: 300,
    });
    const google = c.env.GOOGLE_CLIENT_ID;
    if (!current) return c.json({ google, nonce });
    const [devices, sessions, events, providers] = await db.batch([
      db
        .prepare(
          "SELECT id,used FROM identity_devices WHERE user_id=? AND expires>? AND access IS NOT NULL ORDER BY used DESC",
        )
        .bind(uid, now),
      db
        .prepare(
          "SELECT id,userAgent,createdAt FROM session WHERE userId=? AND datetime(expiresAt)>datetime('now') ORDER BY createdAt DESC",
        )
        .bind(uid),
      db
        .prepare(
          "SELECT label,created FROM identity_events WHERE user_id=? ORDER BY created DESC LIMIT 8",
        )
        .bind(uid),
      db.prepare("SELECT providerId FROM account WHERE userId=?").bind(uid),
    ]);
    return c.json({
      user: current.user,
      admin,
      nonce,
      google,
      linked: providers.results.some(
        (p) => (p as { providerId: string }).providerId === "google",
      ),
      devices: devices.results,
      sessions: sessions.results,
      sid: current.session.id,
      events: events.results,
    });
  }
  if (["send", "otp", "google", "invite"].includes(action) && (await limit(c)))
    return c.json({ error: "请稍后重试" }, 429);
  if (action === "google") {
    const nonce = getCookie(c, "la_nonce");
    if (!nonce || !c.env.GOOGLE_CLIENT_ID || typeof b.token !== "string")
      return bad(c);
    deleteCookie(c, "la_nonce", { path: "/api/identity" });
    const body = {
      provider: "google" as const,
      idToken: { token: b.token, nonce },
    };
    if (current && !current.user.emailVerified) return bad(c, "请先验证邮箱");
    const res = current
      ? await api.linkSocialAccount({ body, headers, asResponse: true })
      : await api.signInSocial({ body, headers, asResponse: true });
    if (!res.ok)
      return bad(
        c,
        "Google 登录失败，请先用邮箱登录并绑定同一邮箱的 Google 账号",
      );
    forwardCookies(c, res);
    if (uid) await event(c, uid, "绑定 Google");
    return c.json({ ok: true });
  }
  if (action === "send" || action === "otp" || action === "invite") {
    const parsed = address.safeParse(b.email);
    if (!parsed.success) return bad(c, "请输入有效邮箱");
    const email = parsed.data;
    if (action === "invite") {
      if (!admin) return denied(c);
      const code = crypto.randomUUID().replaceAll("-", "");
      await db
        .prepare("INSERT OR REPLACE INTO identity_invites VALUES(?,?,?)")
        .bind(email, await hash(code), now + 7 * 86400000)
        .run();
      return c.json({ code });
    }
    const user = await db
      .prepare("SELECT id,emailVerified FROM user WHERE email=?")
      .bind(email)
      .first<{ id: string; emailVerified: number }>();
    if (
      !user &&
      (typeof b.invite !== "string" ||
        !(await db
          .prepare(
            "SELECT 1 FROM identity_invites WHERE email=? AND code=? AND expires>?",
          )
          .bind(email, await hash(b.invite), now)
          .first()))
    )
      return bad(c, "首次注册需要有效的专属邀请码");
    if (user && !user.emailVerified && uid !== user.id)
      return bad(c, "请先用原 Luma 密码登录，再验证邮箱");
    if (action === "send") {
      const allowed = await db
        .prepare(
          "INSERT INTO attempts VALUES(?,1,?) ON CONFLICT(ip) DO UPDATE SET until=excluded.until WHERE attempts.until<=? RETURNING counter",
        )
        .bind("mail:" + (await hash(email)), now + 60000, now)
        .first();
      if (!allowed) return bad(c, "请等待一分钟后重试");
      try {
        const res = await api.sendVerificationOTP({
          body: { email, type: "sign-in" },
          headers,
          asResponse: true,
        });
        if (!res.ok) return bad(c, "暂时无法发送验证码");
      } catch {
        return bad(c, "邮件服务暂时不可用");
      }
      return c.json({ ok: true });
    }
    if (typeof b.otp !== "string" || !/^\d{6}$/.test(b.otp))
      return bad(c, "请输入六位验证码");
    const res = await api.signInEmailOTP({
      body: { email, otp: b.otp, name: email.split("@")[0] },
      headers,
      asResponse: true,
    });
    if (!res.ok) return bad(c, "验证码错误或已过期");
    await db
      .prepare("DELETE FROM identity_invites WHERE email=?")
      .bind(email)
      .run();
    forwardCookies(c, res);
    return c.json({ ok: true });
  }
  if (!current || !uid) return denied(c);
  if (action === "logout") {
    const res = await api.signOut({ headers, asResponse: true });
    forwardCookies(c, res);
    if (admin)
      await c.env.WORKSPACE.getByName("personal").fetch(
        "https://workspace/disconnect?session=" +
          encodeURIComponent(current.session.id),
        { method: "POST" },
      );
    return c.json({ ok: true });
  }
  if (action === "authorize") {
    if (await limit(c)) return c.json({ error: "请稍后重试" }, 429);
    if (
      b.client_id !== "pocket" ||
      typeof b.challenge !== "string" ||
      !/^[-_A-Za-z0-9]{43}$/.test(b.challenge)
    )
      return bad(c);
    const code = opaque();
    await db.batch([
      db.prepare("DELETE FROM identity_devices WHERE expires<=?").bind(now),
      db
        .prepare(
          "INSERT INTO identity_devices(id,user_id,challenge,code,expires,created) VALUES(?,?,?,?,?,?)",
        )
        .bind(
          crypto.randomUUID(),
          uid,
          b.challenge,
          await hash(code),
          now + 90000,
          now,
        ),
    ]);
    await event(c, uid, "确认 Pocket 收集箱授权");
    return c.json({ code });
  }
  if (action === "revoke" && typeof b.id === "string") {
    await db
      .prepare("DELETE FROM identity_devices WHERE id=? AND user_id=?")
      .bind(b.id, uid)
      .run();
    await event(c, uid, "撤销 Pocket 授权");
    return c.json({ ok: true });
  }
  if (
    action === "end" &&
    typeof b.id === "string" &&
    b.id !== current.session.id
  ) {
    const row = await db
      .prepare("DELETE FROM session WHERE id=? AND userId=? RETURNING id")
      .bind(b.id, uid)
      .first();
    if (row && admin)
      await c.env.WORKSPACE.getByName("personal").fetch(
        "https://workspace/disconnect?session=" + encodeURIComponent(b.id),
        { method: "POST" },
      );
    return c.json({ ok: true });
  }
  if (action === "unlink" && current.user.emailVerified) {
    const linked = await db
      .prepare("SELECT id FROM account WHERE userId=? AND providerId='google'")
      .bind(uid)
      .first<{ id: string }>();
    if (!linked) return bad(c);
    const res = await api.unlinkAccount({
      headers,
      body: { accountId: linked.id },
      asResponse: true,
    });
    if (!res.ok) return bad(c, "无法解绑，请重新验证登录");
    await event(c, uid, "解绑 Google");
    return c.json({ ok: true });
  }
  if (
    action === "profile" &&
    typeof b.name === "string" &&
    b.name.trim() &&
    b.name.length <= 60
  ) {
    await api.updateUser({ headers, body: { name: b.name.trim() } });
    await event(c, uid, "更新个人资料");
    return c.json({ ok: true });
  }
  return bad(c);
});
