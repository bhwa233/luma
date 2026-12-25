import { appendJournals, beijingTimestamp, type Journal } from "./journal";
import { placeSchema } from "./maps";
import { cellWire, cellText, initialFields } from "./cells";
import type { Field, Resource } from "./index";
export type SheetResource = Extract<Resource, { kind: "table" }>;
export const primaryField = (sheet: SheetResource) => {
  const fields = sheet.fields ?? initialFields;
  return fields.find((f) => f.id === sheet.primary) ?? fields[0];
};
export function scalar(f: Field, input: string) {
  const v = input.trim();
  if (
    ["button", "attachment", "formula", "lookup", "relation", "note"].includes(
      f.type,
    ) ||
    f.system
  )
    throw Error("Read-only field");
  if (!v) return "";
  switch (f.type) {
    case "location":
      return JSON.stringify(placeSchema.parse(JSON.parse(v)));
    case "number":
      if (f.display) {
        const n = Number(v),
          rating = f.display === "stars" || f.display === "hearts";
        if (
          n < 0 ||
          n > (rating ? (f.ratingMax ?? 5) : 100) ||
          (rating && !Number.isInteger(n))
        )
          throw Error("Invalid range");
      }
      if (!Number.isFinite(Number(v))) throw Error("Invalid number");
      return String(Number(v));
    case "url":
      if (!["http:", "https:"].includes(new URL(v).protocol))
        throw Error("Invalid URL");
      return v;
    case "date":
      if (
        !/^\d{4}-\d\d-\d\d$/.test(v) ||
        new Date(v).toISOString().slice(0, 10) !== v
      )
        throw Error("Invalid date");
      return v;
    case "check":
      if (!["1", "0", "true", "false"].includes(v))
        throw Error("Invalid boolean");
      return ["1", "true"].includes(v) ? "1" : "";
    case "choice":
    case "multi": {
      const choices =
        f.type === "multi" ? v.split(/[,，]/).map((x) => x.trim()) : [v];
      if (!choices.every((c) => f.options?.includes(c)))
        throw Error("Invalid choice");
      return [...new Set(choices)].join("，");
    }
    default:
      return input;
  }
}
export function assignRecord(
  table: SheetResource,
  rowId: string,
  cells: Record<string, string>,
  create: boolean,
) {
  const row = create
    ? { id: rowId, cells: {} as Record<string, string> }
    : table.rows.find((r) => r.id === rowId);
  if (
    !row ||
    !Object.keys(cells).length ||
    (create && table.rows.some((r) => r.id === rowId))
  )
    throw Error("Invalid record");
  for (const [key, value] of Object.entries(cells)) {
    const field = (table.fields ?? initialFields).find((f) => f.id === key);
    if (!field) throw Error("Unknown field");
    row.cells[key] = cellWire(field, scalar(field, value));
  }
  if (create) table.rows.push(row);
}
export function fieldUsers(
  items: Resource[],
  sheet: SheetResource,
  id: string,
  mode: "delete" | "convert" = "delete",
) {
  const users = new Set<string>();
  for (const table of items) {
    if (table.deleted) continue;
    for (const flow of table.workflows ?? [])
      for (const def of [flow.live, flow.draft]) {
        if (!def) continue;
        const local = table.id === sheet.id;
        if (
          (local &&
            (def.dateField === id ||
              def.watch === id ||
              def.condition?.includes("{" + id + "}"))) ||
          def.actions.some(
            (a) =>
              (local &&
                (a.external?.inputs.some((i) => i.field === id) ||
                  a.external?.outputs.some((o) => o.field === id) ||
                  a.external?.summary?.field === id ||
                  a.snapshot?.fields.some((m) => m.from === id))) ||
              (a.snapshot?.table === sheet.id &&
                (a.snapshot.date === id ||
                  a.snapshot.fields.some((m) => m.to === id))) ||
              ((a.kind === "set" ? local : a.resource === sheet.id) &&
                a.field === id) ||
              (local &&
                (a.when?.includes("{" + id + "}") ||
                  (a.expression && a.value.includes("{" + id + "}")))),
          )
        )
          users.add(def.name);
      }
    if (table.kind !== "table") continue;
    const fields = table.fields ?? initialFields;
    for (const f of fields) {
      if (
        (f.targetTable === sheet.id &&
          (f.inverse === id || f.candidateLabel === id)) ||
        (table.id === sheet.id &&
          (f.dependencies?.includes(id) ||
            f.relation === id ||
            f.constraints?.when?.field === id)) ||
        (f.type === "lookup" &&
          f.targetField === id &&
          fields.find((l) => l.id === f.relation)?.targetTable === sheet.id)
      )
        users.add(table.title + " · " + f.title);
    }
  }
  for (const rule of sheet.rules ?? [])
    if (
      (!rule.journal && rule.watch === id) ||
      (Array.isArray(rule.journal?.fields) &&
        rule.journal.fields.includes(id)) ||
      rule.target === id
    )
      users.add(rule.name);
  for (const v of sheet.views ?? [])
    if (
      v.group === id ||
      v.subgroup === id ||
      v.sorts?.some((s) => s.field === id) ||
      v.conditions?.some((c) => c.field === id) ||
      v.extraConditions?.some((c) => c.field === id) ||
      v.highlights?.some(
        (h) =>
          (mode === "convert" && h.mode === "scale" && h.target === id) ||
          h.conditions.some((c) => c.field === id),
      ) ||
      (mode === "delete" &&
        ((id === "status" && !!v.filter) || (id === "due" && v.sort))) ||
      v.layoutField === id ||
      v.map?.name === id ||
      v.map?.category === id ||
      v.map?.details?.includes(id) ||
      v.treeMetric === id ||
      [
        v.schedule?.startField,
        v.schedule?.endField,
        v.schedule?.progressField,
        v.schedule?.colorField,
      ].includes(id) ||
      v.charts?.some((c) => [c.group, c.value, c.split].includes(id))
    )
      users.add(v.title);
  return [...users];
}
export type Rule = {
  id: string;
  name: string;
  enabled: boolean;
  journal?: Journal;
  trigger: "create" | "change";
  watch: string;
  equals: string;
  target: string;
  value: string;
};
export function validHistoryRule(
  rule: Pick<Rule, "watch" | "target" | "trigger">,
  fields: Field[],
) {
  return (
    rule.trigger === "change" &&
    fields.some(
      (f) => f.id === rule.watch && f.type === "choice" && !f.system,
    ) &&
    fields.some((f) => f.id === rule.target && f.type === "text" && !f.system)
  );
}

