import { primaryField } from "@luma/contracts";
import { tr } from "./i18n";
import { readSheet } from "@luma/contracts";
import jsep from "jsep";
import type { Field, Resource, Row } from "@luma/contracts";
import {
  addDays,
  formatISO,
  differenceInCalendarDays,
  parseISO,
} from "date-fns";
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
export const functions: Record<string, string> = {
  SUM: "value, …",
  AVG: "value, …",
  MIN: "value, …",
  MAX: "value, …",
  ROUND: "value, digits",
  ABS: "value",
  IF: "test, yes, no",
  IFS: "test, value, …",
  AND: "test, …",
  OR: "test, …",
  NOT: "test",
  IFERROR: "value, fallback",
  CONCAT: "text, …",
  LEFT: "text, count",
  RIGHT: "text, count",
  LEN: "text",
  TRIM: "text",
  REPLACE: "text, search, replacement",
  TODAY: "",
  NOW: "",
  DATE_ADD: "date, days",
  DATE_DIFF: "date, date",
  YEAR: "date",
  MONTH: "date",
  ISBLANK: "value",
  ISNUMBER: "value",
  COUNT: "value, …",
  COUNTA: "value, …",
  UNIQUE: "value, …",
  JOIN: "separator, …",
};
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
            case ">=":
              return a >= c;
            case "<=":
              return a <= c;
            case "!=":
              return String(a) !== String(c);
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
          const name = (c.callee as jsep.Identifier).name.toUpperCase(),
            n = c.arguments.length;
          if (!Object.hasOwn(functions, name)) fail();
          const params = functions[name],
            minimum = params
              ? params.split(", ").filter((k) => k !== "…").length
              : 0;
          if (
            (n < minimum && !(name === "ROUND" && n === 1)) ||
            (n > minimum &&
              !params.includes("…") &&
              !(name === "DATE_DIFF" && n === 3)) ||
            (name === "IFS" && n % 2)
          )
            fail();
          if (validate) {
            c.arguments.forEach(run);
            return 1;
          }
          const at = (i: number) => run(c.arguments[i]);
          if (name === "IF") return at(at(0) ? 1 : 2);
          if (name === "IFERROR") {
            try {
              const value = at(0);
              if (typeof value === "number" && !Number.isFinite(value)) fail();
              return value;
            } catch {
              return at(1);
            }
          }
          if (name === "IFS") {
            for (let i = 0; i < n; i += 2) if (at(i)) return at(i + 1);
            return "";
          }
          const args = c.arguments.map(run);
          const [x, y, z] = args,
            str = String(x),
            count = Math.max(0, Math.floor(Number(y)));
          const ns = args.map(Number);
          switch (name) {
            case "AVG":
              return ns.reduce((a, b) => a + b, 0) / n;
            case "MIN":
              return Math.min(...ns);
            case "MAX":
              return Math.max(...ns);
            case "ROUND":
              return Number(Number(x).toFixed(Number(y ?? 0)));
            case "ABS":
              return Math.abs(Number(x));
            case "AND":
              return args.every(Boolean);
            case "OR":
              return args.some(Boolean);
            case "NOT":
              return !x;
            case "LEFT":
              return Array.from(str).slice(0, count).join("");
            case "RIGHT":
              return count ? Array.from(str).slice(-count).join("") : "";
            case "LEN":
              return Array.from(str).length;
            case "TRIM":
              return str.trim();
            case "REPLACE":
              if (!String(y) || str.length * (String(z).length + 1) > 1000000)
                fail();
              return str.replaceAll(String(y), () => String(z));
            case "NOW":
              return formatISO(new Date());
            case "DATE_ADD":
              return formatISO(addDays(parseISO(str), Number(y)), {
                representation: "date",
              });
            case "YEAR":
              return parseISO(str).getFullYear();
            case "MONTH":
              return parseISO(str).getMonth() + 1;
            case "ISBLANK":
              return x === "" || x == null;
            case "ISNUMBER":
              return x !== "" && Number.isFinite(Number(x));
            case "COUNT":
              return args.filter((v) => v !== "" && Number.isFinite(Number(v)))
                .length;
            case "COUNTA":
              return args.filter((v) => v !== "" && v != null).length;
            case "UNIQUE":
              return [...new Set(args)].join("，");
            case "JOIN":
              return args.slice(1).join(str);
          }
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
        text = parse(f.formula ?? "")((k) => {
          const v = cell(t, r, k);
          return v && fields.find((x) => x.id === k)?.type === "number"
            ? Number(v)
            : v;
        });
      else if (f.type === "attachment")
        text = ids(raw)
          .filter((_, i) => i % 2)
          .join(" · ");
      else {
        const link =
          f.type === "lookup" ? fields.find((v) => v.id === f.relation) : f;
        const target = sheets.get(link?.targetTable ?? "");
        if (!link || link.type !== "relation" || !target) fail("#REF!");
        const dest =
          f.type === "lookup" ? f.targetField! : primaryField(target).id;
        const inverse = link.inverse;
        if (
          inverse &&
          !target.fields?.some(
            (f) =>
              f.id === inverse &&
              f.type === "relation" &&
              !f.inverse &&
              f.targetTable === t.id,
          )
        )
          fail("#REF!");
        const keys = inverse
          ? target.rows
              .filter((row) => ids(row.cells[inverse]).includes(r.id))
              .map((row) => row.id)
          : ids(r.cells[link.id]);
        const values = keys.map((k) => {
          const row = target.rows.find((v) => v.id === k);
          if (!row) fail("#REF!");
          const result = cell(target, row, dest);
          return f.type === "relation" && !result ? tr("未命名记录") : result;
        });
        text =
          f.type === "lookup"
            ? aggregate(values, f.aggregate)
            : values.join("，");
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

export function aggregate(values: string[], mode = "values") {
  const filled = values.filter((v) => v !== "");
  if (mode === "count") return String(filled.length);
  if (mode === "unique") return [...new Set(filled)].join("，");
  if (mode === "values") return values.join("，");
  if (!filled.length) return mode === "sum" ? "0" : "";
  const ns = filled.map(Number);
  if (ns.some((v) => !Number.isFinite(v))) return "#VALUE!";
  const sum = ns.reduce((a, b) => a + b, 0);
  return String(
    mode === "min"
      ? Math.min(...ns)
      : mode === "max"
        ? Math.max(...ns)
        : mode === "avg"
          ? sum / ns.length
          : sum,
  );
}

export function previewFormula(input: string, row?: Row) {
  try {
    return parse(input)((k) => row?.cells[k] ?? "");
  } catch (e) {
    return e instanceof Error ? e.message : "#ERROR!";
  }
}
