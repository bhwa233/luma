import { ShareLinks } from "./share-links";
import { NoteLinkIndex } from "./note-link-index";
import { clipText, clipLinks } from "@luma/contracts";
import { insertNoteLink, setNoteRelation, relatedNoteIds } from "@luma/contracts";
import {
  dailyConfig,
  defaultDailyConfig,
  dailyId,
  dailyReview,
  workspaceDate,
  ensureDailyNote,
  setDailyConfig,
  planQuickCapture,
  noteTasks,
  tableTasks,
  taskSource,
  filterTasks,
  updateNoteTask,
  updateTableTask,
  visibleDaily,
  type UnifiedTask,
} from "@luma/contracts";
import {
  noteLibrary,
  applyNoteDefaults,
  withNoteLibrary,
  withNoteProperties,
  withNoteMetadata,
  noteMeta,
  matchesNoteTag,
  withinNoteLibrary,
  canonicalTag,
  libraryPropertyFields,
  notePropertyCells,
  libraryPath,
  projectNoteLibrary,
} from "@luma/contracts";
import type { Field } from "@luma/contracts";
import {
  applyWebClip,
  webClipInput,
  normalizeClipUrl,
  clipTargetEligible,
  tagPath,
  clipTextHash,
} from "@luma/contracts";
import { stageAsset, commitAsset } from "./asset-inventory";
import { encodeFile } from "./exchange";
import { complete } from "./asset-parts";
import { noteEmbeds, type NotePolicy } from "./shared-note";
import {
  cellText,
  assignOptionColors,
  queryMap,
  convertMap,
  transformPage,
  mergePlaces,
} from "@luma/contracts";
import { searchParts, matchingParts, type SearchArea } from "@luma/contracts";
import { transferRecords } from "@luma/contracts";
import { editRange, copyRange, restoreBatch } from "@luma/contracts";
import { scheduleRows, defaultSchedule, treeRows } from "@luma/contracts";
import {
  aggregateChart,
  chartsOf,
  filterChartRows,
  selectRows,
} from "@luma/contracts";
import { detailLayout } from "@luma/contracts";
import { referencesTo, sourceNode, independentBlock } from "@luma/contracts";
import { replaceNoteText } from "./note-replace";
import {
  detailId,
  boardSchema,
  mapId,
  mapResource,
  isMapId,
  emptyNoteMap,
  HOME_BOARD_ID,
  validHome,
  homeBoard,
  boardModel,
  boardRows,
} from "@luma/contracts";
import { container, toPage, toBlocks, pageStyle } from "@luma/contracts";
import { aliases, pipeline, previewRequest, failureReason } from "./external";
import { Assistant } from "./ai";
import { Notifications } from "./notifications";
import { remindersOf } from "@luma/contracts";
import { publicLinkHtml } from "./public-link-html";
import { Directory, type DirectoryCommand } from "./directory";
import { extraTools } from "./operations";
import { Forms } from "./forms";
import {
  prepareImport,
  patchResources,
  purgeTargets,
  removedItems,
  restoreRemoved,
} from "@luma/contracts";
import {
  builtinTemplates,
  fromTemplate,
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
  preserveAutomation,
  changeRecordTemplates,
  recordFromTemplate,
  templateDetail,
  type TemplateChange,
  applyRules,
  readSheet,
  initialFields,
  entry,
  patches,
  resourceSchema,
  validateResources,
  assertConstraints,
  duplicateGroups,
  mergeDuplicates,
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
  // Only the legacy owner uses the unprefixed bucket keys.
  private readonly filesPrefix = this.ctx.id.equals(this.env.WORKSPACE.idFromName("personal"))
    ? "" : "spaces/" + this.ctx.id.toString() + "/";
  private assistant = new Assistant(this.sql, this.env);
  private linkIndex: NoteLinkIndex;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.linkIndex = new NoteLinkIndex(this.sql);
    this.sql.exec(`
 CREATE TABLE IF NOT EXISTS resources(id TEXT PRIMARY KEY,body TEXT NOT NULL,head INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS ops_log(seq INTEGER PRIMARY KEY AUTOINCREMENT,mid TEXT NOT NULL UNIQUE,resource TEXT NOT NULL,revision INTEGER NOT NULL,data TEXT NOT NULL,UNIQUE(resource,revision));
 CREATE TABLE IF NOT EXISTS note_catalog(id TEXT PRIMARY KEY,body TEXT NOT NULL,created INTEGER NOT NULL,edited INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS note_catalog_state(id INTEGER PRIMARY KEY);
 CREATE TABLE IF NOT EXISTS daily_task_index(id TEXT PRIMARY KEY,kind TEXT NOT NULL,body TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS daily_task_index_state(id INTEGER PRIMARY KEY);
 CREATE TABLE IF NOT EXISTS web_clip_urls(canonical TEXT NOT NULL,note_id TEXT NOT NULL,PRIMARY KEY(canonical,note_id));
 CREATE INDEX IF NOT EXISTS web_clip_note ON web_clip_urls(note_id);
 CREATE TABLE IF NOT EXISTS web_clip_state(id INTEGER PRIMARY KEY);
 CREATE TABLE IF NOT EXISTS annotations(id TEXT PRIMARY KEY,body TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS attachments(id TEXT PRIMARY KEY);
 CREATE TABLE IF NOT EXISTS pending_attachments(id TEXT PRIMARY KEY);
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
        title: after.title.trim().slice(0, 500) || "Luma",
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
  private catalogResource(item: Resource) {
    const {
      id,
      kind,
      title,
      parent,
      revision,
      deleted,
      purged,
      detailOf,
      favorite,
      order,
    } = item;
    const summary = {
      id,
      kind,
      title,
      parent,
      revision,
      deleted,
      purged,
      detailOf,
      favorite,
      order,
      clipEligible: clipTargetEligible(item),
    };
    if (kind === "note")
      return {
        ...summary,
        kind,
        doc: { type: "doc" },
        noteMetadata: noteMeta(item),
        noteLibraryConfig:
          item.noteLibraryConfig ?? item.pageStyle?.noteLibrary,
      };
    if (kind === "table") return { ...summary, kind, rows: [] };
    if (kind === "shortcut") return { ...summary, kind, target: item.target };
    return { ...summary, kind };
  }
  private catalogStore(item: Resource, edited: number) {
    this.sql.exec(
      "INSERT INTO note_catalog(id,body,created,edited) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body,edited=excluded.edited",
      item.id,
      JSON.stringify(this.catalogResource(item)),
      edited,
      edited,
    );
  }
  private catalog() {
    // Version 2 adds clip eligibility to existing summaries. Rebuild only once;
    // subsequent target searches never scan full resource JSON.
    if (
      !this.sql.exec("SELECT 1 FROM note_catalog_state WHERE id=2").toArray()
        .length
    ) {
      this.ctx.storage.transactionSync(() => {
        this.sql.exec("DELETE FROM note_catalog");
        for (const row of this.sql
          .exec<{ body: string; created: number; edited: number }>(
            "SELECT r.body,(SELECT json_extract(data,'$.createdAt') FROM ops_log WHERE resource=r.id ORDER BY revision LIMIT 1) created,json_extract(l.data,'$.createdAt') edited FROM resources r JOIN ops_log l ON l.seq=r.head",
          )
          .toArray()) {
          const item = JSON.parse(row.body) as Resource;
          this.sql.exec(
            "INSERT INTO note_catalog VALUES(?,?,?,?)",
            item.id,
            JSON.stringify(this.catalogResource(item)),
            row.created ?? 0,
            row.edited ?? 0,
          );
        }
        this.sql.exec("INSERT OR REPLACE INTO note_catalog_state VALUES(1),(2)");
      });
    }
    return this.sql
      .exec<{ id: string; body: string; created: number; edited: number }>(
        "SELECT id,body,created,edited FROM note_catalog",
      )
      .toArray();
  }
  private dailyTaskStore(item: Resource) {
    const rows =
      item.kind === "note" && !item.deleted && !item.purged
        ? noteTasks(item)
        : [];
    if (item.kind === "note" && (rows.length || item.dailyDate))
      this.sql.exec(
        "INSERT OR REPLACE INTO daily_task_index VALUES(?,?,?)",
        item.id,
        "note",
        JSON.stringify({ tasks: rows, dailyDate: item.dailyDate }),
      );
    else if (item.kind === "table" && taskSource(item, defaultDailyConfig))
      this.sql.exec(
        "INSERT OR REPLACE INTO daily_task_index VALUES(?,?,?)",
        item.id,
        "table",
        "{}",
      );
    else this.sql.exec("DELETE FROM daily_task_index WHERE id=?", item.id);
  }
  private dailyTaskIndex() {
    if (
      !this.sql
        .exec("SELECT 1 FROM daily_task_index_state WHERE id=1")
        .toArray().length
    ) {
      this.ctx.storage.transactionSync(() => {
        this.sql.exec("DELETE FROM daily_task_index");
        for (const row of this.sql
          .exec<{ body: string }>("SELECT body FROM resources")
          .toArray())
          this.dailyTaskStore(JSON.parse(row.body) as Resource);
        this.sql.exec(
          "INSERT OR REPLACE INTO daily_task_index_state VALUES(1)",
        );
      });
    }
    return this.sql
      .exec<{ id: string; kind: string; body: string }>(
        "SELECT id,kind,body FROM daily_task_index",
      )
      .toArray();
  }
  private clipIndexStore(item: Resource) {
    this.sql.exec("DELETE FROM web_clip_urls WHERE note_id=?", item.id);
    if (item.kind !== "note" || item.purged) return;
    for (const source of item.webClips ?? []) {
      this.sql.exec(
        "INSERT OR IGNORE INTO web_clip_urls VALUES(?,?)",
        source.canonicalUrl,
        item.id,
      );
    }
  }
  private ensureClipIndex() {
    if (
      this.sql.exec("SELECT 1 FROM web_clip_state WHERE id=1").toArray().length
    )
      return;
    // Older/backed-up notes may already have source metadata. Index once, then update touched notes.
    this.sql.exec("DELETE FROM web_clip_urls");
    for (const row of this.sql
      .exec<{ body: string }>(
        "SELECT body FROM resources WHERE json_type(body,'$.webClips')='array'",
      )
      .toArray())
      this.clipIndexStore(JSON.parse(row.body) as Resource);
    this.sql.exec("INSERT INTO web_clip_state VALUES(1)");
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
    if (
      this.sql.exec("SELECT 1 FROM note_catalog_state WHERE id=1").toArray()
        .length
    )
      this.catalogStore(item, e.createdAt);
    if (
      this.sql.exec("SELECT 1 FROM daily_task_index_state WHERE id=1").toArray()
        .length
    )
      this.dailyTaskStore(item);
    if (this.linkIndex.ready()) this.linkIndex.store(item);
    if (
      this.sql.exec("SELECT 1 FROM web_clip_state WHERE id=1").toArray().length
    )
      this.clipIndexStore(item);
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
    let related: Resource[] = [];
    let rebase: Mutation | undefined;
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
      const field = (prev.item.fields ?? initialFields).find(
        (f) => f.id === change.fieldId,
      );
      if (!row || !field || (row.cells[change.fieldId] ?? "") !== change.before)
        throw new Conflict(e.resourceId);
      const updated = structuredClone(prev.item);
      try {
        assignRecord(
          updated,
          row.id,
          { [field.id]: cellText(field, change.after) },
          false,
        );
      } catch {
        throw new Conflict(e.resourceId);
      }
      updated.revision++;
      rebase = {
        mutationId: e.id,
        actorId: "owner",
        source: "web",
        clientId: e.clientId,
        baseRevision: prev.item.revision,
        resourceId: updated.id,
        workspaceId: "personal",
        occurredAt: new Date().toISOString(),
        change,
        schemaVersion: 1,
      };
      const ruled = applyRules(prev.item, updated, "web", rebase.occurredAt);
      const effects = ruled.workflows?.length
        ? plan(prev.item, ruled, this.list(), {
            origin: "web",
            event: e.id,
            now: rebase.occurredAt,
          })
        : undefined;
      next = effects?.item ?? ruled;
      related = effects?.related ?? [];
      e = entry(next, prev.item, prev.event, rebase);
    } else throw new Conflict(e.resourceId);
    if (
      (isMapId(next.id) &&
        next.parent &&
        !next.purged &&
        this.head(next.parent)?.item.kind !== "folder") ||
      !validHome(next) ||
      !resourceSchema.safeParse(next).success ||
      next.id !== e.resourceId ||
      next.revision !== e.revision ||
      digest(next) !== e.afterHash ||
      (e.snapshot && digest(e.snapshot) !== e.afterHash)
    )
      throw Error("数据校验失败");
    if (next.kind === "table") assertConstraints(next);
    this.store(next, e);
    this.notifications.schedule(next, prev?.item);
    if (rebase && related.length) this.storeRelated(related, rebase);
    if (next.kind === "table") {
      const prior =
        prev?.item.kind === "table" ? (prev.item.recordTemplates ?? []) : [];
      const active = next.deleted ? [] : (next.recordTemplates ?? []);
      const key = (id: string) => "template:" + next.id + ":" + id;
      for (const old of prior) {
        if (!old.schedule) continue;
        const current = active.find((t) => t.id === old.id);
        if (
          !current?.schedule ||
          digest(current.schedule) !== digest(old.schedule)
        )
          this.sql.exec("DELETE FROM jobs WHERE id=?", key(old.id));
      }
      for (const t of active) {
        if (
          !t.schedule ||
          this.sql.exec("SELECT id FROM jobs WHERE id=?", key(t.id)).toArray()
            .length
        )
          continue;
        this.sql.exec(
          "INSERT INTO jobs(id,due) VALUES(?,?)",
          key(t.id),
          nextScheduled(t.schedule, Date.now()),
        );
      }
    }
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
          ? {
              op: "command",
              label:
                op.change.op === "command" &&
                op.change.label === "merge_records"
                  ? "合并重复记录"
                  : op.change.op === "command" &&
                      op.change.label === "page_to_blocks"
                    ? "转为正文块"
                    : op.change.op === "command" &&
                        op.change.label === "transfer_records"
                      ? "跨表移动"
                      : "自动化",
            }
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
  private repeatRecord(key: string, due: number) {
    const [, id, templateId] = key.split(":");
    const prev = this.head(id);
    const table = prev?.item;
    const tpl =
      table?.kind === "table"
        ? table.recordTemplates?.find((t) => t.id === templateId)
        : undefined;
    if (!prev || table?.kind !== "table" || table.deleted || !tpl?.schedule) {
      this.sql.exec("DELETE FROM jobs WHERE id=?", key);
      return;
    }
    this.sql.exec(
      "UPDATE jobs SET due=?,attempt=0 WHERE id=?",
      nextScheduled(tpl.schedule, Date.now(), due),
      key,
    );
    if (!this.visible(table) || (tpl.doc && table.detailMode === "off")) return;
    const today = clock(new Date(due), tpl.schedule.zone).today;
    const mid = digest([key, today]);
    if (
      this.sql.exec("SELECT 1 FROM ops_log WHERE mid=?", mid).toArray().length
    )
      return;
    const row = recordFromTemplate(table, templateId, mid, today);
    const body = templateDetail(table, templateId, row.id);
    if (body && this.head(body.id)) throw Error("detail exists");
    const now = new Date(due).toISOString();
    const next = applyRules(
      table,
      { ...table, revision: table.revision + 1, rows: [...table.rows, row] },
      "scheduler",
      now,
    );
    const op: Mutation = {
      clientId: "scheduler",
      workspaceId: "personal",
      source: "web",
      actorId: "owner",
      schemaVersion: 1,
      resourceId: id,
      baseRevision: table.revision,
      mutationId: mid,
      occurredAt: now,
      change: { op: "command", label: "定时创建记录 · " + tpl.title },
    };
    this.accept(entry(next, table, prev.event, op), op.change);
    if (body) this.storeRelated([body], op);
    validateResources(this.list());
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
      .exec<{ id: string; due: number; attempt: number }>(
        "SELECT id,due,attempt FROM jobs WHERE due<=? ORDER BY due LIMIT 16",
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
          else if (job.id.startsWith("template:")) {
            const seq = this.last();
            this.ctx.storage.transactionSync(() =>
              this.repeatRecord(job.id, job.due),
            );
            if (seq !== this.last()) await this.notify();
          } else if (job.id.startsWith("daily:")) {
            const seq = this.last();
            this.ctx.storage.transactionSync(() => this.daily(job.id, job.due));
            if (seq !== this.last()) await this.notify();
          } else if (job.id.startsWith("send:")) await this.deliver(job.id);
        } catch {
          this.sql.exec(
            "UPDATE jobs SET due=?,attempt=attempt+1 WHERE id=?",
            Date.now() +
              300000 *
                (/^(daily:|template:|archive$)/.test(job.id)
                  ? 2 ** Math.min(8, job.attempt ?? 0)
                  : 1),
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
      const path = this.filesPrefix + "segments/" + key + ".gz";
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
      this.filesPrefix + "backups/" + seq + "-" + hash + ".json",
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
      ["batch_resources", "purge_resources", "增量导入"].includes(
        events.at(-1)!.summary,
      )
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
      const rows = await req.json<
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
          .exec<{ id: string; due: number; attempt: number }>(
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
    if (path === "/search" || path === "/list") {
      const q =
        path === "/search"
          ? await req.json<{
              query: string;
              area?: SearchArea;
              within?: string;
              kind?: string;
              favorite?: boolean;
            }>()
          : undefined;
      const items = this.list().filter((r) => this.visible(r));
      const parts = q ? searchParts(items) : undefined;
      const byId = new Map(items.map((r) => [r.id, r]));
      return Response.json(
        items
          .filter((r) => {
            if (isMapId(r.id) || r.detailOf) return false;
            if (!q) return true;
            if ((q.kind && q.kind !== r.kind) || (q.favorite && !r.favorite))
              return false;
            if (q.within) {
              let current: Resource | undefined = r;
              while (current && current.id !== q.within)
                current = current.parent ? byId.get(current.parent) : undefined;
              if (!current) return false;
            }
            return matchingParts(parts!.get(r.id) ?? [], q.query, q.area)
              .length;
          })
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
              ...rest
            }) => ({
              ...("collection" in rest && rest.collection
                ? {
                    collection: { ...rest.collection, original: undefined },
                    ...(url.searchParams.get("clipLinks") === "1" && "doc" in rest
                      ? (() => {
                          const {body,links}=clipLinks(clipText(rest.doc));
                          return {link:links[0], linkCount:links.length, excerpt:body.slice(0,180),hasImage:rest.doc.content?.some(b=>!!b.attrs?.asset)};
                        })()
                      : {}),
                  }
                : {}),
              favoriteOrder,
              order,
              favorite,
              id,
              kind,
              title,
              revision,
              parent,
              hits: q
                ? matchingParts(parts!.get(id) ?? [], q.query, q.area)
                    .slice(0, 50)
                    .map(({ text, ...location }) => location)
                : undefined,
            }),
          ),
      );
    }
    if (path === "/note-embeds") {
      const { id, revision, policy, summary } = await req.json<{
        id: string;
        revision?: number;
        policy: NotePolicy;
        summary?: boolean;
      }>();
      const note = this.head(id)?.item;
      if (
        note?.kind !== "note" ||
        isMapId(note.id) ||
        (!summary && note.revision !== revision) ||
        !this.visible(note) ||
        note.detailOf ||
        note.pageStyle?.board
      )
        return new Response(null, { status: 404 });
      let all: Resource[] | undefined;
      const embeds = noteEmbeds(
        note.doc,
        policy,
        (key) => {
          const target = this.head(key)?.item;
          return target && this.visible(target) ? target : undefined;
        },
        () => (all ??= this.list().filter((r) => this.visible(r))),
        note.pageStyle?.linkage,
      );
      return Response.json(
        summary
          ? [
              ...embeds.maps.map(([, m]) => ({
                title: m.title,
                count: m.places.length,
                map: true,
              })),
              ...embeds.grids.map(([, t]) => ({
                title: t.title,
                count: t.rows.length,
                map: false,
              })),
            ]
          : embeds,
      );
    }
    if (path === "/item") {
      const r = this.head(url.searchParams.get("id") ?? "")?.item;
      if (url.searchParams.has("revoke") && r && !r.purged)
        return Response.json({
          revision: r.revision,
          kind: r.kind,
          detailOf: r.detailOf,
        });
      if (!r || r.deleted) return new Response(null, { status: 404 });
      let parent = r.parent;
      while (parent) {
        const p = this.head(parent)?.item;
        if (!p || p.deleted) return new Response(null, { status: 404 });
        parent = p.parent;
      }
      if (url.searchParams.has("publicMap") && r.kind === "table") {
        const viewId = url.searchParams.get("publicMap")!;
        const { points, view } = queryMap(r, viewId, (t) =>
          calculate(
            t,
            this.list().filter((r) => this.visible(r)),
          ),
        );
        return Response.json({
          points: points.slice(0, 1000),
          view,
          revision: r.revision,
        });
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
      if (path === "/ai/plan") {
        try {
          let answer = "";
          for await (const part of this.assistant.generate({
            ...(input as object),
            system:
              "Produce a concise step-by-step plan in the user language from the supplied data. No tools. Nothing has been executed. State assumptions and risks.",
          })) {
            answer += part;
            if (answer.length > 12000) throw Error("limit");
          }
          return Response.json({ answer });
        } catch (e) {
          return Response.json({
            error:
              e instanceof Error && e.message === "quota" ? "quota" : "model",
          });
        }
      }
      if (path === "/ai/settings") return await this.assistant.settings(input);
      if (path === "/ai/chat") return this.assistant.stream(input, req.signal);
      if (path === "/notifications")
        return this.notifications.configure(input.data, input.session);
      if (path === "/directory" || path === "/mcp-directory") {
        const guest = path === "/directory";
        const seq = this.last();
        const saveShared = (
          next: Resource,
          label: string,
          visitor: boolean,
        ) => {
          const old = this.head(next.id);
          if (next.revision === 0 && old) throw new Conflict(next.id);
          const op: Mutation = {
            workspaceId: "personal",
            actorId: visitor ? "anonymous" : "owner",
            source: visitor
              ? "form"
              : input.channel === "mcp"
                ? "mcp"
                : input.channel === "api"
                  ? "api"
                  : "web",
            clientId: "directory",
            resourceId: next.id,
            schemaVersion: 1,
            occurredAt: new Date().toISOString(),
            baseRevision: old?.item.revision ?? -1,
            mutationId: crypto.randomUUID(),
            change: old
              ? { op: "command", label }
              : { op: "create", initial: next },
          };
          this.accept(entry(next, old?.item, old?.event, op), op.change);
        };
        const directory = new Directory(
          this.sql,
          (id) => {
            const item = this.head(id)?.item;
            if (!item || item.kind !== "table" || !this.visible(item))
              throw Error("missing");
            return item;
          },
          saveShared,
        );
        if (guest) {
          const now = Date.now();
          this.sql.exec("DELETE FROM directory_hits WHERE until<?", now);
          const post = "body" in input || !!input.pass;
          const hits = this.sql
            .exec<{ n: number }>(
              "INSERT INTO directory_hits VALUES(?,1,?) ON CONFLICT(k) DO UPDATE SET n=n+1 RETURNING n",
              input.ip + ":" + post,
              now + 60000,
            )
            .one();
          if (hits.n > (post ? 20 : 180))
            return Response.json({ error: "请求过于频繁" }, { status: 429 });
        }
        if (
          guest
            ? /^g-[0-9a-f-]{36}$/.test(input.slug)
            : [
                "list_public_links",
                "manage_public_link",
                "revoke_public_links",
              ].includes(input.action)
        ) {
          const links = new ShareLinks(
            this.sql,
            (id) => {
              const item = this.head(id)?.item;
              if (
                !item ||
                (item.kind !== "note" && item.kind !== "table") ||
                !this.visible(item)
              )
                throw Error("missing");
              return structuredClone(item);
            },
            (r, label) => {
              saveShared(r, label, true);
              validateResources(this.list());
            },
            (fn) => this.ctx.storage.transactionSync(fn),
          );
          if (guest) {
            const data = await links.visit(
              input.slug.slice(2),
              decodeURIComponent(input.pass ?? ""),
              input.body,
              !!input.visitorPage || input.countView,
            );
            if (seq !== this.last()) await this.notify();
            return input.visitorPage
              ? new Response(publicLinkHtml(data))
              : Response.json(data);
          }
          switch (input.action) {
            case "list_public_links":
              return Response.json(
                links.list(
                  z
                    .object(extraTools.list_public_links.inputSchema)
                    .parse(input).id,
                ),
              );
            case "manage_public_link": {
              const c = z
                .object(extraTools.manage_public_link.inputSchema)
                .parse(input);
              return Response.json(
                await links.change(
                  c.id,
                  c.expectedRevision,
                  c.mutationId,
                  c.operation,
                ),
              );
            }
            case "revoke_public_links": {
              const c = z
                .object(extraTools.revoke_public_links.inputSchema)
                .parse(input);
              return Response.json(links.revoke(c.targets, c.mutationId));
            }
          }
        }
        const result = this.ctx.storage.transactionSync(() => {
          if (guest) {
            const response = directory.public(input);
            if (seq !== this.last()) validateResources(this.list());
            return response;
          }
          const { action, channel, ...data } = input;
          if (
            ![
              "live_table_status",
              "set_live_table",
              "flatten_directory",
              "set_directory",
              "review_directory",
              "directory_status",
              "import_directory",
            ].includes(action)
          )
            throw Error();
          const op = extraTools[action as DirectoryCommand["action"]];
          const out = directory.owner({
            ...z.object(op.inputSchema).parse(data),
            action,
          } as DirectoryCommand);
          if (action === "import_directory" || action === "flatten_directory")
            validateResources(this.list());
          return out;
        });
        if (seq !== this.last()) await this.notify();
        // Render directly from the visitor projection to avoid serializing the
        // entire table across the DO boundary and parsing it a second time.
        if (guest && input.visitorPage)
          return new Response(publicLinkHtml(result));
        return Response.json(result);
      }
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
              "SELECT id FROM (SELECT id, rowid AS position, 0 AS pending FROM attachments UNION ALL SELECT id,rowid,1 FROM pending_attachments) ORDER BY pending DESC,position DESC",
            )
            .toArray()
            .map((r) => r.id)
            .filter((id) => !q.unused || !refs.has(id));
          if (!q.unused) {
            const known = new Set(ids);
            for (const id of refs.keys()) if (!known.has(id)) ids.push(id);
          }
          const rows = [];
          for (const id of ids.slice(q.offset, q.offset + q.limit)) {
            const obj = await this.env.FILES.get(this.filesPrefix + "assets/" + id);
            if (!obj) {
              rows.push({ id, missing: true, refs: refs.get(id) ?? [] });
              continue;
            }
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
              missing: false,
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
          const plan = prepareImport(input, this.list(), input.incremental);
          const available = plan.select();
          return Response.json({
            batch: input.batch,
            warnings: input.warnings,
            token: plan.token,
            conflicts: plan.conflicts,
            assets: input.assets,
            skipped: input.items.length - available.length,
            items: available.map(
              ({ id, kind, title, importPath, revision }) => ({
                revision,
                id,
                kind,
                title,
                path: importPath,
              }),
            ),
          });
        }
        if (q.action === "export_workspace") {
          if (q.root) {
            const folder = this.head(q.root)?.item;
            if (!container(folder) || !this.visible(folder))
              return new Response(null, { status: 404 });
          }
          return Response.json(this.list().filter((r) => this.visible(r)));
        }
        if (q.action === "query_daily_notes" || q.action === "query_tasks") {
          const catalog = this.catalog().map(
            (row) => JSON.parse(row.body) as Resource,
          );
          const byId = new Map(catalog.map((r) => [r.id, r]));
          const index = this.dailyTaskIndex();
          const home = this.head(HOME_BOARD_ID)?.item;
          const config = dailyConfig(home ? [home] : []);
          const visible = (id: string) => {
            const resource = byId.get(id);
            return !!resource && visibleDaily(resource, byId);
          };
          if (q.action === "query_daily_notes") {
            const items = index
              .filter((row) => row.kind === "note" && visible(row.id))
              .flatMap((row) => {
                const r = byId.get(row.id)!;
                const date = JSON.parse(row.body).dailyDate as
                  string | undefined;
                return date &&
                  (!q.from || date >= q.from) &&
                  (!q.to || date <= q.to)
                  ? [{ id: r.id, title: r.title, revision: r.revision, date }]
                  : [];
              })
              .sort((a, b) => b.date.localeCompare(a.date));
            return Response.json({
              config,
              configRevision: home?.revision ?? null,
              total: items.length,
              items: items.slice(q.offset, q.offset + q.limit),
            });
          }
          const rows: UnifiedTask[] = index
            .filter((row) => row.kind === "note" && visible(row.id))
            .flatMap((row) =>
              (JSON.parse(row.body).tasks as UnifiedTask[]).map((t) => ({
                ...t,
                sourceRevision: byId.get(row.id)!.revision,
                sourceTitle: byId.get(row.id)!.title,
              })),
            );
          const tables = new Set([
            ...index.filter((row) => row.kind === "table").map((row) => row.id),
            ...config.tableTasks.map((m) => m.tableId),
          ]);
          for (const id of tables) {
            if (!visible(id)) continue;
            const table = this.head(id)?.item;
            if (table?.kind === "table")
              rows.push(...tableTasks(table, config));
          }
          const tasks = filterTasks(rows, q.filter);
          return Response.json({
            total: tasks.length,
            items: tasks.slice(q.offset, q.offset + q.limit),
          });
        }
        if (q.action === "query_note_links" || q.action === "query_note_relationships") {
          if (!this.linkIndex.ready())
            this.ctx.storage.transactionSync(() => this.linkIndex.backfill(this.list()));
          const resources = this.catalog().map((row) => JSON.parse(row.body) as Resource);
          const result = q.action === "query_note_links"
            ? this.linkIndex.query(resources, q.id, q.direction, q.offset, q.limit)
            : this.linkIndex.graph(resources, q.id, q.hops, q.source, q.tagId);
          return result ? Response.json(result) : new Response(null, { status: 404 });
        }
        if (q.action === "list_clip_targets") {
          const all = this.catalog().map(
            (row) => JSON.parse(row.body) as Resource & { clipEligible?: boolean },
          );
          const byId = new Map(all.map((r) => [r.id, r]));
          const config = noteLibrary(all);
          const visible = (r: Resource) => {
            let item: Resource | undefined = r;
            const visited = new Set<string>();
            while (item) {
              if (item.deleted || item.purged || visited.has(item.id))
                return false;
              visited.add(item.id);
              if (!item.parent) return true;
              item = byId.get(item.parent);
            }
            return false;
          };
          const query = (q.query ?? "").normalize("NFKC").trim().toLowerCase();
          const items = all
            .filter(
              (r) =>
                r.clipEligible === true &&
                (!q.kind || q.kind === r.kind) &&
                visible(r),
            )
            .map((r) => ({
              id: r.id,
              kind: r.kind,
              title: r.title || "未命名",
              path: libraryPath(r, byId) || "根目录",
              revision: r.revision,
            }))
            .filter((r) =>
              (r.title + " " + r.path)
                .normalize("NFKC")
                .toLowerCase()
                .includes(query),
            )
            .sort(
              (a, b) =>
                a.path.localeCompare(b.path) ||
                a.title.localeCompare(b.title) ||
                a.id.localeCompare(b.id),
            );
          return Response.json({
            items: items.slice(q.offset, q.offset + q.limit),
            tags: (config.tags ?? [])
              .filter((t) => !t.mergedInto)
              .map((t) => ({
                id: t.id,
                name: tagPath(config.tags ?? [], t.id),
              })),
            offset: q.offset,
            more: items.length > q.offset + q.limit,
          });
        }
        if (q.action === "query_note_library") {
          const indexed = this.catalog();
          const all = indexed.map((row) => JSON.parse(row.body) as Resource);
          const byId = new Map(all.map((r) => [r.id, r]));
          const config = noteLibrary(all);
          const view = q.viewId
            ? config.views.find((v) => v.id === q.viewId)
            : undefined;
          if (q.viewId && !view) return new Response(null, { status: 404 });
          const fields: Field[] = [
            { id: "name", title: "名称", type: "text" },
            { id: "path", title: "所属目录", type: "text" },
            { id: "edited", title: "最后编辑", type: "date" },
            { id: "created", title: "创建时间", type: "date" },
            ...libraryPropertyFields(config),
          ];
          const tag = q.tagId ?? view?.tagId;
          if (tag && !canonicalTag(config.tags ?? [], tag))
            return new Response(null, { status: 404 });
          const linkedTo = q.linkedTo ?? view?.linkedTo;
          if (q.linkedTo && !byId.has(q.linkedTo)) return new Response(null, { status: 404 });
          if (linkedTo && !this.linkIndex.ready())
            this.ctx.storage.transactionSync(() => this.linkIndex.backfill(this.list()));
          const related = linkedTo ? relatedNoteIds(all, linkedTo, [
            ...this.linkIndex.edges(linkedTo, "outgoing"),
            ...this.linkIndex.edges(linkedTo, "incoming"),
          ]) : undefined;
          const within = q.within ?? view?.within;
          if (within && !byId.has(within))
            return new Response(null, { status: 404 });
          const times = new Map(
            indexed.map((r) => [
              r.id,
              {
                created: r.created ? new Date(r.created).toISOString() : "",
                edited: r.edited ? new Date(r.edited).toISOString() : "",
              },
            ]),
          );
          const visible = (r: Resource) => {
            const visited = new Set<string>();
            let current: Resource | undefined = r;
            while (current) {
              if (current.deleted || current.purged || visited.has(current.id))
                return false;
              visited.add(current.id);
              if (!current.parent) return true;
              current = byId.get(current.parent);
            }
            return false;
          };
          const rows = all
            .filter(
              (r) =>
                r.id !== HOME_BOARD_ID &&
                !isMapId(r.id) &&
                (r.kind === "note" || r.kind === "table") &&
                !r.detailOf &&
                visible(r) &&
                (!tag || matchesNoteTag(r, config, tag)) &&
                (!within || withinNoteLibrary(r, within, byId)) &&
                (!related || related.has(r.id)) &&
                (!view || view.kind === "all" || r.kind === view.kind),
            )
            .map((r) => ({
              id: r.id,
              cells: {
                name: r.title || "未命名",
                path: libraryPath(r, byId) || "根目录",
                created: times.get(r.id)?.created ?? "",
                edited: times.get(r.id)?.edited ?? "",
                ...notePropertyCells(r, config, byId),
              },
            }));
          const projected = projectNoteLibrary(
            rows,
            fields,
            view ?? {
              id: "default",
              title: "全部",
              filter: "",
              sort: false,
              sorts: [{ field: "edited", desc: true }],
            },
            q.query ?? view?.query ?? "",
            "zh-CN",
          );
          return Response.json({
            config,
            revision: byId.get(HOME_BOARD_ID)?.revision ?? null,
            fields,
            total: projected.length,
            rows: projected.slice(q.offset, q.offset + q.limit).map((row) => ({
              ...row,
              revision: byId.get(row.id)!.revision,
              kind: byId.get(row.id)!.kind,
              metadata:
                byId.get(row.id)!.kind === "note"
                  ? noteMeta(byId.get(row.id)!)
                  : undefined,
            })),
          });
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
              .filter((v) => v.deleted && !v.purged && !v.detailOf)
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
        if (q.action === "preview_note_replace" && item.kind === "note")
          return Response.json(replaceNoteText(item, q));
        if (q.action === "export_resource")
          return Response.json(
            await encodeFile(
              item,
              q.format,
              this.list().filter((r) => this.visible(r)),
            ),
          );
        if (item.kind === "table") {
          if (q.action === "list_record_templates")
            return Response.json({
              revision: item.revision,
              templates: item.recordTemplates ?? [],
              defaults: item.recordDefaults ?? {},
            });
          if (q.action === "preview_record_merge") {
            const { fieldId, keepId, removeIds } = q;
            return Response.json(
              mergeDuplicates(item, this.list(), { fieldId, keepId, removeIds })
                .preview,
            );
          }
          if (q.action === "find_duplicate_records") {
            const groups = duplicateGroups(item, q.fieldId);
            return Response.json({
              revision: item.revision,
              total: groups.length,
              groups: groups.slice(q.offset, q.offset + q.limit),
            });
          }
          if (q.action === "list_fields")
            return Response.json({
              revision: item.revision,
              fields: item.fields ?? initialFields,
              primary: item.primary ?? (item.fields ?? initialFields)[0].id,
              detailMode: item.detailMode ?? "on_demand",
              detailLayout: detailLayout(item),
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
          if (q.action === "preview_record_transfer") {
            const { destination, recordIds, mapping } = q;
            return Response.json(
              transferRecords(item, this.list(), {
                destination,
                recordIds,
                mapping,
              }).preview,
            );
          }
          if (q.action === "preview_range" || q.action === "copy_range") {
            const sheet = readSheet(item),
              fields = sheet.fields ?? initialFields;
            if (q.action === "copy_range")
              return Response.json({
                revision: item.revision,
                text: copyRange(
                  calculate(sheet, this.list()),
                  fields,
                  q,
                  q.format,
                  q.header,
                ),
              });
            const plan = editRange(sheet.rows, fields, q, q.operation);
            return Response.json({
              revision: item.revision,
              count: plan.changes.length,
              added: plan.added.length,
              ...(plan.addedFields.length
                ? { addedFields: plan.addedFields.map((f) => f.title) }
                : {}),
              changes: plan.changes
                .slice(q.offset, q.offset + q.limit)
                .map((v) => {
                  const index = plan.addedFields.findIndex(
                    (f) => f.id === v.fieldId,
                  );
                  return index < 0
                    ? v
                    : { ...v, fieldId: null, newColumnIndex: index };
                })
                .map((v) =>
                  plan.added.includes(v.recordId)
                    ? {
                        ...v,
                        recordId: null,
                        newIndex: plan.added.indexOf(v.recordId),
                      }
                    : v,
                ),
            });
          }
          if (q.action === "query_map") {
            const { points, view } = queryMap(item, q.viewId, (t) =>
              calculate(t, this.list()),
            );
            return Response.json({
              revision: item.revision,
              view,
              total: points.length,
              places: points.slice(q.offset, q.offset + q.limit),
            });
          }
          if (q.action === "query_schedule") {
            const view = views(item).find((v) => v.id === q.viewId);
            const sheet = readSheet(item),
              fields = sheet.fields ?? initialFields;
            const settings = view?.schedule ?? defaultSchedule(fields);
            if (
              !view ||
              !settings ||
              !["gantt", "timeline"].includes(view.layout ?? "")
            )
              throw Error("view");
            const rows = selectRows(
              calculate(sheet, this.list()),
              fields,
              view,
              (r, id) => r.cells[id] ?? "",
            );
            const included = new Set(
              treeRows(sheet.rows, rows).map((r) => r.id),
            );
            const tasks = scheduleRows(sheet.rows, settings).filter((t) =>
              included.has(t.id),
            );
            return Response.json({
              revision: item.revision,
              settings,
              total: tasks.length,
              tasks: tasks.slice(q.offset, q.offset + q.limit),
            });
          }
          if (q.action === "query_chart") {
            const sheet = readSheet(item),
              fields = sheet.fields ?? initialFields;
            const view = views(item).find((v) => v.id === q.viewId);
            if (!view || !["chart", "dashboard"].includes(view.layout ?? ""))
              throw Error("view");
            const charts = chartsOf(view, fields);
            const chart = q.chartId
              ? charts.find((c) => c.id === q.chartId)
              : charts[0];
            if (
              !chart ||
              q.filters.some((f) => !fields.some((k) => k.id === f.field))
            )
              throw Error("chart");
            const rows = selectRows(
              calculate(sheet, this.list()),
              fields,
              view,
              (r, id) => r.cells[id] ?? "",
            );
            return Response.json({
              revision: item.revision,
              chart,
              ...aggregateChart(filterChartRows(rows, q.filters), chart),
            });
          }
          if (q.action === "query_records")
            return Response.json(query(item, q, this.list()));
        }
        if (q.action === "list_block_references" && item.kind === "note") {
          const refs = referencesTo(
            this.list().filter((r) => this.visible(r)),
            item.id,
            q.blockId,
          );
          return Response.json({
            revision: item.revision,
            total: refs.length,
            items: refs.slice(q.offset, q.offset + q.limit),
          });
        }
        if (
          q.action === "query_board" &&
          item.kind === "note" &&
          item.pageStyle?.board
        ) {
          const board = item.pageStyle.board,
            rows = boardRows(
              board,
              this.list().filter(
                (r) =>
                  board.sources.some((s) => s.table === r.id) &&
                  this.visible(r),
              ),
            );
          return Response.json({
            revision: item.revision,
            board,
            total: rows.length,
            rows: rows.slice(q.offset, q.offset + q.limit),
          });
        }
        if (q.action === "list_blocks" && item.kind === "note") {
          const nodes = item.doc.content ?? [];
          return Response.json({
            revision: item.revision,
            pageStyle: item.pageStyle,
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
        const mutationId = z.string().uuid().parse(input.mutationId);
        const now = new Date();
        const dailyAction = input.action === "ensure_daily_note";
        const captureAction = input.action === "quick_capture";
        const dailyHome =
          dailyAction || captureAction
            ? this.head(HOME_BOARD_ID)?.item
            : undefined;
        const dailyPrefs = dailyConfig(dailyHome ? [dailyHome] : []);
        const captureTarget = captureAction ? input.target : undefined;
        const date =
          dailyAction || captureTarget?.mode === "daily"
            ? (input.date ??
              captureTarget?.date ??
              workspaceDate(now, dailyPrefs.timezone))
            : undefined;
        const specialId = date
          ? dailyId(date)
          : captureTarget?.mode === "note"
            ? "mcp-" + mutationId
            : captureTarget?.mode === "record"
              ? captureTarget.id
              : undefined;
        const create = specialId
          ? !this.head(specialId)
          : path === "/mcp-create";
        const mapCreate = create && input.action === "ensure_note_map";
        const id =
          specialId ??
          (create
            ? mapCreate
              ? mapId(input.folderId ?? null)
              : input.action === "ensure_default_board"
                ? HOME_BOARD_ID
                : "mcp-" + mutationId
            : (input.id ?? input.templateId ?? input.targets?.[0]?.id));
        const { channel, importAssets, ...args } = input;
        const fingerprint = digest({ path, input: args });
        const replayReceipt = () => {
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
        };
        const replayed = replayReceipt();
        if (replayed) return replayed;
        if (
          input.action === "upload_attachment" ||
          input.action === "complete_attachment"
        ) {
          const head = this.head(id)?.item;
          if (
            !head ||
            !this.visible(head) ||
            head.revision !== input.expectedRevision
          )
            throw new Conflict(id);
          if (
            head.kind === "note" &&
            head.pageStyle?.locked &&
            !input.repairAssetId
          )
            throw Error("locked");
          const assetId =
            input.action === "complete_attachment"
              ? input.assetId
              : digest(input.data);
          if (input.repairAssetId && input.repairAssetId !== assetId)
            throw Error("asset");
          modify(structuredClone(head), input, this.list());
          if (input.action === "complete_attachment")
            await complete(this.env, input);
          else
            await this.env.FILES.put(
              this.filesPrefix + "assets/" + assetId,
              JSON.stringify({
                name: input.name,
                data: input.data,
                id: assetId,
                type: input.data.slice(5, input.data.indexOf(";")),
              }),
              { onlyIf: { etagDoesNotMatch: "*" } },
            );
          stageAsset(this.sql, assetId);
          const result = replayReceipt();
          if (result) return result;
        }
        if (input.action === "clip_web_page") {
          const { action: _action, ...clipArgs } = args;
          const clip = webClipInput.parse(clipArgs);
          const canonical = normalizeClipUrl(clip.url);
          const outcome = this.ctx.storage.transactionSync(() => {
            this.ensureClipIndex();
            const matched = this.sql
              .exec<{ note_id: string }>(
                "SELECT note_id FROM web_clip_urls WHERE canonical=? ORDER BY note_id",
                canonical,
              )
              .toArray();
            if (matched.length) {
              const visible = matched
                .map((r) => this.head(r.note_id)?.item)
                .filter(
                  (r): r is Extract<Resource, { kind: "note" }> =>
                    r?.kind === "note" && this.visible(r) && !r.purged,
                );
              if (!visible.length) throw new Conflict("clip source");
              const same = visible.find((r) =>
                r.webClips?.some(
                  (source) =>
                    source.canonicalUrl === canonical &&
                    source.contentHash === clipTextHash(clip.text),
                ),
              );
              const explicitTarget =
                clip.target.kind === "note" ? clip.target.id : undefined;
              const explicitlyAppend = visible.some(
                (r) => r.id === explicitTarget,
              );
              if (same || !explicitlyAppend) {
                const original = same ?? visible[0];
                const result = {
                  id: original.id,
                  revision: original.revision,
                  duplicate: true,
                  ...(!same ? { conflict: "different-content" } : {}),
                };
                this.sql.exec(
                  "INSERT INTO mcp_receipts VALUES(?,?,?)",
                  mutationId,
                  fingerprint,
                  JSON.stringify(result),
                );
                return { result, changed: false };
              }
              // Different text from the same URL can append only to the original note
              // through an explicit versioned target. Never silently redirect or discard it.
            }
            if (
              this.sql
                .exec("SELECT 1 FROM ops_log WHERE mid=?", mutationId)
                .toArray().length
            )
              throw new Conflict("clip mutation");
            const target =
              clip.target.kind === "inbox"
                ? undefined
                : this.head(clip.target.id);
            if (clip.target.kind !== "inbox") {
              if (
                !target ||
                !this.visible(target.item) ||
                !clipTargetEligible(target.item) ||
                target.item.kind !== clip.target.kind
              )
                throw Error("clip target");
              if (target.item.revision !== clip.target.expectedRevision)
                throw new Conflict(target.item.id);
            }
            const config = noteLibrary(
              [this.head(HOME_BOARD_ID)?.item].filter(
                (r): r is Resource => !!r,
              ),
            );
            const item = applyWebClip(clip, target?.item, config);
            const previous = clip.target.kind === "note" ? target : undefined;
            if (!previous && this.head(item.id)) throw new Conflict(item.id);
            const op: Mutation = {
              workspaceId: "personal",
              actorId: "owner",
              clientId: channel ?? "mcp",
              source: channel === "api" ? "api" : "mcp",
              resourceId: item.id,
              mutationId,
              schemaVersion: 1,
              occurredAt: new Date().toISOString(),
              baseRevision: previous?.item.revision ?? -1,
              change: previous
                ? { op: "command", label: "clip_web_page" }
                : { op: "create", initial: item },
            };
            this.accept(
              entry(item, previous?.item, previous?.event, op),
              op.change,
            );
            validateResources(this.list());
            const result = {
              id: item.id,
              revision: item.revision,
              duplicate: false,
            };
            this.sql.exec(
              "INSERT INTO mcp_receipts VALUES(?,?,?)",
              mutationId,
              fingerprint,
              JSON.stringify(result),
            );
            return { result, changed: true };
          });
          if (outcome.changed) await this.notify();
          return Response.json(outcome.result);
        }
        const prev = this.head(id);
        if (
          this.sql
            .exec("SELECT 1 FROM ops_log WHERE mid=?", mutationId)
            .toArray().length
        )
          throw new Conflict(id);
        if (dailyAction && prev) {
          const note = ensureDailyNote(this.list(), date!, now);
          const result = { id: note.id, revision: note.revision };
          this.sql.exec(
            "INSERT INTO mcp_receipts VALUES(?,?,?)",
            mutationId,
            fingerprint,
            JSON.stringify(result),
          );
          return Response.json(result);
        }
        let captured: ReturnType<typeof planQuickCapture> | undefined;
        if (captureAction) {
          const expected = captureTarget.expectedRevision;
          if (
            captureTarget.mode !== "note" &&
            (prev ? expected !== prev.item.revision : expected !== undefined)
          )
            throw new Conflict(id);
          captured = planQuickCapture(
            this.list(),
            { ...captureTarget, ...(date ? { date } : {}) },
            input.variables,
            mutationId,
            now,
          );
          if (captured.item.id !== id) throw Error("capture target");
        }
        if (mapCreate && input.folderId) {
          const scope = this.head(input.folderId)?.item;
          if (scope?.kind !== "folder" || !this.visible(scope))
            throw Error("folder");
        }
        if (
          create &&
          (mapCreate || input.action === "ensure_default_board") &&
          prev
        ) {
          if (!validHome(prev.item)) throw Error("invalid home");
          const result = { id, revision: prev.item.revision };
          this.sql.exec(
            "INSERT INTO mcp_receipts VALUES(?,?,?)",
            mutationId,
            fingerprint,
            JSON.stringify(result),
          );
          return Response.json(result);
        }
        if (input.action === "commit_import") {
          if (input.parent) {
            const folder = this.head(input.parent)?.item;
            if (!container(folder) || !this.visible(folder))
              throw new Conflict(input.parent);
          }
          const plan = prepareImport(input, this.list(), input.incremental);
          if (input.incremental && input.token !== plan.token)
            throw new Conflict(id);
          const pending = plan.select(input.exclude);
          if (importAssets?.length) {
            const referenced = new Set(
              pending.flatMap((r) => plan.references[r.id] ?? []),
            );
            const seq = this.last();
            for (const a of importAssets) {
              if (!referenced.has(a.id)) continue;
              await this.env.FILES.put(this.filesPrefix + "assets/" + a.id, JSON.stringify(a), {
                onlyIf: { etagDoesNotMatch: "*" },
              });
              stageAsset(this.sql, a.id);
            }
            const replayed = replayReceipt();
            if (replayed) return replayed;
            if (seq !== this.last()) throw new Conflict(id);
          }
          const result = {
            batch: input.batch,
            revision: pending[0]?.revision,
            conflicts: plan.conflicts,
            items: pending.map(({ id, revision }) => ({ id, revision })),
          };
          this.ctx.storage.transactionSync(() => {
            pending.forEach((item, i) => {
              const old = this.head(item.id);
              const op: Mutation = {
                workspaceId: "personal",
                actorId: "owner",
                source: channel === "api" ? "api" : "mcp",
                clientId: channel ?? "mcp",
                resourceId: item.id,
                schemaVersion: 1,
                occurredAt: new Date().toISOString(),
                baseRevision: old?.item.revision ?? -1,
                mutationId: i ? digest([mutationId, item.id]) : mutationId,
                change: old
                  ? { op: "command", label: "增量导入" }
                  : { op: "create", initial: item },
              };
              this.accept(entry(item, old?.item, old?.event, op), op.change);
            });
            for (const asset of new Set<string>(
              pending.flatMap((r) => plan.references[r.id] ?? []),
            ))
              commitAsset(this.sql, asset);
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
              prev.item.revision !==
                (captureAction
                  ? captureTarget.expectedRevision
                  : input.expectedRevision)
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
        let newBoard: z.infer<typeof boardSchema> | undefined;
        if (create && input.action === "duplicate_board") {
          const source = this.head(input.sourceId)?.item;
          if (
            source?.kind !== "note" ||
            !source.pageStyle?.board ||
            !this.visible(source)
          )
            throw Error("board");
          if (source.revision !== input.expectedRevision)
            throw new Conflict(source.id);
          newBoard = boardSchema.parse(source.pageStyle.board);
        } else if (create && input.action === "create_board") {
          if (input.template && input.board) throw Error("template");
          const index = [
            "home",
            "project",
            "analytics",
            "food",
            "travel",
            "knowledge",
            "blank",
          ].indexOf(input.template ?? "blank");
          newBoard = boardSchema.parse(
            input.board ??
              boardModel().template(
                index,
                this.list().filter(
                  (t): t is Extract<Resource, { kind: "table" }> =>
                    t.kind === "table" && this.visible(t),
                ),
              ),
          );
        }
        const defaults =
          create && input.action === "ensure_default_board"
            ? homeBoard(this.list().filter((r) => this.visible(r)))
            : undefined;
        const dailyInitial = dailyAction
          ? ensureDailyNote(this.list(), date!, now)
          : undefined;
        function newItem(
          templates: ReturnType<WorkspaceDO["templates"]>,
        ): Resource {
          if (captured) return captured.item;
          if (dailyInitial) return dailyInitial;
          if (mapCreate)
            return mapResource(input.folderId ?? null, emptyNoteMap());
          if (defaults) return defaults;
          if (newBoard)
            return {
              ...base,
              kind: "note",
              doc: { type: "doc", content: [{ type: "paragraph" }] },
              pageStyle: { fullWidth: true, board: newBoard },
            };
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
            ...(input.collection ? { collection: input.collection } : {}),
            doc: { type: "doc", content: paragraphs() },
          };
        }
        if (
          input.action === "create_shortcut" &&
          !this.visible(this.head(input.target)!.item)
        )
          throw Error("target");
        let item: Resource = create
          ? newItem(
              input.action === "create_from_template" ? this.templates() : [],
            )
          : structuredClone(captured?.item ?? prev!.item);
        if (create && (!input.action || input.action === "create_note"))
          item = applyNoteDefaults(
            item,
            noteLibrary(
              [this.head(HOME_BOARD_ID)?.item].filter(
                (r): r is Resource => !!r,
              ),
            ),
          );
        if (create && item.kind === "table") {
          if (input.action === "create_table")
            for (const field of item.fields ?? []) assignOptionColors(field);
          validateFields(item, this.list());
        }
        let templateNote: Resource | undefined;
        let mergeTargets: Resource[] | undefined;
        let mapResult: {} | undefined;
        let recordId: string | undefined = captured?.recordId;
        if (!create) {
          item.revision++;
          if (input.action === "update_resource" && input.parent) {
            const parent = this.head(input.parent)?.item;
            if (!parent || !this.visible(parent)) throw Error("parent");
          }
          if (
            item.kind === "note" &&
            item.pageStyle?.locked &&
            [
              "replace_note",
              "append_note",
              "quick_capture",
              "update_task",
              "insert_block",
              "update_block",
              "delete_block",
              "move_block",
              "create_map",
              "add_place",
              "update_place",
              "delete_place",
              "write_note_widget",
              "remove_attachment",
              "block_to_page",
              "page_to_blocks",
              "insert_block_reference",
              "detach_block_reference",
            ].includes(input.action)
          )
            throw Error("locked");
          if (captureAction) {
            // Shared capture planner already modified the original resource.
          } else if (input.action === "set_daily_config") {
            Object.assign(
              item,
              setDailyConfig(item, input.config, this.list()),
            );
          } else if (input.action === "update_task") {
            if (item.kind === "note")
              Object.assign(
                item,
                updateNoteTask(item, input.taskId, input.patch, now),
              );
            else if (item.kind === "table") {
              const home = this.head(HOME_BOARD_ID)?.item;
              Object.assign(
                item,
                updateTableTask(
                  item,
                  dailyConfig(home ? [home] : []),
                  input.taskId,
                  input.patch,
                  now,
                ),
              );
              recordId = input.taskId;
            } else throw Error("task source");
          } else if (input.action === "ensure_record_detail") {
            if (
              item.kind !== "table" ||
              item.detailMode === "off" ||
              !item.rows.some((row) => row.id === input.recordId)
            )
              throw Error("record");
            const key = detailId(item.id, input.recordId);
            const existing = this.head(key)?.item;
            if (
              existing &&
              (existing.kind !== "note" ||
                existing.deleted ||
                existing.detailOf?.table !== item.id ||
                existing.detailOf.row !== input.recordId)
            )
              throw Error("detail");
            if (!existing) templateNote = emptyDetail(item.id, input.recordId);
            mapResult = {
              detailId: key,
              detailRevision: existing?.revision ?? 0,
            };
          } else if (input.action === "embed_table") {
            const table = this.head(input.tableId)?.item;
            if (
              item.kind !== "note" ||
              item.pageStyle?.locked ||
              item.pageStyle?.board ||
              table?.kind !== "table" ||
              table.purged ||
              !this.visible(table)
            )
              throw Error("table embed");
            const nodes = (item.doc.content ??= []);
            const index = input.replaceBlockId
              ? nodes.findIndex(
                  (n) =>
                    n.type === "resourceEmbed" &&
                    n.attrs?.block_id === input.replaceBlockId &&
                    !n.attrs?.record &&
                    !n.attrs?.asset &&
                    !n.attrs?.sourceBlock,
                )
              : (input.index ?? nodes.length);
            if (
              index < 0 ||
              (input.replaceBlockId && input.index !== undefined)
            )
              throw Error("invalid embed");
            const view = input.viewId ?? table.views?.[0]?.id;
            if (
              index > nodes.length ||
              (view && !views(table).some((v) => v.id === view))
            )
              throw Error("table view");
            const blockId = input.replaceBlockId ?? crypto.randomUUID();
            nodes.splice(index, input.replaceBlockId ? 1 : 0, {
              type: "resourceEmbed",
              attrs: {
                block_id: blockId,
                target: table.id,
                title: table.title,
                view,
              },
            });
            mapResult = { blockId, tableId: table.id, viewId: view };
          } else if (
            (input.action === "insert_block_reference" ||
              input.action === "detach_block_reference") &&
            item.kind === "note"
          ) {
            const nodes = (item.doc.content ??= []);
            const detach = input.action === "detach_block_reference";
            const index = detach
              ? nodes.findIndex(
                  (n) =>
                    n.attrs?.block_id === input.blockId &&
                    n.type === "resourceEmbed",
                )
              : Number(input.index ?? nodes.length);
            if (index < 0 || index > nodes.length) throw Error("block");
            const attrs = detach ? nodes[index].attrs! : input;
            const target = this.head(String(attrs.target))?.item;
            const original = sourceNode(target, attrs.sourceBlock);
            if (!target || !this.visible(target) || !original)
              throw Error("block");
            if (detach && target.revision !== input.sourceRevision)
              throw new Conflict(target.id);
            const block_id = detach ? input.blockId : crypto.randomUUID();
            nodes.splice(
              index,
              detach ? 1 : 0,
              detach
                ? independentBlock(original, block_id)
                : {
                    type: "resourceEmbed",
                    attrs: {
                      target: target.id,
                      title: target.title,
                      block_id,
                      sourceBlock: input.sourceBlock,
                      synced: input.synced,
                    },
                  },
            );
            mapResult = { blockId: block_id };
          } else if (input.action === "insert_note_link" || input.action === "set_note_relation") {
            const target = this.head(input.target)?.item;
            const available = target && this.visible(target) ? target : undefined;
            if (!this.visible(item)) throw Error("note link visibility");
            if (input.action === "insert_note_link") {
              const result = insertNoteLink(item, available, { target: input.target, ...(input.targetBlock ? { targetBlock: input.targetBlock } : {}) }, input.label, input.sourceBlock);
              item = result.note;
              mapResult = { sourceBlock: result.sourceBlock };
            } else {
              item = setNoteRelation(item, available, input.target, input.linked);
              mapResult = { target: input.target, linked: input.linked };
            }
          } else if (input.action === "set_note_library") {
            Object.assign(item, withNoteLibrary(item, input.config));
            mapResult = {
              config: item.kind === "note" ? item.noteLibraryConfig : undefined,
            };
          } else if (
            input.action === "set_note_properties" ||
            input.action === "set_note_metadata"
          ) {
            const all = this.list().filter((r) => this.visible(r));
            const config = noteLibrary(all);
            Object.assign(
              item,
              withNoteMetadata(
                item,
                config,
                input.action === "set_note_properties"
                  ? { properties: input.properties }
                  : input.metadata,
                all,
              ),
            );
            mapResult = {
              properties: noteMeta(item).properties,
              metadata: noteMeta(item),
            };
          } else if (
            input.action === "set_page_style" &&
            (item.kind === "table" || item.kind === "folder")
          ) {
            const style = pageStyle.pick({ icon: true }).required().parse(input.style);
            item.pageStyle = style;
            mapResult = { pageStyle: style };
          } else if (
            input.action === "set_page_style" &&
            item.kind === "note" &&
            !item.detailOf
          ) {
            if (
              item.pageStyle?.locked &&
              (input.style.icon !== undefined || input.style.board || input.style.noteMap || input.style.linkage)
            )
              throw Error("locked");
            if (input.style.noteMap && !isMapId(item.id))
              throw Error("Use ensure_note_map first");
            item.pageStyle = {
              ...item.pageStyle,
              ...pageStyle.parse(input.style),
            };
            mapResult = { pageStyle: item.pageStyle };
          } else if (
            item.kind === "note" &&
            (input.action === "block_to_page" ||
              input.action === "page_to_blocks")
          ) {
            const child =
              input.action === "page_to_blocks"
                ? this.head(String(input.childId))?.item
                : undefined;
            if (
              input.action === "page_to_blocks" &&
              (!child || child.revision !== input.childRevision)
            )
              throw new Conflict(id);
            const result =
              input.action === "block_to_page"
                ? toPage(
                    item,
                    String(input.blockId),
                    input.title as string | undefined,
                  )
                : toBlocks(item, child, this.list());
            item.doc = result.parent.doc;
            mergeTargets = [result.child];
            mapResult = {
              childId: result.child.id,
              childRevision: result.child.revision,
            };
          } else if (input.action === "transform_page") {
            const { next } = transformPage(
              item,
              input.format,
              "page-" + mutationId,
            );
            if (
              next.id === item.id &&
              next.kind === "note" &&
              item.kind === "note"
            ) {
              item.doc = next.doc;
            } else {
              if (this.head(next.id)) throw Error("conflict");
              mergeTargets = [next];
            }
            mapResult = { pageId: next.id };
          } else if (input.action === "convert_map" && item.kind === "note") {
            const { note, table } = convertMap(
              item,
              input.mapId,
              "map-" + mutationId,
            );
            item.doc = note.doc;
            mergeTargets = [table];
            mapResult = { tableId: table.id, viewId: "map" };
          } else if (
            (input.action === "import_places" ||
              input.action === "set_map_cluster") &&
            item.kind === "note"
          ) {
            const m = mapsIn(item.doc).find((m) => m.block_id === input.mapId);
            if (!m || item.pageStyle?.locked) throw Error("map");
            if (input.action === "import_places") {
              const result = mergePlaces(m.places, input.places, mutationId);
              m.places = result.places;
              mapResult = {
                skipped: result.skipped,
                count: result.places.length,
              };
            } else {
              m.cluster = input.cluster;
              if (input.layers) m.layers = input.layers;
            }
            const replace = (b: import("@luma/contracts").Block) => {
              if (b.type === "placeMap" && b.attrs?.block_id === input.mapId)
                b.attrs = m;
              else b.content?.forEach(replace);
            };
            replace(item.doc);
          } else if (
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
          } else if (
            item.kind === "table" &&
            [
              "save_record_template",
              "schedule_record_template",
              "delete_record_template",
              "default_record_template",
              "rename_record_template",
            ].includes(input.action)
          ) {
            Object.assign(
              item,
              changeRecordTemplates(
                item,
                this.list(),
                input as TemplateChange,
                mutationId,
              ),
            );
            mapResult = {
              templateId:
                input.templateId === undefined ? mutationId : input.templateId,
            };
          } else if (
            item.kind === "table" &&
            input.action === "apply_record_template"
          ) {
            recordId = "mcp-" + mutationId;
            item.rows.push(
              recordFromTemplate(
                item,
                input.templateId,
                recordId,
                input.today ?? new Date().toISOString().slice(0, 10),
              ),
            );
            if (input.cells && Object.keys(input.cells).length)
              assignRecord(item, recordId, input.cells, false);
            templateNote = templateDetail(item, input.templateId, recordId);
            if (templateNote && this.head(templateNote.id))
              throw Error("detail exists");
          } else if (
            input.action === "transfer_records" &&
            prev?.item.kind === "table"
          ) {
            const { destination, recordIds, mapping } = input;
            const move = transferRecords(prev.item, this.list(), {
              destination,
              recordIds,
              mapping,
            });
            if (move.preview.token !== input.token) throw new Conflict(id);
            Object.assign(item, { ...move.source, revision: item.revision });
            mergeTargets = move.related;
            mapResult = { ids: move.preview.ids };
          } else if (
            input.action === "merge_records" &&
            item.kind === "table" &&
            prev?.item.kind === "table"
          ) {
            const { fieldId, keepId, removeIds } = input;
            const merged = mergeDuplicates(prev.item, this.list(), {
              fieldId,
              keepId,
              removeIds,
            });
            if (merged.preview.token !== input.token) throw new Conflict(id);
            Object.assign(item, { ...merged.target, revision: item.revision });
            mergeTargets = merged.related;
            recordId = keepId;
          } else if (input.action === "restore_version") {
            const past = replay(this.log(id), input.revision);
            if (past.kind !== item.kind) throw Error("kind");
            preserveAutomation(item, past);
            const restored = {
              ...past,
              revision: item.revision,
              deleted: false,
            };
            for (const key of Object.keys(item))
              Reflect.deleteProperty(item, key);
            Object.assign(item, restored);
          } else if (input.action === "restore_removed_batch") {
            Object.assign(
              item,
              restoreBatch(item, this.log(id), input.targets),
            );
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
          } else if (
            [
              "set_page_style",
              "block_to_page",
              "page_to_blocks",
              "insert_block_reference",
              "detach_block_reference",
            ].includes(input.action)
          )
            throw Error("note");
          else mapResult = modify(item, input, this.list());
        }
        if (
          item.kind === "table" &&
          prev?.item.kind === "table" &&
          !input.repairAssetId &&
          ![
            "restore_version",
            "restore_removed",
            "restore_removed_batch",
          ].includes(input.action) &&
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
                  input.action === "restore_version"
                    ? this.log(id)[input.revision].id
                    : input.action === "restore_removed"
                      ? input.event
                      : input.action === "restore_removed_batch"
                        ? input.targets[0].event
                        : undefined,
              },
        };
        const effects =
          prev &&
          item.workflows?.length &&
          !input.repairAssetId &&
          ![
            "restore_version",
            "restore_removed",
            "restore_removed_batch",
          ].includes(input.action) &&
          !mergeTargets &&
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
            commitAsset(
              this.sql,
              input.action === "complete_attachment"
                ? input.assetId
                : digest(input.data),
            );
          if (effects) this.storeRelated(effects.related, op);
          if (templateNote) this.storeRelated([templateNote], op);
          if (
            item.kind === "table" &&
            (item.detailMode === "auto" ||
              input.action === "duplicate_records") &&
            prev?.item.kind === "table"
          ) {
            const prior = new Set(prev.item.rows.map((r) => r.id));
            const created = item.rows.filter(
              (r) =>
                !prior.has(r.id) &&
                !this.head(detailId(item.id, r.id)) &&
                !mergeTargets?.some((t) => t.id === detailId(item.id, r.id)),
            );
            this.storeRelated(
              created.flatMap((r) => {
                const from = (
                  mapResult as
                    { copySources?: Record<string, string> } | undefined
                )?.copySources?.[r.id];
                const source = from
                  ? this.head(detailId(item.id, from))?.item
                  : undefined;
                const child = emptyDetail(item.id, r.id);
                if (
                  source?.kind === "note" &&
                  !source.deleted &&
                  child.kind === "note"
                ) {
                  child.doc = structuredClone(source.doc);
                  return [child];
                }
                return item.detailMode === "auto" ? [child] : [];
              }),
              op,
            );
          }
          if (mergeTargets) this.storeRelated(mergeTargets, op);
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
        if (!(await this.env.FILES.head(this.filesPrefix + "assets/" + id)))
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
        for (const id of data.assets) commitAsset(this.sql, id);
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
    // Reserved WebSocket status codes cannot be sent in a close frame.
    if ([1005, 1006, 1015].includes(code)) ws.close();
    else ws.close(code, reason);
  }
}

function emptyDetail(table: string, row: string): Resource {
  return {
    kind: "note",
    title: "记录详情",
    id: detailId(table, row),
    parent: null,
    revision: 0,
    detailOf: { table, row },
    doc: {
      type: "doc",
      content: [
        { type: "paragraph", attrs: { block_id: crypto.randomUUID() } },
      ],
    },
  };
}
