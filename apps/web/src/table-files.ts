import type { ListTable } from "@visactor/vtable";
import Papa from "papaparse";

export async function downloadTable(
  base: string,
  lines: string[][],
  excel: boolean,
  getGrid: () => ListTable | null,
) {
  const { downloadCsv, downloadExcel, exportVTableToCsv, exportVTableToExcel } =
    await import("@visactor/vtable-export");
  const grid = getGrid();
  if (!excel) {
    // 1.26.9 appends an extra separator before every CRLF. Only remove it
    // for single-line cells. Papa handles formulas, quotes and embedded lines.
    if (
      grid &&
      lines.every((row) => row.every((v) => !/(^[-=+@\t]|["\r\n])/.test(v)))
    ) {
      const csv = exportVTableToCsv(grid, {
        formatExportOutput: ({ row, col }) => lines[row][col],
      });
      return downloadCsv(csv.replaceAll(",\r\n", "\r\n").slice(0, -2), base);
    }
    return downloadCsv(
      Papa.unparse(lines, { escapeFormulae: /^[-=+@\t\r]/ }),
      base,
    );
  }

  if (grid) {
    const data = await exportVTableToExcel(grid, {
      formatExportOutput: ({ row, col }) => lines[row][col],
      excelJSWorksheetCallback: (sheet) => {
        sheet.name = "Luma";
      },
    });
    return downloadExcel(data as ArrayBuffer, base);
  }
  // Full exports, grouped headers and non-grid views must stay rectangular.
  const { Workbook } = await import("exceljs");
  const book = new Workbook();
  book.addWorksheet("Luma").addRows(lines);
  return downloadExcel((await book.xlsx.writeBuffer()) as ArrayBuffer, base);
}
