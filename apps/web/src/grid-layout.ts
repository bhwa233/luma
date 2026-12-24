import type { Field, TableView } from "@luma/contracts";
import type { ColumnsDefine, ListTable } from "@visactor/vtable";
import { headerHeight } from "./grid-theme";

// Only merge contiguous spans. A saved column order always wins over grouping.
export function headerGroups(
  leaves: ColumnsDefine,
  fields: Field[],
  view: TableView,
) {
  const groups = view.columnGroups?.filter((g) => !g.collapsed);
  if (!groups?.length) return leaves;
  const membership = fields.map((f) =>
    groups.find((g) => g.fields.includes(f.id)),
  );
  const result: ColumnsDefine = [];
  for (let i = 0; i < leaves.length;) {
    const group = membership[i];
    if (!group) {
      result.push(leaves[i++]);
      continue;
    }
    const start = i++;
    while (i < leaves.length && membership[i] === group) i++;
    result.push({
      title: group.title,
      columns: leaves.slice(start, i),
      disableColumnResize: true,
    });
  }
  return result;
}

export type GridGeometry = {
  header: number;
  total: number;
  first: number;
  positions: { height: number; top: number }[];
};
export function measureGrid(table: ListTable): GridGeometry {
  const start = table.columnHeaderLevelCount;
  const header = start ? table.getRowsHeight(0, start - 1) : headerHeight;
  const total = table.getAllRowsHeight();
  const positions: GridGeometry["positions"] = [];
  if (table.rowCount <= start) return { header, total, first: 0, positions };
  const { rowStart, rowEnd } = table.getBodyVisibleRowRange();
  const first = Math.max(start, rowStart - 1);
  for (
    let row = first;
    row <= Math.min(rowEnd + 1, table.rowCount - 1);
    row++
  ) {
    const { height, top } = table.getCellRelativeRect(0, row);
    positions.push({ height, top });
  }
  return { header, total, first: first - start, positions };
}
