import { FieldSelect } from "./BoardSelect";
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
  pivotChart: "透视图",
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
  rows,
  initial,
  fields,
  close,
  apply,
}: {
  rows: ChartRow[];
  initial: Chart;
  fields: Field[];
  close: () => void;
  apply: (chart: Chart) => void;
}) {
  const [c, set] = useState(initial);
  const [error, warn] = useState("");
  const preview = useMemo(() => {
    try {
      validateCharts([c], fields);
      return aggregateChart(rows, c);
    } catch {
      return null;
    }
  }, [c, fields, rows]);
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
      <DialogContent className="studio chart-config max-h-[88dvh] overflow-auto [&_label]:grid [&_label]:gap-1">
        <DialogTitle>{tr("图表设置")}</DialogTitle>
        <div className="chart-columns">
          <div className="chart-fields">
            <Input
              aria-label={tr("图表标题")}
              maxLength={120}
              placeholder={tr(names[c.type])}
              value={c.title}
              onChange={(e) => patch({ title: e.target.value })}
            />
            <label>
              {tr("图表类型")}
              <FieldSelect
                value={c.type}
                change={(nextValue) =>
                  patch({
                    type: nextValue as Chart["type"],
                    group:
                      nextValue === "metric"
                        ? undefined
                        : (c.group ?? fields[0]?.id),
                    order: undefined,
                    split:
                      nextValue === "pivot" || nextValue === "pivotChart"
                        ? c.split
                        : undefined,
                  })
                }
              >
                {chartTypes.map((t) => (
                  <option key={t} value={t}>
                    {tr(names[t])}
                  </option>
                ))}
              </FieldSelect>
            </label>
            {c.type !== "metric" && (
              <>
                <label>
                  {tr("分组字段")}
                  <FieldSelect
                    value={c.group ?? ""}
                    change={(nextValue) =>
                      patch({ group: nextValue, bucket: undefined })
                    }
                  >
                    <option disabled value="" />
                    {options}
                  </FieldSelect>
                </label>
                {fields.find((f) => f.id === c.group)?.type === "date" && (
                  <label>
                    {tr("日期粒度")}
                    <FieldSelect
                      value={c.bucket ?? "day"}
                      change={(nextValue) =>
                        patch({ bucket: nextValue as Chart["bucket"] })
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
                    </FieldSelect>
                  </label>
                )}
                {(c.type === "pivot" || c.type === "pivotChart") && (
                  <label>
                    {tr("列字段")}
                    <FieldSelect
                      value={c.split ?? ""}
                      change={(nextValue) =>
                        patch({ split: nextValue || undefined })
                      }
                    >
                      <option value="">{tr("无")}</option>
                      {options}
                    </FieldSelect>
                  </label>
                )}
              </>
            )}
            <label>
              {tr("聚合方式")}
              <FieldSelect
                value={c.aggregate}
                change={(nextValue) =>
                  patch({
                    aggregate: nextValue as Chart["aggregate"],
                    value:
                      nextValue === "count"
                        ? undefined
                        : nextValue === "distinct"
                          ? fields[0].id
                          : numeric[0]?.id,
                  })
                }
              >
                {Object.entries(methods).map(([k, v]) => (
                  <option
                    key={k}
                    value={k}
                    disabled={
                      !numeric.length && !["count", "distinct"].includes(k)
                    }
                  >
                    {tr(v)}
                  </option>
                ))}
              </FieldSelect>
            </label>
            {c.aggregate !== "count" && (
              <label>
                {tr("指标字段")}
                <FieldSelect
                  value={c.value ?? ""}
                  change={(nextValue) => patch({ value: nextValue })}
                >
                  {c.aggregate === "distinct"
                    ? options
                    : numeric.map((f) => (
                        <option value={f.id} key={f.id}>
                          {f.title}
                        </option>
                      ))}
                </FieldSelect>
              </label>
            )}
            {c.type !== "metric" && (
              <>
                <label>
                  {tr("图表排序")}
                  <FieldSelect
                    value={c.order ?? (c.type === "rank" ? "desc" : "label")}
                    change={(nextValue) =>
                      patch({ order: nextValue as Chart["order"] })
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
                  </FieldSelect>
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
                        limit: e.target.value
                          ? Number(e.target.value)
                          : undefined,
                      })
                    }
                  />
                </label>
              </>
            )}
          </div>
          <section className="chart-preview" aria-label={tr("预览")}>
            <h3>{c.title || tr(names[c.type])}</h3>
            {preview ? (
              <div
                ref={(el) => {
                  if (el) el.inert = true;
                }}
              >
                <Plot
                  groupTitle={fields.find((f) => f.id === c.group)?.title}
                  chart={c}
                  result={preview}
                  drill={() => {}}
                />
              </div>
            ) : (
              <p>{tr("请检查图表字段")}</p>
            )}
          </section>
        </div>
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
  link,
  primary,
}: {
  view: TableView;
  fields: Field[];
  rows: ChartRow[];
  save: (v: TableView) => void;
  open: (id: string) => void;
  link?: (ids: string[]) => boolean;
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
    <section className="chart-canvas w-full min-w-0 py-3">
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
              data-chart={c.type}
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
                groupTitle={fields.find((f) => f.id === c.group)?.title}
                chart={c}
                result={result}
                drill={(g, key) => {
                  const filter: ChartFilter[] =
                    c.type !== "metric" && c.group
                      ? [{ field: c.group, label: g.label, bucket: c.bucket }]
                      : [];
                  if (c.split && key !== undefined)
                    filter.push({ field: c.split, label: key });
                  const ids =
                    key === undefined
                      ? g.ids
                      : g.series.find((s) => s.key === key)!.ids;
                  if (link?.(ids)) return;
                  inspect({
                    ids,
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
          rows={selected}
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
                  set([
                    ...filters,
                    ...detail.filter.filter(
                      (v) =>
                        !filters.some(
                          (f) => JSON.stringify(f) === JSON.stringify(v),
                        ),
                    ),
                  ]);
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
