import type { Resource, Field, Change, Row, TableView } from "./index";
type Sheet = Extract<Resource, { kind: "table" }>;
export const initialFields: Field[] = [
  { id: "task", title: "任务", type: "text" },
  {
    id: "status",
    title: "状态",
    type: "choice",
    options: ["待处理", "进行中", "已完成"],
    optionIds: ["todo", "doing", "done"],
  },
  {
    id: "priority",
    title: "优先级",
    type: "choice",
    options: ["P0", "P1", "P2"],
    optionIds: ["priority0", "priority1", "priority2"],
  },
  { id: "due", title: "截止日期", type: "date" },
  { id: "note", title: "关联笔记", type: "note" },
];
export function cellText(f: Field | undefined, s: string) {
  if (!s || !f?.optionIds) return s;
  const label = (id: string) => f.options?.[f.optionIds!.indexOf(id)] ?? id;
  if (f.type === "choice") return label(s);
  if (f.type === "multi" && s.startsWith("[")) {
    const ids: unknown = JSON.parse(s);
    if (Array.isArray(ids)) return ids.map(label).join("，");
  }
  return s;
}
export function cellWire(f: Field | undefined, s: string) {
  if (!s || !f?.optionIds) return s;
  const id = (v: string) => f.optionIds![f.options!.indexOf(v)] ?? v;
  if (f.type === "choice") return id(s);
  if (f.type === "multi") return JSON.stringify(s.split("，").map(id));
  return s;
}
function transform(t: Sheet, convert: typeof cellText) {
  const fields = new Map((t.fields ?? initialFields).map((f) => [f.id, f]));
  const value = (key: string, s: string) => convert(fields.get(key), s);
  const row = (r: Row) => ({
    ...r,
    cells: Object.fromEntries(
      Object.entries(r.cells).map(([k, v]) => [k, value(k, v)]),
    ),
  });
  const view = (v: TableView) => ({
    ...v,
    filter: value("status", v.filter),
    conditions: v.conditions?.map((c) =>
      ["is", "not"].includes(c.op)
        ? { ...c, value: value(c.field, c.value) }
        : c,
    ),
  });
  return {
    value,
    row,
    view,
    table: { ...t, rows: t.rows.map(row), views: t.views?.map(view) },
  };
}
export const readSheet = (t: Sheet): Sheet => transform(t, cellText).table;
export function writeSheet(t: Sheet, c: Change): [Sheet, Change] {
  const { table, value, row, view } = transform(t, cellWire);
  switch (c.op) {
    case "insert":
      return [table, { ...c, row: row(c.row) }];
    case "cell":
      return [
        table,
        {
          ...c,
          before: value(c.fieldId, c.before),
          after: value(c.fieldId, c.after),
        },
      ];
    case "field": {
      const previous = transform(
        {
          ...t,
          fields: c.before
            ? t.fields?.map((f) => (f.id === c.after.id ? c.before! : f))
            : t.fields,
        },
        cellWire,
      );
      return [
        table,
        {
          ...c,
          edits: c.edits
            .map((e) => ({
              ...e,
              before: cellWire(c.before ?? undefined, e.before),
              after: cellWire(c.after, e.after),
            }))
            .filter((e) => e.before !== e.after),
          viewChanges: c.viewChanges.map((v) => ({
            before: previous.view(v.before),
            after: view(v.after),
          })),
        },
      ];
    }
    case "view":
      return [
        table,
        {
          ...c,
          before: c.before && view(c.before),
          after: c.after && view(c.after),
        },
      ];
    default:
      return [table, c];
  }
}
