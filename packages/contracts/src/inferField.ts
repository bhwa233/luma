import type { Field } from "./index";
export function inferField(title: string, values: string[], id: string): Field {
  const a = values.filter(Boolean);
  const type = !a.length
    ? "text"
    : a.every(
          (v) =>
            /^\d{4}-\d\d-\d\d$/.test(v) &&
            !isNaN(Date.parse(v)) &&
            new Date(v).toISOString().startsWith(v),
        )
      ? "date"
      : a.every((v) => /^-?(0|[1-9]\d*)(\.\d+)?$/.test(v) && v.length < 16)
        ? "number"
        : a.every((v) => /^https?:\/\//i.test(v))
          ? "url"
          : "text";
  return { id, title, type };
}
