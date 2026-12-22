import MiniSearch from "minisearch";
import type { Resource } from "@luma/contracts";
import { initialFields, plainText, readSheet } from "@luma/contracts";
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
export const normalize = (s: string) => s.normalize("NFKC").toLowerCase();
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
export function fullText(items: Resource[]) {
  const text = new Map<string, string>();
  const tables = new Map<string, string[][]>();
  const idx = new MiniSearch({
    fields: ["title", "content"],
    tokenize: tokens,
    searchOptions: { combineWith: "AND", boost: { title: 3 } },
  });
  idx.addAll(
    items.map((item) => {
      if (item.kind === "table") tables.set(item.id, tableText(item, items));
      const content =
        item.kind === "note"
          ? plainText(item.doc)
          : (tables.get(item.id)?.flat().join(" ") ?? "");
      text.set(item.id, content);
      return { id: item.id, title: item.title, content };
    }),
  );
  return {
    tables,
    find(q: string) {
      const value = normalize(q).trim();
      if (!value) return items;
      const byId = new Map(items.map((i) => [i.id, i]));
      return idx
        .search(value)
        .filter(
          (hit) =>
            normalize(byId.get(hit.id)!.title).includes(value) ||
            normalize(text.get(hit.id)!).includes(value),
        )
        .map((hit) => byId.get(hit.id)!);
    },
    snippet(item: Resource, q: string) {
      const value = normalize(q).trim();
      if (!value || normalize(item.title).includes(value)) return "";
      const body = text.get(item.id) ?? "";
      const [pos, end] = matchRanges(body, value, true)[0] ?? [0, 0];
      return (
        (pos > 16 ? "…" : "") +
        body.slice(Math.max(0, pos - 16), end + 60).replace(/\s+/g, " ")
      );
    },
  };
}
