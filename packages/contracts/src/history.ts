import { collectionSchema } from "./collection";
import { dailyConfigSchema, dailyDateSchema, validateNoteTasks } from "./daily";
import { noteMetadataSchema, noteLibrarySchema } from "./noteLibrary";
import { noteRelationsSchema } from "./noteLinks";
import { HOME_BOARD_ID } from "./homeId";
import { isMapId } from "./noteMap";
import { webClipSourceSchema } from "./webClipper";
import { journalSchema } from "./journal";
import { validHome } from "./boardModel";
import { mapStyle } from "./mapViews";
import { scheduleSchema } from "./schedule";
import { chartSchema } from "./charts";
import { detailLayoutSchema } from "./detailLayout";
import { container, pageStyle } from "./pages";
import { recordScheduleSchema } from "./recordTemplates";
import { assertConstraints, constraintSchema } from "./constraints";
import { hierarchy } from "./hierarchy";
import { reminderSchema } from "./reminders";
import { formSchema } from "./forms";
import { mapsIn } from "./maps";
import { flowSchema, runSchema } from "./workflow";
import { readSheet } from "./cells";
import { create, type Delta } from "jsondiffpatch/with-text-diffs";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import type { Change, Resource, Mutation } from "./index";
import { z } from "zod";

export const patches = create({
  objectHash: (v: any, i) => v.id ?? v.attrs?.block_id ?? "@" + i,
  matchByPosition: true,
  cloneDiffValues: true,
  textDiff: { minLength: 64 },
});
export function clean<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}
export function digest(value: unknown) {
  const data = JSON.stringify(value, (_, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, v[k]]),
        )
      : v,
  );
  return bytesToHex(sha256(new TextEncoder().encode(data)));
}
export type Entry = {
  resourceId: string;
  revision: number;
  id: string;
  parent: string | null;
  createdAt: number;
  source: Mutation["source"];
  actorId: string;
  clientId: string;
  schemaVersion: 1;
  op: Change["op"] | "baseline";
  summary: string;
  restoredFrom?: string;
  beforeHash: string;
  afterHash: string;
  hash: string;
  delta?: Delta;
  snapshot?: Resource;
  bytes: number;
  since: number;
  count: number;
  boundary: boolean;
};
export type Annotation = {
  id: string;
  name: string;
  message: string;
  starred: boolean;
};
export const labels: Record<Entry["op"], string> = {
  baseline: "初始版本",
  cell: "编辑单元格",
  document: "编辑正文",
  insert: "新增记录",
  create: "新建",
  field: "调整字段",
  metadata: "更新属性",
  view: "调整视图",
  command: "更新内容",
};
export function entry(
  next: Resource,
  previous?: Resource,
  head?: Entry,
  mutation?: Mutation,
): Entry {
  const beforeHash = previous ? digest(previous) : "";
  if (head && head.afterHash !== beforeHash)
    throw new Error("历史链校验失败，已停止写入");
  const now = mutation ? Date.parse(mutation.occurredAt) : Date.now();
  const change = mutation?.change;
  const op = change?.op ?? "baseline";
  const delta = previous
    ? patches.diff(clean(previous), clean(next))
    : undefined;
  const size =
    (head?.bytes ?? 0) + new TextEncoder().encode(JSON.stringify(delta)).length;
  const checkpoint =
    !head ||
    head.count >= 199 ||
    size >= 1048576 ||
    now - head.since >= 86400000;
  const data: Omit<Entry, "hash"> = {
    id: mutation?.mutationId ?? crypto.randomUUID(),
    parent: head?.hash ?? null,
    resourceId: next.id,
    revision: next.revision,
    createdAt: now,
    source: mutation?.source ?? "web",
    actorId: mutation?.actorId ?? "owner",
    clientId: mutation?.clientId ?? "local",
    schemaVersion: 1,
    op,
    summary: change?.op === "command" ? change.label : labels[op],
    restoredFrom: change?.op === "command" ? change.restoredFrom : undefined,
    beforeHash,
    afterHash: digest(next),
    delta,
    snapshot: checkpoint ? clean(next) : undefined,
    bytes: checkpoint ? 0 : size,
    since: checkpoint ? now : head!.since,
    count: checkpoint ? 0 : head!.count + 1,
    boundary:
      op === "document"
        ? !!(change?.op === "document" && change.paste)
        : !["cell", "metadata"].includes(op),
  };
  return { ...data, hash: digest(data) };
}
export function replay(log: Entry[], end = log.length - 1, full = false) {
  let start = full ? 0 : end;
  while (start > 0 && !log[start].snapshot) start--;
  let value: Resource | undefined;
  for (let i = start; i <= end; i++) {
    const { hash, ...e } = log[i];
    if (
      e.schemaVersion !== 1 ||
      hash !== digest(e) ||
      e.parent !== (log[i - 1]?.hash ?? null) ||
      (i > 0 &&
        (e.beforeHash !== log[i - 1].afterHash ||
          e.revision !== log[i - 1].revision + 1))
    )
      throw Error("历史版本链校验失败");
    value = value
      ? (patches.patch(value, structuredClone(e.delta)) as Resource)
      : structuredClone(e.snapshot);
    if (
      !value ||
      value.id !== e.resourceId ||
      value.revision !== e.revision ||
      digest(value) !== e.afterHash ||
      (e.snapshot && digest(e.snapshot) !== e.afterHash)
    )
      throw Error("历史内容校验失败");
  }
  if (!value) throw Error("缺少历史基线");
  return value;
}
export function timeline(log: Entry[], marks: Map<string, Annotation>) {
  const groups: { start: number; end: number }[] = [];
  log.forEach((e, index) => {
    const g = groups.at(-1),
      last = log[index - 1];
    if (
      g &&
      !e.boundary &&
      !last.boundary &&
      last.op === e.op &&
      last.source === e.source &&
      !marks.has(last.id) &&
      e.createdAt - last.createdAt < 120000 &&
      e.createdAt - log[g.start].createdAt < 600000
    )
      g.end = index;
    else groups.push({ start: index, end: index });
  });
  return groups.reverse();
}
const id = z
  .string()
  .regex(/^[\w-]{1,160}$/)
  .refine((s) => !["constructor", "prototype", "__proto__"].includes(s));
