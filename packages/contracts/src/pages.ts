import { pageIcon } from "./pageIcon";
import { linkageSchema } from "./linkage";
import { noteLibrarySchema, notePropertyValuesSchema } from "./noteLibrary";
import { boardSchema } from "./boards";
import { isMapId, noteMapSchema } from "./noteMap";
import { z } from "zod";
import { cloneBlock, plainText, type NoteResource } from "./document";
import type { Resource, Block } from "./index";

export const pageStyle = z.strictObject({
  linkage: linkageSchema.optional(),
  board: boardSchema.optional(),
  noteMap: noteMapSchema.optional(),
  noteLibrary: noteLibrarySchema.optional(),
  noteProperties: notePropertyValuesSchema.optional(),
  icon: pageIcon.optional(),
  cover: z.enum(["", "dawn", "ocean", "forest", "violet"]).optional(),
  fullWidth: z.boolean().optional(),
  locked: z.boolean().optional(),
});
export type PageStyle = z.infer<typeof pageStyle>;

export function container(
  r?: Resource,
): r is Extract<Resource, { kind: "folder" | "note" }> {
  return (
    !!r &&
    !isMapId(r.id) &&
    !r.detailOf &&
    (r.kind === "folder" || r.kind === "note")
  );
}

export function toPage(parent: NoteResource, blockId: string, title?: string) {
  const content = [...(parent.doc.content ?? [])];
  const index = content.findIndex((b) => b.attrs?.block_id === blockId);
  if (parent.detailOf || parent.pageStyle?.locked || index < 0)
    throw Error("无法转换此块");
  const block = content[index];
  const child: NoteResource = {
    id: crypto.randomUUID(),
    revision: 0,
    kind: "note",
    parent: parent.id,
    title: title ?? plainText(block).trim().slice(0, 100),
    doc: { type: "doc", content: [cloneBlock(block)] },
  };
  content[index] = {
    type: "resourceEmbed",
    attrs: { target: child.id, title: child.title, block_id: blockId },
  };
  return { parent: { ...parent, doc: { ...parent.doc, content } }, child };
}

export function toBlocks(
  parent: NoteResource,
  child: Resource | undefined,
  all: Resource[],
) {
  if (
    parent.pageStyle?.locked ||
    !child ||
    child.kind !== "note" ||
    child.deleted ||
    child.pageStyle?.locked ||
    child.parent !== parent.id ||
    all.some((r) => r.parent === child.id && !r.purged)
  )
    throw Error("请先移出下级内容并解除页面锁定");
  const content = [...(parent.doc.content ?? [])];
  const index = content.findIndex(
    (b) =>
      b.type === "resourceEmbed" &&
      b.attrs?.target === child.id &&
      !b.attrs?.sourceBlock,
  );
  const blocks: Block[] = (child.doc.content ?? []).map(cloneBlock);
  if (child.title && plainText(blocks[0] ?? {}) !== child.title)
    blocks.unshift({
      type: "heading",
      attrs: { level: 2 },
      content: [{ type: "text", text: child.title }],
    });
  if (!blocks.length) blocks.push({ type: "paragraph" });
  blocks[0].attrs = {
    ...blocks[0].attrs,
    block_id: content[index]?.attrs?.block_id ?? crypto.randomUUID(),
  };
  content.splice(
    index < 0 ? content.length : index,
    index < 0 ? 0 : 1,
    ...blocks,
  );
  return {
    parent: { ...parent, doc: { ...parent.doc, content } },
    child: { ...child, revision: child.revision + 1, deleted: true },
  };
}

export function visibleBlocks(doc: Block): Block[] {
  return (doc.content ?? []).flatMap((b) =>
    b.type === "columnGroup"
      ? [b, ...(b.content ?? []).flatMap(visibleBlocks)]
      : [b],
  );
}
export function replaceSource(doc: Block, source: Block, next: Block): Block {
  if (doc === source) return next;
  if (!doc.content) return doc;
  return {
    ...doc,
    content: doc.content.map((n) => replaceSource(n, source, next)),
  };
}
export function sourceNode(note: Resource | undefined, id: unknown) {
  if (!id || note?.kind !== "note" || note.deleted || note.detailOf) return;
  return visibleBlocks(note.doc).find(
    (n) => n.attrs?.block_id === id && n.type !== "resourceEmbed",
  );
}

export function referencesTo(
  all: Resource[],
  target: string,
  sourceBlock: string,
) {
  return all.flatMap((r) =>
    r.kind === "note" && !r.deleted && !r.detailOf
      ? visibleBlocks(r.doc).flatMap((b) =>
          b.type === "resourceEmbed" &&
          b.attrs?.target === target &&
          b.attrs.sourceBlock === sourceBlock
            ? [
                {
                  id: r.id,
                  title: r.title,
                  blockId: b.attrs.block_id,
                  synced: !!b.attrs.synced,
                },
              ]
            : [],
        )
      : [],
  );
}

export function independentBlock(original: Block, id: unknown) {
  const copy = cloneBlock(original);
  copy.attrs = { ...copy.attrs, block_id: id };
  return copy;
}
