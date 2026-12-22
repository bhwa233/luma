import { aliases, pipeline, previewRequest, failureReason } from "./external";
import { Assistant } from "./ai";
import { Notifications } from "./notifications";
import { remindersOf } from "@luma/contracts";
import { Forms } from "./forms";
import {
  importSelection,
  patchResources,
  purgeTargets,
  removedItems,
  restoreRemoved,
} from "@luma/contracts";
import {
  builtinTemplates,
  fromTemplate,
  plainText,
  isNoteEdit,
  replay,
} from "@luma/contracts";
import { assetBytes } from "@luma/contracts";
import { attachments, modify, query, validateFields, views } from "./commands";
import type { Command } from "./operations";
import { editMap, mapsIn } from "@luma/contracts";
import { plan, nextScheduled, simulate, validateFlow } from "@luma/automation";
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
  private assistant = new Assistant(this.sql, this.env);
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql.exec(`
 CREATE TABLE IF NOT EXISTS resources(id TEXT PRIMARY KEY,body TEXT NOT NULL,head INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS ops_log(seq INTEGER PRIMARY KEY AUTOINCREMENT,mid TEXT NOT NULL UNIQUE,resource TEXT NOT NULL,revision INTEGER NOT NULL,data TEXT NOT NULL,UNIQUE(resource,revision));
 CREATE TABLE IF NOT EXISTS annotations(id TEXT PRIMARY KEY,body TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS attachments(id TEXT PRIMARY KEY);
 CREATE TABLE IF NOT EXISTS templates(id TEXT PRIMARY KEY,body TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS mcp_receipts(mid TEXT PRIMARY KEY, fingerprint TEXT, result TEXT);
 CREATE TABLE IF NOT EXISTS deliveries(id TEXT PRIMARY KEY,body TEXT NOT NULL,status TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS ai_requests(id TEXT PRIMARY KEY,fingerprint TEXT NOT NULL,expires INTEGER NOT NULL,result TEXT);
 CREATE TABLE IF NOT EXISTS report_receipts(id TEXT PRIMARY KEY);
 CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,due INTEGER NOT NULL,attempt INTEGER DEFAULT 0);
 `);
  }
  private notifications = new Notifications(this.sql, this.env, (id) => {
    const r = this.head(id)?.item;
    return r && this.visible(r) ? r : undefined;
  });
  private forms = new Forms(
    this.sql,
    this.env,
    (id) => {
      const r = this.head(id)?.item;
      return r && this.visible(r) ? r : undefined;
    },
    (before, after, mid) => {
      (after.reminders ??= []).push({
        id: mid,
        title: after.title || "Luma",
        row: "form-" + mid,
        due: Date.now(),
      });
      const op: Mutation = {
        workspaceId: "personal",
        actorId: "anonymous",
        source: "form",
        clientId: "public-form",
        resourceId: after.id,
        schemaVersion: 1,
        occurredAt: new Date().toISOString(),
        baseRevision: before.revision,
        mutationId: mid,
        change: { op: "command", label: "公开表单提交" },
      };
      this.accept(
        entry(
          applyRules(before, after, "form"),
          before,
          this.head(before.id)!.event,
          op,
        ),
        op.change,
      );
    },
    (fn) => this.ctx.storage.transactionSync(fn),
  );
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
    if (prev?.item.purged) throw new Conflict(e.resourceId);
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
    this.notifications.schedule(next, prev?.item);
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
          nextScheduled(f.live, Date.now()),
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
      if (
        live &&
        ["http", "ai"].includes(live.actions[0].kind) &&
        run.changes.some((c) => c.target === "external")
      )
        this.sql.exec(
          "INSERT OR IGNORE INTO jobs(id,due) VALUES(?,?)",
          "external:" + next.id + ":" + run.id,
          Date.now(),
        );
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
  private async external(key: string) {
    const [, id, rid] = key.split(":");
    const prev = this.head(id),
      source = prev?.item;
    const remove = () => this.sql.exec("DELETE FROM jobs WHERE id=?", key);
    if (!prev || source?.kind !== "table" || !this.visible(source)) {
      remove();
      return;
    }
    const copy = structuredClone(source),
      run = copy.workflowRuns?.find((r) => r.id === rid);
    const def = copy.workflows?.find(
      (f) => f.enabled && f.id === run?.flow && f.version === run.version,
    )?.live;
    if (
      !run ||
      run.error ||
      !run.changes.some((c) => c.target === "external")
    ) {
      remove();
      return;
    }
    let result: Awaited<ReturnType<typeof pipeline>> | undefined;
    try {
      if (
        !def ||
        run.revision !== source.revision ||
        validateFlow(def, source, this.list()) ||
        !["http", "ai"].includes(def.actions[0].kind)
      )
        throw Error();
      result = await pipeline(
        this.env,
        this.assistant,
        copy,
        run,
        def,
        (id) =>
          !!this.sql
            .exec("SELECT 1 FROM report_receipts WHERE id=?", id)
            .toArray().length,
        (id) => {
          const item = this.head(id)?.item;
          return item && this.visible(item) ? item : undefined;
        },
      );
    } catch {
      result = undefined;
    }
    const finish = (ok: boolean) =>
      this.ctx.storage.transactionSync(() => {
        remove();
        const head = this.head(id);
        if (!head || head.item.deleted || !this.visible(head.item)) return;
        const stale =
          head.item.revision !== source.revision ||
          source.revision !== run.revision ||
          Array.from(result?.targets.values() ?? []).some((target) => {
            const item = this.head(target.id)?.item;
            return (
              !item ||
              !this.visible(item) ||
              item.revision !== target.revision - 1
            );
          });
        const success = ok && result && !stale;
        const next =
          success && result ? result.table : structuredClone(head.item);
        const log = next.workflowRuns?.find((r) => r.id === rid);
        if (!log) return;
        if (success && result) Object.assign(log, result.run);
        if (!success || log.error) {
          log.error = stale ? "revision" : "external";
          if (!success) {
            log.reason = stale
              ? "revision"
              : (run.reason ?? (ok ? "external" : "snapshot"));
            log.failedStep = run.failedStep ?? 1;
            log.changes = [];
            log.count = 0;
          }
          if (
            !next.reminders?.some(
              (r) =>
                r.title === run.name + " · " + log.error &&
                !r.archived &&
                !r.cancelled,
            )
          )
            (next.reminders ??= []).push({
              id: digest([key, "failure"]),
              title: run.name + " · " + log.error,
              due: Date.now(),
            });
        }
        next.revision++;
        const op: Mutation = {
          clientId: "scheduler",
          workspaceId: "personal",
          source: "web",
          actorId: "owner",
          schemaVersion: 1,
          resourceId: id,
          baseRevision: head.item.revision,
          mutationId: digest([key, "finish"]),
          occurredAt: new Date().toISOString(),
          change: { op: "command", label: run.name },
        };
        this.accept(entry(next, head.item, head.event, op), op.change);
        if (success && result) {
          for (const receipt of result.receipts) {
            if (this.head(receipt)) throw Error();
            this.sql.exec("INSERT INTO report_receipts VALUES(?)", receipt);
          }
          this.storeRelated([...result.notes, ...result.targets.values()], op);
        }
        validateResources(this.list());
      });
    try {
      finish(true);
    } catch {
      finish(false);
    }
    await this.notify();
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
    const next = nextScheduled(def, Date.now(), due);
    this.sql.exec("UPDATE jobs SET due=?, attempt=0 WHERE id=?", next, key);
    if (!this.visible(prev.item)) return;
    const mid = digest([key, def.interval ? due : day, flow.version]);
    if (
      this.sql.exec("SELECT 1 FROM ops_log WHERE mid=?", mid).toArray().length
    )
      return;
    const now = new Date(due).toISOString();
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
          if (job.id.startsWith("external:")) await this.external(job.id);
          else if (job.id === "archive") await this.archive();
          else if (job.id.startsWith("notice:"))
            await this.notifications.deliver(job.id);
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
  private templates(deleted = false) {
    return [
      ...builtinTemplates(),
      ...this.sql
        .exec<{ body: string }>("SELECT body FROM templates")
        .toArray()
        .map(
          (r) =>
            JSON.parse(r.body) as Extract<Resource, { kind: "table" | "note" }>,
        ),
    ].filter((t) => !!t.deleted === deleted);
  }
  private changeCounts = new Map<string, number>();
  private activityDetail(
    resource: string,
    revision: number,
    mutation: string,
    record: string | null,
  ) {
    const events = this.sql
      .exec<{ data: string }>(
        "SELECT data FROM ops_log WHERE resource=? AND revision<=? ORDER BY revision",
        resource,
        revision,
      )
      .toArray()
      .map((v) => JSON.parse(v.data) as Entry);

    const detail = changeDetail(events, mutation, record || undefined);
    if (
      (events.at(-1)?.op === "create" &&
        events.at(-1)?.snapshot?.importBatch) ||
      ["batch_resources", "purge_resources"].includes(events.at(-1)!.summary)
    ) {
      const receipt = this.sql
        .exec<{ result: string }>(
          "SELECT result FROM mcp_receipts WHERE mid=?",
          mutation,
        )
        .toArray()[0];
      const batch = JSON.parse(receipt.result).items as {
        id: string;
        revision: number;
      }[];
      detail.changes = batch.flatMap(({ id, revision }, i) => {
        const log = i
          ? this.log(id).filter((e) => e.revision <= revision)
          : events;
        const info = changeDetail(log, i ? digest([mutation, id]) : mutation);
        return info.changes.map((c) => ({
          ...c,
          field: (info.title || id) + " · " + c.field,
        }));
      });
    }
    return detail;
  }
  private log(id: string) {
    return this.sql
      .exec<{ data: string }>(
        "SELECT data FROM ops_log WHERE resource=? ORDER BY revision",
        id,
      )
      .toArray()
      .map((r) => JSON.parse(r.data) as Entry);
  }
  private visible(item: Resource) {
    let r: Resource | undefined = item;
    while (r) {
      if (r.deleted) return false;
      if (!r.parent) return true;
      r = this.head(r.parent)?.item;
    }
    return false;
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
      this.notifications.disconnect(tag, except);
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
    if (path === "/activity-summaries") {
      const rows =
        await req.json<
          {
            seq: number;
            resource: string;
            revision: number;
            mutation_id: string;
            record_id: string | null;
          }[]
        >();
      const counts: Record<number, number> = {};
      for (const row of rows) {
        const key = row.mutation_id;
        let count = this.changeCounts.get(key);
        if (count === undefined) {
          try {
            count = this.activityDetail(
              row.resource,
              row.revision,
              key,
              row.record_id,
            ).changes.length;
          } catch {
            continue;
          }
          if (this.changeCounts.size >= 500) this.changeCounts.clear();
          this.changeCounts.set(key, count);
        }
        counts[row.seq] = count;
      }
      return Response.json(counts);
    }
    if (path === "/activity-detail") {
      const args = url.searchParams;
      try {
        return Response.json(
          this.activityDetail(
            args.get("resource")!,
            Number(args.get("revision")),
            args.get("mutation")!,
            args.get("record"),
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
    if (path === "/automations") {
      const jobs = new Map(
        this.sql
          .exec<{ id: string; due: number }>(
            "SELECT id,due FROM jobs WHERE id LIKE 'daily:%'",
          )
          .toArray()
          .map((j) => [j.id, j.due]),
      );
      return Response.json(
        this.list()
          .filter(
            (r) =>
              this.visible(r) &&
              !r.detailOf &&
              (r.workflows?.length || (r.kind === "table" && r.rules?.length)),
          )
          .map((r) => ({
            id: r.id,
            title: r.title,
            revision: r.revision,
            workflows: (r.workflows ?? []).map((f) => ({
              ...f,
              nextAt: jobs.get("daily:" + r.id + ":" + f.id) ?? null,
              last: r.workflowRuns?.find((run) => run.flow === f.id),
            })),
            rules:
              r.kind === "table"
                ? r.rules?.map((f) => ({
                    ...f,
                    last: r.runs?.find((run) => run.id === f.id),
                  }))
                : undefined,
          })),
      );
    }
    if (path === "/connections") return Response.json(aliases(this.env));
    if (path === "/list")
      return Response.json(
        this.list()
          .filter(
            (r) =>
              this.visible(r) &&
              !r.detailOf &&
              (
                r.title +
                " " +
                (url.searchParams.has("q")
                  ? r.kind === "note"
                    ? plainText(r.doc)
                    : r.kind === "table"
                      ? readSheet(r)
                          .rows.map((row) => Object.values(row.cells).join(" "))
                          .join(" ")
                      : ""
                  : "")
              )
                .toLowerCase()
                .includes((url.searchParams.get("q") ?? "").toLowerCase()),
          )
          .map(
            ({
              id,
              kind,
              title,
              revision,
              parent,
              order,
              favorite,
              favoriteOrder,
            }) => ({
              favoriteOrder,
              order,
              favorite,
              id,
              kind,
              title,
              revision,
              parent,
            }),
          ),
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
      if (path === "/preview-http") {
        const key = z.string().regex(/^[\w-]{1,160}$/);
        const { connection, params } = z
          .strictObject({
            connection: key,
            params: z.record(key, z.string().max(8192)),
          })
          .parse(input);
        if (Object.keys(params).length > 10) throw Error("params");
        try {
          return Response.json({
            values: await previewRequest(this.env, connection, params),
          });
        } catch (e) {
          return Response.json({ error: failureReason(e) });
        }
      }
      if (path === "/ai/suggest") {
        const id = z.string().uuid().parse(input.mutationId),
          prompt = z.string().trim().min(1).max(24000).parse(input.prompt);
        const fingerprint = digest([prompt]);
        this.sql.exec("DELETE FROM ai_requests WHERE expires<?", Date.now());
        const prior = this.sql
          .exec<{ fingerprint: string; result: string | null }>(
            "SELECT fingerprint,result FROM ai_requests WHERE id=?",
            id,
          )
          .toArray()[0];
        if (prior) {
          if (prior.fingerprint !== fingerprint || prior.result === null)
            throw new Conflict(id);
          return Response.json(
            { text: prior.result },
            { headers: { "X-Replay": "1" } },
          );
        }
        this.sql.exec(
          "INSERT INTO ai_requests VALUES(?,?,?,NULL)",
          id,
          fingerprint,
          Date.now() + 86400000,
        );
        try {
          const text = await this.assistant.complete(prompt);
          this.sql.exec("UPDATE ai_requests SET result=? WHERE id=?", text, id);
          return Response.json({ text });
        } catch {
          this.sql.exec("DELETE FROM ai_requests WHERE id=?", id);
          throw Error("model");
        }
      }
      if (path === "/ai/settings") return await this.assistant.settings(input);
      if (path === "/ai/chat") return this.assistant.stream(input, req.signal);
      if (path === "/notifications")
        return this.notifications.configure(input.data, input.session);
      if (path === "/mcp-form") return this.forms.owner(input);
      if (path === "/respond") {
        const res = await this.forms.respond(input);
        if (input.answer && res.ok) await this.notify();
        return res;
      }
      if (path === "/query") {
        const q = input as Command;
        if (q.action === "attachment_inventory") {
          const refs = new Map<string, { id: string; title: string }[]>();
          for (const r of this.list().filter((x) => this.visible(x))) {
            for (const a of attachments(r))
              refs.set(a.id, [
                ...(refs.get(a.id) ?? []),
                { id: r.id, title: r.title },
              ]);
          }
          const ids = this.sql
            .exec<{ id: string }>(
              "SELECT id FROM attachments ORDER BY rowid DESC",
            )
            .toArray()
            .map((r) => r.id)
            .filter((id) => !q.unused || !refs.has(id));
          const rows = [];
          for (const id of ids.slice(q.offset, q.offset + q.limit)) {
            const obj = await this.env.FILES.get("assets/" + id);
            if (!obj) continue;
            const f = await obj.json<{
              type: string;
              name: string;
              createdAt?: number;
              size?: number;
              data?: string;
            }>();
            const data = f.data?.slice(f.data.indexOf(",") + 1) ?? "";
            rows.push({
              id,
              type: f.type,
              name: f.name,
              createdAt: f.createdAt ?? obj.uploaded.getTime(),
              size: f.size ?? assetBytes(data),
              refs: refs.get(id) ?? [],
            });
          }
          return Response.json({ total: ids.length, rows });
        }
        if (q.action === "list_reminders") {
          const rows = this.list()
            .filter((i) => (!q.id || q.id === i.id) && this.visible(i))
            .flatMap((i) =>
              remindersOf(i).map((m) => ({
                ...m,
                resource: i.id,
                revision: i.revision,
              })),
            )
            .sort((a, b) => b.due - a.due);
          return Response.json({
            total: rows.length,
            rows: rows.slice(q.offset, q.offset + q.limit),
          });
        }
        if (q.action === "preview_import") {
          const available = importSelection(input.items, this.list());
          return Response.json({
            batch: input.batch,
            warnings: input.warnings,
            assets: input.assets,
            skipped: input.items.length - available.length,
            items: available.map(({ id, kind, title, importPath }) => ({
              id,
              kind,
              title,
              path: importPath,
            })),
          });
        }
        if (q.action === "export_workspace") {
          if (q.root) {
            const folder = this.head(q.root)?.item;
            if (folder?.kind !== "folder" || !this.visible(folder))
              return new Response(null, { status: 404 });
          }
          return Response.json(this.list().filter((r) => this.visible(r)));
        }
        if (q.action === "list_recent_notes") {
          const recent = [];
          for (const note of this.list()) {
            if (note.kind !== "note" || note.detailOf || !this.visible(note))
              continue;
            const { id, title, parent, revision } = note;
            for (const row of this.sql.exec<{ data: string }>(
              "SELECT data FROM ops_log WHERE resource=? ORDER BY revision DESC",
              id,
            )) {
              const event = JSON.parse(row.data) as Entry;
              if (!isNoteEdit(event)) continue;
              recent.push({
                id,
                title,
                parent,
                revision,
                editedAt: event.createdAt,
              });
              break;
            }
          }
          return Response.json(
            recent
              .sort(
                (a, b) => b.editedAt - a.editedAt || a.id.localeCompare(b.id),
              )
              .slice(0, q.limit),
          );
        }
        if (q.action === "preview_trash") {
          const r = this.head(q.id)?.item;
          if (!r?.deleted || r.purged || r.detailOf)
            return new Response(null, { status: 404 });
          return Response.json({
            resource: r,
            targets: purgeTargets([r], this.list()).map(({ id, revision }) => ({
              id,
              expectedRevision: revision,
            })),
          });
        }
        if (
          q.action === "list_templates" ||
          q.action === "list_deleted_templates"
        )
          return Response.json(
            this.templates(q.action === "list_deleted_templates").map(
              ({ id, title, kind, revision }) => ({
                id,
                title,
                kind,
                revision,
              }),
            ),
          );
        if (q.action === "list_trash")
          return Response.json(
            this.list()
              .filter((v) => v.deleted && !v.purged)
              .slice(q.offset, q.offset + q.limit)
              .map(({ id, title, kind, parent, revision }) => ({
                id,
                title,
                kind,
                parent,
                revision,
              })),
          );
        const item = this.head(input.id)?.item;
        if (!item || !this.visible(item))
          return new Response(null, { status: 404 });
        if (item.kind === "table") {
          if (q.action === "list_fields")
            return Response.json({
              revision: item.revision,
              fields: item.fields ?? initialFields,
            });
          if (q.action === "list_views")
            return Response.json({
              revision: item.revision,
              views: views(item),
            });
          if (q.action === "read_record") {
            const t = readSheet(item),
              row = t.rows.find((r) => r.id === q.recordId);
            if (!row) return new Response(null, { status: 404 });
            return Response.json({
              revision: t.revision,
              row,
              computed: calculate(t, this.list()).find(
                (r) => r.id === q.recordId,
              )?.cells,
            });
          }
          if (q.action === "query_records")
            return Response.json(query(item, q, this.list()));
        }
        if (q.action === "list_blocks" && item.kind === "note") {
          const nodes = item.doc.content ?? [];
          return Response.json({
            revision: item.revision,
            total: nodes.length,
            blocks: nodes
              .slice(q.offset, q.offset + q.limit)
              .map((node, i) => ({
                blockId: node.attrs?.block_id ?? "index-" + (q.offset + i),
                node,
              })),
          });
        }
        if (q.action === "list_attachments")
          return Response.json(attachments(item));
        const log = this.log(item.id);
        if (q.action === "list_removed") {
          const items = removedItems(item, log);
          return Response.json({
            revision: item.revision,
            total: items.length,
            items: items.slice(q.offset, q.offset + q.limit),
          });
        }
        if (q.action === "list_history")
          return Response.json({
            total: log.length,
            items: log
              .reverse()
              .slice(q.offset, q.offset + q.limit)
              .map(({ id, revision, summary, source, createdAt }) => ({
                id,
                revision,
                summary,
                source,
                createdAt,
              })),
          });
        if (q.action === "read_version")
          return Response.json(replay(log, q.revision));
        if (q.action === "compare_versions")
          return Response.json({
            delta: patches.diff(replay(log, q.from), replay(log, q.to)) ?? null,
          });
        throw Error("query");
      }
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
        const id = create
          ? "mcp-" + mutationId
          : (input.id ?? input.templateId ?? input.targets?.[0]?.id);
        if (
          input.action === "upload_attachment" ||
          input.action === "complete_attachment"
        ) {
          const assetId =
            input.action === "complete_attachment"
              ? input.assetId
              : digest(input.data);
          if (!(await this.env.FILES.head("assets/" + assetId)))
            throw Error("missing asset");
        }
        const prev = this.head(id);
        const { channel, ...args } = input;
        const fingerprint = digest({ path, input: args });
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
        if (input.action === "commit_import") {
          if (input.parent) {
            const folder = this.head(input.parent)?.item;
            if (folder?.kind !== "folder" || !this.visible(folder))
              throw new Conflict(input.parent);
          }
          const pending = importSelection(
            input.items,
            this.list(),
            input.exclude,
          );
          const result = {
            batch: input.batch,
            revision: pending.length ? 0 : undefined,
            items: pending.map(({ id, revision }) => ({ id, revision })),
          };
          this.ctx.storage.transactionSync(() => {
            pending.forEach((item, i) => {
              const op: Mutation = {
                workspaceId: "personal",
                actorId: "owner",
                source: channel === "api" ? "api" : "mcp",
                clientId: channel ?? "mcp",
                resourceId: item.id,
                schemaVersion: 1,
                occurredAt: new Date().toISOString(),
                baseRevision: -1,
                mutationId: i ? digest([mutationId, item.id]) : mutationId,
                change: { op: "create", initial: item },
              };
              this.accept(entry(item, undefined, undefined, op), op.change);
            });
            for (const asset of new Set<string>(
              pending.flatMap((r) => input.references[r.id] ?? []),
            ))
              this.sql.exec(
                "INSERT OR IGNORE INTO attachments VALUES(?)",
                asset,
              );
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
        if (
          input.action === "batch_resources" ||
          input.action === "purge_resources"
        ) {
          const cmd = input as Extract<
            Command,
            { action: "batch_resources" | "purge_resources" }
          >;
          const heads = cmd.targets.map((t) => {
            const h = this.head(t.id);
            if (!h || h.item.revision !== t.expectedRevision)
              throw new Conflict(t.id);
            return h;
          });
          const updated = patchResources(
            heads.map((h) => h.item),
            cmd.action === "purge_resources" ? { purge: true } : cmd.patch,
            this.list(),
          );
          const result = {
            revision: updated[0].revision,
            items: updated.map(({ id, revision }) => ({ id, revision })),
          };
          this.ctx.storage.transactionSync(() => {
            updated.forEach((item, i) => {
              const op: Mutation = {
                workspaceId: "personal",
                actorId: "owner",
                source: channel === "api" ? "api" : "mcp",
                clientId: channel ?? "mcp",
                resourceId: item.id,
                schemaVersion: 1,
                occurredAt: new Date().toISOString(),
                baseRevision: heads[i].item.revision,
                mutationId: i ? digest([mutationId, item.id]) : mutationId,
                change: { op: "command", label: cmd.action },
              };
              this.accept(
                entry(item, heads[i].item, heads[i].event, op),
                op.change,
              );
            });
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
        if (
          [
            "save_template",
            "rename_template",
            "delete_template",
            "restore_template",
          ].includes(input.action)
        ) {
          const save = input.action === "save_template";
          const templateId = save ? "tpl-" + mutationId : input.templateId;
          const source = prev?.item;
          if (
            save &&
            (!source ||
              source.revision !== input.expectedRevision ||
              !this.visible(source))
          )
            throw new Conflict(id);
          const existing = save
            ? undefined
            : this.templates(input.action === "restore_template").find(
                (t) => t.id === templateId,
              );
          if (
            !save &&
            (!existing ||
              !templateId.startsWith("tpl-") ||
              existing.revision !== input.expectedRevision)
          )
            throw new Conflict(templateId);
          const result = {
            templateId,
            templateRevision: existing ? existing.revision + 1 : 0,
          };
          this.ctx.storage.transactionSync(() => {
            if (
              save &&
              source &&
              (source.kind === "note" || source.kind === "table")
            ) {
              const t = fromTemplate(source, input.title, null, templateId);
              this.sql.exec(
                "INSERT INTO templates VALUES(?,?)",
                templateId,
                JSON.stringify(t),
              );
            } else if (input.action === "rename_template" && existing) {
              this.sql.exec(
                "UPDATE templates SET body=? WHERE id=?",
                JSON.stringify({
                  ...existing,
                  title: input.title,
                  revision: existing.revision + 1,
                }),
                templateId,
              );
            } else if (existing) {
              this.sql.exec(
                "UPDATE templates SET body=? WHERE id=?",
                JSON.stringify({
                  ...existing,
                  deleted: input.action === "delete_template",
                  revision: existing.revision + 1,
                }),
                templateId,
              );
            } else throw Error("invalid");
            this.sql.exec(
              "INSERT INTO mcp_receipts VALUES(?,?,?)",
              mutationId,
              fingerprint,
              JSON.stringify(result),
            );
          });
          return Response.json(result);
        }
        if (
          create
            ? !!prev
            : !prev ||
              prev.item.purged ||
              (!["restore_resource", "purge_resource"].includes(input.action) &&
                !this.visible(prev.item)) ||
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
        const base = {
          id,
          revision: 0,
          title: input.title,
          parent: input.parent ?? null,
        };
        if (
          create &&
          base.parent &&
          !this.visible(this.head(base.parent)!.item)
        )
          throw Error("parent");
        function newItem(
          templates: ReturnType<WorkspaceDO["templates"]>,
        ): Resource {
          if (input.action === "create_folder")
            return { ...base, kind: "folder" };
          if (input.action === "create_shortcut")
            return { ...base, kind: "shortcut", target: input.target };
          if (input.action === "create_table")
            return {
              ...base,
              kind: "table",
              fields: input.fields ?? structuredClone(initialFields),
              rows: [],
            };
          if (input.action === "create_from_template") {
            const t = templates.find((t) => t.id === input.templateId);
            if (!t) throw Error("template");
            return fromTemplate(t, base.title, base.parent, id);
          }
          if (input.action === "import_resource")
            return { ...input.page, ...base };
          return {
            ...base,
            kind: "note",
            doc: { type: "doc", content: paragraphs() },
          };
        }
        if (
          input.action === "create_shortcut" &&
          !this.visible(this.head(input.target)!.item)
        )
          throw Error("target");
        const item: Resource = create
          ? newItem(
              input.action === "create_from_template" ? this.templates() : [],
            )
          : structuredClone(prev!.item);
        if (create && item.kind === "table") validateFields(item, this.list());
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
          } else if (input.action === "restore_version") {
            const past = replay(this.log(id), input.revision);
            if (past.kind !== item.kind) throw Error("kind");
            const restored = {
              ...past,
              revision: item.revision,
              deleted: false,
              workflows: item.workflows,
              workflowRuns: item.workflowRuns,
            };
            for (const key of Object.keys(item))
              Reflect.deleteProperty(item, key);
            Object.assign(item, restored);
          } else if (input.action === "restore_removed") {
            Object.assign(
              item,
              restoreRemoved(item, this.log(id), {
                id: input.itemId,
                key: input.key,
                event: input.event,
              }),
            );
          } else if (input.action === "restore_resource") {
            Object.assign(
              item,
              patchResources([prev!.item], { deleted: false }, this.list())[0],
            );
          } else mapResult = modify(item, input, this.list());
        }
        if (
          item.kind === "table" &&
          prev?.item.kind === "table" &&
          input.action !== "restore_removed" &&
          !item.deleted
        )
          Object.assign(item, applyRules(prev.item, item, channel ?? "mcp"));
        const op: Mutation = {
          workspaceId: "personal",
          actorId: "owner",
          clientId: channel ?? "mcp",
          resourceId: id,
          mutationId,
          source: channel === "api" ? "api" : "mcp",
          schemaVersion: 1,
          baseRevision: prev?.item.revision ?? -1,
          occurredAt: new Date().toISOString(),
          change: create
            ? { op: "create", initial: item }
            : {
                op: "command",
                label: input.action,
                restoredFrom:
                  input.action === "restore_removed" ? input.event : undefined,
              },
        };
        const effects =
          prev &&
          item.workflows?.length &&
          input.action !== "restore_removed" &&
          !input.action?.startsWith("draft_") &&
          (!input.action?.endsWith("workflow") ||
            input.action === "run_workflow") &&
          input.action !== "set_workflow_enabled"
            ? plan(prev.item, item, this.list(), {
                origin:
                  input.action === "run_workflow"
                    ? "manual"
                    : channel === "api"
                      ? "api"
                      : "mcp",
                flow: input.flowId,
                recordId:
                  input.action === "run_workflow" ? input.recordId : undefined,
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
          if (
            input.action === "upload_attachment" ||
            input.action === "complete_attachment"
          )
            this.sql.exec(
              "INSERT OR IGNORE INTO attachments VALUES(?)",
              input.action === "complete_attachment"
                ? input.assetId
                : digest(input.data),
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