export const fieldSchema = z.looseObject({
  constraints: constraintSchema.optional(),
  id,
  title: z.string(),
  type: z.enum([
    "text",
    "choice",
    "note",
    "date",
    "multi",
    "number",
    "check",
    "url",
    "relation",
    "lookup",
    "formula",
    "button",
    "location",
    "attachment",
  ]),
  dateFormat: z.enum(["short", "local", "slash"]).optional(),
  currency: z
    .enum(["CNY", "USD", "EUR", "JPY", "GBP", "HKD", "CAD", "AUD"])
    .optional(),
  checkDisplay: z.enum(["checkbox", "switch", "radio"]).optional(),
  display: z.enum(["progress", "ring", "stars", "hearts"]).optional(),
  ratingMax: z.number().int().min(1).max(10).optional(),
  flowId: id.optional(),
  buttonLabel: z.string().max(50).optional(),
  buttonColor: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i)
    .optional(),
  buttonIcon: z.enum(["play", "bolt", "check"]).optional(),
  system: z
    .enum(["serial", "created", "modified", "creator", "modifier"])
    .optional(),
  defaultValue: z.string().optional(),
  precision: z.number().int().min(0).max(6).optional(),
  format: z.enum(["decimal", "percent", "currency"]).optional(),
  description: z.string().optional(),
  sparkline: z.boolean().optional(),
  multiline: z.boolean().optional(),
  colors: z.array(z.string()).optional(),
  statusGroups: z
    .union([z.literal(false), z.array(z.enum(["todo", "doing", "done"]))])
    .optional(),
  single: z.boolean().optional(),
  inverse: id.optional(),
  candidateView: id.optional(),
  candidateLabel: id.optional(),
  aggregate: z
    .enum(["values", "sum", "count", "min", "max", "avg", "unique"])
    .optional(),
  targetTable: id.optional(),
  relation: id.optional(),
  targetField: id.optional(),
  dependencies: z.array(id).optional(),
  formula: z.string().max(1024).optional(),
  optionIds: z.array(id).optional(),
  options: z.array(z.string()).optional(),
});
const conditionsSchema = z
  .array(
    z.object({
      field: id,
      op: z.enum([
        "contains",
        "is",
        "not",
        "gt",
        "lt",
        "empty",
        "filled",
        "today",
        "week",
        "month",
        "hasAny",
      ]),
      value: z.string(),
    }),
  )
  .optional();
