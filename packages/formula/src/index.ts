import { primaryField } from "@luma/contracts";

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
// Match literals first. A brace inside quoted text is not a field reference.
const tokens = /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\{([^{}]+)\}/g;
function refsIn(input: string, resolve: (name: string) => string) {
  return input.replace(tokens, (token, name) =>
    name === undefined ? token : resolve(name),
  );
}
export function encodeFormula(input: string, fields: Field[]) {
  return refsIn(
    input,
    (name) => "{" + (fields.find((f) => f.title === name)?.id ?? "?") + "}",
  );
}
export function displayFormula(input: string, fields: Field[]) {
  return refsIn(
    input,
    (id) => "{" + (fields.find((f) => f.id === id)?.title ?? "#REF!") + "}",
  );
}
export function dependencies(input: string) {
  const ids = new Set<string>();
  refsIn(input, (id) => {
    ids.add(id);
    return "";
  });
  return [...ids];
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
  LIST: "value, …",
  UNIQUE: "value, …",
  JOIN: "separator, …",
};
type Scalar = string | number | boolean;
export type Value = Scalar | Scalar[];
export const renderValue = (v: Value) =>
  Array.isArray(v) ? v.join("，") : String(v);
export type ValueType =
  "number" | "text" | "boolean" | "date" | "list" | "unknown";

function fail(msg = "#ERROR!"): never {
  throw Error(msg);
}
export interface Clock {
  now: string;
  today: string;
}
export function clock(date = new Date(), zone = "UTC"): Clock {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const today = ["year", "month", "day"]
    .map((key) => parts.find((p) => p.type === key)!.value)
    .join("-");
  return { now: date.toISOString(), today };
}
const compiled = new Map<string, ReturnType<typeof compile>>();
function parse(input: string) {
  let fn = compiled.get(input);
  if (!fn) {
    fn = compile(input);
    if (compiled.size >= 256) compiled.delete(compiled.keys().next().value!);
    compiled.set(input, fn);
  }
  return fn;
}
function compile(input: string) {
  if (!input.trim() || input.length > 1024) fail();
  const refs: string[] = [];
  const expr = jsep(
    refsIn(input, (s) =>
      /^[\w-]+$/.test(s) ? "_" + (refs.push(s) - 1) : fail("#REF!"),
    ),
  );
  function compute(
    read: (id: string) => Value,
    validate = false,
    time?: Clock,
  ) {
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
          if (!Object.hasOwn(functions, name)) fail("#NAME?");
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
          const flat = args.flat();
          const [x, y, z] = args,
            str = String(x),
            count = Math.max(0, Math.floor(Number(y)));
          const ns = flat.map(Number);
          switch (name) {
            case "AVG":
              return ns.reduce((a, b) => a + b, 0) / ns.length;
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
              return time?.now ?? formatISO(new Date());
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
              return flat.filter((v) => v !== "" && Number.isFinite(Number(v)))
                .length;
            case "COUNTA":
              return flat.filter((v) => v !== "" && v != null).length;
            case "LIST":
              return flat;
            case "UNIQUE":
              return [...new Set(flat)];
            case "JOIN":
              return args.slice(1).flat().join(str);
          }
          if (name === "TODAY" && !args.length)
            return (
              time?.today ?? formatISO(new Date(), { representation: "date" })
            );
          if (
            name === "DATE_DIFF" &&
            (args.length === 2 || (args.length === 3 && args[2] === "days"))
          )
            return differenceInCalendarDays(
              parseISO(String(args[0])),
              parseISO(String(args[1])),
            );
          if (name === "CONCAT") return args.join("");
          if (name === "SUM") return ns.reduce((a, b) => a + b, 0);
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
    return result;
  }
  return Object.assign(compute, { refs, expr });
}
export function validFormula(input: string) {
  try {
    parse(input)(() => 1, true);
    return true;
  } catch {
    return false;
  }
}
export function calculate(
  table: Sheet,
  items: Resource[],
  unnamed = "Untitled",
  time?: Clock,
  memo?: FormulaCache,
  types?: Map<string, Value>,
  limit?: number,
) {
  const sheets = new Map(
    items
      .filter((i): i is Sheet => i.kind === "table")
      .map((t) => [t.id, readSheet(t)]),
  );
  sheets.set(table.id, table);
  const typed = new Map<string, Value>();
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
      if (f.type === "formula") {
        const value = evaluate(
          f.formula ?? "",
          (k) => {
            const v = cell(t, r, k);
            return (
              typed.get(t.id + ":" + r.id + ":" + k) ??
              toValue(
                fields.find((x) => x.id === k),
                v,
              )
            );
          },
          time,
          memo,
        );
        typed.set(key, value);
        if (t.id === table.id) types?.set(r.id + ":" + f.id, value);
        text = renderValue(value);
      } else if (f.type === "attachment")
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
          return f.type === "relation" && !result ? unnamed : result;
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
  return (limit === undefined ? table.rows : table.rows.slice(0, limit)).map(
    (r) => {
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
    },
  );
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
    return renderValue(parse(input)((k) => row?.cells[k] ?? ""));
  } catch (e) {
    return e instanceof Error ? e.message : "#ERROR!";
  }
}

