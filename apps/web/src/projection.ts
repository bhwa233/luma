import { isThisWeek, isToday, isThisMonth, parseISO } from "date-fns";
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
      case "today":
        return isToday(parseISO(a));
      case "week":
        return isThisWeek(parseISO(a), { weekStartsOn: 1 });
      case "month":
        return isThisMonth(parseISO(a));
      case "hasAny":
        return b
          .split(/[,，]/)
          .some((x) => !!x.trim() && a.split("，").includes(x.trim()));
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
  function match(r: Row, conditions: Condition[] | undefined, any = false) {
    return (
      !conditions?.length ||
      conditions[any ? "some" : "every"]((c) => matches(r, c))
    );
  }
  const visible = rows.filter(
    (r) =>
      (!view.filter || r.cells.status === view.filter) &&
      (!query ||
        fields.some((f) =>
          cell(r, f.id).toLowerCase().includes(query.toLowerCase()),
        )) &&
      (view.eitherGroup &&
      view.conditions?.length &&
      view.extraConditions?.length
        ? match(r, view.conditions, view.matchAny) ||
          match(r, view.extraConditions, view.extraAny)
        : match(r, view.conditions, view.matchAny) &&
          match(r, view.extraConditions, view.extraAny)),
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
    ...(view.subgroup
      ? { __subgroup: cell(r, view.subgroup) || tr("未填写") }
      : {}),
    ...(view.group ? { __group: cell(r, view.group) || tr("未填写") } : {}),
  }));
}
