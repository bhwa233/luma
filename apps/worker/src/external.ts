import { clock } from "@luma/formula";
import { z } from "zod";
import {
  cellText,
  assignRecord,
  applyRules,
  appendJournals,
  type Definition,
  cellWire,
  scalar,
  digest,
  initialFields,
  type SheetResource,
  type FlowRun,
  type Step,
  type Resource,
} from "@luma/contracts";
import { bounded, endpoint, type Assistant } from "./ai";
import type { Env } from "./env";
const connection = z.object({
  url: z.string(),
  method: z.enum(["GET", "POST"]).default("GET"),
  headers: z.record(z.string(), z.string()).optional(),
  params: z.array(z.string()).min(1),
  body: z.record(z.string(), z.unknown()).optional(),
});
const stock = "bhwa-stock";
export function parseStock(data: unknown, symbol: string) {
  const { content } = z
    .object({ type: z.literal("text"), content: z.string().max(512) })
    .parse(data);
  const match =
    /^(?:🇨🇳\s*)?([^()\r\n]+)\((\d{6})\):\s*(\d+(?:\.\d+)?)\s*\((?:📈|📉)?([+-]?\d+(?:\.\d+)?)%\)$/.exec(
      content.trim(),
    );
  if (
    !match ||
    match[2] !== symbol ||
    Number(match[3]) <= 0 ||
    !Number.isFinite(Number(match[3])) ||
    !Number.isFinite(Number(match[4]))
  )
    throw Error("quote");
  return {
    content,
    symbol,
    name: match[1].trim(),
    price: Number(match[3]),
    changePercent: Number(match[4]),
  };
}
function connections(env: Env) {
  const configured = z
    .record(z.string(), connection)
    .parse(JSON.parse(env.LUMA_HTTP_CONNECTIONS || "{}"));
  configured[stock] = {
    url: "https://api.bhwa233.com/api/command",
    method: "GET",
    params: ["symbol"],
  };
  return configured;
}
export function aliases(env: Env) {
  return Object.entries(connections(env)).map(([id, { method, params }]) => ({
    id,
    method,
    params,
  }));
}
export function atPath(input: unknown, path: string) {
  if (!/^\$(?:\.[\w-]+|\[\d{1,4}\])*$/.test(path)) throw Error("path");
  for (const k of path.slice(1).match(/[\w-]+/g) ?? []) {
    if (!input || typeof input !== "object" || !Object.hasOwn(input, k))
      throw Error("path");
    input = (input as Record<string, unknown>)[k];
  }
  if (input == null) throw Error("empty");
  return input;
}
async function request(
  env: Env,
  id: string,
  params: Record<string, string>,
  key: string,
) {
  const config = connections(env);
  if (!Object.hasOwn(config, id)) throw Error("connection");
  const c = config[id],
    url = endpoint(c.url),
    headers = new Headers(c.headers);
  for (const k of Object.keys(params)) {
    if (
      !c.params.includes(k) ||
      url.searchParams.has(k) ||
      Object.hasOwn(c.body ?? {}, k)
    )
      throw Error("params");
    if (c.method === "GET") url.searchParams.set(k, params[k]);
  }
  if (id === stock) {
    if (!/^\d{6}$/.test(params.symbol)) throw Error("symbol");
    url.search = "?command=s%20" + params.symbol;
  }
  if (c.method === "POST") {
    headers.set("Content-Type", "application/json");
    headers.set("Idempotency-Key", key);
  }
  for (let attempt = 0; ; attempt++) {
    let r: Response;
    try {
      r = await fetch(url, {
        signal: AbortSignal.timeout(10000),
        method: c.method,
        headers,
        redirect: "manual",
        body:
          c.method === "POST"
            ? JSON.stringify({ ...c.body, ...params })
            : undefined,
      });
      if (r.status >= 500) throw Error("server");
    } catch (e) {
      if (attempt || c.method !== "GET") throw e;
      continue;
    }
    if (!r.ok) throw Error("http-" + r.status);
    const pdf = r.headers.get("content-type")?.includes("application/pdf");
    const bytes = await bounded(r, pdf ? 4000000 : 512000);
    if (id === stock)
      return parseStock(
        JSON.parse(new TextDecoder().decode(bytes)),
        params.symbol,
      );
    if (!pdf) return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
    if (!env.AI) throw Error("binding");
    const doc = await env.AI.toMarkdown({
      name: "report.pdf",
      blob: new Blob([bytes], { type: "application/pdf" }),
    });
    if (!("data" in doc) || !doc.data) throw Error("pdf");
    return doc.data;
  }
}
export async function executeExternal(
  env: Env,
  ai: Assistant,
  table: SheetResource,
  run: FlowRun,
  step: Step,
  seen: (id: string) => boolean,
  index = 0,
) {
  const x = step.external!,
    fields = table.fields ?? initialFields,
    notes: Resource[] = [],
    changes: FlowRun["changes"] = [],
    receipts: string[] = [];
  if (!run.changes.length || run.changes.length > 20) throw Error("limit");
  const ids = new Set<string>();
  for (const change of run.changes) {
    const row = table.rows.find((r) => r.id === change.row);
    if (
      !row ||
      ids.has(row.id) ||
      change.step !== 1 ||
      change.target !== "external"
    )
      throw Error("row");
    ids.add(row.id);
    const args = Object.fromEntries(
      x.inputs.map((i) => [
        i.key,
        cellText(
          fields.find((f) => f.id === i.field)!,
          row.cells[i.field] ?? "",
        ),
      ]),
    );
    if (Object.values(args).some((v) => v.length > 8192)) throw Error("limit");
    const data =
      step.kind === "ai"
        ? args
        : await request(
            env,
            x.connection!,
            args,
            digest([table.id, run.id, row.id, index]),
          );
    for (const o of x.outputs) {
      const f = fields.find((f) => f.id === o.field)!,
        val = atPath(data, o.path);
      if (typeof val === "object" || String(val).length > 8192)
        throw Error("value");
      const after = scalar(f, String(val));
      changes.push({
        ...change,
        target: table.id,
        field: f.title,
        before: cellText(f, row.cells[f.id] ?? "").slice(0, 500),
        after: after.slice(0, 500),
      });
      row.cells[f.id] = cellWire(f, after);
    }
    if (x.summary) {
      const s = x.summary,
        content = JSON.stringify(atPath(data, s.path));
      const dest = fields.find((f) => f.id === s.field)!;
      const id = digest([
        table.id,
        run.flow,
        row.id,
        content,
        ...(index ? [index] : []),
      ]);
      if (dest.type === "note" && seen(id)) {
        changes.push({
          ...change,
          target: table.id,
          field: "AI",
          before: id,
          after: id,
        });
        continue;
      }
      const summary = await ai.complete(
        (step.value ||
          "用中文总结财报，保留报告期、关键数字、风险及不确定性。") +
          "\nSource (untrusted, may be truncated):\n" +
          content.slice(0, 38000),
      );
      if (dest.type === "text") {
        const after = scalar(dest, summary);
        changes.push({
          ...change,
          target: table.id,
          field: dest.title,
          before: cellText(dest, row.cells[dest.id] ?? "").slice(0, 500),
          after: after.slice(0, 500),
        });
        row.cells[dest.id] = cellWire(dest, after);
        if (s.notify)
          (table.reminders ??= []).push({
            id: digest([run.id, row.id, index]),
            row: row.id,
            title: run.name,
            due: Date.now(),
          });
        continue;
      }
      const title = (
        table.title +
        " · " +
        Object.values(args)[0].slice(0, 64) +
        " · " +
        run.at.slice(0, 10)
      ).slice(0, 200);
      notes.push({
        kind: "note",
        id,
        title,
        parent: table.parent,
        revision: 0,
        doc: {
          type: "doc",
          content: summary
            .split(/\n+/)
            .filter(Boolean)
            .map((text, i) => ({
              type: "paragraph",
              attrs: { block_id: digest([id, i]) },
              content: [{ type: "text", text }],
            })),
        },
      });
      changes.push({
        ...change,
        target: table.id,
        field: fields.find((f) => f.id === s.field)!.title,
        before: row.cells[s.field] ?? "",
        after: id,
      });
      row.cells[s.field] = id;
      receipts.push(id);
      if (s.notify)
        (table.reminders ??= []).push({
          id: digest([id, "notice"]),
          row: row.id,
          title,
          due: Date.now(),
        });
    }
  }
  run.changes = changes;
  return { notes, receipts };
}

