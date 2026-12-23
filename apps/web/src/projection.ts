import { selectRows } from "@luma/contracts";
import type {
  Row,
  Field,
  Resource,
  TableView,
  Condition,
} from "@luma/contracts";
import { tr, locale } from "./i18n";
import { displayValue } from "./field-values";
export function project(
  rows: Row[],
  fields: Field[],
  view: TableView,
  notes: Resource[],
  query: string,
  collapsed?: ReadonlySet<string>,
) {
  const byId = new Map(fields.map((f) => [f.id, f]));
  function cell(r: Row, id: string) {
    const f = byId.get(id);
    return f ? displayValue(f, r.cells[id] ?? "", notes) : "";
  }
  const visible = selectRows(
    rows,
    fields,
    view,
    cell,
    query,
    locale,
    collapsed,
  );
  return visible.map((r) => ({
    ...r.cells,
    id: r.id,
    ...(view.subgroup
      ? { __subgroup: cell(r, view.subgroup) || tr("未填写") }
      : {}),
    ...(view.group ? { __group: cell(r, view.group) || tr("未填写") } : {}),
  }));
}
