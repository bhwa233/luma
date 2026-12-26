import type { Resource, Block } from "./index";
import { noteLibrary, noteMeta, notePropertyCells } from "./noteLibrary";
import { plainText } from "./document";
import { readSheet, initialFields } from "./cells";
export const searchAreas = [
  "all",
  "title",
  "body",
  "cell",
  "detail",
  "attachment",
] as const;
export type SearchArea = (typeof searchAreas)[number];
export const normalizeSearch = (s: string) => s.normalize("NFKC").toLowerCase();
export type SearchPart = {
  area: Exclude<SearchArea, "all">;
  text: string;
  recordId?: string;
  fieldId?: string;
  blockId?: string;
};
export function searchParts(
  items: Resource[],
  tables?: Map<string, string[][]>,
) {
  const details = new Map(
    items.flatMap((r) =>
      r.kind === "note" && r.detailOf && !r.deleted
        ? [[JSON.stringify([r.detailOf.table, r.detailOf.row]), r.doc] as const]
        : [],
    ),
  );
  const result = new Map<string, SearchPart[]>();
  const config = noteLibrary(items),
    byId = new Map(items.map((r) => [r.id, r]));
  for (const r of items) {
    if (r.deleted || r.detailOf) continue;
    const parts: SearchPart[] = [{ area: "title", text: r.title }];
    result.set(r.id, parts);
    function body(doc: Block, recordId?: string) {
      function assets(b: Block, blockId?: string) {
        if (b.attrs?.asset || b.type === "image") {
          const text = String(
            b.attrs?.title || b.attrs?.alt || b.attrs?.name || "",
          );
          if (text) parts.push({ area: "attachment", text, recordId, blockId });
        }
        b.content?.forEach((n) => assets(n, blockId));
      }
      for (const b of doc.content ?? []) {
        const blockId =
          typeof b.attrs?.block_id === "string" ? b.attrs.block_id : undefined;
        const text = plainText(b);
        if (text)
          parts.push({
            area: recordId ? "detail" : "body",
            text,
            recordId,
            blockId,
          });
        assets(b, blockId);
      }
    }
    if (r.kind === "note") {
      (noteMeta(r).aliases ?? []).forEach((text) =>
        parts.push({ area: "title", text }),
      );
      Object.values(notePropertyCells(r, config, byId))
        .filter(Boolean)
        .forEach((text) => parts.push({ area: "title", text }));
      body(r.doc);
    }
    if (r.kind !== "table") continue;
    const table = readSheet(r),
      fields = table.fields ?? initialFields,
      rendered = tables?.get(r.id);
    for (const f of fields)
      parts.push({ area: "cell", text: f.title, fieldId: f.id });
    table.rows.forEach((row, i) => {
      fields.forEach((f, j) => {
        let text = rendered?.[i + 1]?.[j] ?? row.cells[f.id] ?? "";
        if (f.type === "attachment" && text) {
          const names: string[] = JSON.parse(row.cells[f.id] || "[]");
          text = names.filter((_, n) => n % 2).join(" ");
          if (rendered) rendered[i + 1][j] = text;
        }
        if (text)
          parts.push({
            area: f.type === "attachment" ? "attachment" : "cell",
            text,
            recordId: row.id,
            fieldId: f.id,
          });
      });
      const doc = details.get(JSON.stringify([r.id, row.id]));
      if (doc) body(doc, row.id);
    });
  }
  return result;
}
export function matchingParts(
  parts: SearchPart[],
  query: string,
  area: SearchArea = "all",
) {
  const q = normalizeSearch(query.trim());
  return parts.filter(
    (p) =>
      (area === "all" || p.area === area) &&
      normalizeSearch(p.text).includes(q),
  );
}