export type Run = {
  id: string;
  name: string;
  at: string;
  rows: number;
  source: string;
  revision: number;
  result: "ok" | "invalid";
};
export function applyRules(
  previous: SheetResource,
  table: SheetResource,
  source: string,
  now = new Date().toISOString(),
): SheetResource {
  const fields = table.fields ?? initialFields;
  const rules = table.rules?.filter((r) => r.enabled) ?? [];
  const systems = fields.filter((f) => f.system);
  const defaults = fields.filter(
    (f) =>
      f.defaultValue &&
      !f.system &&
      !["formula", "button", "attachment", "lookup", "relation"].includes(
        f.type,
      ),
  );
  if (!systems.length && !defaults.length && !rules.length) return table;
  const old = new Map(previous.rows.map((row) => [row.id, row]));
  const priorFields = new Map(
    (previous.fields ?? initialFields).map((f) => [f.id, f]),
  );
  const runs = new Map<string, Run>();
  const next = { ...table, counters: { ...table.counters } };
  const byId = new Map(fields.map((f) => [f.id, f]));
  const known = new Map(
    (previous.fields ?? initialFields).map((f) => [f.id, f.system]),
  );
  const rows = table.rows.map((row) => {
    const prev = old.get(row.id);
    if (prev === row && systems.every((f) => known.get(f.id) === f.system))
      return row;
    const cells = { ...row.cells };
    if (!prev)
      for (const f of defaults)
        if (!cells[f.id])
          cells[f.id] = cellWire(
            f,
            f.type === "note"
              ? f.defaultValue!
              : scalar(
                  f,
                  f.defaultValue === "@today" && f.type === "date"
                    ? now.slice(0, 10)
                    : f.defaultValue!,
                ),
          );
    const original = { ...cells };
    for (const rule of rules) {
      if (rule.journal) continue;
      if (
        rule.trigger === "create"
          ? !!prev
          : rule.value === "@history"
            ? (prev?.cells[rule.watch] ?? "") === (original[rule.watch] ?? "")
            : !prev || prev.cells[rule.watch] === original[rule.watch]
      )
        continue;
      const watch = byId.get(rule.watch),
        target = byId.get(rule.target);
      if (
        rule.equals &&
        watch &&
        cellText(watch, original[rule.watch] ?? "") !== rule.equals
      )
        continue;
      const run: Run = runs.get(rule.id) ?? {
        id: rule.id,
        name: rule.name,
        at: now,
        source,
        rows: 0,
        revision: table.revision,
        result: "ok",
      };
      try {
        if (!target || !watch) throw Error("Missing field");
        if (rule.value === "@history") {
          if (!validHistoryRule(rule, fields))
            throw Error("Invalid history rule");
          const from = cellText(
            priorFields.get(watch.id) ?? watch,
            prev?.cells[watch.id] ?? "",
          );
          const to = cellText(watch, original[watch.id] ?? "");
          if (from === to) continue;
          const log = cells[target.id] ?? "";
          const line = beijingTimestamp(now) + "  " + from + " → " + to;
          cells[target.id] =
            log + (log && !log.endsWith("\n") ? "\n" : "") + line;
        } else {
          const value = rule.value === "@today" ? now.slice(0, 10) : rule.value;
          cells[target.id] = cellWire(target, scalar(target, value));
        }
        run.rows++;
      } catch {
        run.result = "invalid";
      }
      runs.set(rule.id, run);
    }
    const changed =
      !prev ||
      Object.keys({ ...cells, ...prev.cells }).some(
        (k) => cells[k] !== prev.cells[k],
      );
    for (const f of systems) {
      const oldValue =
        known.get(f.id) === f.system ? prev?.cells[f.id] : undefined;
      if (f.system === "creator" || f.system === "modifier") {
        cells[f.id] =
          !oldValue || (changed && f.system === "modifier")
            ? "owner"
            : oldValue;
      } else if (f.system === "serial") {
        if (!oldValue) next.counters[f.id] = (next.counters[f.id] ?? 0) + 1;
        cells[f.id] = oldValue ?? String(next.counters[f.id]);
      } else
        cells[f.id] =
          !oldValue || (changed && f.system === "modified") ? now : oldValue;
    }
    return { ...row, cells };
  });
  if (runs.size)
    next.runs = [...runs.values(), ...(table.runs ?? [])].slice(0, 100);
  const result = { ...next, rows };
  return rules.some((r) => r.journal)
    ? appendJournals(
        previous,
        result,
        source,
        now,
        new Map(table.rows.map((r) => [r.id, r])),
      )
    : result;
}

