import MiniSearch from "minisearch";
import type { Resource } from "@luma/contracts";
import {
  initialFields,
  searchParts,
  matchingParts,
  normalizeSearch,
  type SearchArea,
  readSheet,
} from "@luma/contracts";
import { calculate, type Sheet } from "./derived";
import { displayValue } from "./field-values";

export function tableText(item: Sheet, items: Resource[]) {
  const table = readSheet(item);
  const fields = table.fields ?? initialFields;
  return [
    fields.map((f) => f.title),
    ...calculate(table, items).map((row) =>
      fields.map((f) => displayValue(f, row.cells[f.id] ?? "", items)),
    ),
  ];
}
// Character and adjacent-pair tokens preserve substring matches in CJK text
// without requiring language-specific dictionaries.
export const normalize = normalizeSearch;
// Compatibility normalization can expand a single character (e.g. … to ...).
// Map match offsets back to the original graphemes before slicing for display.
export function matchRanges(text: string, query: string, firstOnly = false) {
  const source = normalize(text);
  const ranges: [number, number][] = [];
  if (!query || !source.includes(query)) return ranges;
  const offsets: number[] = [];
  if (source.length !== text.length) {
    for (const { segment, index } of new Intl.Segmenter().segment(text)) {
      for (let n = normalize(segment).length; n > 0; n--) offsets.push(index);
    }
    offsets.push(text.length);
  }
  for (
    let i = source.indexOf(query);
    i >= 0;
    i = source.indexOf(query, i + query.length)
  ) {
    const start = offsets[i] ?? i;
    let end = i + query.length;
    while (end < offsets.length && offsets[end] === offsets[end - 1]) end++;
    if (start >= (ranges.at(-1)?.[1] ?? 0))
      ranges.push([start, offsets[end] ?? end]);
    if (firstOnly) break;
  }
  return ranges;
}
function tokens(s: string) {
  const chars = Array.from(normalize(s));
  return Array.from(
    new Set([...chars, ...chars.slice(1).map((v, i) => chars[i] + v)]),
  );
}
export function fullText(
  items: Resource[],
  details: Resource[] = [],
  catalog?: Resource,
) {
  const tables = new Map<string, string[][]>();
  const idx = new MiniSearch({
    fields: ["title", "content"],
    tokenize: tokens,
    searchOptions: { combineWith: "AND", boost: { title: 3 } },
  });
  for (const item of items)
    if (item.kind === "table") tables.set(item.id, tableText(item, items));
  const parts = searchParts(
    [...items, ...details, ...(catalog ? [catalog] : [])],
    tables,
  );
  const matches = (item: Resource, q: string, area: SearchArea = "all") =>
    matchingParts(parts.get(item.id) ?? [], q, area);
  idx.addAll(
    items.map((item) => ({
      id: item.id,
      title: item.title,
      content:
        parts
          .get(item.id)
          ?.slice(1)
          .map((p) => p.text)
          .join(" ") ?? "",
    })),
  );
  return {
    tables,
    matches,
    find(q: string, area: SearchArea = "all") {
      const value = normalize(q).trim();
      if (!value)
        return area === "all"
          ? items
          : items.filter((i) => matches(i, q, area).length);
      const byId = new Map(items.map((i) => [i.id, i]));
      return idx
        .search(value)
        .map((hit) => byId.get(hit.id)!)
        .filter((i) => matches(i, q, area).length);
    },
    snippet(item: Resource, q: string, area: SearchArea = "all") {
      const value = normalize(q).trim();
      const hit = matches(item, q, area)[0];
      if (!value || !hit || hit.area === "title") return "";
      const body = hit.text;
      const [pos, end] = matchRanges(body, value, true)[0] ?? [0, 0];
      return (
        (pos > 16 ? "…" : "") +
        body.slice(Math.max(0, pos - 16), end + 60).replace(/\s+/g, " ")
      );
    },
  };
}
