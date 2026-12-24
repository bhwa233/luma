import type { Field, TableView } from "./index";

// Preserve saved counts when columns are temporarily hidden. Keep a scrollable center.
export function frozenColumns(
  view: Pick<TableView, "frozen" | "rightFrozenColCount">,
  count: number,
) {
  const budget = Math.max(0, count - 1);
  const frozenColCount = Math.min(view.frozen ?? 0, budget);
  const rightFrozenColCount = Math.min(
    view.rightFrozenColCount ?? 0,
    budget - frozenColCount,
  );
  return { frozenColCount, rightFrozenColCount };
}

export function columnLimits(field: Field) {
  switch (field.type) {
    case "check":
      return [64, 100];
    case "number":
      return [85, 180];
    case "date":
      return [110, 210];
    case "choice":
      return [90, 220];
    case "multi":
      return [120, 320];
    case "url":
    case "location":
      return [120, 360];
    case "attachment":
      return [100, 300];
    default:
      return field.multiline ? [160, 480] : [100, 400];
  }
}
