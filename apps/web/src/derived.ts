import { tr } from "./i18n";
import { readSheet } from "@luma/contracts";
import jsep from "jsep";
import type { Field, Resource, Row } from "@luma/contracts";
import { formatISO, differenceInCalendarDays, parseISO } from "date-fns";
import { initialFields } from "@luma/contracts";
export type Sheet = Extract<Resource, { kind: "table" }>;
export const special = (f: Field) =>
  ["relation", "lookup", "formula", "attachment"].includes(f.type);
export function ids(value: string) {
  try {
    const a = JSON.parse(value);
    return Array.isArray(a)
      ? a.filter((x): x is string => typeof x === "string")
      : [];
  } catch {
    return [];
  }
}
export const refName = (f: Field) => "{" + f.title + "}";
export function encodeFormula(input: string, fields: Field[]) {
  return input.replace(
    /\{([^{}]+)\}/g,
    (_, s) => "{" + (fields.find((f) => f.title === s)?.id ?? "?") + "}",
  );
}
export function displayFormula(input: string, fields: Field[]) {
  return input.replace(
    /\{([^{}]+)\}/g,
    (_, s) => "{" + (fields.find((f) => f.id === s)?.title ?? "#REF!") + "}",
  );
}
type Value = string | number | boolean;
function fail(msg = "#ERROR!"): never {
  throw Error(msg);
}
function parse(input: string) {
  if (!input.trim() || input.length > 1024) fail();
  const refs: string[] = [];
  const expr = jsep(
    input.replace(/\{([\w-]+)\}/g, (_, s) => "_" + (refs.push(s) - 1)),
  );
  function compute(read: (id: string) => Value, validate = false) {
    function run(e: jsep.Expression): Value {
      switch (e.type) {
        case "Literal":
          return (e as jsep.Literal).value as Value;
        case "Identifier": {
          const s = (e as jsep.Identifier).name;
          const id = refs[Number(s.slice(1))];
          if (!/^_\d+$/.test(s) || !id) fail();
          return read(id);
        }
        case "UnaryExpression": {
          const u = e as jsep.UnaryExpression;
          if (u.operator === "-") return -Number(run(u.argument));
          return fail();
        }
        case "BinaryExpression": {
          const b = e as jsep.BinaryExpression;
          const a = run(b.left),
            c = run(b.right);
          switch (b.operator) {
            case "+":
              return Number(a) + Number(c);
            case "-":
              return Number(a) - Number(c);
            case "*":
              return Number(a) * Number(c);
            case "/":
              return validate
                ? 1
                : Number(c)
                  ? Number(a) / Number(c)
                  : fail("#DIV/0!");
            case ">":
              return a > c;
            case "<":
              return a < c;
            case "==":
              return String(a) === String(c);
            default:
              return fail();
          }
        }
        case "CallExpression": {
          const c = e as jsep.CallExpression;
          if (c.callee.type !== "Identifier") fail();
          const name = (c.callee as jsep.Identifier).name;
          if (validate && name === "IF" && c.arguments.length === 3) {
            c.arguments.map(run);
            return 1;
          }
          if (name === "IF" && c.arguments.length === 3)
            return run(c.arguments[run(c.arguments[0]) ? 1 : 2]);
          const args = c.arguments.map(run);
          if (name === "TODAY" && !args.length)
            return formatISO(new Date(), { representation: "date" });
          if (
            name === "DATE_DIFF" &&
            (args.length === 2 || (args.length === 3 && args[2] === "days"))
          )
            return differenceInCalendarDays(
              parseISO(String(args[0])),
              parseISO(String(args[1])),
            );
          if (name === "CONCAT") return args.join("");
          if (name === "SUM")
            return args.map(Number).reduce((a, b) => a + b, 0);
          return fail();
        }
        default:
          return fail();
      }
    }
    const result = run(expr);
    if (!validate && typeof result === "number" && !Number.isFinite(result))
      fail();
    if (String(result).length > 8192) fail();
    return String(result);
  }
  return compute;
}
export function validFormula(input: string) {
  try {
    parse(input)(() => 1, true);
    return true;
  } catch {
    return false;
  }
}
export function calculate(table: Sheet, items: Resource[]) {
  const sheets = new Map(
    items
      .filter((i): i is Sheet => i.kind === "table")
      .map((t) => [t.id, readSheet(t)]),
  );
  sheets.set(table.id, table);
  const cache = new Map<string, string>(),
    busy = new Set<string>();
  function cell(t: Sheet, r: Row, id: string): string {
    const key = t.id + ":" + r.id + ":" + id;
    if (busy.has(key) || busy.size > 64) fail("#CYCLE!");
    if (cache.has(key)) return cache.get(key)!;
    const fields = t.fields ?? initialFields,
      f = fields.find((v) => v.id === id);
    if (!f) fail("#REF!");
    const raw = r.cells[id] ?? "";
    if (f.type === "note") return items.find((i) => i.id === raw)?.title ?? "";
    if (!special(f)) return raw;
    busy.add(key);
    try {
      let text = "";
      if (f.type === "formula")
        text = parse(f.formula ?? "")((k) => cell(t, r, k));
      else if (f.type === "attachment") text = ids(raw)[1] ?? "";
      else {
        const link =
          f.type === "lookup" ? fields.find((v) => v.id === f.relation) : f;
        const target = sheets.get(link?.targetTable ?? "");
        if (!link || link.type !== "relation" || !target) fail("#REF!");
        const dest =
          f.type === "lookup"
            ? f.targetField!
            : (target.fields ?? initialFields)[0].id;
        text = ids(r.cells[link.id])
          .map((k) => {
            const row = target.rows.find((v) => v.id === k);
            return row ? cell(target, row, dest) || tr("未命名记录") : "#REF!";
          })
          .join("，");
      }
      if (text.length > 8192) fail();
      cache.set(key, text);
      return text;
    } finally {
      busy.delete(key);
    }
  }
  const specs = (table.fields ?? initialFields).filter(special);
  if (!specs.length) return table.rows;
  return table.rows.map((r) => {
    const cells = { ...r.cells };
    for (const f of specs)
      try {
        cells[f.id] = cell(table, r, f.id);
      } catch (e) {
        cells[f.id] =
          e instanceof Error && e.message.startsWith("#")
            ? e.message
            : "#ERROR!";
      }
    return { ...r, cells };
  });
}
