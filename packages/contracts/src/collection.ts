import { z } from "zod";
import type { Resource, Block } from "./index";

export const collectionSchema = z.strictObject({
  capturedAt: z.string().datetime(),
  source: z.enum(["Pocket", "Luma"]),
  folder: z.string().trim().max(80),
  tags: z.array(z.string().trim().min(1).max(32)).max(12).optional(),
  memo: z.string().max(5000),
  starred: z.boolean(),
  archived: z.boolean(),
  trashed: z.boolean(),
});
export type CollectionMeta = z.infer<typeof collectionSchema>;
export type Clip = Extract<Resource, { kind: "note" }> & {
  collection: CollectionMeta;
};
export function isClip(item: Resource): item is Clip {
  return item.kind === "note" && !!item.collection;
}
export function clipText(doc: Block): string {
  if (doc.text) return doc.text;
  return (doc.content ?? []).map(clipText).join(doc.type === "doc" ? "\n" : "");
}
export function clipURL(text: string) {
  const match = text.match(/https?:\/\/[^\s<>"“”]+/iu)?.[0];
  if (match)
    try {
      const url = new URL(match);
      if (!url.username && !url.password) return match;
    } catch {}
}
