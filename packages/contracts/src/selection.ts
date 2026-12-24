import type { Field, Row, TableView, Resource } from "./index";
import { primaryField, fieldUsers, type SheetResource } from "./records";
import { initialFields } from "./cells";

function selection<T extends { id: string }>(items: T[], ids: string[]) {
  const byId = new Map(items.map((item) => [item.id, item]));
  if (
    !ids.length ||
    new Set(ids).size !== ids.length ||
    ids.some((id) => !byId.has(id))
  )
    throw Error("选区已变化");
  return ids.map((id) => byId.get(id)!);
}

export function duplicateRecords(rows: Row[], ids: string[]) {
  const selected = selection(rows, ids);
  const copies = new Map(selected.map((r) => [r.id, crypto.randomUUID()]));
  const copySources: Record<string, string> = {};
  const next: Row[] = [];
  for (const row of rows) {
    next.push(row);
    const id = copies.get(row.id);
    if (!id) continue;
    copySources[id] = row.id;
    next.push({
      id,
      parentId: row.parentId
        ? (copies.get(row.parentId) ?? row.parentId)
        : undefined,
      cells: { ...row.cells },
    });
  }
  return { rows: next, copySources };
}

export function duplicateFields(
  table: SheetResource,
  view: TableView,
  ids: string[],
  suffix = "（副本）",
) {
  const fields = table.fields ?? initialFields;
  const sources = selection(fields, ids);
  const rank = new Map(
    [...new Set([...(view.order ?? []), ...fields.map((f) => f.id)])].map(
      (id, i) => [id, i],
    ),
  );
  sources.sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
  const titles = new Set(fields.map((f) => f.title));
  const added: Field[] = sources.map((f) => {
    const base = f.title + suffix;
    let title = base;
    for (let i = 2; titles.has(title); i++) title = base + " " + i;
    titles.add(title);
    const id = crypto.randomUUID();
    return f.system
      ? { id, title, type: "text" }
      : { ...structuredClone(f), inverse: undefined, id, title };
  });
  const order = [...rank.keys()];
  const after = Math.max(...ids.map((id) => order.indexOf(id)));
  order.splice(after + 1, 0, ...added.map((f) => f.id));
  const rows = table.rows.map((row) => {
    const cells = { ...row.cells };
    sources.forEach((f, i) => {
      if (!f.system && f.id in row.cells) cells[added[i].id] = row.cells[f.id];
    });
    return { ...row, cells };
  });
  return {
    fields: [...fields, ...added],
    rows,
    views: (table.views ?? [view]).map((v) =>
      v.id === view.id ? { ...v, order } : v,
    ),
  };
}

export function removeFields(
  table: SheetResource,
  items: Resource[],
  ids: string[],
) {
  const fields = table.fields ?? initialFields;
  const removing = selection(fields, ids);
  const drop = new Set(ids);
  if (drop.has(primaryField(table).id)) throw Error("不能删除主字段");
  for (const f of removing) {
    const users = fieldUsers(items, table, f.id);
    for (const v of table.views ?? [])
      if (v.form?.fields.some((x) => x.id === f.id)) users.push(v.title);
    for (const t of table.recordTemplates ?? [])
      if (t.dateFields.includes(f.id) || Object.hasOwn(t.cells, f.id))
        users.push(t.title);
    if (users.length) throw Error(f.title + " · " + users.join(" / "));
  }
  const keep = (k: string) => !drop.has(k);
  const omit = <T>(v: Record<string, T> | undefined) =>
    v && Object.fromEntries(Object.entries(v).filter(([k]) => keep(k)));
  const views = table.views?.map((v) => ({
    ...v,
    highlights: v.highlights?.filter((h) => !h.target || keep(h.target)),
    columnGroups: v.columnGroups
      ?.map((g) => ({ ...g, fields: g.fields.filter(keep) }))
      .filter((g) => g.fields.length),
    order: v.order?.filter(keep),
    hidden: v.hidden?.filter(keep),
    widths: omit(v.widths),
    stats: omit(v.stats),
  }));
  const rows = table.rows.map((row) => ({ ...row, cells: omit(row.cells)! }));
  return { fields: fields.filter((f) => keep(f.id)), rows, views };
}
