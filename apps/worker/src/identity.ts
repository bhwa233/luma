import {clipPreview} from "./clip-preview";
import { Hono, type Context } from "hono";
import { z } from "zod";
import { collectionSchema, isClip, type Clip, type Resource } from "@luma/contracts";
import {
  auth,
  disconnectOthers,
  forwardCookies,
  limit,
  type AppEnv,
} from "./auth";
import { extraTools, id } from "./operations";
import { attachments } from "./commands";
import { readPart } from "./asset-parts";
type C = Context<AppEnv>;
export const identity = new Hono<AppEnv>();
const opaque = () => crypto.randomUUID() + crypto.randomUUID();
import { security, factor, hash, event, notifyEmail } from "./security";
const bad = (c: C, error = "无效请求") => c.json({ error }, 400);
const denied = (c: C) => c.json({ error: "请重新登录" }, 401);
const owner = async (c: C, uid: string) =>
  !!(await c.env.DB.prepare(
    "SELECT 1 FROM workspace_members WHERE user_id=? AND workspace_id='personal'",
  )
    .bind(uid)
    .first());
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
  const raw = token.slice(7);
  const who = raw.startsWith("la_")
    ? await c.env.DB.prepare(
        `
    SELECT a.userId AS user_id FROM oauthAccessToken a
    INNER JOIN oauthRefreshToken r ON a.refreshId=r.id AND r.revoked IS NULL
    WHERE a.token=? AND a.clientId='pocket' AND a.revoked IS NULL AND datetime(a.expiresAt)>datetime('now')
    AND EXISTS (SELECT 1 FROM json_each(a.scopes) WHERE value='collection')
    AND NOT EXISTS(SELECT 1 FROM identity_security WHERE user_id=a.userId AND disabled=1)`,
      )
        .bind(await hash(raw.slice(3)))
        .first<{ user_id: string }>()
    : await c.env.DB.prepare(
        "SELECT user_id FROM identity_devices WHERE access=? AND access_until>? AND expires>?",
      )
        .bind(await hash(token.slice(7)), Date.now(), Date.now())
        .first<{ user_id: string }>();
  if (!who) return denied(c);
  return collect(c, who.user_id);
});
type ClipPreview = {link?:string;linkCount?:number;excerpt?:string;hasImage?:boolean};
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
    const r = await call(b?.includeLinks === true ? "/list?clipLinks=1" : "/list");
    if (!r.ok) return bad(c);
    return c.json(
      (await r.json<(Resource & ClipPreview)[]>())
        .filter((r): r is Clip & ClipPreview => isClip(r))
        .map(({ id, title, revision, collection, link, linkCount, excerpt, hasImage }) => ({
          linkCount, excerpt, hasImage,
          link,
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
  if (op === "preview") return c.json(await clipPreview(item,space,b.refresh===true));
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
          title: z.string().trim().min(1).max(500).optional(),
          collectionText: z.string().max(100000).optional(),
        })
      : z.strictObject(extraTools.upload_attachment.inputSchema).pick({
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
  const sid = current?.session.id;
  const gate =
    current && (await security(c, current.user.id, current.session.id));
  if (gate?.disabled) return denied(c);
  if (gate?.pending && action !== "logout") {
    if (current && now - current.session.createdAt.getTime() > 300000) {
      await db.prepare("DELETE FROM session WHERE id=?").bind(sid).run();
      const res = await api.signOut({ headers, asResponse: true });
      forwardCookies(c, res);
      return c.json({ expired: true });
    }
    if (action === "status") return c.json({ mfa: true });
    if (action !== "factor" || !current || (await limit(c, "factor:")))
      return denied(c);
    return factor(c, current.user, current.session.id, action, b.code);
  }
  const admin = !!uid && (await owner(c, uid));
  if (action === "handoff" || action === "redeem") {
    if (await limit(c, "sso:")) return denied(c);
    const host = new URL(c.req.url);
    if (action === "handoff") {
      if (
        !current ||
        !admin ||
        (host.protocol === "https:" && host.hostname !== "account.bhwa233.com")
      )
        return denied(c);
      return c.json(await api.generateOneTimeToken({ headers }));
    }
    if (
      typeof b.token !== "string" ||
      current ||
      (host.protocol === "https:" && host.hostname !== "luma.bhwa233.com")
    )
      return denied(c);
    const res = await api.verifyOneTimeToken({
      headers,
      body: { token: b.token },
      asResponse: true,
    });
    if (!res.ok) return denied(c);
    const session = await res.json<{
      user: { id: string };
      session: { id: string };
    }>();
    const state = await security(c, session.user.id, session.session.id);
    if (state.pending || state.disabled || !(await owner(c, session.user.id)))
      return denied(c);
    forwardCookies(c, res);
    await event(c, session.user.id, "登录 Luma 工作区", false);
    return c.json({ ok: true });
  }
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
    const [devices, sessions, events, providers, grants] = await db.batch([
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
      db
        .prepare(
          "SELECT max(unixepoch(createdAt))*1000 AS used FROM oauthRefreshToken WHERE userId=? AND clientId='pocket' AND revoked IS NULL AND datetime(expiresAt)>datetime('now')",
        )
        .bind(uid),
    ]);
    return c.json({
      user: current.user,
      admin,
      nonce,
      google,
      linked: providers.results.some(
        (p) => (p as { providerId: string }).providerId === "google",
      ),
      devices: [
        ...devices.results,
        ...((grants.results[0] as { used: number })?.used
          ? [
              {
                id: "oauth:pocket",
                used: (grants.results[0] as { used: number }).used,
              },
            ]
          : []),
      ],
      enrolled: gate?.enrolled,
      fresh: gate?.fresh,
      freshUntil: gate?.until,
      sessions: sessions.results,
      sid: current.session.id,
      events: events.results,
    });
  }
  if (
    [
      "send",
      "otp",
      "google",
      "invite",
      "proof-send",
      "proof",
      "email-send",
      "email-change",
      "enable",
      "setup",
      "disable",
      "suspend",
    ].includes(action) &&
    (await limit(
      c,
      ["invite", "suspend"].includes(action)
        ? "admin:"
        : [
              "proof-send",
              "proof",
              "email-send",
              "email-change",
              "enable",
              "setup",
              "disable",
            ].includes(action)
          ? "security:"
          : "",
    ))
  )
    return c.json({ error: "请稍后重试" }, 429);
  if (current && sid && uid) {
    const email = current.user.email;
    if (action === "proof-send" || action === "proof") {
      if (action === "proof-send") {
        if (
          !(await db
            .prepare(
              "INSERT INTO attempts VALUES(?,1,?) ON CONFLICT(ip) DO UPDATE SET until=excluded.until WHERE attempts.until<=? RETURNING counter",
            )
            .bind("proof:" + uid, now + 60000, now)
            .first())
        )
          return bad(c, "请等待一分钟后重试");
        const res = await api.sendVerificationOTP({
          headers,
          body: { email, type: "email-verification" },
          asResponse: true,
        });
        return res.ok ? c.json({ ok: true }) : bad(c, "无法发送验证码");
      }
      const res = await api.verifyEmailOTP({
        headers,
        body: { email, otp: b.otp },
        asResponse: true,
      });
      if (!res.ok) return bad(c, "验证码错误或已过期");
      await db
        .prepare(
          "INSERT INTO identity_proof(sid,email_until) VALUES(?,?) ON CONFLICT(sid) DO UPDATE SET email_until=excluded.email_until",
        )
        .bind(sid, now + 300000)
        .run();
      return c.json({ ok: true });
    }
    if (
      [
        "google",
        "unlink",
        "email-send",
        "email-change",
        "setup",
        "enable",
        "disable",
        "suspend",
      ].includes(action) &&
      !gate?.fresh
    )
      return bad(c, "请先验证主邮箱");
    if (action === "setup" || action === "enable" || action === "disable") {
      if ((action === "disable") !== gate?.enrolled) return bad(c);
      const result = await factor(c, current.user, sid, action, b.code);
      if (admin && result.ok && action !== "setup")
        await disconnectOthers(c.env, sid);
      return result;
    }
    if (action === "email-send" || action === "email-change") {
      const parsed = address.safeParse(b.email);
      if (!parsed.success || parsed.data === email)
        return bad(c, "请输入新的邮箱地址");
      const newEmail = parsed.data;
      if (action === "email-send") {
        if (
          !(await db
            .prepare(
              "INSERT INTO attempts VALUES(?,1,?) ON CONFLICT(ip) DO UPDATE SET until=excluded.until WHERE attempts.until<=? RETURNING counter",
            )
            .bind("change:" + uid, now + 60000, now)
            .first())
        )
          return bad(c, "请等待一分钟后重试");
        const res = await api.requestEmailChangeEmailOTP({
          body: { newEmail },
          headers,
          asResponse: true,
        });
        return res.ok ? c.json({ ok: true }) : bad(c, "无法发送验证码");
      }
      const res = await api.changeEmailEmailOTP({
        body: { newEmail, otp: b.otp },
        headers,
        asResponse: true,
      });
      if (!res.ok) return bad(c, "验证码无效或邮箱已被占用");
      await db.batch([
        db
          .prepare("DELETE FROM session WHERE userId=? AND id<>?")
          .bind(uid, sid),
        db
          .prepare("UPDATE identity_proof SET email_until=0 WHERE sid=?")
          .bind(sid),
      ]);
      if (admin) await disconnectOthers(c.env, sid);
      notifyEmail(c, email, "更换主邮箱");
      await event(c, uid, "更换主邮箱");
      return c.json({ ok: true });
    }
    if (action === "end-others") {
      await db
        .prepare("DELETE FROM session WHERE userId=? AND id<>?")
        .bind(uid, sid)
        .run();
      if (admin) await disconnectOthers(c.env, sid);
      await event(c, uid, "退出全部其他设备");
      return c.json({ ok: true });
    }
    if (action === "users" && admin) {
      const rows = await db
        .prepare(
          `SELECT u.id,u.name,u.email,coalesce(s.disabled,0) AS disabled FROM user u LEFT JOIN identity_security s ON s.user_id=u.id ORDER BY u.createdAt DESC`,
        )
        .all();
      return c.json(rows.results);
    }
    if (
      action === "suspend" &&
      admin &&
      typeof b.id === "string" &&
      typeof b.disabled === "boolean" &&
      b.id !== uid
    ) {
      const target = b.id;
      if (
        (await owner(c, target)) ||
        !(await db
          .prepare("SELECT id FROM user WHERE id=?")
          .bind(target)
          .first())
      )
        return bad(c);
      await db.batch([
        db
          .prepare(
            "INSERT INTO identity_security(user_id,disabled) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET disabled=excluded.disabled",
          )
          .bind(target, +b.disabled),
        ...(!b.disabled
          ? []
          : [
              db.prepare("DELETE FROM session WHERE userId=?").bind(target),
              db
                .prepare("DELETE FROM identity_devices WHERE user_id=?")
                .bind(target),
              ...revokePocket(db, target),
            ]),
      ]);
      const label = b.disabled ? "禁用账号" : "恢复账号";
      await event(c, target, label);
      await event(c, uid, label + " · " + target, false);
      return c.json({ ok: true });
    }
  }
  if (action === "google") {
    if ((current && b.intent !== "link") || (!current && b.intent === "link"))
      return bad(c, "会话已变更，请刷新后重试");
    const nonce = getCookie(c, "la_nonce");
    if (!nonce || !c.env.GOOGLE_CLIENT_ID || typeof b.token !== "string")
      return bad(c);
    deleteCookie(c, "la_nonce", { path: "/api/identity" });
    const body = {
      provider: "google" as const,
      idToken: { token: b.token, nonce },
    };
    if (current && !current.user.emailVerified) return bad(c, "请先验证邮箱");
    if (current) {
      // Only preflight collision checks here. Better Auth verifies the signed token and nonce below.
      try {
        const claims = JSON.parse(
          atob(b.token.split(".")[1].replaceAll("-", "+").replaceAll("_", "/")),
        );
        if (claims.email_verified !== true || typeof claims.email !== "string")
          return bad(c, "请使用已验证邮箱的 Google 账号");
        if (
          await db
            .prepare("SELECT id FROM user WHERE email=? AND id<>?")
            .bind(claims.email.toLowerCase(), uid)
            .first()
        )
          return bad(c, "该邮箱已有独立账号，无法合并");
      } catch {
        return bad(c, "Google 凭证无效，请重新选择账号");
      }
    }
    const res = current
      ? await api.linkSocialAccount({ body, headers, asResponse: true })
      : await api.signInSocial({ body, headers, asResponse: true });
    if (!res.ok) {
      const error = await res
        .json<{ code?: string }>()
        .catch(() => ({ code: "" }));
      if (error.code === "SOCIAL_ACCOUNT_ALREADY_LINKED")
        return bad(c, "此 Google 账号已绑定其他用户");
      if (error.code === "OAUTH_LINK_ERROR")
        return bad(c, "请先通过主邮箱登录，再到登录与安全绑定 Google");
      return bad(
        c,
        current
          ? "绑定失败，请重新选择 Google 账号"
          : "Google 验证失败，请重试或使用邮箱登录",
      );
    }
    forwardCookies(c, res);
    if (uid) await event(c, uid, "绑定 Google");
    else
      await event(
        c,
        (await res.json<{ user: { id: string } }>()).user.id,
        "Google 登录",
        false,
      );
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
      await event(c, uid!, "发出专属邀请", false);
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
    await event(
      c,
      (await res.json<{ user: { id: string } }>()).user.id,
      "邮箱验证码登录",
      false,
    );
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
    if (b.id === "oauth:pocket") await db.batch(revokePocket(db, uid));
    else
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
    if (row) await event(c, uid, "退出其他登录设备");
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
    if (
      b.image !== undefined &&
      (typeof b.image !== "string" ||
        b.image.length > 90000 ||
        !/^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/]+=*$/.test(b.image))
    )
      return bad(c, "请选择小于 65 KB 的头像");
    await db
      .prepare(
        "UPDATE user SET name=?,image=coalesce(?,image),updatedAt=? WHERE id=?",
      )
      .bind(b.name.trim(), b.image ?? null, new Date().toISOString(), uid)
      .run();
    await event(c, uid, "更新个人资料", false);
    return c.json({ ok: true });
  }
  return bad(c);
});

function revokePocket(db: D1Database, uid: string) {
  return ["oauthAccessToken", "oauthRefreshToken", "oauthConsent"].map(
    (table) =>
      db
        .prepare(
          "DELETE FROM " + table + " WHERE clientId='pocket' AND userId=?",
        )
        .bind(uid),
  );
}
