import { z } from "zod";
import type { ISheetDefine } from "@visactor/vtable-sheet";

// Only workbook data is portable. Never deserialize plugin, renderer or menu options.
const point = z.object({
  col: z.int().min(0).max(512),
  row: z.int().min(0).max(50001),
});
const cell = z.union([
  z.string().max(100000),
  z.number(),
  z.boolean(),
  z.null(),
]);
const key = z
  .string()
  .regex(/^[a-zA-Z0-9_:-]{1,160}$/)
  .refine((v) => !Object.hasOwn(Object.prototype, v) && v !== "prototype");
const address = z.string().regex(/^[A-Z]{1,3}[1-9]\d{0,4}$/);
const sheet = z.object({
  sheetKey: key,
  sheetTitle: z
    .string()
    .trim()
    .min(1)
    .max(160)
    .regex(/^[^<>]+$/),
  active: z.boolean().optional(),
  showHeader: z.boolean().optional(),
  filterState: z
    .object({
      filters: z.record(
        key,
        z.object({
          enable: z.boolean(),
          field: z.union([key, z.int().min(0).max(512)]),
          type: z.enum(["byValue", "byCondition"]),
          values: z.array(cell).max(50000).optional(),
          operator: z.string().max(100).optional(),
          condition: z.union([cell, z.array(cell)]).optional(),
        }),
      ),
    })
    .nullish()
    .transform((v) => v ?? undefined),
  columns: z
    .array(
      z.object({
        title: cell.transform((v) => String(v ?? "")).optional(),
        filter: z.boolean().optional(),
      }),
    )
    .max(512)
    .optional(),
  columnCount: z.int().min(1).max(512).optional(),
  rowCount: z.int().min(1).max(50000).optional(),
  data: z.array(z.array(cell).max(512).nullable()).max(50000).default([]),
  formulas: z.record(address, z.string().startsWith("=").max(8192)).optional(),
  frozenColCount: z.int().min(0).max(512).optional(),
  frozenRowCount: z.int().min(0).max(50000).optional(),
  columnWidthConfig: z
    .array(
      z.object({
        key: z.union([key, z.int().min(0).max(512)]),
        width: z.number().min(0).max(5000),
      }),
    )
    .max(513)
    .optional(),
  rowHeightConfig: z
    .array(
      z.object({
        key: z.int().min(0).max(50001),
        height: z.number().min(0).max(5000),
      }),
    )
    .max(50002)
    .optional(),
  cellMerge: z
    .array(
      z.object({
        range: z.object({ start: point, end: point }),
        text: z.string().optional(),
      }),
    )
    .max(10000)
    .optional(),
});
const file = z.object({
  format: z.literal("luma-workbook-v1"),
  sheets: z.array(sheet).min(1).max(100),
});
export function readWorkbook(text: string): ISheetDefine[] {
  if (new Blob([text]).size > 16000000) throw Error("size");
  const { sheets } = file.parse(JSON.parse(text));
  const keys = new Set<string>(),
    names = new Set<string>();
  let size = 0;
  for (const s of sheets) {
    const name = s.sheetTitle.toLowerCase();
    if (keys.has(s.sheetKey) || names.has(name)) throw Error("duplicate sheet");
    keys.add(s.sheetKey);
    names.add(name);
    const width = Math.max(
      s.columnCount ?? 20,
      s.columns?.length ?? 0,
      s.data.reduce((w, r) => Math.max(w, r?.length ?? 0), 0),
    );
    const height = Math.max(s.rowCount ?? 100, s.data.length);
    size += width * height;
    if (size > 2000000) throw Error("size");
    for (const {
      range: { start, end },
    } of s.cellMerge ?? []) {
      if (
        start.col > end.col ||
        start.row > end.row ||
        end.col >= width ||
        end.row >= height + (s.showHeader ? 1 : 0)
      )
        throw Error("merge");
    }
    s.columnCount = width;
    s.rowCount = height;
    for (const ref in s.formulas) {
      const letters = ref.match(/^[A-Z]+/)![0];
      const col = Array.from(letters).reduce(
        (n, ch) => n * 26 + ch.charCodeAt(0) - 64,
        0,
      );
      if (col > width || Number(ref.slice(letters.length)) > height)
        throw Error("formula");
    }
  }
  return sheets;
}
export function writeWorkbook(sheets: ISheetDefine[]) {
  const format = "luma-workbook-v1";
  return JSON.stringify({
    format,
    sheets: readWorkbook(JSON.stringify({ format, sheets })),
  });
}
