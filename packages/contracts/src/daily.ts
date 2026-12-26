import { z } from "zod";
import type { Block, Field, Resource } from "./index";
import { HOME_BOARD_ID } from "./homeId";
import { isMapId } from "./noteMap";
import { plainText, type NoteResource } from "./document";
import { container } from "./pages";
import { noteLibrary, applyNoteDefaults } from "./noteLibrary";
import { assignRecord, type SheetResource } from "./records";
import { initialFields, cellText } from "./cells";
import { digest } from "./history";

const key = z.string().regex(/^[\w-]{1,160}$/);
export const dailyDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => {
    try {
      return (
        new Date(v + "T00:00:00Z").toISOString().slice(0, 10) === v &&
        !v.startsWith("0000")
      );
    } catch {
      return false;
    }
  });
const zoneSchema = z
  .string()
  .min(1)
  .max(100)
  .refine((v) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: v });
      return true;
    } catch {
      return false;
    }
  });
const prioritySchema = z.enum(["P0", "P1", "P2"]);
const repeatSchema = z.enum(["daily", "weekly", "monthly"]);
const timestamp = z.string().datetime({ offset: true }).max(50);
export const tableTaskSourceSchema = z.strictObject({
  tableId: key,
  titleField: key,
  statusField: key,
  doneValue: z.string().min(1).max(200),
  pendingValue: z.string().max(200),
  priorityField: key.optional(),
  dueField: key.optional(),
  startField: key.optional(),
  repeatField: key.optional(),
  completedField: key.optional(),
});
export type TableTaskSource = z.infer<typeof tableTaskSourceSchema>;
export const dailyConfigSchema = z
  .strictObject({
    timezone: zoneSchema,
    parent: key.nullable(),
    templateNote: key.optional(),
    captureHeading: z.string().trim().min(1).max(200),
    capturePattern: z.string().min(1).max(10000),
    tableTasks: z.array(tableTaskSourceSchema).max(100),
  })
  .superRefine((c, ctx) => {
    if (
      new Set(c.tableTasks.map((t) => t.tableId)).size !== c.tableTasks.length
    )
      ctx.addIssue({ code: "custom", message: "重复关联任务表" });
  });
export type DailyConfig = z.infer<typeof dailyConfigSchema>;
export const defaultDailyConfig: DailyConfig = {
  timezone: "UTC",
  parent: null,
  captureHeading: "快速记录",
  capturePattern: "{{input}}",
  tableTasks: [],
};
export function dailyConfig(all: Resource[]): DailyConfig {
  const home = all.find((r) => r.id === HOME_BOARD_ID && r.kind === "note");
  return home?.kind === "note"
    ? (home.dailyConfig ?? defaultDailyConfig)
    : defaultDailyConfig;
}
export function visibleDaily(r: Resource, byId: Map<string, Resource>) {
  const seen = new Set<string>();
  for (
    let cur: Resource | undefined = r;
    cur;
    cur = cur.parent ? byId.get(cur.parent) : undefined
  ) {
    if (cur.deleted || cur.purged || seen.has(cur.id)) return false;
    seen.add(cur.id);
    if (!cur.parent) return true;
  }
  return false;
}
const ordinaryNote = (r: Resource): r is NoteResource =>
  r.kind === "note" &&
  !r.detailOf &&
  !r.pageStyle?.board &&
  !isMapId(r.id) &&
  r.id !== HOME_BOARD_ID;
