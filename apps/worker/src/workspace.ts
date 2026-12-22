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
    if ((await this.ctx.storage.getAlarm()) === null)
      await this.ctx.storage.setAlarm(due);
  }
  async alarm() {
    const seq = this.last();
    if (!seq) return;
    const { marks, assets } = this.read(seq);
    const segments: string[] = [];
    try {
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
      else await this.ctx.storage.setAlarm(Date.now() + 120000);
    } catch (err) {
      this.sql.exec("UPDATE jobs SET attempt=attempt+1 WHERE id='archive'");
      await this.ctx.storage.setAlarm(Date.now() + 300000);
      throw err;
    }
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
      await this.alarm();
      return Response.json({ seq: this.last() });
    }
    try {
      const input = JSON.parse(await req.text(), (k, v) => {
        if (["__proto__", "prototype", "constructor"].includes(k))
          throw Error("非法属性");
        return v;
      });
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
        let recordId: string | undefined;
        if (!create) {
          item.revision++;
          if (input.action === "append_note" && item.kind === "note") {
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
        const result = { id, revision: item.revision, recordId };
        this.ctx.storage.transactionSync(() => {
          this.accept(entry(item, prev?.item, prev?.event, op));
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
