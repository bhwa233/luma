/// <reference types="@cloudflare/workers-types" />
import {clipPreview} from "./clip-preview";
import { collectionSchema } from "@luma/contracts";
import { receiveShare } from "../../share-target";
import type { NoteEmbeds } from "./shared-note";
import { projection, renderBoard } from "./shared-board";
import { grantMaps, sharedMaps } from "./shared-maps";
import {
  analyzePlace,
  featureCollection,
  placeSchema,
  planRoute,
  routeInput,
  searchAreas,
  mapName,
  placeData,
  placePatch,
  searchPlaces,
} from "@luma/contracts";
import { definitionSchema, readSheet, initialFields } from "@luma/contracts";
import { audit, activity, changes } from "./activity";
import { Hono } from "hono";
import { keys } from "./keys";
import { accounts, type AppEnv } from "./auth";
import {provider} from "./provider";
import {identity} from "./identity";
import { publicPage, publicField, canPublish } from "./public-page";
import { digest, type Resource } from "@luma/contracts";
import type { Env } from "./env";
import { registry } from "./registry";
import type { Context } from "hono";
import { assetHash } from "@luma/contracts";
import { readPart, putPart, complete, hash } from "./asset-parts";
import { attachments } from "./commands";
import { decodeFile } from "./exchange";
import { mapId, HOME_BOARD_ID, clipperOperation } from "@luma/contracts";
import { extraTools, id as resourceId, type Command } from "./operations";

import { z } from "zod";
import { sessionAgent, planning } from "./agent-session";
export { LumaSession, LumaPlanning } from "./agent-session";
export { WorkspaceDO } from "./workspace";
const app = new Hono<AppEnv>();
app.use("*",async(c,next)=>{
 if(new URL(c.req.url).hostname==="account.bhwa233.com"){
 if(c.req.path==="/")return c.redirect("/account")
 if(!/^\/api\/(identity\/|auth\/|login$)/.test(c.req.path))return c.notFound()
 }
 await next()
})
app.get("/",c=>c.env.ASSETS.fetch(c.req.raw))
// No account access or writes. The OS may submit from outside our origin.
app.post("/share-target", (c) => receiveShare(c.req.raw));
const token = () => crypto.randomUUID() + crypto.randomUUID();
const owner = (env: Env) => env.WORKSPACE.getByName("personal");
function workspace(env: Env, path: string, body?: unknown) {
  return owner(env).fetch(
    "https://workspace" + path,
    body === undefined ? {} : { method: "POST", body: JSON.stringify(body) },
  );
}
const extensionOrigin = (origin: string) =>
  /^chrome-extension:\/\/[a-p]{32}$/.test(origin);
const clipperPath = (path: string) =>
  path.startsWith("/api/v1/") &&
  clipperOperation(path.slice("/api/v1/".length));
app.options("/api/v1/:operation", (c) => {
  const origin = c.req.header("origin") ?? "";
  if (
    !extensionOrigin(origin) ||
    !clipperPath(c.req.path) ||
    c.req.header("Access-Control-Request-Method") !== "POST"
  )
    return c.json({ error: "来源不匹配" }, 403);
  c.header("Access-Control-Allow-Origin", origin);
  c.header("Access-Control-Allow-Methods", "POST");
  c.header("Access-Control-Allow-Headers", "Authorization, Content-Type");
  c.header("Vary", "Origin");
  c.header("Cache-Control", "no-store");
  return c.body(null, 204);
});
app.use("/mcp", audit);
app.use("/api/v1/*", async (c, next) => {
  const origin = c.req.header("origin") ?? "";
  if (extensionOrigin(origin) && clipperPath(c.req.path)) {
    c.header("Access-Control-Allow-Origin", origin);
    c.header("Vary", "Origin");
  }
  await next();
});
app.use("/api/v1/*", audit);
app.use("*", async (c, next) => {
  const origin = c.req.header("origin");
  if (origin && origin !== new URL(c.req.url).origin) {
    if (
      !extensionOrigin(origin) ||
      !clipperPath(c.req.path) ||
      !c.get("trace")?.clipper
    )
      return c.json({ error: "来源不匹配" }, 403);
    c.header("Access-Control-Allow-Origin", origin);
    c.header("Vary", "Origin");
  }
  if (
    c.req.method !== "GET" &&
    !["/api/auth/oauth2/token","/api/auth/oauth2/revoke","/api/auth/oauth2/userinfo"].includes(c.req.path) &&
    c.req.path !== "/mcp" &&
    !c.req.path.startsWith("/api/v1/") &&
    c.req.header("x-luma") !== "1"
  )
    return c.json({ error: "无效请求" }, 403);
  c.header("Cache-Control", "no-store");
  c.header("X-Content-Type-Options", "nosniff");
  await next();
});
app.get("/api/health", (c) => c.json({ name: "Luma", storage: "workspace" }));
const shareKey = (id: string, view?: string) =>
  view ? id + ".map." + resourceId.parse(view) : id;
