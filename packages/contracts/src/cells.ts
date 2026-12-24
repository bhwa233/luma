import type {
  Resource,
  Field,
  Change,
  Row,
  TableView,
  Condition,
} from "./index";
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
// Scalar strings remain compact. Compound cells use tagged, versioned
// payloads so the transport never depends on UI separators or field labels.
type Compound =
  | { v: 1; type: "multi"; optionIds: string[] }
  | { v: 1; type: "relation"; recordIds: string[] }
  | {
      v: 1;
      type: "attachment";
      assetId: string;
      name: string;
      extra?: string[];
    };
function encode(value: Compound) {
  return JSON.stringify(value);
}
function values(v: unknown): string[] {
  if (Array.isArray(v) && v.every((x) => typeof x === "string")) return v;
  throw Error("资源格式不正确");
}
export function cellText(f: Field | undefined, s: string) {
  if (!s || !f) return s;
  const label = (id: string) =>
    f.options?.[f.optionIds?.indexOf(id) ?? -1] ?? id;
  if (f.type === "choice") return label(s);
  if (!["multi", "attachment", "relation"].includes(f.type)) return s;
  // Plain labels are accepted for a not-yet-edited option list.
  if (f.type === "multi" && !s.startsWith("[") && !s.startsWith("{")) return s;
  const data = JSON.parse(s);
  if (Array.isArray(data))
    return f.type === "multi" ? values(data).map(label).join("，") : s;
  if (data?.v !== 1 || data.type !== f.type) throw Error("资源格式不正确");
  if (data.type === "multi")
    return values(data.optionIds).map(label).join("，");
  if (data.type === "relation") return JSON.stringify(values(data.recordIds));
  if (!/^[0-9a-f]{64}$/.test(data.assetId) || typeof data.name !== "string")
    throw Error("附件校验失败");
  const extra = values(data.extra ?? []);
  if (
    extra.length % 2 ||
    extra.some((v, i) => i % 2 === 0 && !/^[0-9a-f]{64}$/.test(v))
  )
    throw Error("Invalid attachments");
  return JSON.stringify([data.assetId, data.name, ...extra]);
}
export function cellWire(f: Field | undefined, s: string) {
  if (!s || !f) return s;
  const id = (v: string) => f.optionIds?.[f.options?.indexOf(v) ?? -1] ?? v;
  switch (f.type) {
    case "choice":
      return id(s);
    case "multi":
      return encode({ v: 1, type: "multi", optionIds: s.split("，").map(id) });
    case "relation":
      return encode({
        v: 1,
        type: "relation",
        recordIds: values(JSON.parse(s)),
      });
    case "attachment": {
      const [assetId, name, ...extra] = values(JSON.parse(s));
      return encode({
        v: 1,
        type: "attachment",
        assetId,
        name,
        ...(extra.length ? { extra } : {}),
      });
    }
    default:
      return s;
  }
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
  const condition = (c: Condition) => {
    const f = fields.get(c.field);
    if (f?.type !== "choice" && f?.type !== "multi") return c;
    if (c.op === "hasAny") {
      const single = { ...f, type: "choice" as const };
      return {
        ...c,
        value: c.value
          .split(/[,，]/)
          .map((x) => convert(single, x.trim()))
          .join("，"),
      };
    }
    return c.op === "is" || c.op === "not"
      ? { ...c, value: value(c.field, c.value) }
      : c;
  };
  const view = (v: TableView) => ({
    ...v,
    filter: value("status", v.filter),
    conditions: v.conditions?.map(condition),
    extraConditions: v.extraConditions?.map(condition),
    highlights: v.highlights?.map((h) => ({
      ...h,
      conditions: h.conditions.map(condition),
    })),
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
