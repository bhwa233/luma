import type { Context } from "hono";
import type { AppEnv } from "./auth";
import { symmetricEncrypt, symmetricDecrypt } from "better-auth/crypto";
import { createOTP } from "@better-auth/utils/otp";
type C = Context<AppEnv>;
export async function hash(s: string) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(s),
  );
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}
export async function security(c: C, uid: string, sid: string) {
  const row = await c.env.DB.prepare(
    `SELECT s.disabled,s.secret IS NOT NULL AS enrolled,p.verified,p.email_until
 FROM session a LEFT JOIN identity_security s ON a.userId=s.user_id
 LEFT JOIN identity_proof p ON a.id=p.sid WHERE a.id=? AND a.userId=?`,
  )
    .bind(sid, uid)
    .first<{
      disabled: number;
      enrolled: number;
      verified: number;
      email_until: number;
    }>();
  return {
    disabled: !row || !!row.disabled,
    pending: !!row?.enrolled && !row.verified,
    enrolled: !!row?.enrolled,
    until: row?.email_until ?? 0,
    fresh: (row?.email_until ?? 0) > Date.now(),
  };
}
export async function event(c: C, uid: string, label: string, notify = true) {
  await c.env.DB.prepare("INSERT INTO identity_events VALUES(?,?,?)")
    .bind(uid, label, Date.now())
    .run();
  if (!notify || !c.env.ACCOUNT_MAIL) return;
  const user = await c.env.DB.prepare(
    "SELECT email FROM user WHERE id=? AND emailVerified=1",
  )
    .bind(uid)
    .first<{ email: string }>();
  if (user) notifyEmail(c, user.email, label);
}
export function notifyEmail(c: C, to: string, label: string) {
  if (c.env.ACCOUNT_MAIL)
    c.executionCtx.waitUntil(
      c.env.ACCOUNT_MAIL.send({
        from: "account@bhwa233.com",
        to,
        subject: "Luma Account 安全提醒",
        text: `你的账号刚刚发生以下操作\n${label}\n${new Date().toISOString()}\n若非本人操作，请尽快打开 Luma Account 检查登录设备和应用授权。`,
      }).catch(() => {
        console.warn("Account notification failed");
      }),
    );
}
export async function factor(
  c: C,
  user: { id: string; email: string },
  sid: string,
  action: string,
  code: unknown,
) {
  const db = c.env.DB,
    key = c.env.BETTER_AUTH_SECRET!,
    uid = user.id,
    now = Date.now(),
    step = Math.floor(now / 30000);
  const fail = () => c.json({ error: "验证码无效、已用过或已过期" }, 400);
  if (action === "setup") {
    const secret = crypto.randomUUID().replaceAll("-", "");
    const encrypted = await symmetricEncrypt({ key, data: secret });
    await db
      .prepare("UPDATE identity_proof SET setup=?,setup_until=? WHERE sid=?")
      .bind(encrypted, now + 300000, sid)
      .run();
    return c.json({ uri: createOTP(secret).url("Luma", user.email) });
  }
  if (typeof code !== "string") return fail();
  if (action === "enable") {
    const pending = await db
      .prepare("SELECT setup FROM identity_proof WHERE sid=? AND setup_until>?")
      .bind(sid, now)
      .first<{ setup: string }>();
    if (
      !pending?.setup ||
      !(await createOTP(
        await symmetricDecrypt({ key, data: pending.setup }),
      ).verify(code, { window: 0 }))
    )
      return fail();
    const codes = Array.from({ length: 8 }, () =>
      crypto.randomUUID().replaceAll("-", "").slice(0, 16),
    );
    const digests = await Promise.all(codes.map(hash));
    const [enabled] = await db.batch([
      db
        .prepare(
          "INSERT INTO identity_security(user_id,secret,last_step) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET secret=excluded.secret,last_step=excluded.last_step WHERE secret IS NULL",
        )
        .bind(uid, pending.setup, step),
      db
        .prepare(
          "UPDATE identity_proof SET setup=NULL,setup_until=NULL,verified=1,email_until=0 WHERE sid=? AND setup=? AND EXISTS(SELECT 1 FROM identity_security WHERE user_id=? AND secret=?)",
        )
        .bind(sid, pending.setup, uid, pending.setup),
      db
        .prepare(
          "DELETE FROM session WHERE userId=? AND id<>? AND EXISTS(SELECT 1 FROM identity_security WHERE user_id=? AND secret=?)",
        )
        .bind(uid, sid, uid, pending.setup),
      ...digests.map((d) =>
        db
          .prepare(
            "INSERT INTO identity_recovery SELECT ?,? WHERE EXISTS(SELECT 1 FROM identity_security WHERE user_id=? AND secret=?)",
          )
          .bind(uid, d, uid, pending.setup),
      ),
    ]);
    if (!enabled.meta.changes) return fail();
    await event(c, uid, "开启两步验证");
    return c.json({ codes });
  }
  const entry = await db
    .prepare("SELECT secret FROM identity_security WHERE user_id=?")
    .bind(uid)
    .first<{ secret: string }>();
  if (!entry?.secret) return fail();
  const otp = createOTP(await symmetricDecrypt({ key, data: entry.secret }));
  const ok = /^\d{6}$/.test(code)
    ? (await otp.verify(code, { window: 0 })) &&
      (await db
        .prepare(
          "UPDATE identity_security SET last_step=? WHERE user_id=? AND last_step<? AND secret=? RETURNING user_id",
        )
        .bind(step, uid, step, entry.secret)
        .first())
    : await db
        .prepare(
          "DELETE FROM identity_recovery WHERE user_id=? AND digest=? RETURNING user_id",
        )
        .bind(uid, await hash(code.trim()))
        .first();
  if (!ok) return fail();
  if (action === "disable") {
    await db.batch([
      db
        .prepare(
          "UPDATE identity_security SET secret=NULL,last_step=NULL WHERE user_id=?",
        )
        .bind(uid),
      db.prepare("DELETE FROM identity_recovery WHERE user_id=?").bind(uid),
      db.prepare("DELETE FROM session WHERE userId=? AND id<>?").bind(uid, sid),
      db.prepare("DELETE FROM identity_proof WHERE sid=?").bind(sid),
    ]);
    await event(c, uid, "关闭两步验证");
  } else {
    await db
      .prepare(
        "INSERT INTO identity_proof(sid,verified) VALUES(?,1) ON CONFLICT(sid) DO UPDATE SET verified=1",
      )
      .bind(sid)
      .run();
    await event(c, uid, "完成两步验证", false);
  }
  return c.json({ ok: true });
}
