import type { Env } from "./env";
import type { MiddlewareHandler } from "hono";
import { grant, grants } from "./operations";
import { digest, operationNames } from "@luma/contracts";
export type Trace = {
  edit: boolean;
  clipper?: boolean;
  expires?: number | null;
  scopes: string[];
  api: boolean;
  resource?: string;
  record?: string;
  field?: string;
  mutation?: string;
  revision?: number;
  code?: number;
  retry?: boolean;
  group?: string;
};
type Context = import("./auth").AppEnv;
const methods = new Set([
  "tools/call",
  "tools/list",
  "initialize",
  "notifications/initialized",
  "notifications/cancelled",
  "ping",
  "resources/list",
  "prompts/list",
]);
const tools = Object.keys(operationNames);
// Reserve a durable row before dispatch, even for invalid credentials and SDK validation errors.
// Only allowlisted protocol labels and server-validated identifiers belong in the audit log.
export const audit: MiddlewareHandler<Context> = async (c, next) => {
  const started = Date.now(),
    db = c.env.DB;
  const auth = c.req.header("Authorization") ?? "";
  const hash = auth.startsWith("Bearer ") ? digest(auth.slice(7)) : "";
  // Only the owner session router installs this middleware on the AI path.
  const assistant = c.req.path.startsWith("/api/ai/tools");
  const api = assistant || c.req.path.startsWith("/api/v1");
  const body =
    !api && c.req.method === "POST"
      ? await c.req.raw
          .clone()
          .json<{ method?: string; params?: { name?: string } }>()
          .catch(() => null)
      : null;
  const method = api
    ? assistant
      ? "assistant"
      : "api"
    : Array.isArray(body)
      ? "batch"
      : body?.method && methods.has(body.method)
        ? body.method
        : c.req.method === "POST"
          ? "unknown"
          : c.req.method;
  const tool = api
    ? (tools.find((t) => t === c.req.path.split("/").pop()) ?? "unknown")
    : method === "tools/call"
      ? (tools.find((t) => t === body?.params?.name) ?? "unknown")
      : "";
  const row = await db
    .prepare(
      "INSERT INTO ai_activity(started,client,method,tool) VALUES(?,?,?,?) RETURNING seq",
    )
    .bind(
      started,
      assistant ? "Luma AI" : hash ? digest(hash).slice(0, 12) : "—",
      method,
      tool,
    )
    .first<{ seq: number }>();
  if (!row) return c.json({ error: "Audit unavailable" }, 503);
  const trace: Trace = { edit: false, api, scopes: [] };
  c.set("trace", trace);
  let user: string | null = null;
  let status = 500,
    outcome = "failed";
  try {
    const token = assistant
      ? c.get("session")
        ? {
            user_id: c.get("session").userId,
            edit: 1,
            scopes: JSON.stringify(grant.options.filter((x) => x !== "edit")),
            expires: null,
          }
        : null
      : hash
        ? await db
            .prepare(
              "SELECT edit,user_id,scopes,expires FROM api_tokens JOIN workspace_members USING(user_id) WHERE hash=? AND revoked IS NULL AND (expires IS NULL OR expires>?) AND workspace_id='personal'",
            )
            .bind(hash, started)
            .first<{
              edit: number;
              user_id: string;
              scopes: string;
              expires: number | null;
            }>()
        : null;
    if (!token) {
      status = 401;
      outcome = "denied";
      return c.json({ error: "Unauthorized" }, 401);
    }
    user = token.user_id;
    trace.edit = !!token.edit;
    trace.scopes = grants.parse(JSON.parse(token.scopes));
    trace.clipper = trace.scopes.includes("clip");
    trace.expires = token.expires;
    if (
      trace.clipper &&
      (trace.edit || trace.scopes.length !== 1 || !trace.expires)
    ) {
      status = 403;
      outcome = "denied";
      return c.json({ error: "Invalid clipper grant" }, 403);
    }
    if (trace.edit) trace.scopes.push("edit");
    if (Array.isArray(body)) {
      status = 400;
      return c.json({ error: "One RPC per request" }, 400);
    }
    await next();
    status = trace.code ?? c.res.status;
    const reply = c.res.headers
      .get("content-type")
      ?.includes("application/json")
      ? await c.res
          .clone()
          .json<{ error?: { code: number }; result?: { isError?: boolean } }>()
          .catch(() => null)
      : null;
    if (!api && reply?.error?.code) status = reply.error.code;
    outcome =
      status === 401 || status === 403
        ? "denied"
        : status < 200 || status >= 300 || reply?.result?.isError
          ? "failed"
          : trace.retry
            ? "replay"
            : "success";
  } finally {
    await db
      .prepare(
        "UPDATE ai_activity SET user_id=?,workspace_id=?,outcome=?,code=?,elapsed=?,resource=?,record_id=?,field_id=?,mutation_id=?,revision=?,operation_group_id=? WHERE seq=?",
      )
      .bind(
        user,
        user ? "personal" : null,
        outcome,
        status,
        Date.now() - started,
        trace.resource ?? null,
        trace.record ?? null,
        trace.field ?? null,
        trace.mutation ?? null,
        trace.revision ?? null,
        trace.group ?? null,
        row.seq,
      )
      .run();
  }
};
export const activity: MiddlewareHandler<Context> = async (c) => {
  const before = Number(c.req.query("before")) || Number.MAX_SAFE_INTEGER;
  const outcome = c.req.query("outcome") ?? "",
    query = (c.req.query("q") ?? "").slice(0, 160);
  const tool = c.req.query("tool") ?? "",
    client = c.req.query("client") ?? "",
    since = Number(c.req.query("since")) || 0;
  if (c.req.query("changesOnly") === "1")
    return c.json(await changes(c.env, before, tool, since));
  const { results } = await c.env.DB.prepare(
    "SELECT * FROM ai_activity WHERE seq<? AND started>=? AND (?='' OR tool=?) AND (?='' OR client=?) AND (?='' OR outcome=?) AND instr(lower(tool||' '||method||' '||client||' '||coalesce(resource,'')||' '||coalesce(record_id,'')||' '||coalesce(mutation_id,'')),lower(?))>0 ORDER BY seq DESC LIMIT 51",
  )
    .bind(before, since, tool, tool, client, client, outcome, outcome, query)
    .all();
  const clients = await c.env.DB.prepare(
    "SELECT DISTINCT client FROM ai_activity WHERE client!='—' AND outcome!='denied' ORDER BY client LIMIT 200",
  ).all<{ client: string }>();
  return c.json({
    items: results.slice(0, 50),
    more: results.length > 50,
    clients: clients.results.map((v) => v.client),
  });
};

