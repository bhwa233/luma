import { Hono, type Context } from "hono";
import { verifyPassword } from "better-auth/crypto";
import { digest, CLIPPER_TTL } from "@luma/contracts";
import { z } from "zod";
import { limit, type AppEnv } from "./auth";
import type { Env } from "./env";

export const keys = new Hono<AppEnv>();
const name = z.string().trim().min(1).max(80);
const permissions = z.object({
  level: z.enum(["read", "edit", "manage", "clipper"]),
  scopes: z
    .array(z.enum(["share", "publish", "purge"]))
    .max(3)
    .default([]),
});
const create = permissions
  .partial()
  .extend({
    name: name.optional(),
    edit: z.boolean().optional(),
    expires: z
      .number()
      .int()
      .positive()
      .max(8640000000000000)
      .nullable()
      .optional(),
    id: z.string().uuid().optional(),
  })
  .strict();
const revision = z.number().int().positive();
const update = z.discriminatedUnion("action", [
  z.object({ action: z.literal("rename"), revision, name }),
  permissions.extend({ action: z.literal("permissions"), revision }),
  z.object({
    action: z.literal("rotate"),
    revision,
    expires: z.number().int().positive().max(8640000000000000).nullable(),
  }),
  z.object({ action: z.literal("revoke"), revision }),
  z.object({ action: z.literal("delete"), revision }),
  z.object({ action: z.literal("reveal"), revision }),
  z.object({ action: z.literal("copied"), revision }),
  z.object({ action: z.literal("copy"), revision }),
]);
function rights(level: string, scopes: string[] = []) {
  if (level !== "manage" && scopes.length) return;
  if (level === "clipper") return [0, JSON.stringify(["clip"])] as const;
  return [
    Number(level !== "read"),
    JSON.stringify(level === "manage" ? ["manage", ...new Set(scopes)] : []),
  ] as const;
}
const enc = new TextEncoder();
function base64(data: Uint8Array) {
  return btoa(String.fromCharCode(...data));
}
function bytes(s: string) {
  return Uint8Array.from(atob(s), (v) => v.charCodeAt(0));
}
async function vault(env: Env) {
  const secret = env.LUMA_TOKEN_KEY;
  if (!secret || !/^[a-f0-9]{64}$/i.test(secret)) return;
  const raw = Uint8Array.from(secret.match(/../g)!, (v) => parseInt(v, 16));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}
