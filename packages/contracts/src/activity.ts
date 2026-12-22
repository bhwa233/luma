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
  if (after.kind === "note") {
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
        result.changes.push({
          field: f.title,
          before: from,
          after: to,
          ...(runs?.length ? { rules: runs.map((run) => run.name) } : {}),
        });
      }
    }
  }
  return result;
}
