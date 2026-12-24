import { TABLE_EVENT_TYPE, type ListTable } from "@visactor/vtable";
import type { AddRowColumnPlugin } from "@visactor/vtable-plugins";
import { tr } from "./i18n";

export function bindQuickInsert(
  table: ListTable,
  row: ((index: number) => void) | undefined,
  column: ((index: number) => void) | undefined,
) {
  if ((!row && !column) || !matchMedia("(any-hover: hover)").matches) return;
  let plugin: AddRowColumnPlugin | undefined,
    disposed = false;
  const hide = () => {
    if (!plugin) return;
    if (row) plugin.delayHideAllForAddRow(0);
    if (column) plugin.delayHideAllForAddColumn(0);
  };
  let current: unknown;
  void import("@visactor/vtable-plugins")
    .then(({ AddRowColumnPlugin }) => {
      if (disposed) return;
      const p = (plugin = new AddRowColumnPlugin({
        addColumnEnable: !!column,
        addRowEnable: !!row,
        addColumnCallback: (i) => {
          hide();
          column?.(i);
        },
        addRowCallback: (i) => {
          hide();
          row?.(i - table.columnHeaderLevelCount);
        },
      }));
      // VTable measures viewport coordinates but mounts the controls on body.
      for (const [axis, dots, icon, line] of [
        [
          "row",
          [p.topDotForAddRow, p.bottomDotForAddRow],
          p.addIconForAddRow,
          p.addLineForAddRow,
        ],
        [
          "column",
          [p.leftDotForAddColumn, p.rightDotForAddColumn],
          p.addIconForAddColumn,
          p.addLineForAddColumn,
        ],
      ] as const) {
        if (!icon) continue;
        for (const el of [...dots, icon, line]) {
          Object.assign(el.style, {
            display: "none",
            position: "fixed",
            zIndex: "30",
          });
        }
        line.style.pointerEvents = "none";
        icon.dataset.insertAxis = axis;
        icon.title = axis === "row" ? tr("插入行") : tr("插入列");
        dots[0].dataset.insertEdge = axis + "-before";
        dots[1].dataset.insertEdge = axis + "-after";
      }
      if (current) p.run(current, TABLE_EVENT_TYPE.MOUSEENTER_CELL, table);
    })
    .catch((e) => console.warn("VTable quick insert", e));
  const enter = table.on(TABLE_EVENT_TYPE.MOUSEENTER_CELL, (args) => {
    if (!args.event || ("buttons" in args.event && args.event.buttons)) return;
    current = args;
    plugin?.run(args, TABLE_EVENT_TYPE.MOUSEENTER_CELL, table);
  });
  const leave = table.on(TABLE_EVENT_TYPE.MOUSELEAVE_TABLE, () => {
    current = undefined;
    plugin?.run({}, TABLE_EVENT_TYPE.MOUSELEAVE_TABLE, table);
  });
  function clear() {
    current = undefined;
    hide();
  }
  const scroll = table.on(TABLE_EVENT_TYPE.SCROLL, clear);
  window.addEventListener("scroll", clear, true);
  window.addEventListener("resize", clear);
  return () => {
    disposed = true;
    table.off(enter);
    table.off(leave);
    table.off(scroll);
    window.removeEventListener("scroll", clear, true);
    window.removeEventListener("resize", clear);
    if (plugin) {
      clearTimeout(plugin.hideAllTimeoutId_addColumn);
      clearTimeout(plugin.hideAllTimeoutId_addRow);
      plugin.release();
    }
  };
}

// This plugin always calls changeCellValues after proposing rows and columns.
// Give it a synchronous planning target, never the live grid or its event bus.
export async function pasteExpansion(
  rowCount: number,
  colCount: number,
  row: number,
  col: number,
  pasteData: string[][],
) {
  const { PasteAddRowColumnPlugin } = await import("@visactor/vtable-plugins");
  let rows = 0,
    columns = 0;
  const plugin = new PasteAddRowColumnPlugin({
    addColumnCallback: () => columns++,
    addRowCallback: () => rows++,
  });
  let result: { rows: number; columns: number } | undefined;
  plugin.run({ pasteData, row, col }, TABLE_EVENT_TYPE.PASTED_DATA, {
    rowCount,
    colCount,
    changeCellValues() {
      result = { rows, columns };
    },
  });
  if (!result) throw Error("Invalid paste plan");
  return result;
}
