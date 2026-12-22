/// <reference types="@cloudflare/workers-types" />
import { readSheet, initialFields } from "@luma/contracts";
import { audit, activity, type Trace } from "./activity";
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
  Variables: { trace: Trace; session: { id: string; expires: number } };
}>();
const token = () => crypto.randomUUID() + crypto.randomUUID();
const owner = (env: Env) => env.WORKSPACE.getByName("personal");
function workspace(env: Env, path: string, body?: unknown) {
  return owner(env).fetch(
    "https://workspace" + path,
    body === undefined ? {} : { method: "POST", body: JSON.stringify(body) },
  );
}
app.use("/mcp", audit);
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
  const row = await c.env.DB.prepare(
    "SELECT resource,snapshot FROM shares WHERE slug=?",
  )
    .bind(c.req.param("slug"))
    .first<{ resource: string; snapshot: string | null }>();
  if (!row) return c.notFound();
  const res = await workspace(
    c.env,
    "/item?id=" + encodeURIComponent(row.resource),
  );
  if (!res.ok) return c.notFound();
  const item = (await res.json()) as Resource;
  if (item.kind === "table" && !row.snapshot) return c.notFound();
  const r: Resource = item.kind === "table" ? JSON.parse(row.snapshot!) : item;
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
  const trace = c.get("trace");
  const resourceId = z.string().regex(/^[a-zA-Z0-9_-]{1,160}$/);
  const server = new McpServer({ name: "luma", version: "1.0.0" });
  const call = async (path: string, body?: unknown) => {
    const res = await workspace(c.env, path, body);
    trace.code = res.status;
    trace.retry = res.headers.get("X-Replay") === "1";
    const result = await res.text();
    if (res.ok) {
      const data = JSON.parse(result);
      if (typeof data.revision === "number") trace.revision = data.revision;
      if (data.recordId) trace.record = data.recordId;
    }
    return {
      content: [
        {
          type: "text" as const,
          text: res.ok
            ? result
            : res.status === 409
              ? "版本冲突，请重读资源"
              : "资源不可用或参数无效",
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
    { description: "读取笔记或表格", inputSchema: { id: resourceId } },
    async ({ id }) => {
      trace.resource = id;
      return call("/item?id=" + encodeURIComponent(id));
    },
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
    async (input) => {
      trace.mutation = input.mutationId;
      trace.resource = "mcp-" + input.mutationId;
      return call("/mcp-create", input);
    },
  );
  server.registerTool(
    "search_resources",
    {
      description: "按标题搜索工作区资源",
      inputSchema: { query: z.string().min(1).max(200) },
    },
    async ({ query }) => call("/list?q=" + encodeURIComponent(query)),
  );
  server.registerTool(
    "list_records",
    {
      description: "按页读取表格字段与记录，使用字段 ID 写入，选项值使用标签",
      inputSchema: {
        id: resourceId,
        offset: z.number().int().nonnegative().default(0),
        limit: z.number().int().min(1).max(200).default(50),
      },
    },
    async ({ id, offset, limit }) => {
      trace.resource = id;
      return call("/item?id=" + id + "&offset=" + offset + "&limit=" + limit);
    },
  );
  const write = {
    id: resourceId,
    expectedRevision: z.number().int().nonnegative(),
    mutationId: z.string().uuid(),
  };
  const cells = z.record(resourceId, z.string().max(100000));
  const edit = async (
    action: string,
    input: {
      id: string;
      mutationId: string;
      recordId?: string;
      cells?: Record<string, string>;
    },
  ) => {
    trace.resource = input.id;
    trace.mutation = input.mutationId;
    trace.record =
      input.recordId ??
      (action === "create_record" ? "mcp-" + input.mutationId : undefined);
    if (input.cells)
      trace.field = Object.keys(input.cells).join(",").slice(0, 1000);
    if (!trace.edit) {
      trace.code = 403;
      return {
        content: [{ type: "text" as const, text: "此令牌未启用编辑" }],
        isError: true,
      };
    }
    return call("/mcp-edit", { action, ...input });
  };
  server.registerTool(
    "append_note",
    {
      description: "追加纯文本段落，需编辑令牌、当前修订号及唯一请求 UUID",
      inputSchema: { ...write, text: z.string().min(1).max(100000) },
    },
    async (input) => edit("append_note", input),
  );
  server.registerTool(
    "create_record",
    {
      description:
        "按字段 ID 新增记录，值为字符串，需编辑令牌、修订号及请求 UUID",
      inputSchema: { ...write, cells },
    },
    async (input) => edit("create_record", input),
  );
  server.registerTool(
    "update_record",
    {
      description:
        "按字段 ID 更新记录，值为字符串，需编辑令牌、修订号及请求 UUID",
      inputSchema: { ...write, recordId: resourceId, cells },
    },
    async (input) => edit("update_record", input),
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
app.get("/api/activity", activity);
app.get("/api/activity/:seq", async (c) => {
  const row = await c.env.DB.prepare(
    "SELECT resource,revision,mutation_id,record_id FROM ai_activity WHERE seq=? AND outcome IN ('success','replay') AND mutation_id IS NOT NULL AND revision IS NOT NULL",
  )
    .bind(c.req.param("seq"))
    .first<{
      resource: string;
      revision: number;
      mutation_id: string;
      record_id: string | null;
    }>();
  if (!row) return c.notFound();
  return workspace(
    c.env,
    "/activity-detail?" +
      new URLSearchParams({
        resource: row.resource,
        revision: String(row.revision),
        mutation: row.mutation_id,
        record: row.record_id ?? "",
      }),
  );
});
app.post("/api/tokens", async (c) => {
  const edit = (await c.req.json().catch(() => null))?.edit === true;
  const key = "luma_" + token();
  await c.env.DB.prepare(
    "INSERT INTO api_tokens(hash,created,edit) VALUES (?,?,?)",
  )
    .bind(digest(key), Date.now(), edit ? 1 : 0)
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
  if (r.kind === "table") {
    const scope = z
      .object({
        revision: z.number().int(),
        rows: z.array(z.string()),
        fields: z.array(z.string()).min(1),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!scope.success || scope.data.revision !== r.revision)
      return c.json({ error: "请重新预览" }, 409);
    const t = readSheet(r),
      byId = new Map(t.rows.map((row) => [row.id, row]));
    const fields = scope.data.fields
      .map((key) => (t.fields ?? initialFields).find((f) => f.id === key))
      .filter(
        (f) =>
          !!f &&
          !["note", "attachment", "relation", "lookup", "formula"].includes(
            f.type,
          ),
      );
    if (
      !fields.length ||
      new Set(scope.data.rows).size !== scope.data.rows.length ||
      new Set(scope.data.fields).size !== scope.data.fields.length ||
      scope.data.rows.some((id) => !byId.has(id))
    )
      return c.json({ error: "无效分享范围" }, 400);
    const snapshot = JSON.stringify({
      kind: "table",
      title: t.title,
      fields: fields.map((f) => ({
        id: f!.id,
        title: f!.title,
        type: f!.type,
      })),
      rows: scope.data.rows.map((id) => ({
        cells: Object.fromEntries(
          fields.map((f) => [f!.id, byId.get(id)!.cells[f!.id] ?? ""]),
        ),
      })),
    });
    const slug = token();
    await c.env.DB.prepare(
      "INSERT OR REPLACE INTO shares(slug,resource,created,snapshot) VALUES(?,?,?,?)",
    )
      .bind(slug, id, Date.now(), snapshot)
      .run();
    return c.json({ slug });
  }
  await c.env.DB.prepare(
    "INSERT OR IGNORE INTO shares(slug,resource,created) VALUES(?,?,?)",
  )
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