function loader(env: Env) {
  return async (id: string) => {
    const res = await workspace(env, "/item?id=" + encodeURIComponent(id));
    return res.ok ? res.json<Resource>() : undefined;
  };
}
app.get("/s/:slug", async (c) => {
  const row = await c.env.DB.prepare(
    "SELECT resource,snapshot FROM shares WHERE slug=?",
  )
    .bind(c.req.param("slug"))
    .first<{ resource: string; snapshot: string | null }>();
  if (!row) return c.notFound();
  const res = await workspace(
    c.env,
    "/item?id=" + encodeURIComponent(row.resource.split(".map.")[0]),
  );
  if (!res.ok) return c.notFound();
  const item = (await res.json()) as Resource;
  if (item.kind === "table" && !row.snapshot) return c.notFound();
  const policy = row.snapshot ? JSON.parse(row.snapshot) : undefined;
  const load = loader(c.env);
  let embeds: NoteEmbeds | undefined;
  if (item.kind === "note" && !item.pageStyle?.board && !policy?.liveBoard) {
    const response = await workspace(c.env, "/note-embeds", {
      id: item.id,
      revision: item.revision,
      policy: policy ?? {},
    });
    if (!response.ok) return c.notFound();
    embeds = await response.json<NoteEmbeds>();
  }
  const maps = embeds
    ? new Map(embeds.maps)
    : await sharedMaps(item, policy, async (id, view, revision) => {
        const response = await workspace(
          c.env,
          "/item?id=" +
            encodeURIComponent(id) +
            "&publicMap=" +
            encodeURIComponent(view),
        );
        if (!response.ok) throw Error("map");
        const data = await response.json<
          ReturnType<typeof import("@luma/contracts").queryMap> & {
            revision: number;
          }
        >();
        if (data.revision !== revision) throw Error("revision");
        return data;
      });
  let r: Resource = item;
  if (item.kind === "table") {
    if (policy?.liveMaps === 1) {
      if (!maps.size) return c.notFound();
      r = {
        kind: "note",
        id: item.id,
        parent: null,
        revision: 0,
        title: item.title,
        doc: {
          type: "doc",
          content: [
            { type: "placeMap", attrs: { block_id: [...maps.keys()][0] } },
          ],
        },
      };
    } else r = policy;
  }
  if (r.detailOf || r.kind === "folder" || r.kind === "shortcut")
    return c.notFound();
  c.header(
    "Content-Security-Policy",
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' https://tile.openstreetmap.org data:; form-action 'none'; frame-ancestors 'none'; base-uri 'none'",
  );
  c.header("Referrer-Policy", "no-referrer");
  const english = (c.req.query("lang") ?? c.req.header("Accept-Language") ?? "")
    .toLowerCase()
    .startsWith("en");
  c.header("Vary", "Accept-Language");
  if (policy?.liveBoard || (r.kind === "note" && r.pageStyle?.board)) {
    if (r.kind !== "note" || !r.pageStyle?.board || !policy?.liveBoard)
      return c.notFound();
    try {
      const p = await projection(r.pageStyle.board, load);
      if (p.signature !== policy.liveBoard) return c.notFound();
      c.header("Cache-Control", "no-store");
      return c.html(renderBoard(r.title, p, r.pageStyle.icon));
    } catch {
      return c.notFound();
    }
  }
  return c.html(publicPage(r, english, maps, new Map(embeds?.grids), item.kind === "table" ? item.pageStyle?.icon : undefined));
});
async function gateway(c: Context<AppEnv>) {
  const trace = c.get("trace");
  const { register, serve, fail } = registry(c);
  const call = async (path: string, body?: unknown) => {
    const res = await workspace(
      c.env,
      path,
      path.startsWith("/mcp-")
        ? { ...(body as object), channel: trace.api ? "api" : "mcp" }
        : body,
    );
    trace.code = res.status;
    trace.retry = res.headers.get("X-Replay") === "1";
    const result = await res.text();
    if (res.ok) {
      const data = JSON.parse(result);
      if (typeof data.revision === "number") trace.revision = data.revision;
      if (
        body &&
        typeof body === "object" &&
        "action" in body &&
        body.action === "clip_web_page" &&
        typeof data.id === "string"
      )
        trace.resource = data.id;
      if (data.recordId) trace.record = data.recordId;
      if (
        data.items?.[0]?.id &&
        typeof data.revision === "number" &&
        body &&
        typeof body === "object" &&
        "action" in body &&
        body.action === "commit_import"
      )
        trace.resource = data.items[0].id;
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
  register(
    "list_resources",
    { description: "列出个人工作区资源", inputSchema: {} },
    async () => call("/list"),
  );
  register(
    "read_resource",
    { description: "读取笔记或表格", inputSchema: { id: resourceId } },
    async ({ id }) => {
      trace.resource = id;
      return call("/item?id=" + encodeURIComponent(id));
    },
  );
  register(
    "create_note",
    {
      description: "新建纯文本笔记，可指定 collection 收集到收集箱，同一请求重试使用相同 UUID",
      inputSchema: {
        title: z.string().trim().min(1).max(500),
        parent: resourceId.nullable().optional(),
        text: z.string().max(100000),
        collection: collectionSchema.optional(),
        mutationId: z.string().uuid(),
      },
    },
    async (input) => {
      trace.mutation = input.mutationId;
      trace.resource = "mcp-" + input.mutationId;
      return call("/mcp-create", input);
    },
  );
  register(
    "search_resources",
    {
      description: "在指定资源及下级搜索标题、正文、记录、附件名，返回命中位置",
      inputSchema: {
        query: z.string().trim().min(1).max(200),
        area: z.enum(searchAreas).optional(),
        within: resourceId.optional(),
        favorite: z.boolean().optional(),
        kind: z.enum(["table", "folder", "note", "shortcut"]).optional(),
      },
    },
    async (input) => call("/search", input),
  );
  register(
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
  register(
    "list_maps",
    {
      description: "查看笔记地图、地点 ID 与版本号。block_id 为 mapId。",
      inputSchema: { id: resourceId },
    },
    async ({ id }) => {
      trace.resource = id;
      return call("/item?id=" + id + "&maps=1");
    },
  );
  register(
    "plan_route",
    {
      description:
        "仅在用户明确同意向 Valhalla 发送所选坐标后调用。按顺序提供 2 至 20 个 [经度,纬度] 点。禁止后台或批量调用。",
      inputSchema: { ...routeInput, consent: z.literal(true) },
    },
    async ({ mode, stops }) => {
      try {
        const result = await planRoute(stops, mode, c.env.LUMA_VALHALLA_URL);
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                ...result,
                attribution: "Valhalla · © OpenStreetMap contributors",
              }),
            },
          ],
        };
      } catch {
        return fail(503, "路线规划失败，请检查途经点或稍后重试");
      }
    },
  );
  register(
    "analyze_map",
    {
      description:
        "将地图地点和图形导出为 GeoJSON，按指定对象计算长度、面积、所含地点 ID",
      inputSchema: {
        places: z.array(placeSchema).max(1000),
        featureId: resourceId.optional(),
      },
    },
    async ({ places, featureId }) => {
      const selected = places.find((p) => p.id === featureId);
      if (featureId && !selected) return fail(400, "找不到图形");
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({
              collection: featureCollection(places),
              metrics: selected ? analyzePlace(selected, places) : undefined,
            }),
          },
        ],
      };
    },
  );
  register(
    "search_places",
    {
      description:
        "仅按用户要求向外部 Photon 发送一个公开地点关键词，返回候选 POI 和 WGS84 坐标。禁止批量调用，不提交私人地址。",
      inputSchema: { query: z.string().trim().min(1).max(120) },
    },
    async ({ query }) => {
      try {
        const places = await searchPlaces(query, c.env.LUMA_PHOTON_URL);
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({
                places,
                attribution:
                  "© OpenStreetMap contributors, ODbL · https://www.openstreetmap.org/copyright",
              }),
            },
          ],
        };
      } catch {
        trace.code = 503;
        return {
          isError: true,
          content: [
            { type: "text" as const, text: "地点服务不可用，可按坐标添加" },
          ],
        };
      }
    },
  );
  register(
    "create_map",
    {
      description:
        "向笔记追加空地图，返回 mapId。所有地图写入须使用最新 expectedRevision，重试复用 mutationId。",
      inputSchema: { ...write, title: mapName },
    },
    async (input) => edit("create_map", input),
  );
  register(
    "add_place",
    {
      description:
        "向指定地图添加一个确认的 POI，使用 WGS84 经纬度。返回 placeId。",
      inputSchema: { ...write, mapId: resourceId, place: placeData },
    },
    async (input) => edit("add_place", input),
  );
  register(
    "update_place",
    {
      description:
        "更新指定地点，可改 name、address、note，移动时同时给出 lat、lng。",
      inputSchema: {
        ...write,
        mapId: resourceId,
        placeId: resourceId,
        changes: placePatch,
      },
    },
    async (input) => edit("update_place", input),
  );
  register(
    "delete_place",
    {
      description: "按用户要求从笔记地图删除指定地点",
      inputSchema: { ...write, mapId: resourceId, placeId: resourceId },
    },
    async (input) => edit("delete_place", input),
  );
  register(
    "preview_formula",
    {
      description: "用字段 ID 校验公式并预览前五条结果，不保存",
      inputSchema: { id: resourceId, formula: z.string().min(1).max(1024) },
    },
    async (input) => {
      trace.resource = input.id;
      return call("/simulate", input);
    },
  );
  register(
    "draft_formula",
    {
      description: "保存公式字段草稿，字段引用使用 {字段ID}，等待用户预览确认",
      inputSchema: {
        ...write,
        title: z.string().trim().min(1).max(120),
        formula: z.string().min(1).max(1024),
      },
    },
    async (input) => edit("draft_formula", input),
  );
  register(
    "ai_suggest",
    {
      scope: "publish",
      description:
        "用默认模型处理显式提供的文本，不读取工作区或自动写入。会消耗模型额度。重试复用 mutationId。",
      inputSchema: {
        prompt: z.string().trim().min(1).max(24000),
        mutationId: z.string().uuid(),
      },
    },
    async (input) => call("/ai/suggest", input),
  );
  register(
    "list_http_connections",
    {
      description: "列出可用连接名、方法及允许的参数名，不含凭据",
      inputSchema: {},
    },
    async () => call("/connections"),
  );
  register(
    "list_automations",
    {
      description: "工作区所有工作流与快捷规则、最近执行及下次调度时间",
      inputSchema: {},
    },
    async () => call("/automations"),
  );
  register(
    "preview_http_request",
    {
      description:
        "真实测试已配置的 GET 连接，仅返回响应字段样例，不写入表格。需要 publish。",
      scope: "publish",
      inputSchema: {
        connection: resourceId,
        params: z.record(resourceId, z.string().max(8192)),
      },
    },
    async (input) => call("/preview-http", input),
  );
  register(
    "list_workflows",
    {
      description: "查看笔记或表格的草稿、发布版本和最近执行摘要",
      inputSchema: { id: resourceId },
    },
    async ({ id }) => {
      trace.resource = id;
      return call("/item?id=" + id + "&workflows=1");
    },
  );
  register(
    "simulate_workflow",
    {
      description:
        "按当前内容模拟条件与动作，不写入或发送请求。表达式请使用字段 ID",
      inputSchema: { id: resourceId, definition: definitionSchema },
    },
    async (input) => {
      trace.resource = input.id;
      return call("/simulate", input);
    },
  );
  register(
    "draft_workflow",
    {
      description:
        "仅保存停用的自动化草稿，须用户模拟并确认发布。重试请复用 mutationId",
      inputSchema: { ...write, definition: definitionSchema },
    },
    async (input) => edit("draft_workflow", input),
  );
  register(
    "append_note",
    {
      description: "追加纯文本段落，需编辑令牌、当前修订号及唯一请求 UUID",
      inputSchema: { ...write, text: z.string().min(1).max(100000) },
    },
    async (input) => edit("append_note", input),
  );
  register(
    "create_record",
    {
      description:
        "按字段 ID 新增记录，值为字符串，需编辑令牌、修订号及请求 UUID",
      inputSchema: { ...write, cells },
    },
    async (input) => edit("create_record", input),
  );
  register(
    "update_record",
    {
      description:
        "按字段 ID 更新记录，值为字符串，需编辑令牌、修订号及请求 UUID",
      inputSchema: { ...write, recordId: resourceId, cells },
    },
    async (input) => edit("update_record", input),
  );
  const ok = (data: unknown) => ({
    content: [{ type: "text" as const, text: JSON.stringify(data) }],
  });
  async function extra(cmd: Command) {
    const db = c.env.DB;
    if ("id" in cmd) trace.resource = cmd.id;
    if (cmd.action === "batch_resources" || cmd.action === "purge_resources")
      trace.resource = cmd.targets[0].id;
    if (
      cmd.action === "batch_resources" &&
      ("deleted" in cmd.patch || "undoImport" in cmd.patch) &&
      !trace.scopes.includes("manage")
    )
      return fail(403, "缺少管理权限");
    if ("mutationId" in cmd) trace.mutation = cmd.mutationId;
    if (cmd.action === "list_clip_targets") {
      const result = await call("/query", cmd);
      return result.isError
        ? result
        : ok({
            ...JSON.parse(result.content[0].text),
            clipper: !!trace.clipper,
            expiresAt: trace.clipper ? trace.expires : null,
          });
    }
    if ("recordId" in cmd) trace.record = cmd.recordId;
    if ("fieldId" in cmd) trace.field = cmd.fieldId;
    if ("field" in cmd) trace.field = cmd.field.id;
    if (
      ((cmd.action === "batch_records" &&
        cmd.changes.some((v) => v.op === "delete")) ||
        (cmd.action === "edit_range" &&
          cmd.operation.kind === "paste" &&
          cmd.operation.expandColumns)) &&
      !trace.scopes.includes("manage")
    )
      return fail(403, "缺少管理权限");
    switch (cmd.action) {
      case "flatten_directory":
        if (!trace.scopes.includes("manage")) return fail(403, "缺少管理权限");
        return call("/mcp-directory", cmd);
      case "list_public_links":
      case "manage_public_link":
      case "revoke_public_links":
      case "live_table_status":
      case "set_live_table":
      case "import_directory":
      case "directory_status":
      case "set_directory":
      case "review_directory":
        return call("/mcp-directory", cmd);
      case "form_status":
      case "set_form_link":
        return call("/mcp-form", cmd);
      case "preview_import":
      case "commit_import": {
        if (cmd.files.reduce((n, f) => n + f.data.length, 0) > 6000000)
          return fail(413, "文件过大");
        const { parseSources } = await import("@luma/contracts/migration");
        const plan = await parseSources(
          cmd.files.map((f) => ({
            path: f.path,
            bytes: Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0)),
          })),
          cmd.parent,
        );
        const { items, assets, batch, warnings } = plan;
        const common = {
          action: cmd.action,
          batch,
          parent: cmd.parent,
          items,
          references: plan.references,
          incremental: cmd.incremental,
        };
        if (cmd.action === "preview_import")
          return call("/query", { ...common, warnings, assets: assets.length });
        if (cmd.batch !== batch) return fail(409, "请重新预览");
        if (!items.length) return fail(400, "没有可导入的资源");
        if (items.length > 500) return fail(413, "文件过大");
        return call("/mcp-edit", {
          ...common,
          importAssets: assets,
          id: items[0].id,
          exclude: cmd.exclude,
          token: cmd.token,
          mutationId: cmd.mutationId,
        });
      }
      case "export_workspace": {
        const result = await workspace(c.env, "/query", cmd);
        if (!result.ok) return fail(404, "资源不可用");
        const { portable, base64 } = await import("@luma/contracts/migration");
        const zip = await portable(
          await result.json<Resource[]>(),
          cmd.root,
          cmd.format,
          async (id) => {
            const a = await (
              await c.env.FILES.get("assets/" + id)
            )?.json<{
              id: string;
              type: string;
              name: string;
              data: string;
              parts?: string[];
              size?: number;
            }>();
            if (a?.parts) {
              if ((a.size ?? 0) > 64 * 1024 * 1024) throw Error("size");
              const data: string[] = [];
              for (const hash of a.parts) {
                const obj = await c.env.FILES.get("asset-parts/" + hash);
                if (!obj) throw Error("asset");
                data.push(await obj.text());
              }
              a.data = data.join("");
            }
            return a;
          },
          (await import("@luma/formula")).calculate,
        );
        return ok({ name: "Luma-export.zip", data: base64(zip) });
      }
      case "list_activity": {
        if (cmd.changesOnly)
          return ok(await changes(c.env, cmd.before, cmd.tool));
        const rows = await db
          .prepare(
            "SELECT * FROM ai_activity WHERE seq<? AND (?='' OR tool=?) ORDER BY seq DESC LIMIT 50",
          )
          .bind(
            cmd.before ?? Number.MAX_SAFE_INTEGER,
            cmd.tool ?? "",
            cmd.tool ?? "",
          )
          .all();
        return ok(rows.results);
      }
      case "activity_detail": {
        const res = await detail(c.env, cmd.seq);
        return res.ok ? ok(await res.json()) : fail(404, "没有变更详情");
      }
      case "list_shares":
        return ok(
          (
            await db
              .prepare("SELECT resource,slug,created FROM shares")
              .all<{ resource: string; slug: string; created: number }>()
          ).results.map((row) => {
            const [resource, mapViewId] = row.resource.split(".map.");
            return { ...row, resource, mapViewId };
          }),
        );
      case "revoke_share":
      case "create_share": {
        const fingerprint = digest(cmd);
        const receipt = await db
          .prepare(
            "SELECT fingerprint,result FROM api_share_receipts WHERE mutation=?",
          )
          .bind(cmd.mutationId)
          .first<{ fingerprint: string; result: string }>();
        if (receipt) {
          if (receipt.fingerprint !== fingerprint)
            return fail(409, "请求 ID 冲突");
          trace.retry = true;
          return ok(JSON.parse(receipt.result));
        }
        const res = await workspace(
          c.env,
          "/item?id=" +
            encodeURIComponent(cmd.id) +
            (cmd.action === "revoke_share" ? "&revoke=1" : ""),
        );
        if (!res.ok) return fail(404, "资源不存在");
        const r = await res.json<Resource>();
        if (r.revision !== cmd.expectedRevision) return fail(409, "版本冲突");
        if (r.detailOf || !(r.kind === "note" || r.kind === "table"))
          return fail(400, "不支持分享");
        if (cmd.mapViewId && r.kind !== "table")
          return fail(400, "地图视图不可用");
        const shareId = shareKey(cmd.id, cmd.mapViewId);
        const current =
          r.kind === "note" && cmd.action === "create_share"
            ? await db
                .prepare("SELECT slug FROM shares WHERE resource=?")
                .bind(shareId)
                .first<{ slug: string }>()
            : null;
        const slug = current?.slug ?? token();
        const snapshot =
          cmd.action === "create_share" && (r.kind === "note" || cmd.mapViewId)
            ? await grantMaps(
                r,
                cmd.maps,
                loader(c.env),
                cmd.mapViewId,
                cmd.download,
              )
            : cmd.action === "create_share" && r.kind === "table"
              ? shareSnapshot(r, {
                  rows: cmd.rows,
                  fields: cmd.fields,
                  revision: cmd.expectedRevision,
                })
              : null;
        const result = cmd.action === "create_share" ? { slug } : { ok: true };
        try {
          await db.batch([
            db
              .prepare("INSERT INTO api_share_receipts VALUES(?,?,?)")
              .bind(cmd.mutationId, fingerprint, JSON.stringify(result)),
            cmd.action === "create_share"
              ? db
                  .prepare(
                    "INSERT OR REPLACE INTO shares(slug,resource,created,snapshot) VALUES(?,?,?,?)",
                  )
                  .bind(slug, shareId, Date.now(), snapshot)
              : db.prepare("DELETE FROM shares WHERE resource=?").bind(shareId),
          ]);
        } catch (error) {
          const saved = await db
            .prepare(
              "SELECT fingerprint,result FROM api_share_receipts WHERE mutation=?",
            )
            .bind(cmd.mutationId)
            .first<{ fingerprint: string; result: string }>();
          if (!saved) throw error;
          if (saved.fingerprint !== fingerprint)
            return fail(409, "请求 ID 冲突");
          trace.retry = true;
          return ok(JSON.parse(saved.result));
        }
        return ok(result);
      }
      case "export_resource":
        return call("/query", cmd);
      case "download_attachment": {
        const res = await workspace(c.env, "/item?id=" + cmd.id);
        if (!res.ok) return fail(404, "资源不存在");
        const item = await res.json<Resource>();

        if (!attachments(item).some((a) => a.id === cmd.assetId))
          return fail(404, "附件不存在");
        if (cmd.part !== undefined) {
          const data = await readPart(c.env, cmd.assetId, cmd.part);
          return data ? ok({ data }) : fail(404, "附件不可用");
        }
        const obj = await c.env.FILES.get("assets/" + cmd.assetId);
        return obj ? ok(await obj.json()) : fail(404, "附件不可用");
      }
      case "upload_attachment_part": {
        const res = await workspace(c.env, "/item?id=" + cmd.id);
        if (!res.ok) return fail(404, "资源不存在");
        const receipt = "attachment-receipts/" + cmd.mutationId;
        const fp = digest([cmd.id, cmd.expectedRevision, cmd.partId]);
        if (assetHash(cmd.data) !== cmd.partId)
          return fail(400, "附件校验失败");
        const existing = await c.env.FILES.get(receipt);
        if (existing) {
          if ((await existing.text()) !== fp) return fail(409, "幂等键冲突");
          trace.retry = true;
          return ok({ partId: cmd.partId });
        }
        if ((await res.json<Resource>()).revision !== cmd.expectedRevision)
          return fail(409, "版本冲突");
        await putPart(c.env, cmd.partId, cmd.data);
        if (
          !(await c.env.FILES.put(receipt, fp, {
            onlyIf: { etagDoesNotMatch: "*" },
          })) &&
          (await (await c.env.FILES.get(receipt))?.text()) !== fp
        )
          return fail(409, "幂等键冲突");
        return ok({ partId: cmd.partId });
      }
      case "ensure_daily_note":
      case "quick_capture":
        return call("/mcp-edit", cmd);
      case "ensure_note_map":
        trace.resource = mapId(cmd.folderId ?? null);
        return call("/mcp-create", cmd);
      case "ensure_default_board":
        trace.resource = HOME_BOARD_ID;
        return call("/mcp-create", cmd);
      case "create_board":
      case "duplicate_board":
      case "create_folder":
      case "create_shortcut":
      case "create_table":
      case "create_from_template":
      case "import_resource": {
        trace.resource = "mcp-" + cmd.mutationId;
        if (cmd.action === "import_resource") {
          const { data, ...rest } = cmd;
          return call("/mcp-create", { ...rest, page: await decodeFile(cmd) });
        }
        return call("/mcp-create", cmd);
      }
    }
    return call("mutationId" in cmd ? "/mcp-edit" : "/query", cmd);
  }
  for (const [action, config] of Object.entries(extraTools)) {
    register(action, config, async (args) =>
      extra({ ...args, action } as Command),
    );
  }
  return serve();
}
app.post("/mcp", gateway);
app.get("/api/v1", gateway);
app.post("/api/v1/:operation", gateway);
app.get("/api/forms/public/:token", (c) =>
  workspace(c.env, "/respond", { token: c.req.param("token") }),
);
app.post("/api/forms/public/:token", async (c) => {
  if (Number(c.req.header("content-length") ?? 0) > 3000000)
    return c.json({ error: "size" }, 413);
  const raw = await c.req.text();
  if (raw.length > 3000000) return c.json({ error: "size" }, 413);
  let answer;
  try {
    answer = JSON.parse(raw);
  } catch {
    return c.json({ error: "invalid" }, 400);
  }
  if (!answer) return c.json({ error: "invalid" }, 400);
  return workspace(c.env, "/respond", {
    token: c.req.param("token"),
    ip: c.req.header("CF-Connecting-IP") ?? "local",
    answer,
  });
});
app.get("/s/links/:slug", async (c) => {
  c.header("Referrer-Policy", "no-referrer");
  c.header("X-Robots-Tag", "noindex");
  c.header(
    "Content-Security-Policy",
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src blob: data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'",
  );
  c.header("Cache-Control", "private, no-store");
  const start = Date.now();
  const result = await workspace(c.env, "/directory", {
    slug: c.req.param("slug"),
    ip: c.req.header("CF-Connecting-IP") ?? "local",
    query: {},
    visitorPage: true,
  });
  if (!result.ok)
    return result.status === 429
      ? c.text("访问频繁，请稍后刷新", 429)
      : c.text("分享已失效或不可用", 404);
  c.header("Server-Timing", "workspace;dur=" + (Date.now() - start));
  c.header("Content-Type", "text/html; charset=utf-8");
  return c.body(result.body!);
});
app.on(["GET", "POST"], "/api/public/links/:slug", async (c) => {
  const data = {
    ip: c.req.header("CF-Connecting-IP") ?? "local",
    slug: c.req.param("slug"),
    query: c.req.query(),
    pass: c.req.header("X-Link-Password") ?? "",
    countView: c.req.header("X-Link-Open") === "1",
  };
  const post = c.req.method === "POST";
  c.header("Cache-Control", "private, no-store");
  const maxBytes = data.slug.startsWith("g-") ? 1000000 : 32000;
  if (post && Number(c.req.header("content-length") ?? 0) > maxBytes)
    return c.body(null, 413);
  const result = await workspace(
    c.env,
    "/directory",
    post ? { ...data, body: await c.req.json() } : data,
  );
  const content = await result.json();
  if (typeof content === "string" && result.ok)
    return c.body(content, 200, {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": "attachment; filename=records.csv",
    });
  return c.json(content, result.status as 200);
});
app.route("/api/auth", provider);
app.route("/api/identity", identity);
app.route("/api", accounts);
app.post("/api/collection-preview",async c=>{
  const {id,refresh}=await c.req.json();
  if(typeof id!=="string"||id.length>200)return c.notFound();
  const r=await workspace(c.env,"/item?id="+encodeURIComponent(id));
  if(!r.ok)return c.notFound();
  const item=await r.json<import("@luma/contracts").Resource>();
  if(item.kind!=="note"||item.deleted||!item.collection)return c.notFound();
  return c.json(await clipPreview({...item,collection:item.collection},"personal",refresh===true));
});
app.get("/api/share-inventory", async (c) => {
  c.header("Cache-Control", "private, no-store");
  const { results } = await c.env.DB.prepare(
    "SELECT resource,slug,created FROM shares",
  ).all();
  return c.json(results);
});
app.post("/api/directory", async (c) =>
  workspace(c.env, "/mcp-directory", await c.req.json()),
);
app.route("/api", keys);
app.get("/api/automations", (c) => workspace(c.env, "/automations"));
app.get("/api/ai/tools", audit, gateway);
app.get("/api/ai/tools/:operation", audit, gateway);
app.post("/api/ai/tools/:operation", audit, gateway);
app.post("/api/ai/preview-http", async (c) =>
  workspace(c.env, "/preview-http", await c.req.json()),
);
app.get("/api/ai/connections", (c) => workspace(c.env, "/connections"));
app.post("/api/ai/session", async (c) => {
  const input = z
    .discriminatedUnion("action", [
      z.object({ action: z.literal("list") }),
      z.object({ action: z.literal("clear") }),
      z.object({ action: z.literal("save"), turn: z.unknown() }),
    ])
    .parse(await c.req.json());
  const agent = await sessionAgent(c.env, c.get("session").userId);
  if (input.action === "list")
    return Response.json({ turns: await agent.history() });
  if (input.action === "save") await agent.record(input.turn);
  else await agent.clearHistory();
  return c.json({ ok: true });
});
app.post("/api/ai/plan", async (c) => {
  const data = await c.req.json();
  const id = c.get("session").userId + "-" + z.string().uuid().parse(data.id);
  if (data.action === "start") {
    await c.env.LUMA_PLANNING.create({ id, params: planning.parse(data) });
    return c.json({ status: "queued" });
  }
  const run = await c.env.LUMA_PLANNING.get(id);
  if (data.action === "stop") await run.terminate();
  return c.json(await run.status());
});
app.post("/api/ai/settings", async (c) =>
  workspace(c.env, "/ai/settings", await c.req.json()),
);
app.post("/api/ai/chat", async (c) =>
  owner(c.env).fetch("https://workspace/ai/chat", {
    method: "POST",
    body: JSON.stringify(await c.req.json()),
    signal: c.req.raw.signal,
  }),
);
app.post("/api/notifications", async (c) =>
  workspace(c.env, "/notifications", {
    data: await c.req.json(),
    session: c.get("session").id,
  }),
);
app.post("/api/forms", async (c) =>
  workspace(c.env, "/mcp-form", await c.req.json()),
);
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
app.put("/api/asset-parts/:id", async (c) => {
  try {
    const id = hash.parse(c.req.param("id"));
    if (!(await c.env.FILES.head("asset-parts/" + id)))
      await putPart(c.env, id, (await c.req.json()).data);
    return c.json({ ok: true });
  } catch {
    return c.json({ error: "附件校验失败" }, 400);
  }
});
app.get("/api/asset-parts/:id", async (c) =>
  !hash.safeParse(c.req.param("id")).success
    ? c.json({ error: "附件参数无效" }, 400)
    : c.json({
        exists: !!(await c.env.FILES.head(
          "asset-parts/" + hash.parse(c.req.param("id")),
        )),
      }),
);
app.post("/api/asset-complete", async (c) => {
  try {
    await complete(c.env, await c.req.json());
    return c.json({ ok: true });
  } catch {
    return c.json({ error: "附件校验失败" }, 400);
  }
});
app.get("/api/assets/:id/parts/:n", async (c) => {
  const data = await readPart(
    c.env,
    c.req.param("id"),
    Number(c.req.param("n")),
  );
  return data ? c.json({ data }) : c.notFound();
});
app.put("/api/assets/:id", async (c) => {
  const a = await c.req.json();
  if (
    typeof a.data !== "string" ||
    a.data.length > 28000000 ||
    digest(a.data) !== c.req.param("id") ||
    a.id !== c.req.param("id")
  )
    return c.json({ error: "附件校验失败" }, 400);
  await c.env.FILES.put(
    "assets/" + a.id,
    JSON.stringify({
      id: a.id,
      data: a.data,
      type: a.type,
      name: a.name,
      createdAt: a.createdAt,
    }),
  );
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
app.get("/api/activity/:seq", (c) => detail(c.env, Number(c.req.param("seq"))));
async function detail(env: Env, seq: number) {
  const row = await env.DB.prepare(
    "SELECT resource,revision,mutation_id,record_id FROM ai_activity WHERE seq=? AND outcome IN ('success','replay') AND mutation_id IS NOT NULL AND revision IS NOT NULL",
  )
    .bind(seq)
    .first<{
      resource: string;
      revision: number;
      mutation_id: string;
      record_id: string | null;
    }>();
  if (!row) return new Response(null, { status: 404 });
  return workspace(
    env,
    "/activity-detail?" +
      new URLSearchParams({
        resource: row.resource,
        revision: String(row.revision),
        mutation: row.mutation_id,
        record: row.record_id ?? "",
      }),
  );
}
app.get("/api/shares/:id", async (c) => {
  if (
    !resourceId.safeParse(c.req.param("id")).success ||
    !resourceId.optional().safeParse(c.req.query("mapViewId")).success
  )
    return c.json({ error: "参数错误" }, 400);
  const row = await c.env.DB.prepare(
    "SELECT slug,snapshot FROM shares WHERE resource=?",
  )
    .bind(shareKey(c.req.param("id"), c.req.query("mapViewId")))
    .first<{ slug: string; snapshot: string | null }>();
  const policy = row?.snapshot ? JSON.parse(row.snapshot) : null;
  let summary;
  if (c.req.query("summary") === "1") {
    const data = await workspace(c.env, "/note-embeds", {
      id: c.req.param("id"),
      policy: policy ?? {},
      summary: true,
    });
    if (!data.ok) return c.notFound();
    summary = await data.json();
  }
  return c.json({
    summary,
    slug: row?.slug,
    download: policy?.download === true,
    maps:
      policy?.liveMaps === 1
        ? Object.fromEntries(
            policy.grants.map((g: { key: string; options: unknown }) => [
              g.key,
              g.options,
            ]),
          )
        : undefined,
  });
});
app.post("/api/shares/:id", async (c) => {
  const id = c.req.param("id");
  const item = await workspace(c.env, "/item?id=" + encodeURIComponent(id));
  if (!item.ok) return c.notFound();
  const r = (await item.json()) as Resource;
  if (r.detailOf || !["table", "note"].includes(r.kind)) return c.notFound();
  const raw = await c.req.text();
  let input;
  try {
    input = z
      .object({
        mapViewId: resourceId.optional(),
        download: z.boolean().optional(),
        revision: z.number().int().optional(),
      })
      .passthrough()
      .parse(raw ? JSON.parse(raw) : {});
  } catch {
    return c.json({ error: "分享范围无效" }, 400);
  }
  if (input.mapViewId && r.kind !== "table")
    return c.json({ error: "地图视图不可用" }, 400);
  if (r.kind === "note" || input.mapViewId) {
    if (input.revision !== undefined && input.revision !== r.revision)
      return c.json({ error: "版本冲突" }, 409);
    let snapshot: string;
    try {
      snapshot = await grantMaps(
        r,
        input.maps,
        loader(c.env),
        input.mapViewId,
        input.download,
      );
    } catch {
      return c.json({ error: "地图视图不可用" }, 400);
    }
    const query =
      r.kind === "note"
        ? "INSERT INTO shares(slug,resource,created,snapshot) VALUES(?,?,?,?) ON CONFLICT(resource) DO UPDATE SET snapshot=excluded.snapshot RETURNING slug"
        : "INSERT OR REPLACE INTO shares(slug,resource,created,snapshot) VALUES(?,?,?,?) RETURNING slug";
    return c.json(
      await c.env.DB.prepare(query)
        .bind(token(), shareKey(id, input.mapViewId), Date.now(), snapshot)
        .first(),
    );
  }
  if (r.kind === "table") {
    let snapshot: string;
    try {
      snapshot = shareSnapshot(r, input);
    } catch (e) {
      return c.json(
        { error: "无效分享范围" },
        e instanceof Error && e.message === "revision" ? 409 : 400,
      );
    }
    const slug = token();
    await c.env.DB.prepare(
      "INSERT OR REPLACE INTO shares(slug,resource,created,snapshot) VALUES(?,?,?,?)",
    )
      .bind(slug, id, Date.now(), snapshot)
      .run();
    return c.json({ slug });
  }
  return c.notFound();
});
app.delete("/api/shares/:id", async (c) => {
  if (
    !resourceId.safeParse(c.req.param("id")).success ||
    !resourceId.optional().safeParse(c.req.query("mapViewId")).success
  )
    return c.json({ error: "参数错误" }, 400);
  await c.env.DB.prepare("DELETE FROM shares WHERE resource=?")
    .bind(shareKey(c.req.param("id"), c.req.query("mapViewId")))
    .run();
  return c.json({ ok: true });
});
export default app;

function shareSnapshot(
  r: Extract<Resource, { kind: "table" }>,
  input: unknown,
) {
  const scope = z
    .object({
      revision: z.number().int(),
      rows: z.array(z.string()),
      fields: z.array(z.string()).min(1),
    })
    .safeParse(input);
  if (!scope.success || scope.data.revision !== r.revision)
    throw Error("revision");
  const t = readSheet(r),
    byId = new Map(t.rows.map((row) => [row.id, row]));
  const fields = scope.data.fields
    .map((key) => (t.fields ?? initialFields).find((f) => f.id === key))
    .filter(canPublish);
  if (
    !fields.length ||
    new Set(scope.data.rows).size !== scope.data.rows.length ||
    new Set(scope.data.fields).size !== scope.data.fields.length ||
    scope.data.rows.some((id) => !byId.has(id))
  )
    throw Error("scope");
  return JSON.stringify({
    kind: "table",
    title: t.title,
    fields: fields.map((f) =>
      publicField(
        f,
        scope.data.rows.map((id) => byId.get(id)!.cells[f.id] ?? ""),
      ),
    ),
    rows: scope.data.rows.map((id) => ({
      cells: Object.fromEntries(
        fields.map((f) => [f.id, byId.get(id)!.cells[f.id] ?? ""]),
      ),
    })),
  });
}
