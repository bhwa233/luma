import { useState } from "react";
import type { aggregateChart, Chart } from "@luma/contracts";
import { Button } from "./ui/button";
import { tr, locale } from "./i18n";
type Result = ReturnType<typeof aggregateChart>;
type Group = Result["data"][number];
const colors = [
  "var(--blue, #4474d7)",
  "#159486",
  "#de8c35",
  "#9870cf",
  "#da6079",
  "#499eca",
  "#80a347",
  "#ba774f",
];
export const pretty = (n: number | null) =>
  n === null
    ? "—"
    : new Intl.NumberFormat(locale, { maximumFractionDigits: 4 }).format(n);
export const label = (s: string) => s || tr("未填写");
export default function Plot({
  chart,
  result,
  drill,
}: {
  chart: Chart;
  result: Result;
  drill: (g: Group, key?: string) => void;
}) {
  const [active, hover] = useState<number>();
  const { data, total } = result;
  const [rowPage, rowsTo] = useState(0),
    [colPage, colsTo] = useState(0);
  function page<T>(
    list: T[],
    index: number,
    set: (n: number) => void,
    size: number,
    name: string,
  ) {
    const end = Math.max(0, Math.ceil(list.length / size) - 1);
    const pos = Math.min(index, end);
    return {
      list: list.slice(pos * size, pos * size + size),
      controls: end > 0 && (
        <div className="flex gap-2 items-center text-sm">
          <span>
            {name} {pos + 1} / {end + 1}
          </span>
          <Button
            size="sm"
            variant="outline"
            disabled={!pos}
            onClick={() => set(pos - 1)}
          >
            ‹
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={pos === end}
            onClick={() => set(pos + 1)}
          >
            ›
          </Button>
        </div>
      ),
    };
  }
  const pivotRows = page(data, rowPage, rowsTo, 60, tr("行")),
    pivotColumns = page(result.series, colPage, colsTo, 20, tr("列"));
  const focus = active === undefined ? undefined : data[active];
  const metric = chart.type === "metric";
  const pie = chart.type === "pie" || chart.type === "donut";
  const bars = chart.type === "bar" || chart.type === "rank";
  const values = data.map((g) => g.value ?? 0);
  const max = values.reduce((a, b) => Math.max(a, b), 0),
    min = values.reduce((a, b) => Math.min(a, b), 0);
  const range = max - min || 1;
  const sum = values.reduce((a, b) => a + b, 0);
  if (!data.length && metric)
    return <div className="text-4xl p-6 text-center">{pretty(total)}</div>;
  if (!data.length)
    return <p className="p-8 text-muted-foreground">{tr("暂无记录")}</p>;
  if (metric)
    return (
      <Button
        variant="ghost"
        className="h-32 w-full text-4xl tabular-nums"
        onClick={() => drill(data[0])}
      >
        {pretty(total)}
      </Button>
    );
  if (chart.type === "pivot")
    return (
      <div className="overflow-auto max-h-96">
        <div className="flex gap-2 sticky left-0">
          {pivotRows.controls}
          {pivotColumns.controls}
        </div>
        <table className="text-right min-w-full text-sm whitespace-nowrap">
          <thead className="sticky top-0 bg-background">
            <tr>
              <th />
              {chart.split &&
                pivotColumns.list.map((s) => (
                  <th key={s.key} className="px-3">
                    {label(s.key)}
                  </th>
                ))}
              <th>{tr("合计")}</th>
            </tr>
          </thead>
          <tbody>
            {pivotRows.list.map((g) => {
              const cells = new Map(g.series.map((s) => [s.key, s]));
              return (
                <tr key={g.label} className="border-t">
                  <th className="text-left">{label(g.label)}</th>
                  {chart.split &&
                    pivotColumns.list.map((s) => {
                      const c = cells.get(s.key);
                      return (
                        <td key={s.key}>
                          {c ? (
                            <Button
                              variant="ghost"
                              onClick={() => drill(g, s.key)}
                            >
                              {pretty(c.value)}
                            </Button>
                          ) : (
                            "—"
                          )}
                        </td>
                      );
                    })}
                  <td>
                    <Button variant="ghost" onClick={() => drill(g)}>
                      {pretty(g.value)}
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t">
              <th>{tr("合计")}</th>
              {chart.split &&
                pivotColumns.list.map((s) => (
                  <td key={s.key} className="px-3">
                    {pretty(s.value)}
                  </td>
                ))}
              <th>{pretty(total)}</th>
            </tr>
          </tfoot>
        </table>
      </div>
    );
  const width = Math.max(500, data.length * 62 + 70),
    zero = 215 - (180 * (0 - min)) / range;
  const x = (i: number) => 55 + ((width - 65) * (i + 0.5)) / data.length;
  const y = (v: number) => 215 - (180 * (v - min)) / range;
  const paths: string[] = [];
  data.forEach((g, i) => {
    if (g.value === null) return;
    const pt = x(i) + "," + y(g.value);
    if (!i || data[i - 1].value === null) paths.push(pt);
    else paths[paths.length - 1] += " " + pt;
  });
  let offset = 0;
  const list = (
    <div className="grid gap-1 max-h-80 overflow-auto min-w-0">
      {data.map((g, i) => (
        <Button
          variant="ghost"
          key={g.label}
          className="relative w-full justify-start min-w-0 gap-2 px-2"
          onClick={() => drill(g)}
          onMouseEnter={() => hover(i)}
          onMouseLeave={() => hover(undefined)}
        >
          {bars && (
            <span
              aria-hidden
              className="absolute h-6 rounded-sm opacity-20"
              style={{
                background: colors[0],
                left: (100 * (Math.min(0, values[i]) - min)) / range + "%",
                width: (100 * Math.abs(values[i])) / range + "%",
              }}
            />
          )}
          {chart.type === "rank" ? (
            <b className="text-muted-foreground">{i + 1}</b>
          ) : (
            <i
              className="size-2 rounded-full"
              style={{ background: colors[i % colors.length] }}
            />
          )}
          <span className="truncate">{label(g.label)}</span>
          <span className="ml-auto tabular-nums">
            {pretty(g.value)}{" "}
            {pie &&
              sum > 0 &&
              min >= 0 &&
              " · " + ((values[i] * 100) / sum).toFixed(1) + "%"}
          </span>
        </Button>
      ))}
    </div>
  );
  if (bars) return list;
  if (pie)
    return (
      <div className="flex items-center flex-wrap gap-3">
        {sum <= 0 || min < 0 ? (
          <p>{tr("占比图需要非负值，且合计大于零")}</p>
        ) : (
          <svg
            viewBox="0 0 220 220"
            className="plot-ring mx-auto"
            role="img"
            aria-label={chart.title || tr("占比")}
          >
            {data.map((g, i) => {
              const start = offset;
              const fraction = values[i] / sum;
              offset += fraction;
              if (!fraction) return null;
              const r = chart.type === "pie" ? 50 : 78;
              return (
                <circle
                  key={g.label}
                  cx="110"
                  cy="110"
                  r={r}
                  fill="none"
                  stroke={colors[i % colors.length]}
                  strokeWidth={chart.type === "pie" ? 100 : 44}
                  pathLength="1"
                  strokeDasharray={fraction + " " + (1 - fraction)}
                  strokeDashoffset={-start}
                  transform="rotate(-90 110 110)"
                  opacity={focus && active !== i ? 0.5 : 1}
                  className="cursor-pointer"
                  onClick={() => drill(g)}
                  onMouseEnter={() => hover(i)}
                  onMouseLeave={() => hover(undefined)}
                >
                  <title>{label(g.label) + " · " + pretty(g.value)}</title>
                </circle>
              );
            })}
            {chart.type === "donut" && (
              <text x="110" y="115" textAnchor="middle" fill="currentColor">
                {pretty(focus?.value ?? sum)}
              </text>
            )}
          </svg>
        )}
        <div className="flex-1 min-w-44">{list}</div>
      </div>
    );
  return (
    <div className="overflow-auto">
      <svg
        role="group"
        aria-label={chart.title || tr("图表")}
        viewBox={"0 0 " + width + " 254"}
        style={{ minWidth: width, maxHeight: 380 }}
        className="plot-series w-full"
      >
        {[0, 1, 2, 3, 4].map((i) => {
          const v = min + (range * i) / 4;
          return (
            <g key={i}>
              <line
                x1={54}
                x2={width}
                y1={y(v)}
                y2={y(v)}
                stroke="currentColor"
                opacity=".13"
              />
              <text
                x="50"
                y={y(v) + 4}
                fill="currentColor"
                fontSize="11"
                textAnchor="end"
              >
                {pretty(v)}
              </text>
            </g>
          );
        })}
        {chart.type !== "column" &&
          paths.map((p, i) => {
            const pts = p.split(" ");
            return (
              <g key={i}>
                {chart.type === "area" && (
                  <polygon
                    points={
                      pts[0].split(",")[0] +
                      "," +
                      zero +
                      " " +
                      p +
                      " " +
                      pts.at(-1)!.split(",")[0] +
                      "," +
                      zero
                    }
                    fill={colors[0]}
                    opacity=".17"
                  />
                )}
                <polyline
                  points={p}
                  stroke={colors[0]}
                  strokeWidth={3}
                  fill="none"
                />
              </g>
            );
          })}
        {data.map((g, i) => {
          const text = label(g.label),
            pos = y(values[i]);
          return (
            <g
              key={g.label}
              tabIndex={0}
              role="button"
              aria-label={text + " · " + pretty(g.value)}
              className="cursor-pointer"
              onClick={() => drill(g)}
              onKeyDown={(e) => {
                if (e.key === "Enter") drill(g);
              }}
              onMouseEnter={() => hover(i)}
              onMouseLeave={() => hover(undefined)}
            >
              <title>{text + " · " + pretty(g.value)}</title>
              <rect
                x={x(i) - 29}
                y="0"
                width="58"
                height="250"
                fill="currentColor"
                opacity={i === active ? 0.05 : 0}
              />
              {g.value !== null &&
                (chart.type === "column" ? (
                  <rect
                    x={x(i) - 19}
                    y={Math.min(pos, zero)}
                    width={38}
                    height={Math.max(1, Math.abs(pos - zero))}
                    rx="3"
                    fill={colors[0]}
                  />
                ) : (
                  <circle cx={x(i)} cy={pos} r={5} fill={colors[0]} />
                ))}
              <text
                x={x(i)}
                y={pos - 10}
                textAnchor="middle"
                fontSize="12"
                fill="currentColor"
              >
                {pretty(g.value)}
              </text>
              <text
                x={x(i)}
                y={242}
                textAnchor="middle"
                fontSize="12"
                fill="currentColor"
              >
                {text.length > 6 ? text.slice(0, 5) + "…" : text}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
