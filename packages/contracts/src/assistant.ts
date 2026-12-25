import { z } from "zod";
const id = z.string().min(1).max(200);
const text = z.string().max(18000);
export const assistantStep = z.strictObject({
  op: z.enum([
    "operation",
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

// The model never supplies permissions. This list only narrows what it sees.
export const agentModes = z.enum(["Ask", "Plan", "Agent"]);
export type AgentMode = z.infer<typeof agentModes>;
export const agentCatalog = {
  operation:
    "Discover a cloud operation using target=operation name and omit text to retrieve schema. After schema, supply text as a JSON object string of arguments for user approval.",
  read: "Read a referenced page or table by target ID, optional offset",
  search: "Search the supplied directory by text, target *",
  insert: "create_record: add one new row using field IDs in values",
  update: "update_record: modify a specific row by row ID and values",
  remove: "delete_record: remove one row by ID",
  addField: "create_field: text is title, type is required",
  editField: "update_field: field ID and new text title or options to append",
  sort: "update_view: sort view by field ID, optional descending",
  append: "insert_block: append Markdown to a note, text required",
  replaceText: "replace_note_text: unique match, text is replacement",
  rename: "update_resource: text is the new title",
  move: "update_resource: move to parent ID",
  trash: "trash_resource: recycle a page",
  createNote: "create_note: target parent, text title and optional match body",
} satisfies Record<AssistantStep["op"], string>;
export const agentContext = z.object({
  mode: agentModes,
  cloud: z.boolean().optional(),
  notes: z.boolean(),
  tables: z.boolean(),
});
export function availableTools(ctx: z.infer<typeof agentContext>) {
  return assistantStep.shape.op.options.filter((op) => {
    if (op === "operation") return !!ctx.cloud;
    if (op === "read" || op === "search") return true;
    if (ctx.mode === "Ask" || ctx.cloud) return false;
    if (
      ["insert", "update", "remove", "addField", "editField", "sort"].includes(
        op,
      )
    )
      return ctx.tables;
    if (["append", "replaceText", "createNote"].includes(op)) return ctx.notes;
    return true;
  });
}
