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
  if (!resourceSchema.safeParse(next).success) throw Error("资源不可用");
  if (next.kind === "table") readSheet(next);
  return next;
}
