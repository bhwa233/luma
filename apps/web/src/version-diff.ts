import { diffChars } from "diff";
import {
  initialFields,
  type Block,
  type Resource,
  type TableView,
} from "@luma/contracts";
import { display, settings, historyChange, historyMask } from "./table-history";
import { project } from "./projection";
import { tr } from "./i18n";

export type Kind = "add" | "edit" | "remove";
export type Hit = {
  kind: Kind;
  label: string;
  tooltip?: string;
  row?: string;
  field?: string;
  block?: string;
  view?: string;
};
export type Part = { id: string; block: Block; old?: Block; kind?: Kind };
const different = (a: unknown, b: unknown) =>
  JSON.stringify(a) !== JSON.stringify(b);
function pairs<T extends { id: string }>(before: T[], after: T[]) {
  const left = new Map(before.map((x) => [x.id, x])),
    right = new Map(after.map((x) => [x.id, x]));
  const order = after.map((x) => x.id);
  // Keep removed items near their old neighbours without disturbing surviving order.
  const missing = new Map<string, string[]>();
  let pending: string[] = [];
  for (const x of before) {
    if (!right.has(x.id)) pending.push(x.id);
    else if (pending.length) {
      missing.set(x.id, pending);
      pending = [];
    }
  }
  const common = before.filter((x) => right.has(x.id));
  let cursor = 0;
  return [
    ...order.flatMap((id) => [...(missing.get(id) ?? []), id]),
    ...pending,
  ].map((id) => {
    const a = left.get(id),
      b = right.get(id);
    return {
      id,
      a,
      b,
      value: (b ?? a)!,
      moved: !!a && !!b && common[cursor++].id !== id,
    };
  });
}
function blocks(doc: Block) {
  return (doc.content ?? []).map((block, i) => ({
    id: String(block.attrs?.block_id ?? "index:" + i),
    block,
  }));
}
export function versionDiff(a: Resource, b: Resource, current: Resource) {
  const hits: Hit[] = [],
    parts: Part[] = [];
  if (a.title !== b.title)
    hits.push({
      kind: "edit",
      label: tr("标题") + " · " + a.title + " → " + b.title,
    });
  if (a.kind !== b.kind)
    hits.push({
      kind: "edit",
      label:
        tr("类型") +
        " · " +
        tr(a.kind === "table" ? "多维表格" : "笔记") +
        " → " +
        tr(b.kind === "table" ? "多维表格" : "笔记"),
    });
  if (a.kind !== b.kind && b.kind === "table") a = { ...b, rows: [] };
  if (b.kind === "note" && a.kind !== "note")
    a = { ...b, doc: { type: "doc", content: [] } };
  if (a.kind === "note" && b.kind === "note") {
    for (const { id, a: left, b: right, value, moved } of pairs(
      blocks(a.doc),
      blocks(b.doc),
    )) {
      const kind = !left
        ? "add"
        : !right
          ? "remove"
          : moved || different(left, right)
            ? "edit"
            : undefined;
      parts.push({ id, block: value.block, old: left?.block, kind });
      if (kind)
        hits.push({
          kind,
          block: id,
          label:
            tr(
              moved
                ? "移动"
                : kind === "add"
                  ? "新增"
                  : kind === "remove"
                    ? "移除"
                    : "修改",
            ) +
            " · " +
            tr("内容块"),
        });
    }
    if (different(a.pageStyle, b.pageStyle))
      hits.push({ kind: "edit", label: tr("页面设置") });
  }
  if (a.kind !== "table" || b.kind !== "table") return { parts, hits };
  const latest = current.kind === "table" ? current : b;
  const left = a.fields ?? initialFields,
    right = b.fields ?? initialFields;
  const mask = historyMask(
    [a.title, b.title, current.title],
    left,
    right,
    latest.fields ?? initialFields,
  );
  const fields = pairs(left, right);
  for (const f of fields) {
    if (f.a && f.b && !different(f.a, f.b) && !f.moved) continue;
    hits.push({
      kind: !f.a ? "add" : !f.b ? "remove" : "edit",
      field: f.id,
      label:
        tr("字段") +
        " · " +
        (f.a && f.b && f.a.title !== f.b.title ? f.a.title + " → " : "") +
        f.value.title +
        (f.moved ? " · " + tr("调整顺序") : ""),
    });
  }
  for (const v of pairs(a.views ?? [], b.views ?? [])) {
    if (!v.moved && !different(v.a, v.b)) continue;
    hits.push({
      kind: !v.a ? "add" : !v.b ? "remove" : "edit",
      view: v.id,
      label:
        tr("视图") +
        " · " +
        v.value.title +
        " · " +
        (v.a && v.b ? settings(v.a, v.b, tr) : tr(v.a ? "移除" : "新增")),
    });
  }
  if (different(a.recordTemplates, b.recordTemplates))
    hits.push({ kind: "edit", label: tr("记录模板") });
  const rows = pairs(a.rows, b.rows);
  const shared = fields.filter((f) => f.a && f.b);
  for (const r of rows) {
    if (!r.a || !r.b || r.moved)
      hits.push({
        kind: !r.a ? "add" : !r.b ? "remove" : "edit",
        row: r.id,
        label: tr(!r.a ? "新增记录" : !r.b ? "删除记录" : "移动"),
      });
    if (!r.a || !r.b) continue;
    for (const f of shared) {
      const x = r.a.cells[f.id],
        y = r.b.cells[f.id];
      if ((x ?? "") === (y ?? "")) continue;
      const change = historyChange(f.a, f.b, x, y, mask(f.id), tr);
      const tooltip = mask(f.id)
        ? undefined
        : [
            f.value.title,
            tr("修改前") + "  " + display(f.a, x, tr),
            tr("修改后") + "  " + display(f.b, y, tr),
          ].join("\n");
      hits.push({
        kind: "edit",
        row: r.id,
        field: f.id,
        label: f.value.title + " · " + change,
        tooltip,
      });
    }
  }
  return { hits, parts, table: { rows, fields, mask, sheet: b } };
}
export type HistoryTable = NonNullable<ReturnType<typeof versionDiff>["table"]>;
export function projectHistory(
  table: HistoryTable,
  view: TableView | undefined,
  hits: Hit[],
  only: boolean,
) {
  const { sheet, mask } = table;
  const changedRows = new Set(hits.map((h) => h.row).filter(Boolean)),
    changedFields = new Set(hits.map((h) => h.field).filter(Boolean));
  const order = new Map(view?.order?.map((id, i) => [id, i]));
  const columns = table.fields
    .filter((f) => !view?.hidden?.includes(f.id) || changedFields.has(f.id))
    .sort(
      (a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity),
    );
  const positions = view
    ? new Map(
        project(sheet.rows, sheet.fields ?? initialFields, view, [], "").map(
          (r, i) => [r.id, i],
        ),
      )
    : null;
  const rows = table.rows.filter(
    (r) =>
      changedRows.has(r.id) ||
      (!(only && changedRows.size) && (!positions || positions.has(r.id))),
  );
  if (positions && (view?.sort || view?.sorts?.length))
    rows.sort(
      (a, b) =>
        (positions.get(a.id) ?? Infinity) - (positions.get(b.id) ?? Infinity),
    );
  const records = rows.map((r) => {
    const values: Record<string, string> = {};
    columns.forEach((f, i) => {
      const raw = (r.b && f.b ? r.b : r.a)?.cells[f.id];
      values["v" + i] = !raw
        ? ""
        : mask(f.id)
          ? "••••"
          : display(r.b && f.b ? f.b : f.a, raw, tr);
    });
    return { ...values, id: r.id };
  });
  return { columns, records };
}