export function dailyId(date: string) {
  return "luma-daily-" + dailyDateSchema.parse(date);
}
export function dateOfDaily(r: Resource) {
  if (!ordinaryNote(r)) return;
  const date = r.id.startsWith("luma-daily-") ? r.id.slice(11) : "";
  return r.dailyDate === date && dailyDateSchema.safeParse(date).success
    ? date
    : undefined;
}
export function workspaceDate(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: zoneSchema.parse(timezone),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const val = (type: string) => parts.find((p) => p.type === type)?.value;
  return dailyDateSchema.parse(
    val("year") + "-" + val("month") + "-" + val("day"),
  );
}
export function workspaceTime(date: Date, timezone: string) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: zoneSchema.parse(timezone),
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}
export const captureVariablesSchema = z.strictObject({
  input: z.string().max(100000).default(""),
  selection: z.string().max(100000).default(""),
  clipboard: z.string().max(100000).default(""),
});
export type CaptureVariables = z.input<typeof captureVariablesSchema>;
export function renderCapture(
  pattern: string,
  vars: CaptureVariables,
  date: string,
  now: Date,
  timezone: string,
) {
  const values = {
    ...captureVariablesSchema.parse(vars),
    date: dailyDateSchema.parse(date),
    time: workspaceTime(now, timezone),
  };
  // Deliberately limited, single-pass substitution; no arbitrary JS or expansion of user text.
  const result = pattern.replace(
    /\{\{(input|selection|clipboard|date|time)\}\}/g,
    (_, name: keyof typeof values) => values[name],
  );
  if (result.length > 100000) throw Error("记录内容过长");
  return result;
}
function validateSource(t: SheetResource, m: TableTaskSource) {
  const fields = t.fields ?? initialFields;
  const f = (id?: string) => fields.find((x) => x.id === id && !x.system);
  const status = f(m.statusField);
  const validValue = (v: string) =>
    status?.type === "check"
      ? /^(true|false|0|1)$/.test(v) || v === ""
      : status?.type === "choice" &&
        (status.options?.includes(v) || status.optionIds?.includes(v));
  if (
    !f(m.titleField) ||
    !status ||
    !validValue(m.pendingValue) ||
    !validValue(m.doneValue) ||
    wireValue(status, m.doneValue) === wireValue(status, m.pendingValue) ||
    [m.dueField, m.startField, m.completedField].some(
      (x) => x && f(x)?.type !== "date",
    ) ||
    [m.priorityField, m.repeatField].some(
      (x) => x && !["choice", "text"].includes(f(x)?.type ?? ""),
    ) ||
    new Set(
      [
        m.titleField,
        m.statusField,
        m.priorityField,
        m.dueField,
        m.startField,
        m.repeatField,
        m.completedField,
      ].filter(Boolean),
    ).size !==
      [
        m.titleField,
        m.statusField,
        m.priorityField,
        m.dueField,
        m.startField,
        m.repeatField,
        m.completedField,
      ].filter(Boolean).length
  )
    throw Error("任务表字段映射无效");
}
export function setDailyConfig(
  home: Resource,
  value: DailyConfig,
  all: Resource[],
) {
  if (
    home.id !== HOME_BOARD_ID ||
    home.kind !== "note" ||
    !home.pageStyle?.board ||
    home.deleted
  )
    throw Error("工作区配置不可用");
  const c = dailyConfigSchema.parse(value),
    byId = new Map(all.map((r) => [r.id, r]));
  if (c.parent) {
    const p = byId.get(c.parent);
    if (!p || !container(p) || !visibleDaily(p, byId))
      throw Error("日记目录不可用");
  }
  if (c.templateNote) {
    const t = byId.get(c.templateNote);
    if (!t || !ordinaryNote(t) || !visibleDaily(t, byId) || dateOfDaily(t))
      throw Error("日记模板不可用");
  }
  for (const m of c.tableTasks) {
    const t = byId.get(m.tableId);
    if (t?.kind !== "table" || !visibleDaily(t, byId))
      throw Error("任务表不可用");
    validateSource(t, m);
  }
  return { ...home, dailyConfig: c };
}
function deterministicBlock(
  block: Block,
  seed: string,
  variables?: (s: string) => string,
): Block {
  let n = structuredClone(block);
  function walk(b: Block, path: string) {
    if (b.type !== "text" && b.type !== "doc")
      b.attrs = {
        ...b.attrs,
        block_id: "daily-block-" + digest([seed, path]).slice(0, 32),
      };
    if (b.text !== undefined && variables) b.text = variables(b.text);
    b.content?.forEach((c, i) => walk(c, path + "." + i));
  }
  walk(n, "0");
  return n;
}
export function ensureDailyNote(
  all: Resource[],
  date: string,
  now: Date = new Date(),
): NoteResource {
  const id = dailyId(date),
    c = dailyConfig(all),
    byId = new Map(all.map((r) => [r.id, r]));
  const existing = byId.get(id);
  if (existing) {
    if (
      !ordinaryNote(existing) ||
      dateOfDaily(existing) !== date ||
      !visibleDaily(existing, byId)
    )
      throw Error("日记已删除或不可用，请先恢复");
    return existing;
  }
  if (c.parent) {
    const p = byId.get(c.parent);
    if (!p || !container(p) || !visibleDaily(p, byId))
      throw Error("日记目录不可用");
  }
  const template = c.templateNote ? byId.get(c.templateNote) : undefined;
  if (
    c.templateNote &&
    (!template || !ordinaryNote(template) || !visibleDaily(template, byId))
  )
    throw Error("日记模板不可用");
  const raw: Block =
    template?.kind === "note"
      ? template.doc
      : {
          type: "doc",
          content: [
            {
              type: "heading",
              attrs: { level: 2 },
              content: [{ type: "text", text: c.captureHeading }],
            },
            { type: "paragraph" },
          ],
        };
  const templateDoc = structuredClone(raw);
  const resetTasks = (b: Block) => {
    if (b.type === "taskItem") {
      const meta = taskMeta(b);
      delete meta.completedAt;
      delete meta.nextOccurrence;
      b.attrs = {
        ...b.attrs,
        checked: false,
        ...(b.attrs?.taskMeta ? { taskMeta: meta } : {}),
      };
    }
    b.content?.forEach(resetTasks);
  };
  resetTasks(templateDoc);
  const doc = deterministicBlock(templateDoc, id, (s) =>
    renderCapture(s, {}, date, now, c.timezone),
  );
  const note: NoteResource = {
    kind: "note",
    id,
    title: date,
    dailyDate: date,
    parent: c.parent,
    revision: 0,
    doc,
  };
  return applyNoteDefaults(note, noteLibrary(all), all) as NoteResource;
}
// Capture recognizes explicit Markdown task-list lines without executing scripts.
function captureBlocks(text: string, seed: string, now: Date): Block[] {
  const blocks: Block[] = [];
  for (const line of text.split("\n")) {
    const m = line.match(/^\s*(?:[-*+]\s+)?\[([ xX])\]\s+(.*)$/);
    if (m) {
      const checked = m[1].toLowerCase() === "x";
      const task: Block = {
        type: "taskItem",
        attrs: {
          checked,
          ...(checked ? { taskMeta: { completedAt: now.toISOString() } } : {}),
        },
        content: [
          {
            type: "paragraph",
            ...(m[2] ? { content: [{ type: "text", text: m[2] }] } : {}),
          },
        ],
      };
      const prior = blocks.at(-1);
      if (prior?.type === "taskList") (prior.content ??= []).push(task);
      else blocks.push({ type: "taskList", content: [task] });
    } else
      blocks.push({
        type: "paragraph",
        ...(line ? { content: [{ type: "text", text: line }] } : {}),
      });
  }
  return blocks.map((b, i) => deterministicBlock(b, seed + ":" + i));
}
export function appendDailyCapture(
  note: NoteResource,
  heading: string,
  text: string,
  seed: string,
  now: Date = new Date(),
) {
  if (note.pageStyle?.locked) throw Error("笔记已锁定");
  const content = [...(note.doc.content ?? [])],
    index = content.findIndex(
      (b) => b.type === "heading" && plainText(b).trim() === heading,
    );
  const lines = captureBlocks(text, seed, now);
  let pos = content.length;
  if (index < 0) {
    content.push(
      deterministicBlock(
        {
          type: "heading",
          attrs: { level: 2 },
          content: [{ type: "text", text: heading }],
        },
        seed + ":heading",
      ),
    );
    pos = content.length;
  } else {
    const level = Number(content[index].attrs?.level ?? 2);
    const next = content.findIndex(
      (b, i) =>
        i > index &&
        b.type === "heading" &&
        Number(b.attrs?.level ?? 2) <= level,
    );
    pos = next < 0 ? content.length : next;
  }
  // The mutation seed is stable. A direct retry cannot append a duplicate.
  if (
    lines.every((b) =>
      content.some((c) => c.attrs?.block_id === b.attrs?.block_id),
    )
  )
    return note;
  if (
    lines.some((b) =>
      content.some((c) => c.attrs?.block_id === b.attrs?.block_id),
    )
  )
    throw Error("记录冲突");
  content.splice(pos, 0, ...lines);
  return { ...note, doc: { ...note.doc, content } };
}
export const quickCaptureSchema = z.discriminatedUnion("mode", [
  z.strictObject({
    mode: z.literal("daily"),
    date: dailyDateSchema.optional(),
    expectedRevision: z.number().int().nonnegative().optional(),
  }),
  z.strictObject({
    mode: z.literal("note"),
    title: z.string().trim().min(1).max(500),
    parent: key.nullable().default(null),
  }),
  z.strictObject({
    mode: z.literal("record"),
    id: key,
    expectedRevision: z.number().int().nonnegative(),
    fieldId: key,
    cells: z.record(key, z.string().max(100000)).optional(),
  }),
]);
export type QuickCapture = z.input<typeof quickCaptureSchema>;
export function planQuickCapture(
  all: Resource[],
  target: QuickCapture,
  variables: CaptureVariables,
  mutationId: string,
  now: Date,
) {
  const c = dailyConfig(all),
    dest = quickCaptureSchema.parse(target),
    date =
      dest.mode === "daily" && dest.date
        ? dest.date
        : workspaceDate(now, c.timezone);
  const text = renderCapture(
    c.capturePattern,
    variables,
    date,
    now,
    c.timezone,
  );
  if (!text.trim()) throw Error("记录不能为空");
  const byId = new Map(all.map((r) => [r.id, r]));
  if (dest.mode === "daily") {
    const original = byId.get(dailyId(date)),
      note = ensureDailyNote(all, date, now);
    if (
      (original && dest.expectedRevision !== original.revision) ||
      (!original && dest.expectedRevision !== undefined)
    )
      throw Error("版本冲突");
    const next = appendDailyCapture(
      note,
      c.captureHeading,
      text,
      mutationId,
      now,
    );
    return { item: next, previous: original };
  }
  if (dest.mode === "note") {
    const id = "mcp-" + mutationId;
    if (byId.has(id)) throw Error("记录冲突");
    const parent = dest.parent ? byId.get(dest.parent) : undefined;
    if (
      dest.parent &&
      (!parent || !container(parent) || !visibleDaily(parent, byId))
    )
      throw Error("目录不可用");
    const doc: Block = { type: "doc", content: captureBlocks(text, id, now) };
    return {
      item: applyNoteDefaults(
        {
          kind: "note",
          id,
          title: dest.title,
          parent: dest.parent,
          revision: 0,
          doc,
        },
        noteLibrary(all),
        all,
      ),
      previous: undefined,
    };
  }
  const table = byId.get(dest.id);
  if (
    table?.kind !== "table" ||
    !visibleDaily(table, byId) ||
    table.revision !== dest.expectedRevision
  )
    throw Error("版本冲突");
  const field = (table.fields ?? initialFields).find(
    (f) => f.id === dest.fieldId,
  );
  if (!field || !["text", "url"].includes(field.type) || field.system)
    throw Error("请选择可写文本字段");
  const recordId = "mcp-" + mutationId,
    item = structuredClone(table);
  assignRecord(item, recordId, { ...dest.cells, [field.id]: text }, true);
  return { item, previous: table, recordId };
}
export const taskMetaSchema = z
  .strictObject({
    priority: prioritySchema.optional(),
    due: dailyDateSchema.optional(),
    start: dailyDateSchema.optional(),
    repeat: repeatSchema.optional(),
    completedAt: timestamp.optional(),
    nextOccurrence: key.optional(),
  })
  .superRefine((m, ctx) => {
    if (m.start && m.due && m.start > m.due)
      ctx.addIssue({ code: "custom", message: "开始日期晚于截止日期" });
    if (m.repeat && !m.start && !m.due)
      ctx.addIssue({ code: "custom", message: "复发任务需要开始或截止日期" });
  });
