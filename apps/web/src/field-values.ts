import { scalar } from "@luma/contracts";
import { richValue } from "./RichFields";
import { tr } from "./i18n";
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
  if (field.system || field.type === "location" || field.type === "button")
    return richValue(field, value);
  if (field.type === "check")
    return value === "1" ? tr("已勾选") : tr("未勾选");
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
  if (
    !before ||
    (before.type === after.type &&
      before.targetTable === after.targetTable &&
      before.display === after.display &&
      before.ratingMax === after.ratingMax &&
      !["multi", "choice"].includes(after.type))
  )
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
      case "check":
      case "number":
      case "url":
        value = parseValue(after, text, notes) ?? "";
        break;
      case "multi":
        value = text
          .split(/[,，]/)
          .map((s) => renames.get(s.trim()) ?? s.trim())
          .filter((s) => allowed.has(s))
          .join("，");
        break;
      case "choice":
        value = renames.get(raw) ?? text;
        if (!allowed.has(value)) value = "";
        break;
    }
    if (
      [
        "button",
        "location",
        "lookup",
        "formula",
        "attachment",
        "relation",
      ].some((t) => t === after.type || t === before.type)
    )
      value = "";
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

export function parseValue(
  f: Field,
  s: string,
  notes: Resource[],
): string | undefined {
  if (f.type === "button" || f.system) return;
  if (!s.trim()) return "";
  if (f.type === "location") return;
  const v = s.trim();
  switch (f.type) {
    case "number":
      try {
        return scalar(f, v);
      } catch {
        return;
      }
    case "url":
      try {
        const u = new URL(v);
        return ["http:", "https:"].includes(u.protocol) ? v : undefined;
      } catch {
        return;
      }
    case "date":
      return dateValue(v) ? v : undefined;
    case "check":
      return [
        "1",
        "true",
        tr("是").toLowerCase(),
        tr("已勾选").toLowerCase(),
        "☑",
      ].includes(v.toLowerCase())
        ? "1"
        : [
              "0",
              "false",
              tr("否").toLowerCase(),
              tr("未勾选").toLowerCase(),
              "☐",
            ].includes(v.toLowerCase())
          ? ""
          : undefined;
    case "note": {
      const found = notes.filter((n) => n.title === v || n.id === v);
      return found.length === 1 ? found[0].id : undefined;
    }
    case "choice":
      return f.options?.includes(v) ? v : undefined;
    case "multi": {
      const values = Array.from(new Set(v.split(/[,，]/).map((x) => x.trim())));
      return values.every((x) => f.options?.includes(x))
        ? values.join("，")
        : undefined;
    }
    default:
      return s;
  }
}
