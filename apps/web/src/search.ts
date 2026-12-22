import MiniSearch from "minisearch";
import type { Resource } from "@luma/contracts";
import { searchText } from "./References";
// Character and adjacent-pair tokens preserve substring matches in CJK text
// without requiring language-specific dictionaries.
const normalize = (s: string) => s.normalize("NFKC").toLowerCase();
function tokens(s: string) {
  const chars = Array.from(normalize(s));
  return Array.from(
    new Set([...chars, ...chars.slice(1).map((v, i) => chars[i] + v)]),
  );
}
export function fullText(items: Resource[]) {
  const text = new Map<string, string>();
  const idx = new MiniSearch({
    fields: ["title", "content"],
    tokenize: tokens,
    searchOptions: { combineWith: "AND", boost: { title: 3 } },
  });
  idx.addAll(
    items.map((item) => {
      const content = normalize(searchText(item));
      text.set(item.id, content);
      return { id: item.id, title: item.title, content };
    }),
  );
  return {
    find(q: string) {
      const value = normalize(q).trim();
      if (!value) return items;
      const byId = new Map(items.map((i) => [i.id, i]));
      return idx
        .search(value)
        .filter((hit) => text.get(hit.id)?.includes(value))
        .map((hit) => byId.get(hit.id)!);
    },
    snippet(item: Resource, q: string) {
      const value = normalize(q).trim();
      if (!value || normalize(item.title).includes(value)) return "";
      const body = text.get(item.id) ?? "";
      const pos = body.indexOf(value);
      return body.slice(Math.max(0, pos - 10), pos + value.length + 36);
    },
  };
}
