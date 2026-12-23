import { type Resource, detailId } from "./index";
import { digest } from "./history";
type SourceBatch = {
  items: Resource[];
  batch: string;
  references: Record<string, string[]>;
};
export function prepareImport(
  source: SourceBatch,
  existing: Resource[],
  incremental = false,
) {
  const aliases = new Map<string, string>(),
    blocked = new Set<string>(),
    conflicts: string[] = [];
  const byId = new Map(existing.map((r) => [r.id, r]));
  const paths: Record<string, string> = {},
    references: Record<string, string[]> = {};
  const items = structuredClone(source.items);
  const key = (r: Resource) =>
    JSON.stringify([r.parent, r.importPath, r.kind, r.detailOf?.table]);
  const prior = new Map<string, Resource[]>();
  for (const r of existing)
    if (r.importPath) {
      const k = key(r);
      const list = prior.get(k) ?? [];
      list.push(r);
      prior.set(k, list);
    }
  const dest = (id: string) => aliases.get(id) ?? id;
  for (const r of items) {
    const original = r.id;
    if (r.parent) r.parent = dest(r.parent);
    if (r.detailOf) {
      r.detailOf.table = dest(r.detailOf.table);
      r.id = detailId(r.detailOf.table, r.detailOf.row);
    }
    const matches = prior.get(key(r)) ?? [];
    if (incremental && matches.length) {
      if (matches.length === 1 && !r.detailOf) r.id = matches[0].id;
      if (matches.length !== 1 || r.id !== matches[0].id) blocked.add(r.id);
    }
    aliases.set(original, r.id);
    paths[r.id] = r.importPath!;
    if (source.references[original])
      references[r.id] = source.references[original];
  }
  const unchanged = new Set<string>();
  for (const r of items) {
    if (r.kind === "note")
      for (const b of r.doc.content ?? []) {
        if (typeof b.attrs?.target === "string")
          b.attrs.target = dest(b.attrs.target);
      }
    if (r.kind === "table")
      for (const f of r.fields ?? []) {
        if (f.targetTable) f.targetTable = dest(f.targetTable);
        if (f.type === "note")
          for (const row of r.rows)
            if (row.cells[f.id]) row.cells[f.id] = dest(row.cells[f.id]);
      }
    const incomingIds =
      r.kind === "table" ? new Set(r.rows.map((row) => row.id)) : undefined;
    const old = byId.get(r.id);
    const owner = r.detailOf?.table ?? r.parent;
    if (owner && blocked.has(owner)) blocked.add(r.id);
    if (old) {
      r.order = old.order;
      const compare = ({ ...v }: Resource) =>
        digest({ ...v, revision: 0, importBatch: "", importRevision: 0 });
      if (
        old.deleted ||
        old.parent !== r.parent ||
        old.importPath !== r.importPath
      )
        blocked.add(r.id);
      else if (!incremental || compare(r) === compare(old)) unchanged.add(r.id);
      else if (
        old.revision !== (old.importRevision ?? 0) ||
        old.kind !== r.kind ||
        (old.kind === "table" &&
          r.kind === "table" &&
          (r.rows.some((row) => /^r\d+$/.test(row.id)) ||
            old.rows.some((row) => !incomingIds!.has(row.id)) ||
            old.fields?.some(
              (f, i) =>
                r.fields?.[i]?.title !== f.title ||
                r.fields?.[i]?.type !== f.type,
            )))
      )
        blocked.add(r.id);
      else r.importRevision = r.revision = old.revision + 1;
    }
    if (blocked.has(r.id)) conflicts.push(r.importPath!);
  }
  const token = digest([
    source.batch,
    incremental,
    items.map((r) => [r.id, byId.get(r.id)?.revision]),
    conflicts,
  ]);
  function select(excluded: string[] = []) {
    const skip = new Set([...blocked, ...excluded]);
    return items.filter((r) => {
      const parent = r.detailOf?.table ?? r.parent;
      if (parent && skip.has(parent)) skip.add(r.id);
      return !skip.has(r.id) && !unchanged.has(r.id);
    });
  }
  return { items, paths, references, conflicts, token, select };
}
