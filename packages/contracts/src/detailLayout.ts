import { z } from "zod";
import { initialFields } from "./cells";
import type { SheetResource } from "./records";
const key = z.string().min(1).max(160);
export const detailLayoutSchema = z.strictObject({
  mode: z.enum(["dialog", "side", "full"]),
  columns: z.union([z.literal(1), z.literal(2)]),
  hideEmpty: z.boolean(),
  fields: z
    .array(
      z.strictObject({
        id: key,
        section: z.string().trim().max(80),
        pinned: z.boolean(),
        related: z.boolean(),
      }),
    )
    .max(500),
  collapsed: z.array(z.string().trim().min(1).max(80)).max(500),
});
export type DetailLayout = z.infer<typeof detailLayoutSchema>;
export function detailLayout(table: SheetResource) {
  const stored = table.detailLayout;
  const prefs = new Map(stored?.fields.map((f) => [f.id, f]));
  const fields = (table.fields ?? initialFields).map((f) => {
    const value = prefs.get(f.id);
    return {
      id: f.id,
      section: value?.section ?? "",
      pinned: !!value?.pinned,
      related: f.type === "relation" && !!value?.related,
    };
  });
  return {
    mode: stored?.mode ?? "dialog",
    columns: stored?.columns ?? 1,
    hideEmpty: stored?.hideEmpty ?? false,
    fields,
    collapsed:
      stored?.collapsed.filter((s) => fields.some((f) => f.section === s)) ??
      [],
  };
}
export function checkLayout(table: SheetResource, layout: DetailLayout) {
  const fields = table.fields ?? initialFields;
  if (
    new Set(layout.fields.map((f) => f.id)).size !== layout.fields.length ||
    layout.fields.some(
      (f) =>
        !fields.some(
          (k) => k.id === f.id && (!f.related || k.type === "relation"),
        ),
    ) ||
    layout.collapsed.some((c) => !layout.fields.some((f) => f.section === c))
  )
    throw Error("无效的详情布局");
  return layout;
}