export function toValue(field: Field | undefined, raw: string): Value {
  if (field?.type === "multi") return raw ? raw.split("，") : [];
  if (field?.type === "check") return raw === "1" || raw === "true";
  return raw !== "" && field?.type === "number" ? Number(raw) : raw;
}
// Instance-local result cache. Keys include only values actually read, so
// changing an unrelated column cannot invalidate every formula in the grid.
export class FormulaCache {
  private size = 0;
  compute(
    input: string,
    read: (id: string) => Value,
    compute: (reader: (id: string) => Value) => Value,
  ) {
    const key = JSON.stringify(parse(input).refs.map((id) => read(id)));
    const bucket = this.values.get(input);
    if (bucket?.has(key)) return bucket.get(key)!;
    const value = compute(read);
    if (this.size >= 8192) {
      this.values.clear();
      this.size = 0;
    }
    if (!this.values.has(input)) this.values.set(input, new Map());
    this.values.get(input)!.set(key, value);
    this.size++;
    return value;
  }
  private values = new Map<string, Map<string, Value>>();
}
export function evaluate(
  input: string,
  read: (id: string) => Value,
  time?: Clock,
  memo?: FormulaCache,
) {
  const fn = parse(input);
  const run = (reader: typeof read) => fn(reader, false, time);
  if (memo && !/\b(?:TODAY|NOW|IF|IFS|IFERROR)\s*\(/i.test(input))
    return memo.compute(input, read, run);
  return run(read);
}
function resultType(
  node: jsep.Expression,
  refs: string[],
  fields: Map<string, Field>,
): ValueType {
  switch (node.type) {
    case "Literal": {
      const value = (node as jsep.Literal).value;
      return typeof value === "number"
        ? "number"
        : typeof value === "boolean"
          ? "boolean"
          : "text";
    }
    case "Identifier": {
      const id = refs[Number((node as jsep.Identifier).name.slice(1))];
      const f = fields.get(id);
      if (f?.type === "number" || f?.type === "date") return f.type;
      if (f?.type === "multi") return "list";
      if (f?.type === "check") return "boolean";
      return f?.type === "formula" || f?.type === "lookup" ? "unknown" : "text";
    }
    case "UnaryExpression":
      return "number";
    case "BinaryExpression": {
      const b = node as jsep.BinaryExpression;
      const sides = [b.left, b.right].map((x) => resultType(x, refs, fields));
      if (["+", "-", "*", "/"].includes(b.operator)) {
        if (sides.includes("list")) fail("#VALUE!");
        return "number";
      }
      return "boolean";
    }
    case "CallExpression": {
      const c = node as jsep.CallExpression;
      const name = (c.callee as jsep.Identifier).name.toUpperCase();
      const types = c.arguments.map((x) => resultType(x, refs, fields));
      if (
        ["DATE_ADD", "DATE_DIFF", "MONTH", "YEAR"].includes(name) &&
        ["list", "boolean", "number"].includes(types[0])
      )
        fail("#VALUE!");
      if (["IF", "IFS", "IFERROR"].includes(name)) {
        const outputs =
          name === "IF"
            ? types.slice(1)
            : name === "IFS"
              ? types.filter((_, i) => i % 2)
              : types;
        return outputs.every((t) => t === outputs[0]) ? outputs[0] : "unknown";
      }
      if (["LIST", "UNIQUE"].includes(name)) return "list";
      if (["AND", "OR", "NOT", "ISBLANK", "ISNUMBER"].includes(name))
        return "boolean";
      if (["NOW", "TODAY", "DATE_ADD"].includes(name)) return "date";
      if (["LEFT", "RIGHT", "REPLACE", "TRIM", "CONCAT", "JOIN"].includes(name))
        return "text";
      return "number";
    }
    default:
      return "unknown";
  }
}
export function inspectFormula(input: string, fields: Field[], self?: string) {
  const refs = dependencies(input);
  const byId = new Map(fields.map((f) => [f.id, f]));
  const visited = new Set<string>(),
    stack = new Set<string>(self ? [self] : []);
  function visit(id: string) {
    if (stack.has(id) || stack.size > 64) fail("#CYCLE!");
    if (visited.has(id)) return;
    const f = byId.get(id);
    if (!f) fail("#REF!");
    stack.add(id);
    if (f.type === "formula") dependencies(f.formula ?? "").forEach(visit);
    stack.delete(id);
    visited.add(id);
  }
  try {
    refs.forEach(visit);
    const fn = parse(input);
    fn(() => 1, true);
    return {
      refs,
      error: "",
      position: 0,
      type: resultType(fn.expr, fn.refs, byId),
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    const bad = refs.find((id) => id === self || !byId.has(id));
    return {
      refs,
      type: "unknown" as ValueType,
      error: msg.startsWith("#") ? msg : "#ERROR!",
      position: bad
        ? input.indexOf("{" + bad + "}")
        : Number((e as { index?: number }).index ?? 0),
    };
  }
}
