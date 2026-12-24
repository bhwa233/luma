import type { Field } from "@luma/contracts";
import type { ListTable } from "@visactor/vtable";
// VTable 1.26's double-click uses this same routine. Keep the internal import
// here so menu actions can measure without mutating the live grid.
import { computeColWidth } from "@visactor/vtable/es/scenegraph/layout/compute-col-width";

export type WidthAction = "fit" | "equal" | "window" | "reset";
export const minWidth = 64,
  maxWidth = 2000;

function limits(field: Field) {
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

export function selectedColumns(grid: ListTable, col: number) {
  const selected = new Set<number>();
  for (const { start, end } of grid.getSelectedCellRanges()) {
    for (
      let i = Math.max(0, Math.min(start.col, end.col));
      i <= Math.min(grid.colCount - 1, Math.max(start.col, end.col));
      i++
    )
      selected.add(i);
  }
  return selected.has(col) ? Array.from(selected) : [col];
}

// Reserve the minimum for narrow columns and distribute remaining pixels
// proportionally. Round against the remaining budget to avoid a 1px scrollbar.
function distribute(weights: number[], total: number) {
  weights = weights.map((w) => (Number.isFinite(w) && w > 0 ? w : 1));
  if (!Number.isFinite(total)) total = 0;
  const widths = weights.map(() => minWidth);
  let available = Math.max(weights.length * minWidth, Math.floor(total));
  let sum = weights.reduce((a, b) => a + b, 0);
  const order = weights
    .map((_, i) => i)
    .sort((a, b) => weights[a] - weights[b]);
  for (const i of order) {
    widths[i] = Math.max(minWidth, Math.round((available * weights[i]) / sum));
    sum -= weights[i];
    available -= widths[i];
  }
  return widths;
}

export async function columnWidths(
  grid: ListTable,
  fields: Field[],
  previous: Record<string, number> | undefined,
  mode: WidthAction,
  indices: number[],
  valid: () => boolean,
) {
  const widths = { ...previous };
  if (mode === "reset") {
    for (const f of fields) delete widths[f.id];
  } else if (mode === "equal" || mode === "window") {
    const sizes = distribute(
      fields.map((_, i) => (mode === "equal" ? 1 : grid.getColWidth(i))),
      grid.tableNoFrameWidth,
    );
    fields.forEach((f, i) => (widths[f.id] = sizes[i]));
  } else {
    let clock = performance.now();
    for (const col of indices) {
      const f = fields[col],
        [min, max] = limits(f);
      let width = min;
      for (let row = 0; row < grid.rowCount && width < max; row += 256) {
        if (performance.now() - clock > 12) {
          await new Promise<void>((resolve) =>
            requestAnimationFrame(() => resolve()),
          );
          if (!valid()) return;
          clock = performance.now();
        }
        const floor = grid.getMinColWidth(col);
        try {
          grid.setMinColWidth(col, min);
          width = Math.max(
            width,
            computeColWidth(
              col,
              row,
              Math.min(grid.rowCount - 1, row + 255),
              grid.scenegraph.table,
              true,
            ),
          );
        } finally {
          grid.setMinColWidth(col, floor);
        }
      }
      widths[f.id] = Math.min(max, Math.ceil(width));
    }
  }
  return widths;
}

// Capture before VTable replaces a multi-column selection with the clicked header.
export function bindSizing(
  grid: ListTable,
  host: HTMLElement,
  fit: (cols: number[]) => void,
  open: (col: number) => void,
) {
  let timer: number | undefined,
    start: PointerEvent | undefined,
    held = false,
    downAt = -Infinity,
    edge = -1,
    selection: number[] = [],
    contextCols: number[] = [],
    original = 0;
  const events = new AbortController();
  const options = { signal: events.signal, capture: true };
  function hit(e: MouseEvent) {
    const rect = grid.getElement().getBoundingClientRect(),
      x = e.clientX - rect.left,
      y = e.clientY - rect.top;
    if (y < 0 || y >= grid.getRowHeight(0)) return;
    const { col } = grid.getCellAtRelativePosition(x, y);
    if (col < 0 || col >= grid.colCount) return;
    const { left, width } = grid.getCellRelativeRect(col, 0);
    return {
      col,
      edge:
        Math.abs(left + width - x) <= 5
          ? col
          : Math.abs(left - x) <= 5
            ? col - 1
            : -1,
    };
  }
  function cancel() {
    clearTimeout(timer);
    start = undefined;
  }
  host.addEventListener(
    "pointerdown",
    (e) => {
      cancel();
      held = false;
      const h = hit(e);
      contextCols = [];
      const priorEdge = edge;
      edge = h?.edge ?? -1;
      original = edge < 0 ? 0 : grid.getColWidth(edge);
      if (!h) return;
      if (e.button === 2) contextCols = selectedColumns(grid, h.col);
      if (e.pointerType === "touch") {
        start = e;
        timer = window.setTimeout(() => {
          held = true;
          open(h.col);
        }, 500);
      } else if (e.button === 0) {
        if (priorEdge !== h.edge || e.timeStamp - downAt > 500)
          selection = h.edge < 0 ? [] : selectedColumns(grid, h.edge);
        downAt = e.timeStamp;
      }
    },
    options,
  );
  host.addEventListener(
    "pointermove",
    (e) => {
      if (
        start &&
        Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) > 8
      )
        cancel();
    },
    options,
  );
  for (const event of ["pointerup", "pointercancel", "pointerleave"])
    host.addEventListener(event, cancel, options);
  host.addEventListener(
    "contextmenu",
    (e) => {
      if (held || start) {
        e.preventDefault();
        e.stopPropagation();
        if (start && !held) {
          const h = hit(start);
          if (h) {
            held = true;
            open(h.col);
          }
        }
        cancel();
      }
    },
    options,
  );
  host.addEventListener(
    "dblclick",
    (e) => {
      if (edge < 0 || hit(e)?.edge !== edge) return;
      e.preventDefault();
      e.stopPropagation();
      fit(selection);
    },
    options,
  );
  return {
    changed: (col: number, width: number) => edge !== col || original !== width,
    menuColumns: (col: number) =>
      contextCols.includes(col) ? contextCols : selectedColumns(grid, col),
    suppress: (e: MouseEvent) => held || (hit(e)?.edge ?? -1) >= 0,
    cleanup() {
      cancel();
      events.abort();
    },
  };
}
