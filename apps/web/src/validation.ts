import {
  validationProblem,
  initialFields,
  type SheetResource,
} from "@luma/contracts";
import { tr } from "./i18n";
export function validationMessage(table: SheetResource) {
  const issue = validationProblem(table);
  if (!issue) return "";
  const f = (table.fields ?? initialFields).find((f) => f.id === issue.field);
  const row = (id: string) =>
    tr("第 ") + (table.rows.findIndex((r) => r.id === id) + 1) + tr(" 行");
  return [
    f?.title,
    tr(issue.reason),
    issue.row && row(issue.row),
    issue.other && row(issue.other),
  ]
    .filter(Boolean)
    .join(" · ");
}
