import type {
  Row,
  Field,
  Resource,
  TableView,
  Condition,
} from "@luma/contracts";
import { tr, locale } from "./i18n";
import { displayValue } from "./field-values";
const cmp = (a: string, b: string) =>
  a.localeCompare(b, locale, { numeric: true, sensitivity: "base" });
export function project(
  rows: Row[],
  fields: Field[],
  view: TableView,
  notes: Resource[],
  query: string,
) {
  const byId = new Map(fields.map((f) => [f.id, f]));
  function cell(r: Row, id: string) {
    const f = byId.get(id);
    return f ? displayValue(f, r.cells[id] ?? "", notes) : "";
  }
  function compare(a: string, b: string, id: string) {
    return byId.get(id)?.type === "number" ? Number(a) - Number(b) : cmp(a, b);
  }
  function matches(r: Row, c: Condition) {
    const a = cell(r, c.field),
      b = c.value;
    switch (c.op) {
      case "contains":
        return a.toLowerCase().includes(b.toLowerCase());
      case "is":
        return a === b;
      case "not":
        return a !== b;
      case "gt":
        return !!a && compare(a, b, c.field) > 0;
      case "lt":
        return !!a && compare(a, b, c.field) < 0;
      case "empty":
        return !r.cells[c.field];
      case "filled":
        return !!r.cells[c.field];
    }
  }
  const visible = rows.filter(
    (r) =>
      (!view.filter || r.cells.status === view.filter) &&
      (!query ||
        fields.some((f) =>
          cell(r, f.id).toLowerCase().includes(query.toLowerCase()),
        )) &&
      (!view.conditions?.length ||
        view.conditions[view.matchAny ? "some" : "every"]((c) =>
          matches(r, c),
        )),
  );
  const sorts = [
    ...(view.sorts ?? []),
    ...(view.sort ? [{ field: "due", desc: false }] : []),
  ];
  if (sorts.length)
    visible.sort((a, b) => {
      for (const { field, desc } of sorts) {
        const x = cell(a, field),
          y = cell(b, field);
        if (!x !== !y) return x ? -1 : 1;
        const d = compare(x, y, field);
        if (d) return desc ? -d : d;
      }
      return 0;
    });
  return visible.map((r) => ({
    ...r.cells,
    id: r.id,
    ...(view.group ? { __group: cell(r, view.group) || tr("未填写") } : {}),
  }));
}
