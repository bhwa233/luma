import { z } from "zod";
import type { Field, TableView } from "./index";
export const chartTypes = [
  "metric",
  "column",
  "bar",
  "line",
  "area",
  "pie",
  "donut",
  "pivot",
  "pivotChart",
  "rank",
] as const;
const key = z.string().min(1).max(160);
const bucket = z.enum(["day", "week", "month", "quarter", "year"]);
export const chartSchema = z.strictObject({
  id: key,
  title: z.string().max(120),
  type: z.enum(chartTypes),
  group: key.optional(),
  split: key.optional(),
  value: key.optional(),
  aggregate: z.enum(["count", "sum", "average", "min", "max", "distinct"]),
  bucket: bucket.optional(),
  order: z.enum(["label", "asc", "desc"]).optional(),
  limit: z.number().int().min(1).max(500).optional(),
});
export const chartFilter = z.strictObject({
  field: key,
  label: z.string().max(100000),
  bucket: bucket.optional(),
});
export type Chart = z.infer<typeof chartSchema>;
export type ChartFilter = z.infer<typeof chartFilter>;
export function defaultChart(
  fields: Field[],
  type: Chart["type"] = "column",
): Chart {
  return {
    id: "overview",
    title: "",
    type,
    aggregate: "count",
    group: fields.find((f) => f.type === "choice")?.id ?? fields[0]?.id,
  };
}
export function chartsOf(view: TableView, fields: Field[]) {
  return view.charts?.length
    ? view.charts
    : view.layout === "dashboard"
      ? [
          { ...defaultChart(fields, "metric"), id: "total" },
          defaultChart(fields),
        ]
      : [defaultChart(fields)];
}
export function validateCharts(charts: Chart[], fields: Field[]) {
  if (new Set(charts.map((c) => c.id)).size !== charts.length)
    throw Error("图表编号重复");
  for (const c of charts) {
    const find = (id?: string) => fields.find((f) => f.id === id);
    if (
      [c.group, c.split, c.value].some((id) => id && !find(id)) ||
      (c.aggregate !== "count" && !c.value) ||
      (c.aggregate !== "count" &&
        c.aggregate !== "distinct" &&
        !["number", "formula", "lookup"].includes(find(c.value)?.type ?? "")) ||
      (c.type !== "metric" && !c.group) ||
      (c.bucket && find(c.group)?.type !== "date")
    )
      throw Error("请检查图表字段");
  }
}
export function dateBucket(value: string, unit?: Chart["bucket"]) {
  if (!unit || !/^\d{4}-\d\d-\d\d/.test(value)) return value;
  const date = new Date(value.slice(0, 10) + "T00:00:00Z");
  if (!Number.isFinite(+date)) return value;
  switch (unit) {
    case "week":
      date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
      return date.toISOString().slice(0, 10);
    case "year":
      return value.slice(0, 4);
    case "month":
      return value.slice(0, 7);
    case "quarter":
      return (
        value.slice(0, 4) + " Q" + (1 + Math.floor(date.getUTCMonth() / 3))
      );
    default:
      return value.slice(0, 10);
  }
}
export type ChartRow = { id: string; cells: Record<string, string> };
export function filterChartRows(rows: ChartRow[], filters: ChartFilter[]) {
  return rows.filter((r) =>
    filters.every(
      (f) => dateBucket(r.cells[f.field] ?? "", f.bucket) === f.label,
    ),
  );
}
export function aggregateChart(rows: ChartRow[], chart: Chart) {
  function measure(list: ChartRow[]) {
    if (chart.aggregate === "count") return list.length;
    const values = list
      .map((r) => r.cells[chart.value!] ?? "")
      .filter((v) => v.trim());
    if (chart.aggregate === "distinct") return new Set(values).size;
    const numbers = values.map(Number).filter(Number.isFinite);
    if (!numbers.length) return null;
    if (chart.aggregate === "min")
      return numbers.reduce((a, b) => Math.min(a, b));
    if (chart.aggregate === "max")
      return numbers.reduce((a, b) => Math.max(a, b));
    const sum = numbers.reduce((a, b) => a + b, 0);
    return chart.aggregate === "average" ? sum / numbers.length : sum;
  }
  const groups = new Map<string, ChartRow[]>();
  const series = new Map<string, ChartRow[]>();
  const by = (row: ChartRow) =>
    chart.split ? (row.cells[chart.split] ?? "") : "";
  for (const row of rows) {
    const label =
      chart.type === "metric"
        ? ""
        : dateBucket(row.cells[chart.group!] ?? "", chart.bucket);
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label)!.push(row);
    const key = by(row);
    if (!series.has(key)) series.set(key, []);
    series.get(key)!.push(row);
  }
  const data = Array.from(groups, ([label, list]) => {
    const split = new Map<string, ChartRow[]>();
    for (const r of list) {
      const k = by(r);
      if (!split.has(k)) split.set(k, []);
      split.get(k)!.push(r);
    }
    return {
      label,
      value: measure(list),
      ids: list.map((r) => r.id),
      series: Array.from(split, ([key, subset]) => ({
        key,
        value: measure(subset),
        ids: subset.map((r) => r.id),
      })),
    };
  });
  const order = chart.order ?? (chart.type === "rank" ? "desc" : "label");
  data.sort((a, b) =>
    order === "label"
      ? a.label.localeCompare(b.label, "zh-CN", { numeric: true })
      : a.value === null
        ? Number(b.value !== null)
        : b.value === null
          ? -1
          : (a.value - b.value) * (order === "asc" ? 1 : -1),
  );
  return {
    total: measure(rows),
    count: rows.length,
    groups: data.length,
    series: Array.from(series, ([key, list]) => ({
      key,
      value: measure(list),
    })),
    data: data.slice(0, chart.limit),
  };
}
