import { mapsIn, placeSummary } from "./maps";
import type { Resource, Entry } from "./index";
import { initialFields, readSheet } from "./cells";
import { primaryField } from "./records";
import { plainText } from "./document";
import { replay } from "./history";
export type ChangeDetail = {
  title: string;
  record?: string;
  from: number | null;
  to: number;
  changes: {
    rules?: string[];
    field?: string;
    block?: string;
    line?: number;
    before: string | null;
    after: string | null;
  }[];
};
export function changeDetail(
  log: Entry[],
  mutation: string,
  recordId?: string,
): ChangeDetail {
  const end = log.length - 1,
    head = log[end];
  if (!head || !["mcp", "api"].includes(head.source) || head.id !== mutation)
    throw Error("Version unavailable");
  const before = end ? replay(log, end - 1) : undefined,
    after = replay(log);
  const result: ChangeDetail = {
    title: after.title,
    from: before?.revision ?? null,
    to: after.revision,
    changes: [],
  };
  const formula =
    after.kind === "table" &&
    after.formulaDrafts?.find((f) => f.id === mutation);
  if (formula) {
    result.changes.push({
      field: formula.title,
      before: null,
      after: formula.formula,
    });
    return result;
  }
  const draft = after.workflows?.find((f) => f.id === mutation && f.draft);
  if (draft) {
    result.changes.push({
      field: "工作流",
      before: null,
      after: JSON.stringify(draft.draft),
    });
    return result;
  }
  const compare = (field: string, a: unknown, b: unknown) => {
    const text = (v: unknown) =>
      v == null ? null : typeof v === "string" ? v : JSON.stringify(v);
    if (text(a) !== text(b))
      result.changes.push({ field, before: text(a), after: text(b) });
  };
  if (before) {
    for (const k of [
      "title",
      "parent",
      "order",
      "favorite",
      "favoriteOrder",
      "deleted",
      "purged",
      "reminders",
      "workflows",
    ] as const)
      compare(k, before[k], after[k]);
  } else if (after.kind !== "note" && after.kind !== "table")
    compare("title", null, after.title);
  if (after.kind === "note") {
    const original = before?.kind === "note" ? mapsIn(before.doc) : [];
    const current = mapsIn(after.doc);
    for (const map of current) {
      const prev = original.find((m) => m.block_id === map.block_id);
      if (!prev)
        result.changes.push({
          block: map.block_id,
          field: map.title,
          before: null,
          after: map.title,
        });
      for (const id of new Set(
        [...(prev?.places ?? []), ...map.places].map((p) => p.id),
      )) {
        const a = prev?.places.find((p) => p.id === id),
          b = map.places.find((p) => p.id === id);
        if (JSON.stringify(a) !== JSON.stringify(b))
          result.changes.push({
            block: map.block_id,
            field: map.title + " · " + (b ?? a)!.name,
            before: a ? placeSummary(a) : null,
            after: b ? placeSummary(b) : null,
          });
      }
    }
    for (const map of original)
      if (!current.some((m) => m.block_id === map.block_id))
        result.changes.push({
          block: map.block_id,
          field: map.title,
          before: map.title,
          after: null,
        });
    const blocks = before?.kind === "note" ? (before.doc.content ?? []) : [];
    const key = (b: (typeof blocks)[number], i: number) =>
      b.attrs?.block_id ?? "index:" + i;
    const old = new Map(blocks.map((b, i) => [key(b, i), b]));
    const remaining = new Set((after.doc.content ?? []).map(key));
    blocks.forEach((b, i) => {
      if (!remaining.has(key(b, i)) && b.type !== "placeMap")
        result.changes.push({
          block: String(key(b, i)),
          line: i + 1,
          before: plainText(b),
          after: null,
        });
    });
    for (const [index, b] of (after.doc.content ?? []).entries()) {
      if (b.type === "placeMap") continue;
      const id = key(b, index),
        prev = old.get(id);
      if (!prev || JSON.stringify(prev) !== JSON.stringify(b))
        result.changes.push({
          block: String(id ?? ""),
          line: index + 1,
          before: prev ? plainText(prev) : null,
          after: plainText(b),
        });
    }
  } else if (after.kind === "table") {
    const table = readSheet(after);
    const previous = before?.kind === "table" ? readSheet(before) : undefined;
    const oldRows = new Map(previous?.rows.map((r) => [r.id, r]));
    const rows = new Map(table.rows.map((r) => [r.id, r]));
    const fields = table.fields ?? initialFields;
    for (const k of [
      "fields",
      "views",
      "formulaDrafts",
      "rules",
      "primary",
      "detailMode",
    ] as const)
      compare(k, previous?.[k], table[k]);
    const keys = recordId
      ? [recordId]
      : new Set([...oldRows.keys(), ...rows.keys()]);
    for (const key of keys) {
      const row = rows.get(key),
        prev = oldRows.get(key);
      const name =
        row?.cells[primaryField(table).id] ||
        prev?.cells[primaryField(table).id] ||
        key;
      if (recordId) result.record = name;
      if (row && prev)
        compare(name + " · comments", prev.comments, row.comments);
      if (!row || (!recordId && !prev)) {
        compare(name, prev?.cells, row?.cells);
        continue;
      }
      for (const f of fields) {
        const from = prev?.cells[f.id] ?? null,
          to = row.cells[f.id] ?? null;
        if (from !== to) {
          const runs = table.runs?.filter(
            (run) =>
              run.revision === table.revision &&
              ["mcp", "api"].includes(run.source) &&
              run.result === "ok" &&
              table.rules?.some(
                (rule) => rule.id === run.id && rule.target === f.id,
              ),
          );
          const names = [
            ...(runs?.map((r) => r.name) ?? []),
            ...(after.workflowRuns ?? [])
              .filter(
                (run) =>
                  run.revision === after.revision &&
                  run.changes.some((c) => c.row === key && c.field === f.title),
              )
              .map((r) => r.name),
          ];
          result.changes.push({
            field: recordId ? f.title : name + " · " + f.title,
            before: from,
            after: to,
            ...(names.length ? { rules: names } : {}),
          });
        }
      }
    }
  }
  if (!before && !result.changes.length) compare("title", null, after.title);
  return result;
}
