/// <reference types="@cloudflare/workers-types" />
import { readSheet } from "@luma/contracts";
import { Hono } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { html } from "hono/html";
import { publicNote } from "./public-note";
import { digest, type Resource } from "@luma/contracts";
import type { Env } from "./env";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
export { WorkspaceDO } from "./workspace";
const app = new Hono<{
  Bindings: Env;
  Variables: { session: { id: string; expires: number } };
}>();
const token = () => crypto.randomUUID() + crypto.randomUUID();
const owner = (env: Env) => env.WORKSPACE.getByName("personal");
function workspace(env: Env, path: string, body?: unknown) {
  return owner(env).fetch(
    "https://workspace" + path,
    body === undefined ? {} : { method: "POST", body: JSON.stringify(body) },
  );
}
app.use("*", async (c, next) => {
  const origin = c.req.header("origin");
  if (origin && origin !== new URL(c.req.url).origin)
    return c.json({ error: "来源不匹配" }, 403);
  if (
    c.req.method !== "GET" &&
    c.req.path !== "/mcp" &&
    c.req.header("x-luma") !== "1"
  )
    return c.json({ error: "无效请求" }, 403);
  c.header("Cache-Control", "no-store");
  c.header("X-Content-Type-Options", "nosniff");
  await next();
});
app.get("/api/health", (c) => c.json({ name: "Luma", storage: "workspace" }));
app.post("/api/login", async (c) => {
  if (!c.env.OWNER_KEY || c.env.OWNER_KEY.length < 32)
    return c.json({ error: "未设置工作区密钥" }, 503);
  const now = Date.now(),
    ip = digest(c.req.header("CF-Connecting-IP") ?? "local");
  const attempt = await c.env.DB.prepare(
    "SELECT counter,until FROM attempts WHERE ip=?",
  )
    .bind(ip)
    .first<{ counter: number; until: number }>();
  if (attempt && attempt.until > now && attempt.counter >= 10)
    return c.json({ error: "请稍后重试" }, 429);
  const key = (await c.req.json()).key;
  if (typeof key !== "string" || digest(key) !== digest(c.env.OWNER_KEY)) {
    await c.env.DB.prepare(
      "INSERT INTO attempts VALUES(?,1,?) ON CONFLICT(ip) DO UPDATE SET counter=CASE WHEN until<? THEN 1 ELSE counter+1 END,until=CASE WHEN until<? THEN excluded.until ELSE until END",
    )
      .bind(ip, now + 60000, now, now)
      .run();
    return c.json({ error: "密钥无效" }, 401);
  }
  const id = token();
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM sessions WHERE expires<?").bind(now),
    c.env.DB.prepare("INSERT INTO sessions VALUES(?,?)").bind(
      digest(id),
      now + 604800000,
    ),
  ]);
  setCookie(c, "luma_session", id, {
    httpOnly: true,
    sameSite: "Strict",
    secure: c.req.url.startsWith("https:"),
    path: "/",
    maxAge: 604800,
  });
  return c.json({ ok: true });
});
app.get("/s/:slug", async (c) => {
  const row = await c.env.DB.prepare("SELECT resource FROM shares WHERE slug=?")
    .bind(c.req.param("slug"))
    .first<{ resource: string }>();
  if (!row) return c.notFound();
  const res = await workspace(
    c.env,
    "/item?id=" + encodeURIComponent(row.resource),
  );
  if (!res.ok) return c.notFound();
  const item = (await res.json()) as Resource;
  const r = item.kind === "table" ? readSheet(item) : item;
  if (r.detailOf || r.kind === "folder" || r.kind === "shortcut")
    return c.notFound();
  c.header(
    "Content-Security-Policy",
    "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
  );
  c.header("Referrer-Policy", "no-referrer");
  const english = (c.req.query("lang") ?? c.req.header("Accept-Language") ?? "")
    .toLowerCase()
    .startsWith("en");
  c.header("Vary", "Accept-Language");
  const fields =
    r.kind === "table"
      ? (
          r.fields ?? [
            { id: "task", title: "任务", type: "text" },
            { id: "status", title: "状态", type: "choice" },
            { id: "priority", title: "优先级", type: "choice" },
            { id: "due", title: "截止日期", type: "date" },
          ]
        ).filter((f) => !["note", "attachment", "relation"].includes(f.type))
      : [];
  return c.html(
    html`<!doctype html>
      <html lang="${english ? "en" : "zh-CN"}">
        <meta charset="utf-8" /><meta
          name="viewport"
          content="width=device-width,initial-scale=1"
        /><title>${r.title} · Luma</title
        ><style>
          body {
            max-width: 800px;
            margin: 10vh auto;
            padding: 20px;
            font: 16px/1.8 system-ui;
            color-scheme: light dark;
          }
          article {
            white-space: pre-wrap;
            overflow-wrap: anywhere;
          }
          article p {
            min-height: 1em;
          }
          article blockquote {
            margin-inline: 0;
            padding-left: 1rem;
            border-left: 3px solid #8886;
          }
          article pre {
            padding: 1rem;
            background: #8881;
            overflow: auto;
          }
          article .tasks {
            list-style: none;
            padding-left: 0;
          }
          article .tasks > li > p:first-child {
            display: inline;
          }
          article .tasks > li {
            margin: 0.4em 0;
          }
          article .table-scroll {
            overflow-x: auto;
          }
          article table {
            width: 100%;
            table-layout: fixed;
          }
          article th {
            text-align: left;
            background: #8881;
          }
          article :is(th, td, aside) p {
            margin: 0;
          }
          article summary {
            cursor: pointer;
            font-weight: 600;
          }
          article aside {
            padding: 12px 16px;
            border-radius: 8px;
            background: #8881;
          }
          table {
            border-collapse: collapse;
          }
          td,
          th {
            padding: 8px;
            border: 1px solid #8886;
          }
          small {
            opacity: 0.7;
          }</style
        ><small>Luma · ${english ? "Read-only" : "只读分享"}</small>
        <h1>${r.title}</h1>
        ${
          r.kind === "note"
            ? html`<article>${publicNote(r.doc, english)}</article>`
            : html`<table>
                <thead>
                  <tr>
                    ${fields.map((f) => html`<th>${f.title}</th>`)}
                  </tr>
                </thead>
                <tbody>
                  ${r.rows.map(
                    (row) =>
                      html`<tr>
                        ${fields.map((f) => html`<td>${row.cells[f.id] ?? ""}</td>`)}
                      </tr>`,
                  )}
                </tbody>
              </table>`
        }
      </html>`,
  );
});
app.post("/mcp", async (c) => {
  const auth = c.req.header("Authorization");
  if (
    !auth?.startsWith("Bearer ") ||
    !(await c.env.DB.prepare("SELECT 1 FROM api_tokens WHERE hash=?")
      .bind(digest(auth.slice(7)))
      .first())
  )
    return c.json({ error: "Unauthorized" }, 401);
  const server = new McpServer({ name: "luma", version: "1.0.0" });
  const call = async (path: string, body?: unknown) => {
    const res = await workspace(c.env, path, body);
    return {
      content: [
        {
          type: "text" as const,
          text: res.ok ? await res.text() : "资源不可用",
        },
      ],
      isError: !res.ok,
    };
  };
  server.registerTool(
    "list_resources",
    { description: "列出个人工作区资源", inputSchema: {} },
    async () => call("/list"),
  );
  server.registerTool(
    "read_resource",
    { description: "读取笔记或表格", inputSchema: { id: z.string() } },
    async ({ id }) => call("/item?id=" + encodeURIComponent(id)),
  );
  server.registerTool(
    "create_note",
    {
      description: "新建纯文本笔记，同一请求重试使用相同 UUID",
      inputSchema: {
        title: z.string(),
        text: z.string(),
        mutationId: z.string().uuid(),
      },
    },
    async (input) => call("/mcp-create", input),
  );
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  return transport.handleRequest(c.req.raw);
});
app.use("/api/*", async (c, next) => {
  const session = getCookie(c, "luma_session");
  const id = session ? digest(session) : "";
  const row =
    id &&
    (await c.env.DB.prepare(
      "SELECT expires FROM sessions WHERE hash=? AND expires>?",
    )
      .bind(id, Date.now())
      .first<{ expires: number }>());
  if (!row) return c.json({ error: "请登录工作区" }, 401);
  c.set("session", { id, expires: row.expires });
  await next();
});
app.post("/api/logout", async (c) => {
  await c.env.DB.prepare("DELETE FROM sessions WHERE hash=?")
    .bind(digest(getCookie(c, "luma_session")))
    .run();
  await workspace(c.env, "/disconnect?session=" + c.get("session").id, {});
  deleteCookie(c, "luma_session", { path: "/" });
  return c.json({ ok: true });
});
app.get("/api/socket", (c) => {
  if (
    c.req.header("origin") !== new URL(c.req.url).origin ||
    c.req.header("upgrade")?.toLowerCase() !== "websocket"
  )
    return c.text("Invalid upgrade", 403);
  return owner(c.env).fetch("https://workspace/socket", {
    headers: {
      Upgrade: "websocket",
      "X-Session": c.get("session").id,
      "X-Expires": String(c.get("session").expires),
    },
  });
});
app.get("/api/pull", (c) =>
  workspace(
    c.env,
    "/pull?since=" + encodeURIComponent(c.req.query("since") ?? "0"),
  ),
);
app.post("/api/push", async (c) =>
  workspace(c.env, "/push", await c.req.json()),
);
app.get("/api/history/:id", (c) =>
  workspace(
    c.env,
    "/history?" +
      new URLSearchParams({
        id: c.req.param("id"),
        after: c.req.query("after") ?? "-1",
      }),
  ),
);
app.get("/api/archives", async (c) => {
  const result = await c.env.FILES.list({
    prefix: "backups/",
    limit: 1000,
    cursor: c.req.query("cursor"),
  });
  return c.json({
    items: result.objects
      .filter((o) => /^backups\/\d+-[a-f0-9]{64}\.json$/.test(o.key))
      .map((o) => ({ key: o.key.slice(8, -5), date: o.uploaded })),
    cursor: result.truncated ? result.cursor : null,
  });
});
app.get("/api/archives/:key", async (c) => {
  const key = c.req.param("key");
  if (!/^\d+-[a-f0-9]{64}$/.test(key)) return c.notFound();
  const file = await c.env.FILES.get("backups/" + key + ".json");
  if (!file) return c.notFound();
  const { hash, createdAt, ...data } = await file.json<{
    hash: string;
    createdAt: string;
    segments: string[];
    seq: number;
    assets: string[];
    marks: unknown[];
    schemaVersion: number;
  }>();
  if (
    data.schemaVersion !== 1 ||
    hash !== digest(data) ||
    key !== data.seq + "-" + hash
  )
    return c.json({ error: "归档校验失败" }, 422);
  const events: unknown[] = [];
  for (const id of data.segments) {
    const segment = await c.env.FILES.get("segments/" + id + ".gz");
    if (!segment) return c.json({ error: "归档日志缺失" }, 422);
    const page = await new Response(
      segment.body.pipeThrough(new DecompressionStream("gzip")),
    ).json<unknown[]>();
    if (digest(page) !== id) return c.json({ error: "归档校验失败" }, 422);
    events.push(...page);
  }
  return c.json({
    events,
    assets: data.assets,
    marks: data.marks,
    createdAt,
    seq: data.seq,
  });
});
app.post("/api/archive", (c) => workspace(c.env, "/archive", {}));
app.put("/api/assets/:id", async (c) => {
  const a = await c.req.json();
  if (
    typeof a.data !== "string" ||
    a.data.length > 28000000 ||
    digest(a.data) !== c.req.param("id") ||
    a.id !== c.req.param("id")
  )
    return c.json({ error: "附件校验失败" }, 400);
  await c.env.FILES.put("assets/" + a.id, JSON.stringify(a));
  return c.json({ ok: true });
});
app.get("/api/assets/:id", async (c) => {
  const obj = await c.env.FILES.get("assets/" + c.req.param("id"));
  if (!obj) return c.notFound();
  return new Response(obj.body, {
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
    },
  });
});
app.post("/api/tokens", async (c) => {
  const key = "luma_" + token();
  await c.env.DB.prepare("INSERT INTO api_tokens VALUES (?,?)")
    .bind(digest(key), Date.now())
    .run();
  return c.json({ key });
});
app.delete("/api/tokens", async (c) => {
  await c.env.DB.prepare("DELETE FROM api_tokens").run();
  return c.json({ ok: true });
});
app.post("/api/shares/:id", async (c) => {
  const id = c.req.param("id");
  const item = await workspace(c.env, "/item?id=" + encodeURIComponent(id));
  if (!item.ok) return c.notFound();
  const r = (await item.json()) as Resource;
  if (r.detailOf || !["table", "note"].includes(r.kind)) return c.notFound();
  await c.env.DB.prepare("INSERT OR IGNORE INTO shares VALUES(?,?,?)")
    .bind(token(), id, Date.now())
    .run();
  const share = await c.env.DB.prepare(
    "SELECT slug FROM shares WHERE resource=?",
  )
    .bind(id)
    .first();
  return c.json(share);
});
app.delete("/api/shares/:id", async (c) => {
  await c.env.DB.prepare("DELETE FROM shares WHERE resource=?")
    .bind(c.req.param("id"))
    .run();
  return c.json({ ok: true });
});
export default app;
