import { cellText, cellWire, initialFields } from "./cells";
import { detailId, type Resource, type Block, type Field } from "./index";
import { cloneBlock } from "./document";
import { duplicateGroups, assertConstraints } from "./constraints";
import { hierarchy, removeRows } from "./hierarchy";
import { digest } from "./history";
import type { SheetResource } from "./records";

export type MergeSelection = {
  fieldId: string;
  keepId: string;
  removeIds: string[];
};
function links(f: Field, s: string): string[] {
  return JSON.parse(cellText(f, s) || "[]");
}

export function mergeDuplicates(
  table: SheetResource,
  all: Resource[],
  selection: MergeSelection,
) {
  const { fieldId, keepId, removeIds } = selection;
  const drop = new Set(removeIds);
  const group = duplicateGroups(table, fieldId).find((g) =>
    g.ids.includes(keepId),
  );
  if (
    !group ||
    !drop.size ||
    drop.size !== removeIds.length ||
    drop.has(keepId) ||
    removeIds.some((id) => !group.ids.includes(id))
  )
    throw Error("Invalid duplicate selection");
  const fields = table.fields ?? initialFields;
  const chosen = table.rows.find((r) => r.id === keepId)!;
  const cells = { ...chosen.cells };
  const comments = [...(chosen.comments ?? [])];
  const conflicts = new Set<string>();
  const byId = new Map(all.map((r) => [r.id, r]));
  const affected = new Map<string, Resource>();
  const detail = detailId(table.id, keepId);
  const before = byId.get(detail);
  const blocks: Block[] = [];
  const sources: Resource[] = [];
  for (const row of table.rows) {
    if (!drop.has(row.id)) continue;
    comments.push(...(row.comments ?? []));
    for (const f of fields) {
      if (
        f.system ||
        f.inverse ||
        ["button", "lookup", "formula"].includes(f.type)
      )
        continue;
      const from = row.cells[f.id],
        to = cells[f.id];
      if (!from || from === to) continue;
      if (!to) {
        cells[f.id] = from;
        continue;
      }
      if (f.type === "attachment") {
        const values = links(f, to),
          add = links(f, from);
        for (let i = 0; i < add.length; i += 2) {
          if (!values.some((v, j) => j % 2 === 0 && v === add[i]))
            values.push(add[i], add[i + 1]);
        }
        cells[f.id] = cellWire(f, JSON.stringify(values));
      } else if (f.type === "multi") {
        cells[f.id] = cellWire(
          f,
          [
            ...new Set(
              [cellText(f, to), cellText(f, from)].flatMap((s) =>
                s.split("，"),
              ),
            ),
          ].join("，"),
        );
      } else if (f.type === "relation" && !f.single) {
        cells[f.id] = cellWire(
          f,
          JSON.stringify([...new Set([...links(f, to), ...links(f, from)])]),
        );
      } else conflicts.add(f.title);
    }
    const note = byId.get(detailId(table.id, row.id));
    if (
      note?.kind === "note" &&
      !note.deleted &&
      note.detailOf?.table === table.id &&
      note.detailOf.row === row.id
    ) {
      sources.push(note);
      blocks.push(...(note.doc.content ?? []).map(cloneBlock));
    }
  }
  if (comments.length > 100) throw Error("Too many comments");
  const tableById = new Map(table.rows.map((r) => [r.id, r]));
  const promoted = removeRows(table.rows, drop);
  const ancestors = new Set<string>();
  const { byId: remaining } = hierarchy(promoted);
  let parent = remaining.get(keepId)?.parentId;
  while (parent) {
    ancestors.add(parent);
    parent = remaining.get(parent)?.parentId;
  }
  const rows = promoted.map((r) => {
    if (r.id === keepId)
      return { ...r, cells, ...(comments.length ? { comments } : {}) };
    const old = tableById.get(r.id);
    return old?.parentId && drop.has(old.parentId) && !ancestors.has(r.id)
      ? { ...r, parentId: keepId }
      : r;
  });
  const target: SheetResource = {
    ...table,
    rows,
    reminders: table.reminders?.map((m) =>
      m.row && drop.has(m.row) ? { ...m, row: keepId } : m,
    ),
  };
  function redirect(cell: Record<string, string>, fields: Field[]) {
    let out = cell;
    for (const f of fields) {
      if (!cell[f.id]) continue;
      const ids = links(f, cell[f.id]);
      if (!ids.some((id) => drop.has(id))) continue;
      out = {
        ...out,
        [f.id]: cellWire(
          f,
          JSON.stringify([
            ...new Set(ids.map((id) => (drop.has(id) ? keepId : id))),
          ]),
        ),
      };
    }
    return out;
  }
  function rewrite(block: Block): Block {
    if (
      block.type === "resourceEmbed" &&
      block.attrs?.target === table.id &&
      drop.has(String(block.attrs.record))
    )
      return { ...block, attrs: { ...block.attrs, record: keepId } };
    if (!block.content) return block;
    const content = block.content.map(rewrite);
    return content.some((b, i) => block.content![i] !== b)
      ? { ...block, content }
      : block;
  }
  for (const r of [
    target,
    ...all.filter((r) => r.id !== table.id && !r.deleted),
  ]) {
    if (r.kind === "table") {
      const refs = (r.fields ?? initialFields).filter(
        (f) =>
          f.type === "relation" && !f.inverse && f.targetTable === table.id,
      );
      if (!refs.length) continue;
      const rows = r.rows.map((row) => {
        const next = redirect(row.cells, refs);
        return next === row.cells ? row : { ...row, cells: next };
      });
      if (r.id === table.id) target.rows = rows;
      else if (rows.some((row, i) => row !== r.rows[i]))
        affected.set(r.id, { ...r, rows, revision: r.revision + 1 });
    } else if (
      r.kind === "note" &&
      !(r.detailOf?.table === table.id && drop.has(r.detailOf.row))
    ) {
      const doc = rewrite(r.doc);
      if (doc !== r.doc)
        affected.set(r.id, { ...r, doc, revision: r.revision + 1 });
    }
  }
  if (blocks.length) {
    if (
      before &&
      (before.kind !== "note" ||
        before.deleted ||
        before.detailOf?.table !== table.id ||
        before.detailOf.row !== keepId)
    )
      throw Error("Invalid detail");
    const original = before?.doc ?? { type: "doc" };
    affected.set(detail, {
      ...(before ?? {
        id: detail,
        parent: null,
        title: table.title,
        kind: "note" as const,
        detailOf: { table: table.id, row: keepId },
      }),
      revision: (before?.revision ?? -1) + 1,
      doc: rewrite({
        ...original,
        content: [...(original.content ?? []), ...blocks],
      }),
    });
  }
  for (const source of sources)
    affected.set(source.id, {
      ...source,
      deleted: true,
      revision: source.revision + 1,
    });
  const related = [...affected.values()];
  assertConstraints(target);
  hierarchy(target.rows);
  const revisions = related
    .map((r) => byId.get(r.id) ?? r)
    .map((r) => [r.id, byId.get(r.id)?.revision ?? -1])
    .sort();
  const preview = {
    conflicts: [...conflicts],
    related: related.map((r) => r.id),
    token: digest([table.id, table.revision, selection, revisions]),
  };
  return { target, related, preview };
}