// Narrow the audit stream before paging. Only the workspace can verify
// that a successful request actually changed the target revision.
export async function changes(
  env: Env,
  before = Number.MAX_SAFE_INTEGER,
  tool = "",
  since = 0,
) {
  type Row = {
    seq: number;
    resource: string;
    mutation_id: string;
    revision: number;
    record_id: string | null;
  };
  const items: (Row & { count: number })[] = [];
  // Continue past requests that only incremented the revision. Bound each scan
  // and carry the last inspected sequence forward even on an empty page.
  for (let scan = 0; scan < 5; scan++) {
    const rows = await env.DB.prepare(
      `SELECT seq,started,client,method,tool,resource,record_id,mutation_id,revision,operation_group_id FROM ai_activity
 WHERE seq<? AND started>=? AND (?='' OR tool=?) AND outcome='success' AND mutation_id IS NOT NULL AND revision IS NOT NULL AND resource IS NOT NULL ORDER BY seq DESC LIMIT 26`,
    )
      .bind(before, since, tool, tool)
      .all<Row>();
    const page = rows.results.slice(0, 25);
    if (!page.length) return { items, before: null };
    const response = await env.WORKSPACE.getByName("personal").fetch(
      "https://workspace/activity-summaries",
      { method: "POST", body: JSON.stringify(page) },
    );
    if (!response.ok) throw Error("Change history unavailable");
    const counts = await response.json<Record<string, number>>();
    for (const row of page) {
      before = row.seq;
      if (counts[row.seq] > 0) items.push({ ...row, count: counts[row.seq] });
      if (items.length === 25)
        return {
          items,
          before: row.seq === rows.results.at(-1)!.seq ? null : before,
        };
    }
    if (rows.results.length <= 25) return { items, before: null };
  }
  return { items, before };
}
