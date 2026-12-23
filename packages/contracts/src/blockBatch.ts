import { z } from "zod";
import type { Block } from "./index";
import { cloneBlock } from "./document";
export const blockAction = z.enum([
  "duplicate",
  "delete",
  "top",
  "bottom",
  "columns",
  "unstack",
]);
export type BlockAction = z.infer<typeof blockAction>;
export function columns(blocks: Block[]) {
  if (
    blocks.length < 2 ||
    blocks.length > 4 ||
    blocks.some((b) => b.type === "columnGroup")
  )
    throw Error("请选择二至四个普通块");
  return {
    type: "columnGroup",
    attrs: { block_id: crypto.randomUUID() },
    content: blocks.map((b) => ({
      type: "columnCell",
      attrs: { block_id: crypto.randomUUID() },
      content: [b],
    })),
  };
}
export function batchBlocks(
  nodes: Block[],
  ids: string[],
  action: BlockAction,
): Block[] {
  const keys = new Set(ids);
  const chosen = (b: Block) => keys.has(String(b.attrs?.block_id));
  const selected = nodes.filter(chosen),
    rest = nodes.filter((b) => !chosen(b));
  if (!ids.length || ids.length !== keys.size || selected.length !== keys.size)
    throw Error("块已变化，请重新选择");
  switch (action) {
    case "duplicate":
      return nodes.flatMap((b) => (chosen(b) ? [b, cloneBlock(b)] : [b]));
    case "delete":
      return rest.length
        ? rest
        : [{ type: "paragraph", attrs: { block_id: crypto.randomUUID() } }];
    case "top":
      return [...selected, ...rest];
    case "bottom":
      return [...rest, ...selected];
    case "columns":
      rest.splice(nodes.findIndex(chosen), 0, columns(selected));
      return rest;
    case "unstack":
      return nodes.flatMap((b) =>
        chosen(b) && b.type === "columnGroup"
          ? b.content!.flatMap((cell) => cell.content!)
          : [b],
      );
  }
}
