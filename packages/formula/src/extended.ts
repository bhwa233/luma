import { TZDate } from "@date-fns/tz";
import { RE2JS } from "re2js";
import { parse, format, isValid } from "date-fns";
import type { Value } from "./index";

export const extended = {
  REGEX_MATCH: "text, pattern",
  REGEX_EXTRACT: "text, pattern, …",
  REGEX_REPLACE: "text, pattern, replacement",
  DATE_PARSE: "text, …",
  DATE_FORMAT: "date, format, …",
  TIMEZONE: "date, zone",
  WEEKDAY: "date, …",
  MAP: "list, expression",
  FILTER: "list, test",
  SORT: "list, …",
  FIRST: "list",
  LAST: "list",
  FLATTEN: "list, …",
  REVERSE: "list",
  AT: "list, index",
  INCLUDES: "list, value",
  ROLLUP: "relation, field, mode",
  LOWER: "text",
  UPPER: "text",
  SPLIT: "text, separator",
  MID: "text, start, count",
  SLICE: "value, start, …",
  FIND: "text, search",
  SWITCH: "value, match, result, …",
  XOR: "test, test, …",
  COALESCE: "value, …",
  ISEMPTY: "value",
};
const patterns = new Map<string, RE2JS>();
function invalid(): never {
  throw Error("#VALUE!");
}
function parts(input: string, zone: string) {
  if (
    !/^\d{4}-\d\d-\d\d(?:T\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)?)?$/.test(
      input,
    )
  )
    invalid();
  const d = new Date(
    input.length > 10 && !/(Z|[+-]\d\d:\d\d)$/.test(input)
      ? input + "Z"
      : input,
  );
  if (
    !isValid(d) ||
    new Date(input.slice(0, 10)).toISOString().slice(0, 10) !==
      input.slice(0, 10)
  )
    invalid();
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  return (
    p.year +
    "-" +
    p.month +
    "-" +
    p.day +
    "T" +
    p.hour +
    ":" +
    p.minute +
    ":" +
    p.second
  );
}
export function extra(name: string, args: Value[]): Value {
  const [x, y, z] = args,
    s = String(x),
    t = String(y),
    list = Array.isArray(x) ? x : [x];
  switch (name) {
    case "REGEX_MATCH":
    case "REGEX_EXTRACT":
    case "REGEX_REPLACE": {
      if (t.length > 256 || s.length > 8192) invalid();
      let pat = patterns.get(t);
      if (!pat) {
        pat = RE2JS.compile(t);
        if (patterns.size >= 64) patterns.clear();
        patterns.set(t, pat);
      }
      const matcher = pat.matcher(s);
      if (name === "REGEX_MATCH") return matcher.find();
      if (name === "REGEX_EXTRACT")
        return matcher.find() ? (matcher.group(Number(z ?? 0)) ?? "") : "";
      const replacement = String(z);
      if ((s.length + 1) * (replacement.length + 1) > 262144) invalid();
      return matcher.replaceAll(() => replacement);
    }
    case "DATE_PARSE": {
      if (!y) return parts(s, "UTC").slice(0, s.length === 10 ? 10 : 19);
      if (t.length > 80) invalid();
      const d = parse(s, t, new Date(2000, 0, 1));
      if (!isValid(d)) invalid();
      return format(
        d,
        /[Hhms]/.test(t) ? "yyyy-MM-dd'T'HH:mm:ss" : "yyyy-MM-dd",
      );
    }
    case "TIMEZONE":
      return parts(s, t);
    case "DATE_FORMAT":
      if (t.length > 80) invalid();
      return format(new TZDate(parts(s, String(z ?? "UTC")) + "Z", "UTC"), t);
    case "WEEKDAY":
      return (
        new Date(parts(s, String(y ?? "UTC")).slice(0, 10)).getUTCDay() || 7
      );
    case "FIRST":
      return list[0] ?? "";
    case "LAST":
      return list.at(-1) ?? "";
    case "AT":
      return list.at(Number(y)) ?? "";
    case "INCLUDES":
      return Array.isArray(x) ? x.includes(y as string) : s.includes(t);
    case "FLATTEN":
      return args.flat();
    case "SORT":
      return [...list].sort(
        (a, b) =>
          (String(y).toLowerCase() === "desc" ? -1 : 1) *
          (typeof a === "number" && typeof b === "number"
            ? a - b
            : String(a).localeCompare(String(b), "zh-CN", { numeric: true })),
      );
    case "REVERSE":
      return [...list].reverse();
    case "SPLIT":
      return t ? s.split(t) : Array.from(s);
    case "LOWER":
      return s.toLowerCase();
    case "UPPER":
      return s.toUpperCase();
    case "MID":
      return Array.from(s)
        .slice(Math.max(0, Number(y) - 1))
        .slice(0, Math.max(0, Number(z)))
        .join("");
    case "SLICE": {
      const end = z === undefined ? undefined : Number(z);
      return Array.isArray(x)
        ? x.slice(Number(y), end)
        : Array.from(s).slice(Number(y), end).join("");
    }
    case "FIND": {
      const i = s.indexOf(t);
      return i < 0 ? 0 : Array.from(s.slice(0, i)).length + 1;
    }
    case "XOR":
      return args.filter(Boolean).length % 2 === 1;
    case "ISEMPTY":
      return x == null || x === "" || (Array.isArray(x) && !x.length);
    default:
      return invalid();
  }
}
