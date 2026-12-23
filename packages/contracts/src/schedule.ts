import { z } from "zod";
import { hierarchy, treeRows } from "./hierarchy";
import { initialFields } from "./cells";
import type { Field, TableView, Row } from "./index";
import type { SheetResource } from "./records";

const day = 86400000;
export const dayNumber = (date: string) => Date.parse(date) / day;
export function isoDay(n: number) {
  const s = new Date(n * day).toISOString();
  if (s.length !== 24) throw Error("日期超出范围");
  return s.slice(0, 10);
}
const date = z
  .string()
  .regex(/^\d{4}-\d\d-\d\d$/)
  .refine((s) => Number.isFinite(dayNumber(s)) && isoDay(dayNumber(s)) === s);
const key = z.string().min(1).max(160);
const task = z.strictObject({
  id: key,
  start: date.optional(),
  milestone: z.boolean().optional(),
  color: z
    .string()
    .regex(/^#[\da-f]{6}$/i)
    .optional(),
  progress: z.number().min(0).max(100).optional(),
  predecessors: z.array(key).max(200).optional(),
});
export const scheduleSchema = z.strictObject({
  startField: key.optional(),
  endField: key,
  progressField: key.optional(),
  colorField: key.optional(),
  zoom: z.enum(["day", "week", "month", "quarter"]).optional(),
  weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7).optional(),
  holidays: z.array(date).max(1000).optional(),
  workdays: z.array(date).max(1000).optional(),
  cascade: z.boolean().optional(),
  tasks: z.array(task).max(50000).optional(),
});
export type Schedule = z.infer<typeof scheduleSchema>;
export const taskEdit = task.extend({ start: date, end: date });
export type TaskEdit = z.infer<typeof taskEdit>;
export function defaultSchedule(fields: Field[]): Schedule | undefined {
  const dates = fields.filter((f) => f.type === "date" && !f.system);
  if (!dates.length) return;
  const end =
    dates.find((f) => /due|end|截止|结束/i.test(f.title + " " + f.id)) ??
    dates.at(-1)!;
  return {
    endField: end.id,
    startField: dates.find((f) => f !== end)?.id,
    zoom: "day",
    cascade: true,
    weekdays: [1, 2, 3, 4, 5],
  };
}
export function validateSchedule(s: Schedule, fields: Field[]) {
  const type = (id: string) =>
    fields.find((f) => f.id === id && !f.system)?.type;
  if (
    type(s.endField) !== "date" ||
    (s.startField &&
      (type(s.startField) !== "date" || s.startField === s.endField)) ||
    (s.progressField && type(s.progressField) !== "number") ||
    (s.colorField && !fields.some((f) => f.id === s.colorField))
  )
    throw Error("请检查排期字段");
  if (s.holidays?.some((d) => s.workdays?.includes(d)))
    throw Error("节假日与调休工作日重复");
  const ids = new Set(s.tasks?.map((t) => t.id));
  if (ids.size !== (s.tasks?.length ?? 0)) throw Error("重复任务");
  dependencyOrder(
    (s.tasks ?? []).map((t) => ({
      id: t.id,
      predecessors: t.predecessors ?? [],
    })),
  );
}
export function calendar(s: Schedule) {
  const week = new Set(s.weekdays ?? [1, 2, 3, 4, 5]);
  const plus = new Set((s.workdays ?? []).map(dayNumber)),
    minus = new Set((s.holidays ?? []).map(dayNumber));
  const base = (n: number) => week.has((((n + 4) % 7) + 7) % 7);
  const work = (n: number) => plus.has(n) || (!minus.has(n) && base(n));
  const next = (n: number) => {
    while (!work(n)) n++;
    return n;
  };
  function duration(start: number, end: number) {
    const full = Math.floor((end - start + 1) / 7);
    let count = full * week.size;
    for (let d = start + full * 7; d <= end; d++) if (base(d)) count++;
    for (const d of plus) if (!base(d) && start <= d && d <= end) count++;
    for (const d of minus) if (base(d) && start <= d && d <= end) count--;
    return Math.max(1, count);
  }
  function finish(start: number, days: number) {
    let lo = start,
      hi = start + 7 * Math.ceil((days + minus.size) / week.size);
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (duration(start, mid) >= days) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  }
  return { work, next, duration, finish };
}
function dependencyOrder<T extends { id: string; predecessors: string[] }>(
  tasks: T[],
) {
  const byId = new Map(tasks.map((t) => [t.id, t])),
    pending = new Map<string, number>(),
    out = new Map<string, T[]>(),
    order: T[] = [];
  for (const t of tasks) {
    const deps = new Set(t.predecessors.filter((id) => byId.has(id)));
    pending.set(t.id, deps.size);
    if (!deps.size) order.push(t);
    for (const id of deps) {
      const next = out.get(id) ?? [];
      next.push(t);
      out.set(id, next);
    }
  }
  for (const t of order)
    for (const follow of out.get(t.id) ?? []) {
      const n = pending.get(follow.id)! - 1;
      pending.set(follow.id, n);
      if (!n) order.push(follow);
    }
  if (order.length !== tasks.length) throw Error("任务依赖形成循环");
  return order;
}
export type Scheduled = {
  id: string;
  start?: string;
  end?: string;
  progress: number;
  milestone: boolean;
  parent: boolean;
  color?: string;
  predecessors: string[];
  depth: number;
  weight: number;
};
export function scheduleRows(rows: Row[], s: Schedule) {
  const { children, depth, byId } = hierarchy(rows),
    meta = new Map(s.tasks?.map((t) => [t.id, t]));
  const result = new Map<string, Scheduled>(),
    cal = calendar(s);
  const ordered = treeRows(rows, rows);
  for (const row of [...ordered].reverse()) {
    const id = row.id,
      t = meta.get(id),
      child = children.get(id);
    let end = row.cells[s.endField] || undefined,
      start = (s.startField ? row.cells[s.startField] : t?.start) || end;
    if (!end) start = undefined;
    if (t?.milestone || (start && end && start > end)) start = end;
    let progress = Math.max(
      0,
      Math.min(
        100,
        Number(s.progressField ? row.cells[s.progressField] : t?.progress) || 0,
      ),
    );
    let weight =
      start && end ? cal.duration(dayNumber(start), dayNumber(end)) : 1;
    if (child) {
      start = end = undefined;
      weight = progress = 0;
      for (const c of child) {
        const v = result.get(c.id)!;
        if (v.start && (!start || v.start < start)) start = v.start;
        if (v.end && (!end || v.end > end)) end = v.end;
        progress += v.weight * v.progress;
        weight += v.weight;
      }
      progress /= weight;
    }
    result.set(id, {
      id,
      start,
      end,
      depth: depth.get(id) ?? 0,
      parent: !!child,
      milestone: !child && !!t?.milestone,
      progress,
      weight,
      color: t?.color,
      predecessors: child
        ? []
        : (t?.predecessors ?? []).filter(
            (k) => byId.has(k) && !children.has(k),
          ),
    });
  }
  return ordered.map((r) => result.get(r.id)!);
}
export function changeSchedule(
  table: SheetResource,
  view: TableView,
  input: Schedule,
  edit?: TaskEdit,
) {
  if (view.readOnly || view.locked) throw Error("请先解锁视图");
  const s = scheduleSchema.parse(input);
  validateSchedule(s, table.fields ?? initialFields);
  const meta = new Map(s.tasks?.map((t) => [t.id, t]));
  const { byId, children } = hierarchy(table.rows);
  const changed = new Map<string, Row>();
  function write(id: string, start: string, end: string, progress?: number) {
    const original = changed.get(id) ?? byId.get(id)!;
    const cells = { ...original.cells, [s.endField]: end };
    if (s.startField) cells[s.startField] = start;
    if (s.progressField && progress !== undefined)
      cells[s.progressField] = String(progress);
    changed.set(id, { ...original, cells });
    meta.set(id, {
      ...meta.get(id),
      id,
      start: s.startField ? undefined : start,
    });
  }
  if (edit) {
    const { id, end, ...rest } = taskEdit.parse(edit);
    if (
      !byId.has(id) ||
      children.has(id) ||
      rest.start > end ||
      rest.predecessors?.some((k) => !byId.has(k) || children.has(k))
    )
      throw Error("请检查任务日期与依赖");
    meta.set(id, { ...meta.get(id), ...rest, id });
    write(id, rest.milestone ? end : rest.start, end, rest.progress);
  }
  const rows = () => table.rows.map((r) => changed.get(r.id) ?? r);
  const tasks = scheduleRows(rows(), {
    ...s,
    tasks: Array.from(meta.values()),
  });
  const order = dependencyOrder(tasks);
  const finished = new Map<string, number>(),
    cal = calendar(s);
  for (const t of order) {
    if (t.parent || !t.start || !t.end) continue;
    let end = dayNumber(t.end);
    if (s.cascade !== false) {
      const earliest = t.predecessors.reduce(
        (n, k) => Math.max(n, (finished.get(k) ?? -Infinity) + 1),
        -Infinity,
      );
      if (earliest > dayNumber(t.start)) {
        const start = cal.next(earliest);
        end = cal.finish(start, t.weight);
        write(t.id, isoDay(start), isoDay(end));
      }
    }
    finished.set(t.id, end);
  }
  const schedule = { ...s, tasks: Array.from(meta.values()) };
  validateSchedule(schedule, table.fields ?? initialFields);
  return {
    table: {
      ...table,
      rows: rows(),
      views: table.views?.map((v) =>
        v.id === view.id ? { ...v, schedule } : v,
      ),
    },
    changed: [...changed.keys()],
  };
}
