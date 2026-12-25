import { z } from "zod";
const id = z.string().min(1).max(200);
const text = z.string().max(18000);
export const assistantStep = z.strictObject({
  op: z.enum([
    "read",
    "search",
    "insert",
    "update",
    "remove",
    "addField",
    "editField",
    "sort",
    "append",
    "replaceText",
    "rename",
    "createNote",
    "move",
    "trash",
  ]),
  target: id.describe("Resource ID. Use ? for ambiguous insert target."),
  row: id.optional(),
  field: id.optional(),
  view: id.optional(),
  values: z
    .array(z.strictObject({ field: id, value: text }))
    .min(1)
    .max(100)
    .optional(),
  text: text.optional(),
  match: text.optional(),
  parent: id.optional(),
  descending: z.boolean().optional(),
  type: z
    .enum(["text", "url", "number", "date", "check", "choice", "multi"])
    .optional(),
  options: z.array(id).max(100).optional(),
  offset: z.number().int().nonnegative().optional(),
});
export const assistantPlan = z.strictObject({
  steps: z.array(assistantStep).min(1).max(100),
});
export type AssistantStep = z.infer<typeof assistantStep>;
