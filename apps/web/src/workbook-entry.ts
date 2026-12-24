import "./workbook.css";
import {
  ExcelEditCellKeyboardPlugin,
  TableSeriesNumber,
} from "@visactor/vtable-plugins";
import { gridTheme } from "./grid-theme";
import { VTableSheet, type ISheetDefine } from "@visactor/vtable-sheet";

export function createWorkbook(
  sheets: ISheetDefine[],
  palette: Record<string, string>,
) {
  const host = document.getElementById("sheet-host")!;
  for (const [key, value] of Object.entries(palette))
    document.body.style.setProperty(key, value);
  // The native header filter command updates the sheet definition in place.
  for (const sheet of sheets) {
    sheet.showHeader ??= false;
    sheet.columns = Array.from(
      { length: sheet.columnCount! },
      (_, i) => sheet.columns?.[i] ?? { title: "" },
    );
  }
  const style = getComputedStyle(host);
  const color = (name: string) => style.getPropertyValue("--" + name).trim();
  const series = {
    bgColor: color("bar"),
    text: {
      fontSize: 13,
      fill: color("muted"),
      pickable: false,
      textAlign: "left",
      textBaseline: "middle",
      padding: [2, 4, 2, 4],
    },
    borderLine: { stroke: color("line"), lineWidth: 1, pickable: false },
    states: {
      hover: { fill: color("hover") },
      select: { fill: color("blue"), opacity: 0.25 },
    },
  };
  const workbook = new VTableSheet(host, {
    sheets,
    showFormulaBar: true,
    theme: { tableTheme: gridTheme(host) },
    // 1.26.9 cannot remove its bound document keydown listener on release.
    VTablePluginModules: [
      { module: ExcelEditCellKeyboardPlugin, disabled: true },
      {
        module: TableSeriesNumber,
        moduleOptions: {
          rowSeriesNumberCellStyle: series,
          colSeriesNumberCellStyle: series,
          cornerCellStyle: { bgColor: color("bar") },
        },
      },
    ],
    showSheetTab: true,
    mainMenu: { show: false },
    undoRedo: { show: true },
  });

  // VTableSheet lazily mounts each sheet. Its formula registry and canvas cache are separate.
  const refresh = () => {
    const tab = workbook.getActiveSheet();
    if (!tab?.tableInstance) return;
    const sheet = tab.getKey();
    for (const address of Object.keys(
      workbook.formulaManager.exportFormulas(sheet),
    )) {
      const pos = tab.coordFromAddress(address);
      const result = workbook.formulaManager.getCellValue({
        ...pos,
        sheet,
      });
      const cell = tab.tableInstance.getTableIndexByBodyIndex(pos.col, pos.row);
      const value = result.error ? "#ERROR!" : result.value;
      if (tab.getCellValue(cell.col, cell.row) !== value)
        tab.setCellValue(cell.col, cell.row, value);
    }
  };
  workbook.onSheetEvent("sheet_activated", refresh);
  refresh();

  window.addEventListener("pagehide", () => workbook.release(), { once: true });
  return () => workbook.saveToConfig().sheets;
}
export type SheetFrame = Window & { createWorkbook: typeof createWorkbook };
(window as unknown as SheetFrame).createWorkbook = createWorkbook;
