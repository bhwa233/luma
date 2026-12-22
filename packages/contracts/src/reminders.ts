import { z } from "zod";
import type { Resource } from "./index";
const key = z.string().regex(/^[\w-]{1,160}$/);
const due = z.number().int().min(0).max(8640000000000000);
export const reminderSchema = z.strictObject({
  id: key,
  title: z.string().trim().min(1).max(500),
  due,
  row: key.optional(),
  read: z.boolean().optional(),
  archived: z.boolean().optional(),
  cancelled: z.boolean().optional(),
});
export type Reminder = z.infer<typeof reminderSchema>;
export const reminderPatch = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("create"),
    title: reminderSchema.shape.title,
    due,
    row: key.optional(),
  }),
  z.strictObject({
    action: z.enum(["read", "unread", "archive", "cancel"]),
    id: key,
  }),
  z.strictObject({ action: z.literal("snooze"), id: key, due }),
]);
export function changeReminder(
  item: Resource,
  patch: z.infer<typeof reminderPatch>,
  mid: string,
) {
  if (item.deleted || item.detailOf || !["note", "table"].includes(item.kind))
    throw Error("资源不可用");
  const list = item.reminders ?? [];
  if (patch.action === "create") {
    const { action, ...data } = patch;
    if (
      (data.row &&
        (item.kind !== "table" || !item.rows.some((r) => r.id === data.row))) ||
      list.some((m) => m.id === mid)
    )
      throw Error("记录不存在");
    return [...list, reminderSchema.parse({ ...data, id: mid })];
  }
  const m = list.find((m) => m.id === patch.id && !m.cancelled);
  if (!m) throw Error("提醒不存在");
  return list.map((x) =>
    x !== m
      ? x
      : patch.action === "cancel"
        ? { ...m, cancelled: true }
        : patch.action === "snooze"
          ? { ...m, due: patch.due, read: false, archived: false }
          : {
              ...m,
              read: patch.action !== "unread",
              archived: patch.action === "archive",
            },
  );
}
export function remindersOf(item: Resource) {
  const ids =
    item.kind === "table" && item.reminders?.some((m) => m.row)
      ? new Set(item.rows.map((r) => r.id))
      : undefined;
  return item.deleted || item.detailOf
    ? []
    : (item.reminders ?? []).filter(
        (m) => !m.cancelled && (!m.row || ids?.has(m.row)),
      );
}
