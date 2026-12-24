import { type Resource, type Field, type Block, detailId } from "./index";
import {
  applyRules,
  primaryField,
  scalar,
  type SheetResource,
} from "./records";
import { cellText, cellWire, initialFields } from "./cells";
import { cloneBlock } from "./document";
import { digest } from "./history";
import { removeRows, hierarchy } from "./hierarchy";
import { assertConstraints } from "./constraints";
export type Transfer = {
  destination: string;
  recordIds: string[];
  mapping: Record<string, string>;
};
export const transferable = (f: Field) =>
  !f.system && !f.inverse && !["lookup", "formula", "button"].includes(f.type);
export function compatible(a: Field, b: Field) {
  return (
    transferable(a) &&
    transferable(b) &&
    a.type === b.type &&
    (a.type !== "relation" || a.targetTable === b.targetTable)
  );
}
export function suggestedMapping(from: SheetResource, to: SheetResource) {
  const target = to.fields ?? initialFields;
  const used = new Set<string>();
  const mapping: Record<string, string> = {};
  for (const f of from.fields ?? initialFields) {
    const candidates = target.filter(
      (t) => !used.has(t.id) && compatible(f, t),
    );
    const match =
      candidates.find((t) => t.title === f.title) ??
      candidates.find((t) => t.id === f.id) ??
      (f.id === primaryField(from).id
        ? candidates.find((t) => t.id === primaryField(to).id)
        : undefined);
    if (match) {
      mapping[f.id] = match.id;
      used.add(match.id);
    }
  }
  return mapping;
}
export function transferRecords(
  source: SheetResource,
  all: Resource[],
  input: Transfer,
) {
  const { destination, recordIds, mapping } = input,
    selected = new Set(recordIds);
  const byId = new Map(all.map((r) => [r.id, r]));
  const target = byId.get(destination);
  if (
    target?.kind !== "table" ||
    source.id === destination ||
    !selected.size ||
    selected.size !== recordIds.length ||
    selected.size > 200
  )
    throw Error("请检查目标表与记录");
  for (
    let r: Resource | undefined = target;
    r;
    r = r.parent ? byId.get(r.parent) : undefined
  )
    if (r.deleted) throw Error("资源不可用");
  const src = source.fields ?? initialFields,
    dest = target.fields ?? initialFields;
  const mapped = Object.values(mapping);
  if (
    new Set(mapped).size !== mapped.length ||
    Object.keys(mapping).some(
      (id) =>
        !src.some(
          (f) =>
            f.id === id &&
            dest.some((t) => t.id === mapping[id] && compatible(f, t)),
        ),
    )
  )
    throw Error("请检查字段映射");
  const rows = source.rows.filter((r) => selected.has(r.id));
  if (rows.length !== selected.size) throw Error("选区已变化");
  const taken = new Set(target.rows.map((r) => r.id));
  const ids = new Map(
    rows.map((r) => [
      r.id,
      taken.has(r.id) || byId.has(detailId(destination, r.id))
        ? digest([source.id, destination, r.id, source.revision])
        : r.id,
    ]),
  );
  const related: Resource[] = [];
  const archived = new Set<string>();
  const versions = new Map<string, number>();
  const remember = (r: Resource) => versions.set(r.id, r.revision);
  remember(target);
  const redirect = (b: Block): Block => {
    if (
      b.type === "resourceEmbed" &&
      b.attrs?.target === source.id &&
      typeof b.attrs.record === "string" &&
      selected.has(b.attrs.record)
    )
      return {
        ...b,
        attrs: {
          ...b.attrs,
          target: destination,
          record: ids.get(b.attrs.record),
          view: null,
        },
      };
    const content = b.content?.map(redirect);
    return content?.some((n, i) => n !== b.content![i]) ? { ...b, content } : b;
  };
  for (const r of all) {
    if (r.deleted) continue;
    if (r.kind === "table") {
      for (const f of r.fields ?? [])
        if (
          f.type === "relation" &&
          f.targetTable === source.id &&
          !f.inverse &&
          r.rows.some((row) =>
            (JSON.parse(cellText(f, row.cells[f.id]) || "[]") as string[]).some(
              (id) => selected.has(id),
            ),
          )
        )
          throw Error("请先解除其他记录对所选记录的关联");
    } else if (
      r.kind === "note" &&
      !(r.detailOf?.table === source.id && selected.has(r.detailOf.row))
    ) {
      const doc = redirect(r.doc);
      if (doc !== r.doc) {
        remember(r);
        related.push({ ...r, doc, revision: r.revision + 1 });
      }
    }
  }
  const moved = rows.map((row) => {
    const id = ids.get(row.id)!;
    const cells: Record<string, string> = {};
    const original = byId.get(detailId(source.id, row.id));
    if (original) remember(original);
    if (
      original &&
      (original.kind !== "note" ||
        original.detailOf?.row !== row.id ||
        original.detailOf.table !== source.id)
    )
      throw Error("资源不可用");
    const extra: Block[] = [];
    for (const f of src) {
      if (!transferable(f)) continue;
      const value = cellText(f, row.cells[f.id] ?? "");
      if (!value) continue;
      const to = dest.find((g) => g.id === mapping[f.id]);
      if (to) {
        if (f.type === "relation" && to.single && JSON.parse(value).length > 1)
          throw Error("请检查字段映射");
        cells[to.id] = cellWire(
          to,
          ["relation", "attachment", "note"].includes(f.type)
            ? value
            : scalar(to, value),
        );
        continue;
      }
      archived.add(f.title);
      const line = (s: string) =>
        extra.push({
          type: "paragraph",
          attrs: { block_id: crypto.randomUUID() },
          content: [{ type: "text", text: f.title + " · " + s }],
        });
      if (f.type === "attachment") {
        const assets: string[] = JSON.parse(value);
        for (let i = 0; i < assets.length; i += 2)
          extra.push({
            type: "resourceEmbed",
            attrs: {
              asset: assets[i],
              title: assets[i + 1],
              block_id: crypto.randomUUID(),
            },
          });
      } else if (f.type === "relation" || f.type === "note") {
        for (const ref of f.type === "note" ? [value] : JSON.parse(value))
          extra.push({
            type: "resourceEmbed",
            attrs: {
              target: f.targetTable ?? ref,
              record: f.type === "relation" ? ref : null,
              title: f.title,
              block_id: crypto.randomUUID(),
            },
          });
      } else line(value);
    }
    if (extra.length || (original?.kind === "note" && !original.deleted)) {
      if (target.detailMode === "off")
        throw Error("目标表须启用记录正文以保留内容");
      const content =
        original?.kind === "note" && !original.deleted
          ? (redirect(cloneBlock(original.doc)).content ?? [])
          : [];
      const key = detailId(destination, id);
      if (byId.has(key) || key.length > 160) throw Error("目标记录正文已存在");
      related.push({
        id: key,
        kind: "note",
        parent: null,
        title: target.title,
        revision: 0,
        detailOf: { table: destination, row: id },
        doc: { type: "doc", content: [...content, ...extra] },
      });
      if (original && !original.deleted)
        related.push({
          ...original,
          deleted: true,
          revision: original.revision + 1,
        });
    }
    return {
      ...row,
      id,
      parentId: row.parentId ? ids.get(row.parentId) : undefined,
      cells,
    };
  });
  const reminders =
    source.reminders?.filter((r) => r.row && selected.has(r.row)) ?? [];
  const next = {
    ...source,
    rows: removeRows(source.rows, selected),
    reminders: source.reminders?.filter((r) => !r.row || !selected.has(r.row)),
  };
  const result = applyRules(
    target,
    {
      ...target,
      rows: [...target.rows, ...moved],
      revision: target.revision + 1,
      ...(reminders.length
        ? {
            reminders: [
              ...(target.reminders ?? []),
              ...reminders.map((r) => ({ ...r, row: ids.get(r.row!) })),
            ],
          }
        : {}),
    },
    "move",
  );
  assertConstraints(next);
  assertConstraints(result);
  hierarchy(result.rows);
  related.unshift(result);
  return {
    source: next,
    related,
    preview: {
      count: moved.length,
      archived: [...archived],
      details: related.filter((r) => r.kind === "note" && !r.revision).length,
      ids: Object.fromEntries(ids),
      token: digest([source.id, source.revision, input, [...versions].sort()]),
    },
  };
}
