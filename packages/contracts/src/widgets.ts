import { z } from "zod";
import type { Resource } from "./index";
const title = z.string().trim().min(1).max(500);
const url = z
  .string()
  .max(4096)
  .url()
  .refine((s) => {
    try {
      const u = new URL(s);
      return /^https?:$/.test(u.protocol) && !u.username && !u.password;
    } catch {
      return false;
    }
  });
export const widgetSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("math"),
    latex: z.string().trim().min(1).max(4000),
  }),
  z.strictObject({ kind: z.literal("toc") }),
  z.strictObject({ kind: z.enum(["bookmark", "embed"]), title, url }),
  z.strictObject({
    kind: z.literal("date"),
    title,
    due: z.number().int().min(0).max(8640000000000000),
  }),
  z.strictObject({
    kind: z.literal("button"),
    title,
    flow: z.string().regex(/^[\w-]{1,160}$/),
  }),
]);
export type Widget = z.infer<typeof widgetSchema>;
export function widgetText(value: unknown) {
  const data = widgetSchema.safeParse(value).data;
  if (!data) return "";
  switch (data.kind) {
    case "math":
      return "$$\n" + data.latex + "\n$$";
    case "toc":
      return "[TOC]";
    case "date":
      return data.title + " · " + new Date(data.due).toISOString();
    case "button":
      return data.title;
    default:
      return (
        "[" +
        data.title.replace(/[\[\]\\]/g, "") +
        "](" +
        new URL(data.url).href.replaceAll(")", "%29") +
        ")"
      );
  }
}
export function writeWidget(
  item: Resource,
  widget: Widget,
  blockId?: string,
  index?: number,
) {
  if (item.kind !== "note" || item.pageStyle?.locked) throw Error("资源不可用");
  const nodes = (item.doc.content ??= []);
  const at = blockId
    ? nodes.findIndex(
        (b) => b.type === "noteWidget" && b.attrs?.block_id === blockId,
      )
    : (index ?? nodes.length);
  if (at < 0 || at > nodes.length) throw Error("block");
  if (
    widget.kind === "button" &&
    !item.workflows?.some(
      (w) => w.id === widget.flow && w.enabled && w.live?.trigger === "manual",
    )
  )
    throw Error("workflow");
  const id = blockId ?? crypto.randomUUID();
  nodes.splice(at, blockId ? 1 : 0, {
    type: "noteWidget",
    attrs: { block_id: id, widget },
  });
  return { blockId: id };
}

export const imageStyleSchema = z.strictObject({
  align: z.enum(["left", "center", "right"]),
  width: z.number().int().min(10).max(100),
  caption: z.string().max(1000),
});
export type ImageStyle = z.infer<typeof imageStyleSchema>;