function aad(user: string, id: string, hash: string) {
  return enc.encode(JSON.stringify(["luma-1", user, id, hash]));
}
async function issue(env: Env, user: string, id: string) {
  const master = await vault(env);
  if (!master) return;
  const key = "luma_" + crypto.randomUUID() + crypto.randomUUID(),
    hash = digest(key);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: aad(user, id, hash) },
    master,
    enc.encode(key),
  );
  return {
    key,
    hash,
    sealed: base64(iv) + "." + base64(new Uint8Array(data)),
    suffix: key.slice(-6),
  };
}
type Row = {
  id: string;
  hash: string;
  name: string | null;
  suffix: string | null;
  sealed: string | null;
  edit: number;
  scopes: string;
  created: number;
  expires: number | null;
  revoked: number | null;
  revision: number;
  lastUsed?: number;
};
const unavailable = "服务端未配置密钥加密";
const stale = "密钥已变更，请刷新列表";
keys.get("/tokens", async (c) => {
  const { userId } = c.get("session");
  const rows = await c.env.DB.prepare(
    "SELECT id,name,suffix,hash,sealed IS NOT NULL AS stored,edit,scopes,created,expires,revoked,revision FROM api_tokens WHERE user_id=? ORDER BY created DESC",
  )
    .bind(userId)
    .all<Row & { stored: number }>();
  const recent = await c.env.DB.prepare(
    "SELECT client,max(started) AS at FROM ai_activity WHERE user_id=? GROUP BY client",
  )
    .bind(userId)
    .all<{ client: string; at: number }>();
  const used = new Map(recent.results.map((r) => [r.client, r.at]));
  return c.json({
    items: rows.results.map(({ hash, edit, scopes, stored, ...r }) => {
      const client = digest(hash).slice(0, 12),
        all: string[] = JSON.parse(scopes);
      return {
        ...r,
        client,
        lastUsed: used.get(client) ?? null,
        stored: !!stored,
        level: all.includes("clip")
          ? "clipper"
          : all.includes("manage")
            ? "manage"
            : edit
              ? "edit"
              : "read",
        scopes: all.filter(
          (s) => s !== "manage" && s !== "edit" && s !== "clip",
        ),
      };
    }),
  });
});
keys.post("/tokens", async (c) => {
  const parsed = create.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "授权参数无效" }, 400);
  const x = parsed.data,
    access = rights(x.level ?? (x.edit ? "edit" : "read"), x.scopes),
    id = x.id ?? crypto.randomUUID();
  const now = Date.now();
  if (
    !access ||
    (x.expires && x.expires <= now) ||
    (x.level === "clipper" && (!x.expires || x.expires > now + CLIPPER_TTL))
  )
    return c.json({ error: "授权参数无效" }, 400);
  const { userId } = c.get("session"),
    issued = await issue(c.env, userId, id);
  if (!issued) return c.json({ error: unavailable }, 503);
  const row = await c.env.DB.prepare(
    "INSERT INTO api_tokens(id,user_id,hash,created,edit,scopes,name,suffix,sealed,expires) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING RETURNING id",
  )
    .bind(
      id,
      userId,
      issued.hash,
      Date.now(),
      ...access,
      x.name ?? "MCP / API",
      issued.suffix,
      issued.sealed,
      x.expires ?? null,
    )
    .first();
  if (!row) return c.json({ error: stale }, 409);
  return c.json({ id, key: issued.key, revision: 1 });
});
keys.delete("/tokens", async (c) => {
  await c.env.DB.prepare(
    "UPDATE api_tokens SET revoked=?,sealed=NULL,revision=revision+1 WHERE user_id=? AND revoked IS NULL",
  )
    .bind(Date.now(), c.get("session").userId)
    .run();
  return c.json({ ok: true });
});
async function record(c: Context<AppEnv>, id: string, action: string) {
  await c.env.DB.prepare(
    "INSERT INTO token_log(user_id,token_id,action,at) VALUES(?,?,?,?)",
  )
    .bind(c.get("session").userId, id, action, Date.now())
    .run();
}
keys.post("/tokens/verify", async (c) => {
  if (await limit(c)) return c.json({ error: "请稍后重试" }, 429);
  const input = z
    .object({ password: z.string().min(1).max(128) })
    .safeParse(await c.req.json().catch(() => null));
  const { userId, id } = c.get("session");
  const row = await c.env.DB.prepare(
    "SELECT password FROM account WHERE userId=? AND providerId='credential'",
  )
    .bind(userId)
    .first<{ password: string }>();
  if (
    !input.success ||
    !row ||
    !(await verifyPassword({
      hash: row.password,
      password: input.data.password,
    }))
  ) {
    await c.env.DB.prepare("DELETE FROM token_access WHERE session_id=?")
      .bind(id)
      .run();
    await record(c, "*", "verify_failed");
    return c.json({ error: "密码错误" }, 403);
  }
  await c.env.DB.prepare(
    "INSERT OR REPLACE INTO token_access(session_id,until) VALUES(?,?)",
  )
    .bind(id, Date.now() + 120000)
    .run();
  await record(c, "*", "verify");
  return c.json({ ok: true });
});
keys.post("/tokens/:id", async (c) => {
  const parsed = update.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "授权参数无效" }, 400);
  const x = parsed.data,
    id = c.req.param("id"),
    db = c.env.DB,
    session = c.get("session"),
    uid = session.userId;
  const args = [uid, id, x.revision] as const;
  const where = " WHERE user_id=? AND id=? AND revision=? AND revoked IS NULL";
  const change = async (sql: string, ...values: (string | number | null)[]) =>
    db
      .prepare(
        "UPDATE api_tokens SET " +
          sql +
          ",revision=revision+1" +
          where +
          " RETURNING revision",
      )
      .bind(...values, ...args)
      .first();
  let result: unknown;
  if (x.action === "permissions" || x.action === "rotate") {
    const prior = await db
      .prepare("SELECT scopes FROM api_tokens" + where)
      .bind(...args)
      .first<{ scopes: string }>();
    if (!prior) return c.json({ error: stale }, 409);
    const isClipper = (JSON.parse(prior.scopes) as string[]).includes("clip");
    if (x.action === "permissions" && isClipper !== (x.level === "clipper"))
      return c.json({ error: "剪藏密钥不能修改为其他权限，请创建新密钥" }, 400);
    if (
      x.action === "rotate" &&
      isClipper &&
      (!x.expires || x.expires > Date.now() + CLIPPER_TTL)
    )
      return c.json({ error: "剪藏密钥有效期不得超过 7 天" }, 400);
  }
  switch (x.action) {
    case "copied": {
      const current = await db
        .prepare("SELECT id FROM api_tokens" + where)
        .bind(...args)
        .first();
      if (!current) break;
      await record(c, id, "copy");
      return c.json({ ok: true });
    }
    case "delete":
      result = await db
        .prepare(
          "DELETE FROM api_tokens WHERE user_id=? AND id=? AND revision=? AND revoked IS NOT NULL RETURNING id",
        )
        .bind(...args)
        .first();
      break;
    case "rename":
      result = await change("name=?", x.name);
      break;
    case "permissions": {
      const access = rights(x.level, x.scopes);
      if (!access) return c.json({ error: "授权参数无效" }, 400);
      result = await change("edit=?,scopes=?", ...access);
      break;
    }
    case "revoke":
      result = await change("sealed=NULL,revoked=?", Date.now());
      break;
    case "rotate": {
      if (x.expires && x.expires <= Date.now())
        return c.json({ error: "有效期必须晚于当前时间" }, 400);
      const next = await issue(c.env, uid, id);
      if (!next) return c.json({ error: unavailable }, 503);
      result = await change(
        "hash=?,sealed=?,suffix=?,created=?,expires=?",
        next.hash,
        next.sealed,
        next.suffix,
        Date.now(),
        x.expires,
      );
      if (result)
        return c.json({ id, key: next.key, revision: x.revision + 1 });
      break;
    }
    case "reveal":
    case "copy": {
      const verified = await db
        .prepare("SELECT 1 FROM token_access WHERE session_id=? AND until>?")
        .bind(session.id, Date.now())
        .first();
      if (!verified) return c.json({ error: "请验证账号密码" }, 428);
      const row = await db
        .prepare(
          "SELECT sealed,hash FROM api_tokens" +
            where +
            " AND (expires IS NULL OR expires>?)",
        )
        .bind(...args, Date.now())
        .first<Row>();
      if (!row) break;
      if (!row.sealed)
        return c.json({ error: "历史密钥需重新生成后才能查看" }, 400);
      const master = await vault(c.env);
      if (!master) return c.json({ error: unavailable }, 503);
      const [iv, data] = row.sealed.split(".");
      const raw = await crypto.subtle
        .decrypt(
          {
            name: "AES-GCM",
            iv: bytes(iv),
            additionalData: aad(uid, id, row.hash),
          },
          master,
          bytes(data),
        )
        .catch(() => null);
      if (!raw) return c.json({ error: "密钥解密失败" }, 503);
      await record(c, id, x.action);
      return c.json({ key: new TextDecoder().decode(raw) });
    }
  }
  return result
    ? c.json({ ok: true, revision: x.revision + 1 })
    : c.json({ error: stale }, 409);
});
const style = z.object({
  accent: z.string().regex(/^(#[a-fA-F0-9]{6}|mono)$/),
  mode: z.enum(["system", "light", "dark"]),
  revision: z.number().int().nonnegative(),
});
keys.get("/appearance", async (c) =>
  c.json(
    (await c.env.DB.prepare(
      "SELECT accent,mode,revision FROM appearance WHERE user_id=?",
    )
      .bind(c.get("session").userId)
      .first()) ?? { revision: 0 },
  ),
);
keys.put("/appearance", async (c) => {
  const data = style.safeParse(await c.req.json().catch(() => null));
  if (!data.success) return c.json({ error: "无效的外观设置" }, 400);
  const { mode, accent, revision } = data.data,
    uid = c.get("session").userId;
  const result =
    revision === 0
      ? await c.env.DB.prepare(
          "INSERT INTO appearance VALUES(?,?,?,1) ON CONFLICT(user_id) DO NOTHING RETURNING revision",
        )
          .bind(uid, accent, mode)
          .first()
      : await c.env.DB.prepare(
          "UPDATE appearance SET mode=?,accent=?,revision=revision+1 WHERE user_id=? AND revision=? RETURNING revision",
        )
          .bind(mode, accent, uid, revision)
          .first();
  return result
    ? c.json(result)
    : c.json({ error: "设置已在其他设备更改" }, 409);
});