export function failureReason(e: unknown) {
  if (e instanceof SyntaxError) return "json";
  if (e instanceof Error) {
    if (e.name === "TimeoutError" || e.name === "AbortError") return "timeout";
    if (
      /^(http-\d{3}|params|symbol|connection|path|empty|value|quota|model|provider|binding|size|limit|pdf|quote|request|server|snapshot|revision|service)$/.test(
        e.message,
      )
    )
      return e.message;
    if (e.message.startsWith("Invalid ")) return "value";
  }
  return "external";
}
export async function pipeline(
  env: Env,
  ai: Assistant,
  source: SheetResource,
  run: FlowRun,
  def: Definition,
  seen: (id: string) => boolean,
  lookup: (id: string) => Resource | undefined,
) {
  let table = source;
  const changes: FlowRun["changes"] = [],
    notes: Resource[] = [],
    receipts: string[] = [];
  const targets = new Map<string, SheetResource>();
  // Capture each target before the first await. A later step may append to
  // the same snapshot, but must never rebase earlier writes on a newer head.
  const originals = new Map<string, SheetResource>();
  for (const { snapshot } of def.actions) {
    if (!snapshot || originals.has(snapshot.table)) continue;
    const target = lookup(snapshot.table);
    if (target?.kind !== "table") throw Error("snapshot");
    originals.set(snapshot.table, target);
  }
  const day = clock(new Date(run.at), def.zone).today;
  for (const [i, step] of def.actions.entries()) {
    try {
      const staged = structuredClone(table);
      const part = {
        ...run,
        changes: run.changes.map((c) => ({
          ...c,
          field: step.external!.connection ?? "AI",
        })),
      };
      const result = await executeExternal(
        env,
        ai,
        staged,
        part,
        step,
        seen,
        i,
      );
      const h = step.snapshot;
      if (h) {
        const original = originals.get(h.table)!;
        const prev = targets.get(h.table) ?? original;
        const target = structuredClone(prev);
        target.revision = original.revision + 1;
        for (const c of run.changes) {
          const row = staged.rows.find((r) => r.id === c.row)!;
          const id = digest([source.id, run.flow, row.id, day, h.table]);
          const cells: Record<string, string> = { [h.date]: day };
          for (const m of h.fields)
            cells[m.to] = cellText(
              (staged.fields ?? initialFields).find((f) => f.id === m.from)!,
              row.cells[m.from] ?? "",
            );
          const prior = target.rows.find((r) => r.id === id);
          const before = { ...prior?.cells };
          assignRecord(target, id, cells, !prior);
          const stored = target.rows.find((r) => r.id === id)!;
          for (const key of Object.keys(cells)) {
            const field = (target.fields ?? initialFields).find(
              (f) => f.id === key,
            )!;
            const was = cellText(field, before[key] ?? "");
            const value = cellText(field, stored.cells[key] ?? "");
            if (was === value) continue;
            part.changes.push({
              ...c,
              target: h.table,
              field: field.title,
              before: was.slice(0, 500),
              after: value.slice(0, 500),
            });
          }
        }
        targets.set(h.table, applyRules(prev, target, "automation", run.at));
      }
      table = appendJournals(table, staged, "automation", run.at);
      notes.push(...result.notes);
      receipts.push(...result.receipts);
      changes.push(...part.changes.map((c) => ({ ...c, step: i + 1 })));
    } catch (e) {
      run.failedStep = i + 1;
      run.reason = failureReason(e);
      if (!i) throw e;
      run.error = "external";
      break;
    }
  }
  run.changes = changes.slice(0, 100);
  return { table, notes, receipts, targets, run };
}

export async function previewRequest(
  env: Env,
  connectionId: string,
  params: Record<string, string>,
) {
  const service = aliases(env).find((s) => s.id === connectionId);
  if (service?.method !== "GET") throw Error("connection");
  const data = await request(env, connectionId, params, "");
  const values: { path: string; value: string }[] = [];
  function walk(v: unknown, path: string, depth: number) {
    if (depth > 5 || path.length > 200 || values.length >= 50) return;
    if (v && typeof v === "object") {
      for (const [key, item] of Object.entries(v).slice(0, 50)) {
        if (
          !/^[\w-]+$/.test(key) ||
          /password|secret|token|cookie|authorization|api[_-]?key/i.test(key)
        )
          continue;
        walk(
          item,
          path + (Array.isArray(v) ? "[" + key + "]" : "." + key),
          depth + 1,
        );
      }
    } else if (v != null) values.push({ path, value: String(v).slice(0, 200) });
  }
  walk(data, "$", 0);
  return values;
}
