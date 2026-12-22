import type { Field, Resource, Row } from "@luma/contracts";
import { formatISO, parseISO, isValid } from "date-fns";

export function dateValue(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
  const day = parseISO(value);
  if (isValid(day) && day.getFullYear() > 0) return day;
}
export function localDay(day: Date) {
  return formatISO(day, { representation: "date" });
}
export function displayValue(field: Field, value: string, notes: Resource[]) {
  return field.type === "note"
    ? (notes.find((n) => n.id === value)?.title ?? "")
    : value;
}
export function convertColumn(
  rows: Row[],
  notes: Resource[],
  before: Field | undefined,
  after: Field,
  renames: Map<string, string>,
) {
  const edits: {
    recordId: string;
    before: string;
    after: string;
    causalParents: string[];
  }[] = [];
  if (!before || (before.type === after.type && after.type !== "choice"))
    return edits;
  const allowed = new Set(after.options);
  const byTitle = new Map<string, string>();
  for (const n of notes) byTitle.set(n.title, byTitle.has(n.title) ? "" : n.id);
  for (const row of rows) {
    const raw = row.cells[before.id];
    if (!raw) continue;
    const text = displayValue(before, raw, notes);
    let value = text;
    switch (after.type) {
      case "date":
        value = dateValue(text) ? text : "";
        break;
      case "note":
        value = byTitle.get(text) ?? "";
        break;
      case "choice":
        value = renames.get(raw) ?? text;
        if (!allowed.has(value)) value = "";
        break;
    }
    if (value !== raw)
      edits.push({
        recordId: row.id,
        before: raw,
        after: value,
        causalParents: [],
      });
  }
  return edits;
}