// Inverse cells are projections. Only the source records have stored links.
function linksOf(field: Field, value = ""): string[] {
  return JSON.parse(cellText(field, value) || "[]");
}
export function incomingIds(
  source: SheetResource,
  field: Field,
  targetId: string,
) {
  return source.rows
    .filter((row) => linksOf(field, row.cells[field.id]).includes(targetId))
    .map((row) => row.id);
}
export function replaceIncoming(
  source: SheetResource,
  fieldId: string,
  destination: SheetResource,
  targetId: string,
  selected: string[],
  allowReassign = false,
): SheetResource {
  const field = source.fields?.find((f) => f.id === fieldId);
  const wanted = new Set(selected);
  if (
    source.deleted ||
    destination.deleted ||
    field?.type !== "relation" ||
    field.inverse ||
    field.targetTable !== destination.id ||
    !destination.rows.some((r) => r.id === targetId) ||
    wanted.size !== selected.length
  )
    throw Error("Invalid relation");
  const rows = source.rows.map((row) => {
    const links = linksOf(field, row.cells[fieldId]);
    const include = wanted.delete(row.id);
    if (links.includes(targetId) === include) return row;
    if (include && field.single && links.length && !allowReassign)
      throw Error("Reassignment required");
    const next = include
      ? field.single
        ? [targetId]
        : [...links, targetId]
      : links.filter((id) => id !== targetId);
    return {
      ...row,
      cells: {
        ...row.cells,
        [fieldId]: next.length ? cellWire(field, JSON.stringify(next)) : "",
      },
    };
  });
  if (wanted.size) throw Error("Unknown record");
  return { ...source, rows };
}
