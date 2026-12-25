import { z } from "zod";
import { cellText, initialFields } from "./cells";
import type { Field, Row } from "./index";
import type { Rule, SheetResource, Run } from "./records";

export const journalSchema = z.strictObject({
  fields: z.union([
    z.literal("all"),
    z
      .array(z.string().regex(/^[\w-]{1,160}$/))
      .min(1)
      .max(500),
  ]),
  position: z.enum(["start", "end"]),
});
export type Journal = z.infer<typeof journalSchema>;
export const journalVariables = [
  "操作时间",
  "变更字段",
  "变更前的值",
  "变更后的值",
  "操作来源",
] as const;
export const journalDefault =
  "{{操作时间}} {{变更字段}}：{{变更前的值}} → {{变更后的值}} · {{操作来源}}";
type Values = Record<(typeof journalVariables)[number], string>;
export function renderJournal(template: string, values: Values) {
  return template.replace(/\{\{([^{}]+)\}\}/g, (match, name: string) =>
    Object.hasOwn(values, name) ? values[name as keyof Values] : match,
  );
}
export function beijingTimestamp(iso: string) {
  const date = new Date(Date.parse(iso) + 8 * 3600000);
  return date.toISOString().slice(0, 19).replace("T", " ");
}
export function loggable(f: Field) {
  return !f.system && !["button", "formula", "lookup"].includes(f.type);
}
export function validJournal(rule: Omit<Rule, "id">, fields: Field[]) {
  const ids = rule.journal?.fields;
  const allowed = new Set(fields.filter(loggable).map((f) => f.id));
  allowed.delete(rule.target);
  return (
    !!ids &&
    rule.watch === "__journal__" &&
    rule.trigger === "change" &&
    !rule.equals &&
    !!rule.value.trim() &&
    rule.value.length <= 4000 &&
    fields.some(
      (f) => f.id === rule.target && f.type === "text" && !f.system,
    ) &&
    (ids === "all" ||
      (ids.length > 0 &&
        new Set(ids).size === ids.length &&
        ids.every((id) => allowed.has(id))))
  );
}
function display(f: Field, raw = "") {
  if (f.type === "check") return raw === "1" ? "已勾选" : "未勾选";
  if (!raw) return "—";
  const s = cellText(f, raw);
  if (f.type === "attachment")
    return (
      JSON.parse(s)
        .filter((_: string, i: number) => i % 2)
        .join("，") || "—"
    );
  if (f.type === "relation") return JSON.parse(s).join("，") || "—";
  if (f.type === "location") {
    const p = JSON.parse(s);
    return p.name || p.address || s;
  }
  return s || "—";
}
export function appendJournals(
  previous: SheetResource,
  table: SheetResource,
  source: string,
  now: string,
  input?: Map<string, Row>,
) {
  const rules = table.rules?.filter((r) => r.enabled && r.journal);
  if (!rules?.length) return table;
  const before = new Map(previous.rows.map((r) => [r.id, r]));
  const prior = new Map(
    (previous.fields ?? initialFields).map((f) => [f.id, f]),
  );
  const fields = table.fields ?? initialFields;
  // Compare only the input snapshot, never writes from other journals.
  const times = beijingTimestamp(now).slice(0, 16);
  const origin =
    source === "mcp"
      ? "MCP"
      : source === "api"
        ? "API"
        : source === "web" || source === "form"
          ? "手动编辑"
          : "自动化";
  const plans = rules.map((rule) => {
    const ids = rule.journal!.fields;
    const selected = fields.filter(
      (f) =>
        loggable(f) &&
        f.id !== rule.target &&
        (ids === "all" || ids.includes(f.id)),
    );
    const run: Run = {
      id: rule.id,
      name: rule.name,
      source,
      revision: table.revision,
      at: now,
      rows: 0,
      result: "ok",
    };
    if (!validJournal(rule, fields)) run.result = "invalid";
    return { rule, selected, run };
  });
  const rows = table.rows.map((r) => {
    const old = before.get(r.id);
    if (old === r) return r;
    const raw = input?.get(r.id);
    let result = r;
    for (const { rule, selected, run } of plans) {
      if (run.result === "invalid") continue;
      const lines: string[] = [];
      for (const f of selected) {
        const x = old?.cells[f.id] ?? "",
          y = r.cells[f.id] ?? "";
        if (x === y) continue;
        const from = display(prior.get(f.id) ?? f, x),
          to = display(f, y);
        if (from === to && (f.type === "choice" || f.type === "multi"))
          continue;
        lines.push(
          renderJournal(rule.value, {
            操作时间: times,
            变更字段: f.title,
            变更前的值: from,
            变更后的值: to,
            操作来源: raw && (raw.cells[f.id] ?? "") !== y ? "自动化" : origin,
          }),
        );
      }
      if (!lines.length) continue;
      const current = result.cells[rule.target] ?? "";
      const block = lines.join("\n");
      const [first, last] =
        rule.journal!.position === "start"
          ? [block, current]
          : [current, block];
      const value =
        first +
        (first && last && !first.endsWith("\n") && !last.startsWith("\n")
          ? "\n"
          : "") +
        last;
      result = { ...result, cells: { ...result.cells, [rule.target]: value } };
      run.rows++;
    }
    return result;
  });
  const runs = plans
    .map((p) => p.run)
    .filter((r) => r.rows || r.result === "invalid");
  return runs.length
    ? { ...table, rows, runs: [...runs, ...(table.runs ?? [])].slice(0, 100) }
    : table;
}
