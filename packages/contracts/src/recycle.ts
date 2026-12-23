import { replay, resourceSchema, type Entry } from "./history";
import { initialFields, readSheet } from "./cells";
import type { Resource } from "./index";

const keys = ["rows", "fields", "views", "rules", "workflows"] as const;
type Key = (typeof keys)[number];
function collection(r: Resource, key: Key) {
  if (key === "workflows") return r.workflows ?? [];
  if (r.kind !== "table") return [];
  if (key === "fields") return r.fields ?? initialFields;
  return r[key] ?? [];
}
export type Removed = {
  key: Key;
  id: string;
  title: string;
  event: string;
  time: number;
};
// History retains the original typed values, including attachment IDs.
// Only replay versions that touched a collection, never store a second sheet.
export function removedItems(item: Resource, log: Entry[]) {
  const result: Removed[] = [];
  for (const key of keys) {
    if (key !== "workflows" && item.kind !== "table") continue;
    const seen = new Set(collection(item, key).map((x) => x.id));
    for (let i = log.length - 1; i > 0; i--) {
      const e = log[i],
        delta = e.delta;
      if (!delta || !(key in delta)) continue;
      const diff = (delta as Record<string, unknown>)[key];
      if (
        !Array.isArray(diff) &&
        diff &&
        typeof diff === "object" &&
        !Object.keys(diff).some((k) => k.startsWith("_") && k !== "_t")
      )
        continue;
      const prior = replay(log, i - 1);
      for (const x of collection(prior, key)) {
        if (seen.has(x.id)) continue;
        seen.add(x.id);
        const title =
          "cells" in x
            ? Object.values(x.cells)[0]
            : "title" in x
              ? x.title
              : "name" in x
                ? x.name
                : (x.draft?.name ?? x.live?.name);
        result.push({
          key,
          id: x.id,
          title: title || x.id,
          event: e.id,
          time: e.createdAt,
        });
      }
    }
  }
  return result.sort((a, b) => b.time - a.time);
}
export function restoreRemoved(
  item: Resource,
  log: Entry[],
  target: Pick<Removed, "key" | "event" | "id">,
): Resource {
  const { key, id, event } = target;
  if (
    !removedItems(item, log).some(
      (x) => x.key === key && x.id === id && x.event === event,
    )
  )
    throw Error("资源不可用");
  const prior = replay(log, log.findIndex((e) => e.id === event) - 1);
  const before = collection(prior, key),
    at = before.findIndex((x) => x.id === id),
    value = before[at];
  const next = structuredClone(item);
  const list = [...collection(next, key)];
  if (key === "workflows" || key === "rules")
    Object.assign(value, { enabled: false });
  list.splice(at, 0, value);
  Object.assign(next, { [key]: list });
  if (next.kind === "table" && prior.kind === "table" && key === "fields") {
    const rows = new Map(prior.rows.map((r) => [r.id, r]));
    for (const r of next.rows) {
      const cell = rows.get(r.id)?.cells[id];
      if (cell !== undefined) r.cells[id] = cell;
    }
  }
  if (next.kind === "table" && key === "rows") {
    const row = next.rows.find((r) => r.id === id);
    if (row?.parentId && !next.rows.some((r) => r.id === row.parentId))
      delete row.parentId;
  }
  if (!resourceSchema.safeParse(next).success) throw Error("资源不可用");
  if (next.kind === "table") readSheet(next);
  return next;
}

export function restoreBatch(
  item: Resource,
  log: Entry[],
  targets: Pick<Removed, "key" | "id" | "event">[],
): Resource {
  if (!targets.length || targets.length > 200) throw Error("资源不可用");
  const selected = new Set(
    targets.map((t) => JSON.stringify([t.key, t.id, t.event])),
  );
  const matches = removedItems(item, log).filter((t) =>
    selected.has(JSON.stringify([t.key, t.id, t.event])),
  );
  if (matches.length !== targets.length) throw Error("资源不可用");
  const result = structuredClone(item);
  const events = new Map<string, Resource>();
  const restored = new Set<string>();
  // Newest deletion first. Within one deletion, reinsert each item in its original order.
  for (const t of matches) {
    if (!events.has(t.event))
      events.set(
        t.event,
        replay(log, log.findIndex((e) => e.id === t.event) - 1),
      );
    const prior = events.get(t.event)!;
    const previous = collection(prior, t.key);
    const index = previous.findIndex((x) => x.id === t.id);
    const value = structuredClone(previous[index]);
    if (!value || collection(result, t.key).some((x) => x.id === t.id))
      throw Error("资源不可用");
    if (t.key === "workflows" || t.key === "rules")
      Object.assign(value, { enabled: false });
    const list = [...collection(result, t.key)];
    list.splice(index, 0, value);
    Object.assign(result, { [t.key]: list });
    if (t.key === "rows") restored.add(t.id);
  }
  if (result.kind === "table") {
    for (const t of matches)
      if (t.key === "fields") {
        const prior = events.get(t.event)!;
        if (prior.kind !== "table") throw Error("资源不可用");
        const values = new Map(prior.rows.map((r) => [r.id, r.cells[t.id]]));
        for (const row of result.rows) {
          const v = values.get(row.id);
          if (v !== undefined) row.cells[t.id] = v;
        }
      }
    const ids = new Set(result.rows.map((r) => r.id));
    for (const row of result.rows)
      if (restored.has(row.id) && row.parentId && !ids.has(row.parentId))
        delete row.parentId;
    readSheet(result);
  }
  if (!resourceSchema.safeParse(result).success) throw Error("资源不可用");
  return result;
}
