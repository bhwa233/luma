import { treeEnabled, treeRows } from "./hierarchy";
import { isThisWeek, isToday, isThisMonth, parseISO } from "date-fns";
import type { Row, Field, Resource, TableView, Condition } from "./index";
export function selectRows(
  rows: Row[],
  fields: Field[],
  view: TableView,
  cell: (r: Row, id: string) => string,
  query = "",
  locale = "zh-CN",
  collapsed?: ReadonlySet<string>,
) {
  const byId = new Map(fields.map((f) => [f.id, f]));
  const cmp = (a: string, b: string) =>
    a.localeCompare(b, locale, { numeric: true, sensitivity: "base" });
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
  const filtered = rows.filter(
    (r) =>
      (view.layout === "board" ||
        !view.hideEmptyGroups ||
        ((!view.group || cell(r, view.group)) &&
          (!view.subgroup || cell(r, view.subgroup)))) &&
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
  const tree = treeEnabled(view);
  const visible = tree ? (sorts.length ? [...rows] : rows) : filtered;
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
  return tree ? treeRows(visible, filtered, collapsed) : visible;
}
