import { Suspense, lazy, useState, useRef, useLayoutEffect } from "react";
import { PivotTable } from "@visactor/react-vtable";
import type {
  PivotTableConstructorOptions,
  PivotTable as Table,
  PivotChart as ChartTable,
} from "@visactor/vtable";
import type { aggregateChart } from "@luma/contracts";
import { tr } from "./i18n";
import { label, pretty } from "./Plot";
import { gridTheme } from "./grid-theme";
import { Button } from "./ui/button";

const PivotBars = lazy(() => import("./PivotBars"));
type Result = ReturnType<typeof aggregateChart>;
type Group = Result["data"][number];

export default function Pivot({
  result,
  visual,
  split,
  drill,
  groupTitle = tr("分组字段"),
}: {
  result: Result;
  visual: boolean;
  split: boolean;
  drill: (group: Group, key?: string) => void;
  groupTitle?: string;
}) {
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
  const pivotRows = page(
      result.data,
      rowPage,
      rowsTo,
      visual ? 12 : 60,
      tr("行"),
    ),
    pivotColumns = page(
      result.series,
      colPage,
      colsTo,
      visual ? 8 : 20,
      tr("列"),
    );
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const [, refreshPalette] = useState(0);
  const table = useRef<Table | ChartTable | null>(null);
  useLayoutEffect(() => {
    if (!host) return;
    const observer = new MutationObserver(() => refreshPalette((n) => n + 1));
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "data-accent"],
    });
    return () => observer.disconnect();
  }, [host]);
  const groups = pivotRows.list,
    series = split ? pivotColumns.list : [];
  const total = tr("合计");
  // Only projected aggregates enter VTable. Opaque keys keep user labels (even
  // "合计" and "__proto__") distinct from totals and from dataset object keys.
  const rowNames = groups.map((g) => label(g.label));
  const colNames = series.map((s) => label(s.key));
  const includeTotals = !visual || !split;
  if (includeTotals) colNames.push(total);
  const matrix = groups.map((g) => {
    const cells = new Map(g.series.map((s) => [s.key, s.value]));
    const row = series.map((s) => cells.get(s.key));
    if (includeTotals) row.push(g.value);
    return row;
  });
  if (!visual) {
    rowNames.push(total);
    matrix.push([...series.map((s) => s.value), result.total]);
  }
  function activate(row: number, col: number) {
    const g = groups[row];
    if (g && col >= 0 && matrix[row][col] !== undefined)
      drill(g, series[col]?.key);
  }
  const axis = (dimensionKey: string, title: string, names: string[]) => ({
    dimensionKey,
    title,
    headerFormat: (key: string) => names[Number(key.slice(1))] ?? key,
  });
  const tree = (dimensionKey: string, names: string[]) =>
    names.map((_, i) => ({ dimensionKey, value: "k" + i }));
  const dimensions = {
    rows: [{ ...axis("category", groupTitle, rowNames), width: 126 }],
    columns: [axis("segment", "", colNames)],
    rowTree: tree("category", rowNames),
    columnTree: tree("segment", colNames),
    corner: { titleOnDimension: "row" as const },
    hideIndicatorName: true,
    defaultHeaderRowHeight: 36,
    autoFillWidth: true,
    overscrollBehavior: "auto" as const,
    theme: host ? gridTheme(host) : undefined,
  };
  const records = matrix.flatMap((values, r) =>
    values.map((value, c) => ({
      category: "k" + r,
      segment: "k" + c,
      measure: value ?? null,
    })),
  );
  const option: PivotTableConstructorOptions = {
    ...dimensions,
    records,
    indicators: [
      {
        indicatorKey: "measure",
        title: total,
        width: "auto",
        minWidth: 74,
        maxWidth: 200,
        style: ({ col, row }) => ({
          textAlign: "right",
          fontWeight:
            row === rowNames.length || col === colNames.length ? 700 : 400,
        }),
      },
    ],
    // NONE avoids re-aggregating averages/distinct counts over the visible page.
    dataConfig: {
      aggregationRules: [
        {
          indicatorKey: "measure",
          field: "measure",
          aggregationType: "NONE",
          formatFun: pretty,
        },
      ],
    },
    defaultRowHeight: 36,
  };
  return (
    <div className="min-w-0">
      <div
        className="relative overflow-hidden rounded-md border border-[var(--line)]"
        ref={setHost}
        style={{
          height: Math.min(384, matrix.length * (visual ? 78 : 36) + 38),
        }}
      >
        {host && visual ? (
          <Suspense fallback={null}>
            <PivotBars
              host={host}
              result={result}
              split={split}
              dimensions={dimensions}
              records={records}
              ready={(instance) => {
                table.current = instance;
              }}
              activate={activate}
              rowNames={rowNames}
              colNames={colNames}
            />
          </Suspense>
        ) : (
          host && (
            <PivotTable
              option={option}
              onReady={(instance) => {
                table.current = instance as Table;
              }}
              onClickCell={({ row, col }) => activate(row - 1, col - 1)}
            />
          )
        )}
      </div>
      {/* Canvas has no semantic cells. Keyboard focus tracks the same native selection. */}
      <table className="sr-only">
        <thead>
          <tr>
            <th>{groupTitle}</th>
            {colNames.map((name, i) => (
              <th key={i}>{name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {matrix.map((values, r) => (
            <tr key={r}>
              <th>{rowNames[r]}</th>
              {values.map((value, c) => (
                <td key={c}>
                  {groups[r] && value !== undefined ? (
                    <button
                      type="button"
                      onFocus={() => {
                        const t = table.current;
                        if (t)
                          t.selectCell(
                            c + t.rowHeaderLevelCount,
                            r + t.columnHeaderLevelCount,
                          );
                      }}
                      onClick={() => activate(r, c)}
                    >
                      {pretty(value)}
                    </button>
                  ) : (
                    pretty(value ?? null)
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex flex-wrap justify-between gap-2">
        {pivotRows.controls}
        {split && pivotColumns.controls}
      </div>
    </div>
  );
}