export type TaskMeta = z.infer<typeof taskMetaSchema>;
export const taskPatchSchema = z.strictObject({
  priority: prioritySchema.nullable().optional(),
  due: dailyDateSchema.nullable().optional(),
  start: dailyDateSchema.nullable().optional(),
  repeat: repeatSchema.nullable().optional(),
  completed: z.boolean().optional(),
});
export type TaskPatch = z.infer<typeof taskPatchSchema>;
export type UnifiedTask = {
  sourceId: string;
  sourceTitle: string;
  sourceKind: "note" | "table";
  sourceRevision: number;
  taskId: string;
  title: string;
  completed: boolean;
  editable: boolean;
  priority?: string;
  due?: string;
  start?: string;
  repeat?: string;
  completedAt?: string;
};
export function taskMeta(b: Block): TaskMeta {
  return b.attrs?.taskMeta == null
    ? {}
    : taskMetaSchema.parse(b.attrs.taskMeta);
}
export function validateNoteTasks(item: NoteResource) {
  if (item.dailyConfig) {
    if (item.id !== HOME_BOARD_ID) throw Error("日记配置必须位于默认工作台");
    dailyConfigSchema.parse(item.dailyConfig);
  }
  if (
    !item.purged && (item.id.startsWith("luma-daily-") || item.dailyDate) &&
    !dateOfDaily(item)
  )
    throw Error("日记 ID 无效");
  const ids = new Set<string>();
  function walk(b: Block) {
    if (b.type === "taskItem" && b.attrs?.block_id) {
      const id = key.parse(b.attrs.block_id);
      if (ids.has(id)) throw Error("重复任务块 ID");
      ids.add(id);
      if (b.attrs?.taskMeta != null && !ordinaryNote(item))
        throw Error("任务元数据必须位于普通笔记");
      taskMeta(b);
    } else if (b.attrs?.taskMeta != null)
      throw Error("任务元数据必须属于任务块");
    b.content?.forEach(walk);
  }
  walk(item.doc);
}
export function noteTasks(note: NoteResource): UnifiedTask[] {
  if (!ordinaryNote(note)) return [];
  const rows: UnifiedTask[] = [];
  const visit = (b: Block) => {
    if (b.type === "taskItem" && typeof b.attrs?.block_id === "string") {
      const title = plainText({
        type: "doc",
        content: b.content?.filter((c) => c.type !== "taskList"),
      }).trim();
      if (title) {
        const { nextOccurrence, ...meta } = taskMeta(b);
        rows.push({
          ...meta,
          sourceId: note.id,
          sourceTitle: note.title,
          sourceKind: "note",
          sourceRevision: note.revision,
          taskId: b.attrs.block_id,
          title,
          completed: !!b.attrs.checked,
          editable: !note.pageStyle?.locked,
        });
      }
    }
    b.content?.forEach(visit);
  };
  visit(note.doc);
  return rows;
}
function shiftDate(date: string, repeat: NonNullable<TaskMeta["repeat"]>) {
  const d = new Date(date + "T00:00:00Z");
  if (repeat === "monthly") {
    const day = d.getUTCDate();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() + 1);
    const end = new Date(d);
    end.setUTCMonth(end.getUTCMonth() + 1);
    end.setUTCDate(0);
    d.setUTCDate(Math.min(day, end.getUTCDate()));
  } else d.setUTCDate(d.getUTCDate() + (repeat === "daily" ? 1 : 7));
  return dailyDateSchema.parse(d.toISOString().slice(0, 10));
}
export function transitionTask(block: Block, patch: TaskPatch, now: Date) {
  const p = taskPatchSchema.parse(patch),
    meta: TaskMeta = { ...taskMeta(block) };
  for (const name of ["priority", "due", "start", "repeat"] as const) {
    const v = p[name];
    if (v === null) delete meta[name];
    else if (v !== undefined) (meta as Record<string, unknown>)[name] = v;
  }
  const was = !!block.attrs?.checked,
    completed = p.completed ?? was;
  let successor: Block | undefined;
  if (p.completed !== undefined) {
    if (!completed) delete meta.completedAt;
    else if (!was || !meta.completedAt) meta.completedAt = now.toISOString();
  }
  taskMetaSchema.parse(meta);
  if (completed && !was && meta.repeat && !meta.nextOccurrence) {
    const id = key.parse(block.attrs?.block_id),
      nextId = "repeat-" + digest(id).slice(0, 32);
    const next: TaskMeta = {
      ...meta,
      completedAt: undefined,
      nextOccurrence: undefined,
      start: meta.start ? shiftDate(meta.start, meta.repeat) : undefined,
      due: meta.due ? shiftDate(meta.due, meta.repeat) : undefined,
    };
    // A parent task recurrence must not duplicate nested child tasks.
    successor = deterministicBlock(
      {
        ...block,
        content: block.content?.filter((b) => b.type !== "taskList"),
      },
      nextId,
    );
    successor.attrs = {
      ...successor.attrs,
      block_id: nextId,
      checked: false,
      taskMeta: taskMetaSchema.parse(next),
    };
    meta.nextOccurrence = nextId;
  }
  return {
    block: {
      ...block,
      attrs: {
        ...block.attrs,
        checked: completed,
        taskMeta: taskMetaSchema.parse(meta),
      },
    },
    successor,
  };
}
export function updateNoteTask(
  note: NoteResource,
  taskId: string,
  patch: TaskPatch,
  now: Date,
) {
  if (!ordinaryNote(note) || note.pageStyle?.locked)
    throw Error("任务不可编辑");
  let found = false;
  const existing = new Set(noteTasks(note).map((t) => t.taskId));
  const visit = (b: Block): Block[] => {
    if (b.type === "taskItem" && b.attrs?.block_id === taskId) {
      if (found) throw Error("任务 ID 冲突");
      found = true;
      const next = transitionTask(b, patch, now);
      return [
        next.block,
        ...(next.successor &&
        !existing.has(String(next.successor.attrs?.block_id))
          ? [next.successor]
          : []),
      ];
    }
    return [
      { ...b, ...(b.content ? { content: b.content.flatMap(visit) } : {}) },
    ];
  };
  const doc = visit(note.doc)[0];
  if (!found) throw Error("任务不存在");
  return { ...note, doc };
}
export function taskSource(
  t: SheetResource,
  c: DailyConfig,
): TableTaskSource | undefined {
  const custom = c.tableTasks.find((m) => m.tableId === t.id);
  if (custom) {
    try {
      validateSource(t, custom);
      return custom;
    } catch {
      return;
    }
  }
  const fields = t.fields ?? initialFields;
  const title = fields.find((f) => f.id === "task" && f.type === "text"),
    status = fields.find((f) => f.id === "status" && f.type === "choice");
  const done = status?.optionIds?.indexOf("done") ?? -1,
    todo = status?.optionIds?.indexOf("todo") ?? -1;
  if (!title || !status || done < 0 || todo < 0) return;
  const typed = (id: string, type: Field["type"]) =>
    fields.find((f) => f.id === id && f.type === type)?.id;
  return {
    tableId: t.id,
    titleField: title.id,
    statusField: status.id,
    doneValue: status.optionIds![done],
    pendingValue: status.optionIds![todo],
    priorityField: typed("priority", "choice"),
    dueField: typed("due", "date"),
    startField: typed("start", "date"),
  };
}
function wireValue(f: Field | undefined, v: string) {
  return f?.type === "choice"
    ? (f.optionIds?.[f.options?.indexOf(v) ?? -1] ?? v)
    : f?.type === "check"
      ? ["1", "true"].includes(v)
        ? "1"
        : ""
      : v;
}
function cell(
  t: SheetResource,
  row: SheetResource["rows"][number],
  id?: string,
) {
  return id
    ? cellText(
        (t.fields ?? initialFields).find((f) => f.id === id),
        row.cells[id] ?? "",
      )
    : "";
}
export function tableTasks(t: SheetResource, c: DailyConfig): UnifiedTask[] {
  const m = taskSource(t, c);
  if (!m) return [];
  const status = (t.fields ?? initialFields).find(
    (f) => f.id === m.statusField,
  );
  return t.rows.map((row) => ({
    sourceId: t.id,
    sourceTitle: t.title,
    sourceKind: "table",
    sourceRevision: t.revision,
    taskId: row.id,
    title: cell(t, row, m.titleField) || "未命名任务",
    completed:
      wireValue(status, row.cells[m.statusField] ?? "") ===
      wireValue(status, m.doneValue),
    editable: true,
    priority: cell(t, row, m.priorityField) || undefined,
    due: cell(t, row, m.dueField) || undefined,
    start: cell(t, row, m.startField) || undefined,
    repeat: cell(t, row, m.repeatField) || undefined,
    completedAt: cell(t, row, m.completedField) || undefined,
  }));
}
export function updateTableTask(
  t: SheetResource,
  c: DailyConfig,
  id: string,
  patch: TaskPatch,
  now: Date,
): SheetResource {
  const m = taskSource(t, c);
  if (!m) throw Error("任务表未配置");
  const p = taskPatchSchema.parse(patch),
    cells: Record<string, string> = {};
  for (const [name, field] of [
    ["priority", m.priorityField],
    ["due", m.dueField],
    ["start", m.startField],
    ["repeat", m.repeatField],
  ] as const)
    if (p[name] !== undefined) {
      if (!field) throw Error("任务表未配置此字段");
      cells[field] = p[name] ?? "";
    }
  if (p.completed !== undefined) {
    const status = (t.fields ?? initialFields).find(
      (f) => f.id === m.statusField,
    );
    cells[m.statusField] = cellText(
      status,
      p.completed ? m.doneValue : m.pendingValue,
    );
    if (
      m.completedField &&
      tableTasks(t, c).find((row) => row.taskId === id)?.completed !==
        p.completed
    )
      cells[m.completedField] = p.completed
        ? workspaceDate(now, c.timezone)
        : "";
  }
  const next = structuredClone(t);
  assignRecord(next, id, cells, false);
  return next;
}
export const taskFilterSchema = z.strictObject({
  query: z.string().max(500).optional(),
  sourceKind: z.enum(["note", "table"]).optional(),
  sourceId: key.optional(),
  completed: z.boolean().optional(),
  priority: z.string().max(200).optional(),
  repeated: z.boolean().optional(),
  dueFrom: dailyDateSchema.optional(),
  dueTo: dailyDateSchema.optional(),
  startFrom: dailyDateSchema.optional(),
  startTo: dailyDateSchema.optional(),
  completedFrom: dailyDateSchema.optional(),
  completedTo: dailyDateSchema.optional(),
});
export type TaskFilter = z.infer<typeof taskFilterSchema>;
export function filterTasks(rows: UnifiedTask[], filter: TaskFilter) {
  const f = taskFilterSchema.parse(filter);
  const between = (
    v: string | undefined,
    lo: string | undefined,
    hi: string | undefined,
  ) =>
    (!lo && !hi) ||
    (!!v && (!lo || v.slice(0, 10) >= lo) && (!hi || v.slice(0, 10) <= hi));
  return rows
    .filter(
      (r) =>
        (!f.query ||
          (r.title + " " + r.sourceTitle)
            .toLocaleLowerCase()
            .includes(f.query.toLocaleLowerCase())) &&
        (!f.sourceKind || r.sourceKind === f.sourceKind) &&
        (!f.sourceId || r.sourceId === f.sourceId) &&
        (f.completed === undefined || r.completed === f.completed) &&
        (!f.priority || r.priority === f.priority) &&
        (f.repeated === undefined || !!r.repeat === f.repeated) &&
        between(r.due, f.dueFrom, f.dueTo) &&
        between(r.start, f.startFrom, f.startTo) &&
        between(r.completedAt, f.completedFrom, f.completedTo),
    )
    .sort(
      (a, b) =>
        Number(a.completed) - Number(b.completed) ||
        (a.due ?? "9999").localeCompare(b.due ?? "9999") ||
        (a.priority ?? "Z").localeCompare(b.priority ?? "Z") ||
        a.sourceId.localeCompare(b.sourceId) ||
        a.taskId.localeCompare(b.taskId),
    );
}
export function unifiedTasks(
  resources: Resource[],
  config: DailyConfig,
  filter: TaskFilter = {},
) {
  const byId = new Map(resources.map((r) => [r.id, r]));
  return filterTasks(
    resources
      .filter((r) => visibleDaily(r, byId))
      .flatMap((r) =>
        r.kind === "note"
          ? noteTasks(r)
          : r.kind === "table"
            ? tableTasks(r, config)
            : [],
      ),
    filter,
  );
}
export function dailyReview(resources: Resource[], from?: string, to?: string) {
  const byId = new Map(resources.map((r) => [r.id, r]));
  return resources
    .flatMap((r) => {
      const date = dateOfDaily(r);
      return date &&
        visibleDaily(r, byId) &&
        (!from || date >= from) &&
        (!to || date <= to)
        ? [{ id: r.id, title: r.title, date, revision: r.revision }]
        : [];
    })
    .sort((a, b) => b.date.localeCompare(a.date));
}

// An offline conflict/merge fork is an ordinary recovery note, never a second
// canonical daily note. Preserve any conflicting workspace configuration as text.
export function archiveDailyIdentity<T extends Resource>(item: T): T {
  if (item.kind !== "note") return item;
  const next = structuredClone(item) as NoteResource;
  if (next.dailyConfig) {
    next.doc = {
      ...next.doc,
      content: [
        ...(next.doc.content ?? []),
        {
          type: "heading",
          attrs: {
            level: 2,
            block_id: "daily-config-heading-" + digest(next.id).slice(0, 12),
          },
          content: [{ type: "text", text: "日记配置恢复" }],
        },
        {
          type: "codeBlock",
          attrs: {
            language: "json",
            block_id: "daily-config-body-" + digest(next.id).slice(0, 12),
          },
          content: [{ type: "text", text: JSON.stringify(next.dailyConfig) }],
        },
      ],
    };
  }
  delete next.dailyConfig;
  delete next.dailyDate;
  return next as T;
}
