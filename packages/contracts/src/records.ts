import { cellWire, initialFields } from "./cells";
import type { Field, Resource } from "./index";
export type SheetResource = Extract<Resource, { kind: "table" }>;
export const primaryField = (sheet: SheetResource) => {
  const fields = sheet.fields ?? initialFields;
  return fields.find((f) => f.id === sheet.primary) ?? fields[0];
};
export function scalar(f: Field, input: string) {
  const v = input.trim();
  if (
    ["attachment", "formula", "lookup", "relation", "note"].includes(f.type) ||
    f.system
  )
    throw Error("Read-only field");
  if (!v) return "";
  switch (f.type) {
    case "number":
      if (!Number.isFinite(Number(v))) throw Error("Invalid number");
      return String(Number(v));
    case "url":
      if (!["http:", "https:"].includes(new URL(v).protocol))
        throw Error("Invalid URL");
      return v;
    case "date":
      if (
        !/^\d{4}-\d\d-\d\d$/.test(v) ||
        new Date(v).toISOString().slice(0, 10) !== v
      )
        throw Error("Invalid date");
      return v;
    case "check":
      if (!["1", "0", "true", "false"].includes(v))
        throw Error("Invalid boolean");
      return ["1", "true"].includes(v) ? "1" : "";
    case "choice":
    case "multi": {
      const choices =
        f.type === "multi" ? v.split(/[,，]/).map((x) => x.trim()) : [v];
      if (!choices.every((c) => f.options?.includes(c)))
        throw Error("Invalid choice");
      return [...new Set(choices)].join("，");
    }
    default:
      return input;
  }
}
export function assignRecord(
  table: SheetResource,
  rowId: string,
  cells: Record<string, string>,
  create: boolean,
) {
  const row = create
    ? { id: rowId, cells: {} as Record<string, string> }
    : table.rows.find((r) => r.id === rowId);
  if (
    !row ||
    !Object.keys(cells).length ||
    (create && table.rows.some((r) => r.id === rowId))
  )
    throw Error("Invalid record");
  for (const [key, value] of Object.entries(cells)) {
    const field = (table.fields ?? initialFields).find((f) => f.id === key);
    if (!field) throw Error("Unknown field");
    row.cells[key] = cellWire(field, scalar(field, value));
  }
  if (create) table.rows.push(row);
}
