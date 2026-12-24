import { TYPES } from "@visactor/vtable";
import { PivotChart, registerChartModule } from "@visactor/react-vtable";
import type {
  PivotChart as Table,
  PivotChartConstructorOptions,
} from "@visactor/vtable";
import { VChart } from "@visactor/vchart/esm/core";
import { registerBarChart } from "@visactor/vchart/esm/chart/bar";
import {
  registerCartesianBandAxis,
  registerCartesianLinearAxis,
} from "@visactor/vchart/esm/component/axis/cartesian";
import { registerLabel } from "@visactor/vchart/esm/component/label";
import type { aggregateChart } from "@luma/contracts";
import { useRef } from "react";
import { pretty } from "./Plot";
import { locale } from "./i18n";

const compact = new Intl.NumberFormat(locale, {
  notation: "compact",
  maximumFractionDigits: 1,
});
function barLabel(v: string, datum?: { empty?: boolean }) {
  if (datum?.empty) return "—";
  const n = Number(v),
    full = pretty(n);
  return full.length > 6 ? compact.format(n) : full;
}

VChart.useRegisters([
  registerBarChart,
  registerCartesianBandAxis,
  registerCartesianLinearAxis,
  registerLabel,
]);
registerChartModule("luma-bars", VChart);

export default function PivotBars({
  host,
  result,
  split,
  dimensions,
  records,
  ready,
  activate,
  rowNames,
  colNames,
}: {
  host: HTMLElement;
  result: ReturnType<typeof aggregateChart>;
  split: boolean;
  dimensions: PivotChartConstructorOptions;
  records: { category: string; segment: string; measure: number | null }[];
  ready: (t: Table) => void;
  activate: (row: number, col: number) => void;
  rowNames: string[];
  colNames: string[];
}) {
  const ref = useRef<Table | null>(null);
  const style = getComputedStyle(host);
  const color = (key: string) => style.getPropertyValue("--" + key).trim();
  // Keep the same zero and scale across every page of the filtered query.
  let min = 0,
    max = 0;
  for (const group of result.data)
    for (const item of split ? group.series : [group]) {
      if (item.value !== null) {
        min = Math.min(min, item.value);
        max = Math.max(max, item.value);
      }
    }
  if (!min && !max) max = 1;
  // Leave space for labels at the zero baseline on one-sided axes.
  if (min === 0) min = -max * 0.16;
  if (max === 0) max = -min * 0.16;
  const axes = [
    { orient: "left" as const, visible: false, min, max, nice: false },
    { orient: "bottom" as const, visible: false },
  ];
  const option: PivotChartConstructorOptions = {
    ...dimensions,
    // Vertical bars require row indicators. Hiding the indicator removes
    // the header path VTable 1.26.9 needs to resolve each chart spec.
    indicatorsAsCol: false,
    hideIndicatorName: false,
    defaultRowHeight: 78,
    axes,
    indicators: [
      {
        indicatorKey: "measure",
        title: "",
        width: 136,
        cellType: "chart",
        chartModule: "luma-bars",
        noDataRenderNothing: true,
        style: { padding: [6, 8, 6, 8] },
        chartSpec: {
          type: "bar",
          xField: "band",
          yField: "measure",
          data: { id: "source" },
          background: "transparent",
          padding: 0,
          axes,
          animation: false,
          stack: false,
          tooltip: { visible: false },
          barWidth: 22,
          bar: {
            style: { fill: color("muted") },
            state: {
              hover: { fill: color("blue") },
              selected: { fill: color("blue") },
            },
          },
          label: {
            visible: true,
            position: "right",
            style: { fill: color("ink"), fontSize: 12, stroke: false },
            formatMethod: barLabel,
          },
        },
      },
    ],
  };
  function cell(col: number, row: number, hover = false) {
    const t = ref.current;
    if (!t || t.isHeader(col, row)) return;
    const r = row - t.columnHeaderLevelCount,
      c = col - t.rowHeaderLevelCount;
    if (!hover) return activate(r, c);
    const value = records[r * colNames.length + c]?.measure;
    if (value != null)
      t.showTooltip(col, row, {
        style: { bgColor: color("bar"), color: color("ink") },
        content: [rowNames[r], colNames[c], pretty(value)].join(" · "),
        referencePosition: {
          rect: t.getCellRelativeRect(col, row),
          placement: TYPES.Placement.top,
        },
      });
  }
  return (
    <PivotChart
      option={option}
      // Empty labels use a zero-height bar. Drill-down uses the original matrix.
      records={records.map((v) => ({
        ...v,
        measure: v.measure ?? 0,
        empty: v.measure === null,
        band: "value",
      }))}
      onReady={(t) => {
        ref.current = t as Table;
        ready(t as Table);
      }}
      onClickCell={({ row, col }) => cell(col, row)}
      onMouseEnterCell={({ row, col }) => cell(col, row, true)}
    />
  );
}
