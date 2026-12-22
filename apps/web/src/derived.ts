import {
  calculate as project,
  type Sheet,
  type FormulaCache,
} from "@luma/formula";
import type { Resource } from "@luma/contracts";
import { tr } from "./i18n";
export * from "@luma/formula";
export function calculate(
  table: Sheet,
  items: Resource[],
  memo?: FormulaCache,
) {
  return project(table, items, tr("未命名记录"), undefined, memo);
}
export function formulaError(code: string) {
  return tr(
    code === "#NAME?"
      ? "函数不存在"
      : code === "#VALUE!"
        ? "参数类型不匹配"
        : code === "#REF!"
          ? "引用的字段不存在"
          : code === "#CYCLE!"
            ? "公式存在循环引用"
            : "公式或字段引用无效",
  );
}
export function samples(
  table: Sheet,
  items: Resource[],
  formula: string,
  self?: string,
) {
  const id = self ?? "__preview";
  const fields = [
    ...(table.fields ?? []).filter((f) => f.id !== id),
    { id, type: "formula" as const, title: "", formula },
  ];
  return project(
    { ...table, fields },
    items,
    tr("未命名记录"),
    undefined,
    undefined,
    undefined,
    3,
  ).map((r) => r.cells[id]);
}
