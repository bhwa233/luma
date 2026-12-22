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
  if (!head || head.source !== "mcp" || head.id !== mutation)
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
    if (result.changes.length) return result;
    const blocks = before?.kind === "note" ? (before.doc.content ?? []) : [];
    const old = new Map(blocks.map((b) => [b.attrs?.block_id, b]));
    for (const [index, b] of (after.doc.content ?? []).entries()) {
      const id = b.attrs?.block_id,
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
    const row = table.rows.find((r) => r.id === recordId);
    const prev =
      before?.kind === "table"
        ? readSheet(before).rows.find((r) => r.id === recordId)
        : undefined;
    if (!row) throw Error("Record unavailable");
    result.record = row.cells[primaryField(table).id] || recordId;
    for (const f of table.fields ?? initialFields) {
      const from = prev?.cells[f.id] ?? null,
        to = row.cells[f.id] ?? null;
      if (from !== to) {
        const runs = table.runs?.filter(
          (run) =>
            run.revision === table.revision &&
            run.source === "mcp" &&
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
                run.changes.some(
                  (c) => c.row === recordId && c.field === f.title,
                ),
            )
            .map((r) => r.name),
        ];
        result.changes.push({
          field: f.title,
          before: from,
          after: to,
          ...(names.length ? { rules: names } : {}),
        });
      }
    }
  }
  return result;
}
