import { z } from "zod";
import { initialFields } from "./cells";
import { scalar, type SheetResource } from "./records";
import type { TableView } from "./index";

const key = z
  .string()
  .regex(/^[\w-]{1,160}$/)
  .refine((v) => !["__proto__", "prototype", "constructor"].includes(v));
export const formSchema = z
  .strictObject({
    title: z.string().max(300),
    description: z.string().max(4000),
    success: z.string().max(500),
    submit: z.string().max(80),
    until: z.number().int().nonnegative().optional(),
    limit: z.number().int().min(1).max(1000000).optional(),
    fields: z
      .array(
        z.strictObject({
          id: key,
          hidden: z.boolean(),
          required: z.boolean(),
          hint: z.string().max(500),
          value: z.string().max(2000),
        }),
      )
      .max(200),
  })
  .refine((v) => new Set(v.fields.map((f) => f.id)).size === v.fields.length);
export type FormConfig = z.infer<typeof formSchema>;
export function formDefinition(table: SheetResource, view: TableView) {
  const writable = (table.fields ?? initialFields).filter(
    (f) =>
      !f.system &&
      !f.inverse &&
      [
        "text",
        "number",
        "date",
        "url",
        "check",
        "choice",
        "multi",
        "attachment",
      ].includes(f.type),
  );
  const config: FormConfig = view.form ?? {
    title: view.title,
    description: "",
    success: "",
    submit: "",
    fields: writable.map((f) => ({
      id: f.id,
      required: false,
      hidden: !!view.hidden?.includes(f.id),
      hint: f.description ?? "",
      value: "",
    })),
  };
  const fields = config.fields.map((c) => {
    const field = writable.find((f) => f.id === c.id);
    if (!field) throw Error("表单字段已变更");
    const { id, title, type, options, multiline } = field;
    if (c.value) scalar(field, c.value);
    return {
      ...c,
      required:
        c.required || (!!field.constraints?.required && !field.defaultValue),
      id,
      title,
      type,
      options,
      multiline,
    };
  });
  return { ...config, fields };
}
export function publishedForm(table: SheetResource, view: TableView) {
  const config = formDefinition(table, view);
  return { ...config, fields: config.fields.filter((f) => !f.hidden) };
}
export type PublicForm = ReturnType<typeof publishedForm>;
export function formValues(form: PublicForm, values: Record<string, string>) {
  const result: Record<string, string> = {};
  if (
    Object.keys(values).some(
      (id) => !form.fields.some((f) => !f.hidden && f.id === id),
    )
  )
    throw Error("字段不可用");
  for (const f of form.fields) {
    const v = f.hidden ? f.value : (values[f.id] ?? f.value);
    if (
      !f.hidden &&
      f.required &&
      (!v.trim() || (f.type === "check" && v !== "1"))
    )
      throw Error("请填写必填项");
    if (f.type !== "attachment") result[f.id] = scalar(f, v);
  }
  return result;
}
