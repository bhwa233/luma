import { useMemo, useState } from "react";
import {
  type TableView,
  type Field,
  type Chart,
  type ChartFilter,
  type ChartRow,
  chartsOf,
  defaultChart,
  filterChartRows,
  aggregateChart,
  validateCharts,
  chartTypes,
} from "@luma/contracts";
import { tr } from "./i18n";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import { Input } from "./ui/input";
import Plot, { label } from "./Plot";
const names = {
  metric: "指标卡",
  column: "柱状图",
  bar: "条形图",
  line: "折线图",
  area: "面积图",
  pie: "饼图",
  donut: "环形图",
  pivot: "透视表",
  rank: "排行榜",
};
const methods = {
  count: "记录数",
  sum: "求和",
  average: "平均值",
  min: "最小值",
  max: "最大值",
  distinct: "去重计数",
};
function Settings({
  initial,
  fields,
  close,
  apply,
}: {
  initial: Chart;
  fields: Field[];
  close: () => void;
  apply: (chart: Chart) => void;
}) {
  const [c, set] = useState(initial);
  const [error, warn] = useState("");
  const patch = (p: Partial<Chart>) => set({ ...c, ...p });
  const options = fields.map((f) => (
    <option key={f.id} value={f.id}>
      {f.title}
    </option>
  ));
  const numeric = fields.filter((f) =>
    ["formula", "lookup", "number"].includes(f.type),
  );
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <DialogContent className="max-h-[88dvh] overflow-auto [&_label]:grid [&_label]:gap-1 [&_select]:rounded-lg [&_select]:border [&_select]:p-2">
        <DialogTitle>{tr("图表设置")}</DialogTitle>
        <Input
          aria-label={tr("图表标题")}
          maxLength={120}
          placeholder={tr(names[c.type])}
          value={c.title}
          onChange={(e) => patch({ title: e.target.value })}
        />
        <label>
          {tr("图表类型")}
          <select
            value={c.type}
            onChange={(e) =>
              patch({
                type: e.target.value as Chart["type"],
                order: undefined,
                split: undefined,
              })
            }
          >
            {chartTypes.map((t) => (
              <option key={t} value={t}>
                {tr(names[t])}
              </option>
            ))}
          </select>
        </label>
        {c.type !== "metric" && (
          <>
            <label>
              {tr("分组字段")}
              <select
                value={c.group ?? ""}
                onChange={(e) =>
                  patch({ group: e.target.value, bucket: undefined })
                }
              >
                <option disabled value="" />
                {options}
              </select>
            </label>
            {fields.find((f) => f.id === c.group)?.type === "date" && (
              <label>
                {tr("日期粒度")}
                <select
                  value={c.bucket ?? "day"}
                  onChange={(e) =>
                    patch({ bucket: e.target.value as Chart["bucket"] })
                  }
                >
                  {Object.entries({
                    day: "按日",
                    week: "按周",
                    month: "按月",
                    quarter: "按季度",
                    year: "按年",
                  }).map(([k, v]) => (
                    <option key={k} value={k}>
                      {tr(v)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {c.type === "pivot" && (
              <label>
                {tr("列字段")}
                <select
                  value={c.split ?? ""}
                  onChange={(e) =>
                    patch({ split: e.target.value || undefined })
                  }
                >
                  <option value="">{tr("无")}</option>
                  {options}
                </select>
              </label>
            )}
          </>
        )}
        <label>
          {tr("聚合方式")}
          <select
            value={c.aggregate}
            onChange={(e) =>
              patch({
                aggregate: e.target.value as Chart["aggregate"],
                value:
                  e.target.value === "count"
                    ? undefined
                    : e.target.value === "distinct"
                      ? fields[0].id
                      : numeric[0]?.id,
              })
            }
          >
            {Object.entries(methods).map(([k, v]) => (
              <option
                key={k}
                value={k}
                disabled={!numeric.length && !["count", "distinct"].includes(k)}
              >
                {tr(v)}
              </option>
            ))}
          </select>
        </label>
        {c.aggregate !== "count" && (
          <label>
            {tr("指标字段")}
            <select
              value={c.value ?? ""}
              onChange={(e) => patch({ value: e.target.value })}
            >
              {c.aggregate === "distinct"
                ? options
                : numeric.map((f) => (
                    <option value={f.id} key={f.id}>
                      {f.title}
                    </option>
                  ))}
            </select>
          </label>
        )}
        {c.type !== "metric" && (
          <>
            <label>
              {tr("图表排序")}
              <select
                value={c.order ?? (c.type === "rank" ? "desc" : "label")}
                onChange={(e) =>
                  patch({ order: e.target.value as Chart["order"] })
                }
              >
                {Object.entries({
                  label: "按分组",
                  asc: "指标升序",
                  desc: "指标降序",
                }).map(([k, v]) => (
                  <option key={k} value={k}>
                    {tr(v)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {tr("显示前几组")}
              <Input
                type="number"
                min={1}
                max={500}
                placeholder={tr("全部")}
                value={c.limit ?? ""}
                onChange={(e) =>
                  patch({
                    limit: e.target.value ? Number(e.target.value) : undefined,
                  })
                }
              />
            </label>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <Button
          onClick={() => {
            try {
              validateCharts([c], fields);
              if (
                c.limit !== undefined &&
                (!Number.isInteger(c.limit) || c.limit < 1 || c.limit > 500)
              )
                throw Error("请检查图表字段");
              apply(c);
            } catch {
              warn(tr("请检查图表字段"));
            }
          }}
        >
          {tr("保存图表")}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
export default function Charts({
  view,
  fields,
  rows,
  save,
  open,
  primary,
}: {
  view: TableView;
  fields: Field[];
  rows: ChartRow[];
  save: (v: TableView) => void;
  open: (id: string) => void;
  primary: Field;
}) {
  const [editing, edit] = useState<Chart>();
  const [filters, set] = useState<ChartFilter[]>([]);
  const [detail, inspect] = useState<{
    ids: string[];
    title: string;
    filter: ChartFilter[];
  }>();
  const selected = useMemo(
    () => filterChartRows(rows, filters),
    [rows, filters],
  );
  const byId = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows]);
  const dashboard = view.layout === "dashboard";
  const charts = chartsOf(view, fields);
  const locked = view.locked || view.readOnly;
  function commit(list: Chart[]) {
    save({ ...view, charts: list });
    edit(undefined);
  }
  const title = (c: Chart) =>
    c.title ||
    [
      tr(names[c.type]),
      c.type === "metric" ? "" : fields.find((f) => f.id === c.group)?.title,
      fields.find((f) => f.id === c.value)?.title,
      tr(methods[c.aggregate]),
    ]
      .filter(Boolean)
      .join(" · ");
  return (
    <section className="w-full min-w-0 py-3">
      <div className="flex items-center gap-2 flex-wrap mb-3 text-sm">
        <span>
          {tr("记录数")} · {selected.length}
        </span>
        {filters.map((f, i) => (
          <Button
            key={i}
            size="sm"
            variant="outline"
            onClick={() => set(filters.filter((v) => v !== f))}
          >
            {fields.find((v) => v.id === f.field)?.title} · {label(f.label)} ×
          </Button>
        ))}
        {filters.length > 0 && (
          <Button size="sm" variant="ghost" onClick={() => set([])}>
            {tr("清除联动")}
          </Button>
        )}
        {dashboard && !locked && (
          <Button
            className="ml-auto"
            size="sm"
            variant="outline"
            disabled={charts.length >= 20}
            onClick={() =>
              edit({ ...defaultChart(fields), id: crypto.randomUUID() })
            }
          >
            {tr("添加图表")}
          </Button>
        )}
      </div>
      <div
        className={
          "grid gap-4 grid-cols-[minmax(0,1fr)] " +
          (dashboard ? "lg:grid-cols-2" : "")
        }
      >
        {(dashboard ? charts : charts.slice(0, 1)).map((c) => {
          const result = aggregateChart(selected, c);
          return (
            <article
              key={c.id}
              className="rounded-xl border p-4 min-w-0"
              aria-label={title(c)}
            >
              <header className="flex gap-1 items-center mb-3">
                <h3 className="font-semibold flex-1 truncate">{title(c)}</h3>
                {!locked && (
                  <Button size="sm" variant="ghost" onClick={() => edit(c)}>
                    {tr("图表设置")}
                  </Button>
                )}
                {dashboard && charts.length > 1 && !locked && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => commit(charts.filter((v) => v.id !== c.id))}
                  >
                    {tr("移除图表")}
                  </Button>
                )}
              </header>
              <Plot
                chart={c}
                result={result}
                drill={(g, key) => {
                  const filter: ChartFilter[] =
                    c.type !== "metric" && c.group
                      ? [{ field: c.group, label: g.label, bucket: c.bucket }]
                      : [];
                  if (c.split && key !== undefined)
                    filter.push({ field: c.split, label: key });
                  inspect({
                    ids:
                      key === undefined
                        ? g.ids
                        : g.series.find((s) => s.key === key)!.ids,
                    title: [
                      title(c),
                      ...filter.map((f) => label(f.label)),
                    ].join(" · "),
                    filter,
                  });
                }}
              />
              {result.groups > result.data.length && (
                <small>
                  {result.data.length} / {result.groups} {tr("组")}
                </small>
              )}
            </article>
          );
        })}
      </div>
      {editing && (
        <Settings
          initial={editing}
          fields={fields}
          close={() => edit(undefined)}
          apply={(c) =>
            commit(
              charts.some((v) => v.id === c.id)
                ? charts.map((v) => (v.id === c.id ? c : v))
                : [...charts, c],
            )
          }
        />
      )}
      {detail && (
        <Dialog
          open
          onOpenChange={(v) => {
            if (!v) inspect(undefined);
          }}
        >
          <DialogContent className="max-h-[80dvh] sm:max-w-2xl overflow-auto">
            <DialogTitle>
              {detail.title} · {detail.ids.length}
            </DialogTitle>
            {dashboard && detail.filter.length > 0 && (
              <Button
                onClick={() => {
                  set([...filters, ...detail.filter]);
                  inspect(undefined);
                }}
              >
                {tr("联动筛选")}
              </Button>
            )}
            <div className="grid gap-1 min-w-0">
              {detail.ids.map((id) => (
                <Button
                  key={id}
                  variant="ghost"
                  className="justify-start truncate"
                  onClick={() => {
                    inspect(undefined);
                    open(id);
                  }}
                >
                  {byId.get(id)?.cells[primary.id] || tr("未命名记录")}
                </Button>
              ))}
            </div>
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}
