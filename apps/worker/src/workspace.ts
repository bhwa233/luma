import { editMap, mapsIn } from "@luma/contracts";
import { plan, nextDaily, simulate, validateFlow } from "@luma/automation";
import { clock, inspectFormula, calculate } from "@luma/formula";
import { definitionSchema, type Flow } from "@luma/contracts";
import { DurableObject } from "cloudflare:workers";
import {
  digest,
  changeDetail,
  assignRecord,
  applyRules,
  readSheet,
  initialFields,
  entry,
  patches,
  resourceSchema,
  validateResources,
  type Resource,
  type Entry,
  type Mutation,
  type Change,
  type Annotation,
} from "@luma/contracts";
import type { Env } from "./env";
import { z } from "zod";
const mark = z.object({
  id: z.string(),
  name: z.string(),
  message: z.string(),
  starred: z.boolean(),
});
const packet = z.object({
  events: z.array(
    z.object({
      entry: z.custom<Entry>(
        (v) =>
          !!v &&
          typeof v === "object" &&
          "schemaVersion" in v &&
          v.schemaVersion === 1,
      ),
      change: z.custom<Change>().optional(),
    }),
  ),
  marks: z.array(mark).default([]),
  assets: z.array(z.string().regex(/^[a-f0-9]{64}$/)).default([]),
  expectedSeq: z.number().int().optional(),
  initialize: z.boolean().default(false),
});
type SqlEvent = { seq: number; data: string };
class Conflict extends Error {}
export class WorkspaceDO extends DurableObject<Env> {
  private sql = this.ctx.storage.sql;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql.exec(`
 CREATE TABLE IF NOT EXISTS resources(id TEXT PRIMARY KEY,body TEXT NOT NULL,head INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS ops_log(seq INTEGER PRIMARY KEY AUTOINCREMENT,mid TEXT NOT NULL UNIQUE,resource TEXT NOT NULL,revision INTEGER NOT NULL,data TEXT NOT NULL,UNIQUE(resource,revision));
 CREATE TABLE IF NOT EXISTS annotations(id TEXT PRIMARY KEY,body TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS attachments(id TEXT PRIMARY KEY);
 CREATE TABLE IF NOT EXISTS mcp_receipts(mid TEXT PRIMARY KEY, fingerprint TEXT, result TEXT);
 CREATE TABLE IF NOT EXISTS deliveries(id TEXT PRIMARY KEY,body TEXT NOT NULL,status TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,due INTEGER NOT NULL,attempt INTEGER DEFAULT 0);
 `);
  }
  private last() {
    return this.sql
      .exec<{ seq: number }>("SELECT coalesce(max(seq),0) seq FROM ops_log")
      .one().seq;
  }
  private list() {
    return this.sql
      .exec<{ body: string }>("SELECT body FROM resources")
      .toArray()
      .map((r) => JSON.parse(r.body) as Resource);
  }
  private head(id: string) {
    const r = this.sql
      .exec<{ body: string; data: string }>(
        "SELECT r.body,l.data FROM resources r JOIN ops_log l ON r.head=l.seq WHERE r.id=?",
        id,
      )
      .toArray()[0];
    return r
      ? {
          item: JSON.parse(r.body) as Resource,
          event: JSON.parse(r.data) as Entry,
        }
      : undefined;
  }
  private store(item: Resource, e: Entry) {
    const seq = this.sql
      .exec<{ seq: number }>(
        "INSERT INTO ops_log(mid,resource,revision,data) VALUES (?,?,?,?) RETURNING seq",
        e.id,
        item.id,
        item.revision,
        JSON.stringify(e),
      )
      .one().seq;
    this.sql.exec(
      "INSERT OR REPLACE INTO resources(id,body,head) VALUES(?,?,?)",
      item.id,
      JSON.stringify(item),
      seq,
    );
  }
  private accept(e: Entry, change?: Change) {
    const { hash, ...header } = e;
    if (
      !e.id ||
      typeof e.id !== "string" ||
      hash !== digest(header) ||
      e.schemaVersion !== 1
    )
      throw Error("版本校验失败");
    if (
      this.sql.exec("SELECT 1 FROM ops_log WHERE mid=?", e.id).toArray().length
    )
      return;
    const prev = this.head(e.resourceId);
    let next: Resource;
    if (!prev) {
      if (!e.snapshot || e.parent !== null || e.beforeHash !== "")
        throw new Conflict(e.resourceId);
      next = e.snapshot;
    } else if (
      e.beforeHash === prev.event.afterHash &&
      e.revision === prev.item.revision + 1 &&
      e.parent === prev.event.hash
    ) {
      next = patches.patch(
        structuredClone(prev.item),
        structuredClone(e.delta),
      ) as Resource;
    } else if (
      change?.op === "cell" &&
      prev.item.kind === "table" &&
      !prev.item.deleted
    ) {
      const row = prev.item.rows.find((r) => r.id === change.recordId);
      if (
        !row ||
        (row.cells[change.fieldId] ?? "") !== change.before ||
        (prev.item.fields &&
          !prev.item.fields.some((f) => f.id === change.fieldId))
      )
        throw new Conflict(e.resourceId);
      next = structuredClone(prev.item);
      next.rows.find((r) => r.id === row.id)!.cells[change.fieldId] =
        change.after;
      next.revision++;
      e = entry(next, prev.item, prev.event, {
        mutationId: e.id,
        actorId: "owner",
        source: "web",
        clientId: e.clientId,
        baseRevision: prev.item.revision,
        resourceId: next.id,
        workspaceId: "personal",
        occurredAt: new Date().toISOString(),
        change,
        schemaVersion: 1,
      });
    } else throw new Conflict(e.resourceId);
    if (
      !resourceSchema.safeParse(next).success ||
      next.id !== e.resourceId ||
      next.revision !== e.revision ||
      digest(next) !== e.afterHash ||
      (e.snapshot && digest(e.snapshot) !== e.afterHash)
    )
      throw Error("数据校验失败");
    this.store(next, e);
    if (next.workflows || prev?.item.workflows)
      this.schedule(next, prev?.item, change);
  }
  private schedule(next: Resource, prior?: Resource, change?: Change) {
    const key = (flow: string) => "daily:" + next.id + ":" + flow;
    for (const f of prior?.workflows ?? []) {
      if (
        next.deleted ||
        !next.workflows?.some(
          (x) =>
            x.id === f.id &&
            x.enabled &&
            x.live?.trigger === "daily" &&
            x.version === f.version,
        )
      )
        this.sql.exec("DELETE FROM jobs WHERE id=?", key(f.id));
    }
    if (next.deleted) return;
    for (const f of next.workflows ?? []) {
      if (
        f.enabled &&
        f.live?.trigger === "daily" &&
        !this.sql.exec("SELECT id FROM jobs WHERE id=?", key(f.id)).toArray()
          .length
      )
        this.sql.exec(
          "INSERT INTO jobs(id,due) VALUES(?,?)",
          key(f.id),
          nextDaily(f.live.hour ?? 9, f.live.zone ?? "UTC", Date.now()),
        );
    }
    if (!prior || !change || (change.op === "command" && change.restoredFrom))
      return;
    for (const run of next.workflowRuns ?? []) {
      if (
        run.revision !== next.revision ||
        run.error ||
        prior.workflowRuns?.some((r) => r.id === run.id)
      )
        continue;
      const live = next.workflows?.find(
        (f) => f.id === run.flow && f.enabled && f.version === run.version,
      )?.live;
      for (const c of run.changes) {
        if (
          c.target !== "webhook" ||
          live?.actions[c.step - 1]?.kind !== "webhook"
        )
          continue;
        const id = digest([run.id, c.step, c.row]);
        const body = JSON.stringify({
          id,
          flow: run.flow,
          source: next.id,
          row: c.row,
          value: c.after,
        });
        this.sql.exec(
          "INSERT OR IGNORE INTO deliveries VALUES(?,?,'pending')",
          id,
          body,
        );
        if (
          this.sql
            .exec(
              "SELECT id FROM deliveries WHERE id=? AND status='pending'",
              id,
            )
            .toArray().length
        )
          this.sql.exec(
            "INSERT OR IGNORE INTO jobs(id,due) VALUES(?,?)",
            "send:" + id,
            Date.now(),
          );
      }
    }
  }
  private async arm() {
    const next = this.sql
      .exec<{ due: number }>("SELECT due FROM jobs ORDER BY due LIMIT 1")
      .toArray()[0];
    if (next) await this.ctx.storage.setAlarm(next.due);
  }
  private storeRelated(related: Resource[], op: Mutation) {
    for (const r of related) {
      const old = this.head(r.id);
      const mutation: Mutation = {
        ...op,
        mutationId: digest([op.mutationId, r.id]),
        resourceId: r.id,
        baseRevision: old?.item.revision ?? -1,
        change: old
          ? { op: "command", label: "自动化" }
          : { op: "create", initial: r },
      };
      this.accept(entry(r, old?.item, old?.event, mutation), mutation.change);
    }
  }
  private async deliver(key: string) {
    const id = key.slice(5);
    const job = this.sql
      .exec<{ body: string }>(
        "SELECT body FROM deliveries WHERE id=? AND status='pending'",
        id,
      )
      .toArray()[0];
    this.sql.exec("DELETE FROM jobs WHERE id=?", key);
    if (!job) return;
    // Never accept an endpoint from a document or AI. Unknown outcomes require manual review.
    this.sql.exec("UPDATE deliveries SET status='unknown' WHERE id=?", id);
    let status = "unconfigured";
    const endpoint = this.env.LUMA_WEBHOOK_URL;
    if (
      endpoint &&
      URL.canParse(endpoint) &&
      new URL(endpoint).protocol === "https:"
    ) {
      const r = await fetch(endpoint, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(10000),
        headers: { "Content-Type": "application/json", "Idempotency-Key": id },
        body: job.body,
      });
      status = r.ok ? "sent" : "http-" + r.status;
      await r.body?.cancel();
    }
    this.sql.exec(
      "UPDATE deliveries SET status=?,body='' WHERE id=?",
      status,
      id,
    );
  }
  private daily(key: string, due: number) {
    const [, id, fid] = key.split(":");
    const prev = this.head(id);
    const flow = prev?.item.workflows?.find((f) => f.id === fid && f.enabled);
    const def = flow?.live;
    if (!prev || prev.item.deleted || !flow || def?.trigger !== "daily") {
      this.sql.exec("DELETE FROM jobs WHERE id=?", key);
      return;
    }
    const zone = def.zone ?? "UTC";
    const day = clock(new Date(due), zone).today;
    let next = nextDaily(def.hour ?? 9, zone, Date.now());
    if (clock(new Date(next), zone).today === day)
      next = nextDaily(def.hour ?? 9, zone, next);
    this.sql.exec("UPDATE jobs SET due=?, attempt=0 WHERE id=?", next, key);
    const mid = digest([key, day, flow.version]);
    if (
      this.sql.exec("SELECT 1 FROM ops_log WHERE mid=?", mid).toArray().length
    )
      return;
    const now = new Date().toISOString();
    const result = plan(
      prev.item,
      { ...prev.item, revision: prev.item.revision + 1 },
      this.list(),
      { origin: "daily", now, flow: fid, event: mid },
    );
    if (!result.runs.length) return;
    const op: Mutation = {
      clientId: "scheduler",
      workspaceId: "personal",
      source: "web",
      actorId: "owner",
      schemaVersion: 1,
      resourceId: id,
      baseRevision: prev.item.revision,
      mutationId: mid,
      occurredAt: now,
      change: { op: "command", label: "定时任务" },
    };
    this.accept(entry(result.item, prev.item, prev.event, op), op.change);
    this.storeRelated(result.related, op);
    validateResources(this.list());
  }
  private read(since: number) {
    const events = this.sql
      .exec<SqlEvent>(
        "SELECT seq,data FROM ops_log WHERE seq>? ORDER BY seq LIMIT 150",
        since,
      )
      .toArray();
    return {
      events: events.map((v) => JSON.parse(v.data) as Entry),
      seq: events.at(-1)?.seq ?? since,
      latest: this.last(),
      marks: this.sql
        .exec<{ body: string }>("SELECT body FROM annotations")
        .toArray()
        .map((v) => JSON.parse(v.body) as Annotation),
      assets: this.sql
        .exec<{ id: string }>("SELECT id FROM attachments")
        .toArray()
        .map((v) => v.id),
    };
  }
  private async notify() {
    const seq = this.last();
    for (const socket of this.ctx.getWebSockets())
      try {
        this.sendSequence(socket, seq);
      } catch {}
    const due = Date.now() + 120000;
    this.sql.exec(
      "INSERT OR IGNORE INTO jobs(id,due) VALUES('archive',?)",
      due,
    );
    await this.arm();
  }
  async alarm() {
    const jobs = this.sql
      .exec<{ id: string; due: number }>(
        "SELECT id,due FROM jobs WHERE due<=? ORDER BY due LIMIT 16",
        Date.now(),
      )
      .toArray();
    try {
      for (const job of jobs) {
        try {
          if (job.id === "archive") await this.archive();
          else if (job.id.startsWith("daily:")) {
            const seq = this.last();
            this.ctx.storage.transactionSync(() => this.daily(job.id, job.due));
            if (seq !== this.last()) await this.notify();
          } else if (job.id.startsWith("send:")) await this.deliver(job.id);
        } catch {
          this.sql.exec(
            "UPDATE jobs SET due=?,attempt=attempt+1 WHERE id=?",
            Date.now() + 300000,
            job.id,
          );
        }
      }
    } finally {
      await this.arm();
    }
  }
  private async archive() {
    const seq = this.last();
    if (!seq) return;
    const { marks, assets } = this.read(seq);
    const segments: string[] = [];
    // Immutable pages are shared by successive manifests. Seal the current tail
    // separately so a later append never rewrites an earlier checkpoint.
    let cursor = 0;
    while (cursor < seq) {
      const rows = this.sql
        .exec<SqlEvent>(
          "SELECT seq,data FROM ops_log WHERE seq>? AND seq<=? ORDER BY seq LIMIT 128",
          cursor,
          seq,
        )
        .toArray();
      if (!rows.length) throw Error("归档日志缺失");
      cursor = rows.at(-1)!.seq;
      const events = rows.map((r) => JSON.parse(r.data));
      const key = digest(events);
      segments.push(key);
      const path = "segments/" + key + ".gz";
      if (!(await this.env.FILES.head(path))) {
        const stream = new Blob([JSON.stringify(events)])
          .stream()
          .pipeThrough(new CompressionStream("gzip"));
        await this.env.FILES.put(
          path,
          await new Response(stream).arrayBuffer(),
        );
      }
    }
    const data = { seq, marks, assets, segments, schemaVersion: 1 };
    const hash = digest(data);
    await this.env.FILES.put(
      "backups/" + seq + "-" + hash + ".json",
      JSON.stringify({ ...data, hash, createdAt: new Date().toISOString() }),
    );
    if (this.last() === seq)
      this.sql.exec("DELETE FROM jobs WHERE id='archive'");
    else
      this.sql.exec(
        "UPDATE jobs SET due=? WHERE id='archive'",
        Date.now() + 120000,
      );
  }
  async fetch(req: Request) {
    const url = new URL(req.url);
    const path = url.pathname;
    if (path === "/initialized")
      return Response.json({
        initialized:
          this.last() > 0 ||
          this.sql
            .exec(
              "SELECT 1 FROM resources UNION ALL SELECT 1 FROM attachments LIMIT 1",
            )
            .toArray().length > 0,
      });
    if (path === "/disconnect" && req.method === "POST") {
      const tag = url.searchParams.get("session");
      const except = url.searchParams.get("except");
      for (const ws of this.ctx.getWebSockets(tag ?? undefined)) {
        if (except && this.ctx.getTags(ws).includes(except)) continue;
        ws.close(4001, "Signed out");
      }
      return Response.json({ ok: true });
    }
    if (path === "/socket") {
      const pair = new WebSocketPair();
      this.ctx.acceptWebSocket(pair[1], [req.headers.get("X-Session")!]);
      pair[1].serializeAttachment({
        expires: Number(req.headers.get("X-Expires")),
      });
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    if (path === "/activity-detail") {
      const args = url.searchParams;
      const events = this.sql
        .exec<{ data: string }>(
          "SELECT data FROM ops_log WHERE resource=? AND revision<=? ORDER BY revision",
          args.get("resource")!,
          Number(args.get("revision")),
        )
        .toArray()
        .map((v) => JSON.parse(v.data) as Entry);
      try {
        return Response.json(
          changeDetail(
            events,
            args.get("mutation")!,
            args.get("record") ?? undefined,
          ),
        );
      } catch {
        return new Response(null, { status: 404 });
      }
    }
    if (path === "/history") {
      const events = this.sql
        .exec<{ data: string }>(
          "SELECT data FROM ops_log WHERE resource=? AND revision>? ORDER BY revision LIMIT 150",
          url.searchParams.get("id") ?? "",
          Number(url.searchParams.get("after") ?? -1),
        )
        .toArray()
        .map((r) => JSON.parse(r.data));
      return Response.json({ events });
    }
    if (path === "/pull")
      return Response.json(
        this.read(Math.max(0, Number(url.searchParams.get("since")) || 0)),
      );
    if (path === "/list")
      return Response.json(
        this.list()
          .filter(
            (r) =>
              !r.deleted &&
              !r.detailOf &&
              r.title
                .toLowerCase()
                .includes((url.searchParams.get("q") ?? "").toLowerCase()),
          )
          .map(({ id, kind, title, revision, parent }) => ({
            id,
            kind,
            title,
            revision,
            parent,
          })),
      );
    if (path === "/item") {
      const r = this.head(url.searchParams.get("id") ?? "")?.item;
      if (!r || r.deleted) return new Response(null, { status: 404 });
      let parent = r.parent;
      while (parent) {
        const p = this.head(parent)?.item;
        if (!p || p.deleted) return new Response(null, { status: 404 });
        parent = p.parent;
      }
      if (url.searchParams.has("maps"))
        return r.kind === "note"
          ? Response.json({
              id: r.id,
              revision: r.revision,
              maps: mapsIn(r.doc),
            })
          : new Response(null, { status: 400 });
      if (url.searchParams.has("workflows"))
        return Response.json({
          id: r.id,
          revision: r.revision,
          workflows: r.workflows ?? [],
          runs: (r.workflowRuns ?? []).map((run) => ({
            ...run,
            deliveries: run.changes
              .filter((c) => c.target === "webhook")
              .map((c) => {
                const id = digest([run.id, c.step, c.row]);
                return {
                  step: c.step,
                  row: c.row,
                  status:
                    this.sql
                      .exec<{ status: string }>(
                        "SELECT status FROM deliveries WHERE id=?",
                        id,
                      )
                      .toArray()[0]?.status ?? "untracked",
                };
              }),
          })),
          formulaDrafts: r.kind === "table" ? r.formulaDrafts : undefined,
        });
      if (url.searchParams.has("offset")) {
        if (r.kind !== "table") return new Response(null, { status: 400 });
        const sheet = readSheet(r),
          start = Number(url.searchParams.get("offset"));
        return Response.json({
          id: r.id,
          revision: r.revision,
          fields: sheet.fields ?? initialFields,
          total: sheet.rows.length,
          rows: sheet.rows.slice(
            start,
            start + Number(url.searchParams.get("limit")),
          ),
        });
      }
      return Response.json(r);
    }
    if (req.method !== "POST") return new Response(null, { status: 405 });
    if (path === "/archive") {
      await this.archive();
      await this.arm();
      return Response.json({ seq: this.last() });
    }
    try {
      const input = JSON.parse(await req.text(), (k, v) => {
        if (["__proto__", "prototype", "constructor"].includes(k))
          throw Error("非法属性");
        return v;
      });
      if (path === "/simulate") {
        const item = this.head(input.id)?.item;
        if (!item || item.deleted) return new Response(null, { status: 404 });
        let parent = item.parent;
        while (parent) {
          const p = this.head(parent)?.item;
          if (!p || p.deleted) return new Response(null, { status: 404 });
          parent = p.parent;
        }
        if (input.formula !== undefined && item.kind === "table") {
          const fields = item.fields ?? initialFields;
          const report = inspectFormula(input.formula, fields);
          if (report.error) return Response.json(report);
          const id = crypto.randomUUID();
          const t = readSheet(item);
          const rows = calculate(
            {
              ...t,
              fields: [
                ...fields,
                { id, title: "", type: "formula", formula: input.formula },
              ],
            },
            this.list(),
            "",
            clock(),
            undefined,
            undefined,
            5,
          );
          return Response.json({
            ...report,
            samples: rows.map((r) => r.cells[id]),
          });
        }
        const def = definitionSchema.parse(input.definition);
        const error = validateFlow(def, item, this.list());
        return Response.json(
          error ? { error } : simulate(def, item, this.list()),
        );
      }
      if (path === "/mcp-create" || path === "/mcp-edit") {
        const create = path === "/mcp-create";
        const mutationId = z.string().uuid().parse(input.mutationId);
        const id = create ? "mcp-" + mutationId : input.id;
        const prev = this.head(id);
        const fingerprint = digest({ path, input });
        const receipt = this.sql
          .exec<{ fingerprint: string; result: string }>(
            "SELECT fingerprint,result FROM mcp_receipts WHERE mid=?",
            mutationId,
          )
          .toArray()[0];
        if (receipt) {
          if (receipt.fingerprint !== fingerprint) throw new Conflict(id);
          return Response.json(JSON.parse(receipt.result), {
            headers: { "X-Replay": "1" },
          });
        }
        if (
          this.sql
            .exec("SELECT 1 FROM ops_log WHERE mid=?", mutationId)
            .toArray().length
        )
          throw new Conflict(id);
        if (
          create
            ? !!prev
            : !prev ||
              prev.item.deleted ||
              prev.item.revision !== input.expectedRevision
        )
          throw new Conflict(id);
        const paragraphs = () =>
          z
            .string()
            .max(100000)
            .parse(input.text)
            .split("\n")
            .map((line) => ({
              type: "paragraph",
              attrs: { block_id: crypto.randomUUID() },
              ...(line ? { content: [{ type: "text", text: line }] } : {}),
            }));
        const item: Resource = create
          ? {
              id,
              kind: "note",
              revision: 0,
              parent: null,
              title: z.string().max(500).parse(input.title),
              doc: { type: "doc", content: paragraphs() },
            }
          : structuredClone(prev!.item);
        let mapResult: {} | undefined;
        let recordId: string | undefined;
        if (!create) {
          item.revision++;
          if (
            item.kind === "note" &&
            [
              "create_map",
              "add_place",
              "update_place",
              "delete_place",
            ].includes(input.action)
          ) {
            let parent = item.parent;
            while (parent) {
              const p = this.head(parent)?.item;
              if (!p || p.deleted) throw new Conflict(id);
              parent = p.parent;
            }
            mapResult = editMap(item.doc, input.action, input, mutationId);
          } else if (
            input.action === "draft_formula" &&
            item.kind === "table"
          ) {
            if (
              inspectFormula(input.formula, item.fields ?? initialFields).error
            )
              throw Error("invalid");
            item.formulaDrafts = [
              ...(item.formulaDrafts ?? []),
              { id: mutationId, title: input.title, formula: input.formula },
            ];
          } else if (
            input.action === "draft_workflow" &&
            (item.kind === "note" || item.kind === "table")
          ) {
            const draft = definitionSchema.parse(input.definition);
            if (validateFlow(draft, item, this.list())) throw Error("invalid");
            const flow: Flow = {
              id: mutationId,
              version: 0,
              enabled: false,
              draft,
            };
            item.workflows = [...(item.workflows ?? []), flow];
          } else if (input.action === "append_note" && item.kind === "note") {
            item.doc.content = [...(item.doc.content ?? []), ...paragraphs()];
          } else if (
            item.kind === "table" &&
            ["update_record", "create_record"].includes(input.action)
          ) {
            recordId = input.recordId ?? "mcp-" + mutationId;
            assignRecord(
              item,
              recordId!,
              input.cells,
              input.action === "create_record",
            );
          } else throw Error("Invalid edit");
        }
        if (item.kind === "table" && prev?.item.kind === "table")
          Object.assign(item, applyRules(prev.item, item, "mcp"));
        const op: Mutation = {
          workspaceId: "personal",
          actorId: "owner",
          clientId: "mcp",
          resourceId: id,
          mutationId,
          source: "mcp",
          schemaVersion: 1,
          baseRevision: prev?.item.revision ?? -1,
          occurredAt: new Date().toISOString(),
          change: create
            ? { op: "create", initial: item }
            : { op: "command", label: input.action },
        };
        const effects =
          prev && item.workflows?.length && !input.action?.startsWith("draft_")
            ? plan(prev.item, item, this.list(), {
                origin: "mcp",
                event: mutationId,
                now: op.occurredAt,
              })
            : undefined;
        const result = { id, revision: item.revision, recordId, ...mapResult };
        this.ctx.storage.transactionSync(() => {
          this.accept(
            entry(effects?.item ?? item, prev?.item, prev?.event, op),
            op.change,
          );
          if (effects) this.storeRelated(effects.related, op);
          validateResources(this.list());
          this.sql.exec(
            "INSERT INTO mcp_receipts VALUES(?,?,?)",
            mutationId,
            fingerprint,
            JSON.stringify(result),
          );
        });
        await this.notify();
        return Response.json(result);
      }
      if (path !== "/push") return new Response(null, { status: 404 });
      const data = packet.parse(input);
      for (const id of data.assets)
        if (!(await this.env.FILES.head("assets/" + id)))
          throw Error("附件尚未上传");
      this.ctx.storage.transactionSync(() => {
        if (data.expectedSeq !== undefined && data.expectedSeq !== this.last())
          throw new Conflict("workspace");
        if (data.initialize && this.last() > 0) throw new Conflict("workspace");
        for (const { entry: e, change } of data.events) this.accept(e, change);
        for (const m of data.marks)
          this.sql.exec(
            "INSERT OR REPLACE INTO annotations VALUES(?,?)",
            m.id,
            JSON.stringify(m),
          );
        for (const id of data.assets)
          this.sql.exec("INSERT OR IGNORE INTO attachments VALUES(?)", id);
        validateResources(this.list());
      });
      await this.notify();
      return Response.json({ seq: this.last() });
    } catch (e) {
      return e instanceof Conflict
        ? Response.json({ conflict: e.message }, { status: 409 })
        : Response.json({ error: "工作区写入校验失败" }, { status: 400 });
    }
  }
  private sendSequence(ws: WebSocket, seq: number) {
    if (!(ws.deserializeAttachment()?.expires > Date.now()))
      return ws.close(4001, "Session expired");
    ws.send(JSON.stringify({ seq }));
  }
  webSocketMessage(ws: WebSocket) {
    this.sendSequence(ws, this.last());
  }
  webSocketClose(ws: WebSocket, code: number, reason: string) {
    ws.close(code, reason);
  }
}
