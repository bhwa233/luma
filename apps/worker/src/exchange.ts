import { calculate } from "@luma/formula";
import Papa from "papaparse";
import { Buffer } from "node:buffer";
import {
  initialFields,
  readSheet,
  plainText,
  type Resource,
} from "@luma/contracts";
import { block } from "./commands";
import type { Command } from "./operations";

export async function decodeFile(
  c: Extract<Command, { action: "import_resource" }>,
) {
  if (c.format === "markdown")
    return {
      kind: "note",
      doc: {
        type: "doc",
        content: c.data.split(/\r?\n/).map((s, i) => {
          const m = /^(#{1,6}) (.*)$/.exec(s);
          return block(
            m ? m[2] : s,
            m ? "heading" : "paragraph",
            m?.[1].length,
            "line-" + i,
          );
        }),
      },
    };
  let matrix: string[][] = [];
  if (c.format === "csv") {
    const parsed = Papa.parse<string[]>(c.data, {
      skipEmptyLines: true,
      delimiter: ",",
    });
    if (parsed.errors.length) throw Error("csv");
    matrix = parsed.data;
  } else {
    const { readExcel } = await import("@luma/contracts/migration");
    matrix = (await readExcel(Buffer.from(c.data, "base64")))[0]?.rows ?? [];
  }
  const header = matrix.shift();
  if (
    !header?.length ||
    header.length > 100 ||
    matrix.length > 2000 ||
    matrix.some((r) => r.length > header.length)
  )
    throw Error("size");
  const fields = header.map((title, i) => ({
    id: "col-" + i,
    type: "text",
    title: title.trim() || "Column " + (i + 1),
  }));
  return {
    kind: "table",
    fields,
    rows: matrix.map((row, i) => ({
      id: "row-" + i,
      cells: Object.fromEntries(fields.map((f, j) => [f.id, row[j] ?? ""])),
    })),
  };
}
export async function encodeFile(
  item: Resource,
  format: string,
  items: Resource[],
) {
  if (item.kind === "note" && format === "markdown")
    return {
      format,
      data:
        item.doc.content
          ?.map(
            (b) =>
              (b.type === "heading"
                ? "#".repeat(
                    Math.min(6, Math.max(1, Number(b.attrs?.level) || 1)),
                  ) + " "
                : "") + plainText(b),
          )
          .join("\n") ?? "",
    };
  if (item.kind !== "table" || format === "markdown") throw Error("format");
  const t = readSheet(item),
    fields = t.fields ?? initialFields;
  const rows = [
    fields.map((f) => f.title),
    ...calculate(t, items).map((r) =>
      fields.map((f) => {
        const value = r.cells[f.id] ?? "";
        if (f.type === "note")
          return items.find((i) => i.id === value)?.title ?? "";
        if (f.type === "location" && value) {
          const p = JSON.parse(value);
          return [p.name, p.address].filter(Boolean).join(" · ");
        }
        return value;
      }),
    ),
  ];
  if (format === "csv")
    return { format, data: Papa.unparse(rows, { escapeFormulae: true }) };
  const { writeExcel } = await import("@luma/contracts/migration");
  return {
    format,
    data: Buffer.from(await writeExcel(rows)).toString("base64"),
  };
}