export const viewSchema = z.looseObject({
  tree: z.boolean().optional(),
  treeMetric: id.optional(),
  treeAverage: z.boolean().optional(),
  locked: z.boolean().optional(),
  readOnly: z.boolean().optional(),
  columnGroups: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(80),
        fields: z.array(id).min(1),
        collapsed: z.boolean(),
      }),
    )
    .max(100)
    .optional(),
  highlights: z
    .array(
      z.object({
        mode: z.enum(["background", "text", "scale"]).optional(),
        conditions: conditionsSchema.unwrap().min(1).max(20),
        any: z.boolean().optional(),
        target: id.optional(),
        color: z.string().regex(/^#[0-9a-f]{6}$/i),
      }),
    )
    .max(50)
    .optional(),
  form: formSchema.optional(),
  id,
  title: z.string(),
  sort: z.boolean(),
  map: mapStyle.optional(),
  schedule: scheduleSchema.optional(),
  charts: z.array(chartSchema).max(20).optional(),
  layout: z
    .enum([
      "map",
      "timeline",
      "gantt",
      "chart",
      "dashboard",
      "grid",
      "board",
      "calendar",
      "gallery",
      "list",
      "form",
    ])
    .optional(),
  layoutField: z.string().optional(),
  conditions: conditionsSchema,
  extraConditions: conditionsSchema,
  extraAny: z.boolean().optional(),
  eitherGroup: z.boolean().optional(),
  autoRowHeight: z.boolean().optional(),
  rowHeights: z.record(id, z.number().int().min(32).max(640)).optional(),
  height: z.number().positive().optional(),
  hideEmptyGroups: z.boolean().optional(),
  subgroup: z.string().optional(),
  stats: z.record(id, z.string()).optional(),
  matchAny: z.boolean().optional(),
  sorts: z.array(z.object({ field: id, desc: z.boolean() })).optional(),
  group: z.string().optional(),
  hidden: z.array(id).optional(),
  order: z.array(id).optional(),
  frozen: z.number().int().nonnegative().optional(),
  rightFrozenColCount: z.number().int().nonnegative().optional(),
  widths: z.record(id, z.number().positive()).optional(),
  filter: z.string(),
});
const iconStyle = pageStyle.pick({ icon: true }).optional();
const base = {
  importPath: z.string().optional(),
  importBatch: id.optional(),
  importRevision: z.number().int().nonnegative().optional(),
  reminders: z.array(reminderSchema).optional(),
  workflows: z.array(flowSchema).max(100).optional(),
  workflowRuns: z.array(runSchema).max(100).optional(),
  id,
  title: z.string(),
  revision: z.number().int().nonnegative(),
  parent: id.nullable(),
  order: z.number().optional(),
  favoriteOrder: z.number().optional(),
  favorite: z.boolean().optional(),
  deleted: z.boolean().optional(),
  purged: z.boolean().optional(),
};
export const resourceSchema = z.discriminatedUnion("kind", [
  z.looseObject({ ...base, kind: z.literal("folder"), pageStyle: iconStyle }),
  z.looseObject({ ...base, kind: z.literal("shortcut"), target: id }),
  z.looseObject({
    ...base,
    kind: z.literal("note"),
    pageStyle: pageStyle.optional(),
    noteMetadata: noteMetadataSchema.optional(),
    webClips: z.array(webClipSourceSchema).max(200).optional(),
    collection: collectionSchema.optional(),
    noteLibraryConfig: noteLibrarySchema.optional(),
    dailyConfig: dailyConfigSchema.optional(),
    dailyDate: dailyDateSchema.optional(),
    noteRelations: noteRelationsSchema.optional(),
    doc: z.looseObject({
      type: z.literal("doc"),
      content: z.array(z.unknown()).optional(),
    }),
  }),
  z.looseObject({
    ...base,
    kind: z.literal("table"),
    pageStyle: iconStyle,
    formulaDrafts: z
      .array(
        z.object({
          id,
          title: z.string().max(120),
          formula: z.string().max(1024),
        }),
      )
      .max(50)
      .optional(),
    primary: id.optional(),
    counters: z.record(id, z.number().int().nonnegative()).optional(),
    rules: z
      .array(
        z.object({
          id,
          name: z.string(),
          enabled: z.boolean(),
          trigger: z.enum(["create", "change"]),
          journal: journalSchema.optional(),
          watch: id,
          equals: z.string(),
          target: id,
          value: z.string(),
        }),
      )
      .optional(),
    runs: z
      .array(
        z.object({
          id,
          name: z.string(),
          at: z.string(),
          rows: z.number().int().nonnegative(),
          source: z.string(),
          revision: z.number().int(),
          result: z.enum(["ok", "invalid"]),
        }),
      )
      .max(100)
      .optional(),
    recordTemplates: z
      .array(
        z.object({
          id,
          title: z.string().trim().min(1).max(500),
          sourceTable: id,
          schedule: recordScheduleSchema.optional(),
          sourceId: id,
          cells: z.record(id, z.string()),
          types: z.record(id, z.string()),
          dateFields: z.array(id),
          doc: z
            .looseObject({
              type: z.literal("doc"),
              content: z.array(z.unknown()).optional(),
            })
            .optional(),
        }),
      )
      .max(100)
      .optional(),
    recordDefaults: z.record(z.string(), id).optional(),
    detailLayout: detailLayoutSchema.optional(),
    detailMode: z.enum(["off", "auto", "on_demand"]).optional(),
    rows: z.array(
      z.object({
        id,
        parentId: id.optional(),
        comments: z
          .array(
            z.object({
              id,
              author: id,
              text: z.string().trim().min(1).max(5000),
              createdAt: z.string(),
              updatedAt: z.string().optional(),
              parentId: id.optional(),
              resolved: z.boolean().optional(),
            }),
          )
          .max(500)
          .optional(),
        cells: z.record(id, z.string()),
      }),
    ),
    fields: z.array(fieldSchema).min(1).optional(),
    views: z.array(viewSchema).min(1).optional(),
  }),
]);
export function validateResources(items: Resource[]) {
  const map = new Map(items.map((r) => [r.id, r]));
  if (!items.length || map.size !== items.length)
    throw Error("资源为空或 ID 重复");
  for (const item of items) {
    if (!validHome(item) || !resourceSchema.safeParse(item).success)
      throw Error("资源格式不正确");
    if (item.id.startsWith("luma-daily-") && item.kind !== "note")
      throw Error("reserved daily note id");
    if (item.purged && !item.deleted) throw Error("Invalid tombstone");
    if (item.kind === "note") {
      mapsIn(item.doc);
      validateNoteTasks(item);
      if (item.noteRelations?.length && (item.id === HOME_BOARD_ID || isMapId(item.id) || item.detailOf || item.noteRelations.includes(item.id)))
        throw Error("Invalid note relation owner");
    }
    if (item.kind === "table") {
      for (const f of item.fields ?? []) {
        if (
          f.statusGroups &&
          (f.type !== "choice" || f.statusGroups.length !== f.options?.length)
        )
          throw Error("状态分组与选项不匹配");
        if (
          f.optionIds &&
          (f.options?.length !== f.optionIds.length ||
            new Set(f.optionIds).size !== f.optionIds.length)
        )
          throw Error("表格内部 ID 重复");
      }
      if (item.rows.some((row) => row.parentId)) hierarchy(item.rows);
      readSheet(item);
      assertConstraints(item);
      for (const list of [item.rows, item.fields ?? [], item.views ?? []])
        if (new Set(list.map((o) => o.id)).size !== list.length)
          throw Error("表格内部 ID 重复");
    }
    let p = item.parent;
    const seen = new Set([item.id]);
    while (p) {
      const parent = map.get(p);
      if (!container(parent) || seen.has(p))
        throw Error("目录存在循环或失效的上级");
      seen.add(p);
      p = parent.parent;
    }
  }
}

// The initial demo baseline, favorites, moves and trash changes aren't note edits.
export function isNoteEdit(e: Pick<Entry, "op" | "delta">) {
  return (
    e.op === "create" || !!(e.delta && ("title" in e.delta || "doc" in e.delta))
  );
}