// Project character changes back onto the original text runs, keeping their marks.

export function annotatedBlock(old: Block, next: Block): Block {
  const a = old.content ?? [],
    b = next.content ?? [];
  if (!a.length && !b.length) return next;
  if (![...a, ...b].every((n) => n.type === "text")) {
    return {
      ...next,
      content: b.map((child, i) =>
        a[i]?.type === child.type ? annotatedBlock(a[i], child) : child,
      ),
    };
  }
  const text = (nodes: Block[]) => nodes.map((n) => n.text).join("");
  const changes = diffChars(text(a), text(b), { timeout: 40 });
  if (!changes) return next;
  const content: Block[] = [];
  function reader(nodes: Block[]) {
    let index = 0,
      offset = 0;
    return (length: number, mark?: string, skip = false) => {
      while (length > 0 && index < nodes.length) {
        const node = nodes[index],
          s = node.text ?? "",
          part = s.slice(offset, offset + length);
        if (!skip && part)
          content.push({
            ...node,
            text: part,
            marks: mark ? [...(node.marks ?? []), { type: mark }] : node.marks,
          });
        offset += part.length;
        length -= part.length;
        if (offset >= s.length) {
          index++;
          offset = 0;
        }
      }
    };
  }
  const before = reader(a),
    after = reader(b);
  for (const piece of changes) {
    const n = piece.value.length;
    if (piece.removed) before(n, "historyRemoved");
    else if (piece.added) after(n, "historyAdded");
    else {
      before(n, undefined, true);
      after(n);
    }
  }
  return { ...next, content };
}
