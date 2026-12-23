import { z } from "zod";
import { RE2JS } from "re2js";
import { initialFields, cellText } from "./cells";
import type { Field, Row } from "./index";
import type { SheetResource } from "./records";

export const constraintSchema = z.strictObject({
  required: z.boolean().optional(),
  unique: z.boolean().optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  minLength: z.number().int().min(0).max(100000).optional(),
  maxLength: z.number().int().min(0).max(100000).optional(),
  pattern: z.string().min(1).max(256).optional(),
  when: z
    .strictObject({
      field: z.string().min(1).max(160),
      equals: z.string().max(1000),
    })
    .optional(),
});
export type Constraints = z.infer<typeof constraintSchema>;
export type ValidationProblem = {
  field: string;
  reason: string;
  row?: string;
  other?: string;
};
export const canConstrain = (f: Field) =>
  !f.system &&
  !f.inverse &&
  ["text", "number", "url", "date", "choice", "multi", "check"].includes(
    f.type,
  );
export function duplicateGroups(table: SheetResource, fieldId: string) {
  const field = (table.fields ?? initialFields).find((f) => f.id === fieldId);
  if (!field || !canConstrain(field)) throw Error("Invalid field");
  const groups = new Map<string, string[]>();
  for (const r of table.rows) {
    const value = key(field, r);
    if (!value) continue;
    const ids = groups.get(value) ?? [];
    ids.push(r.id);
    groups.set(value, ids);
  }
  return [...groups]
    .filter(([, ids]) => ids.length > 1)
    .map(([value, ids]) => ({ value, ids }));
}
function key(f: Field, r: Row) {
  const raw = cellText(f, r.cells[f.id] ?? "")
    .trim()
    .normalize("NFC");
  if (f.type === "number" && raw) return String(Number(raw));
  if (f.type === "multi") return raw.split("，").sort().join("，");
  return raw;
}
export function validationProblem(
  table: SheetResource,
): ValidationProblem | undefined {
  const fields = table.fields ?? initialFields;
  for (const f of fields) {
    if (!f.constraints) continue;
    const parsed = constraintSchema.safeParse(f.constraints);
    const field = f.id;
    if (!parsed.success || !canConstrain(f))
      return { field, reason: "字段校验规则无效" };
    const rule = parsed.data;
    const when =
      rule.when &&
      fields.find(
        (g) => g.id === rule.when?.field && g.id !== field && canConstrain(g),
      );
    if (rule.when && !when) return { field, reason: "必填条件字段无效" };
    if (
      ((rule.min !== undefined || rule.max !== undefined) &&
        f.type !== "number") ||
      ((rule.minLength !== undefined ||
        rule.maxLength !== undefined ||
        rule.pattern) &&
        !["url", "text"].includes(f.type)) ||
      (rule.min ?? -Infinity) > (rule.max ?? Infinity) ||
      (rule.minLength ?? 0) > (rule.maxLength ?? Infinity)
    )
      return { field, reason: "字段校验范围无效" };
    let regex: RE2JS | undefined;
    if (rule.pattern)
      try {
        regex = RE2JS.compile(rule.pattern);
      } catch {
        return { field, reason: "正则表达式无效" };
      }
    const seen = new Map<string, string>();
    for (const r of table.rows) {
      const row = r.id;
      const value = cellText(f, r.cells[field] ?? "");
      if (!value.trim() || (f.type === "check" && value !== "1")) {
        if (
          rule.required ||
          (when && cellText(when, r.cells[when.id] ?? "") === rule.when!.equals)
        )
          return { field, row, reason: "请填写必填项" };
        continue;
      }
      if (rule.unique) {
        const k = key(f, r);
        const other = seen.get(k);
        if (other) return { field, row, other, reason: "字段值重复" };
        seen.set(k, row);
      }
      if (
        f.type === "number" &&
        (!Number.isFinite(Number(value)) ||
          Number(value) < (rule.min ?? -Infinity) ||
          Number(value) > (rule.max ?? Infinity))
      )
        return { field, row, reason: "数值超出允许范围" };
      if (rule.minLength !== undefined || rule.maxLength !== undefined) {
        const length = Array.from(value).length;
        if (
          length < (rule.minLength ?? 0) ||
          length > (rule.maxLength ?? Infinity)
        )
          return { field, row, reason: "文本长度超出允许范围" };
      }
      if (regex && !regex.matcher(value).matches())
        return { field, row, reason: "内容不符合正则表达式" };
    }
  }
}

export function assertConstraints(t: SheetResource) {
  const error = validationProblem(t);
  if (error) throw Error(error.reason + " · " + error.field);
}
