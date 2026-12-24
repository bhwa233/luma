import { ListTable } from "@visactor/react-vtable";
import { TYPES, type ListTableConstructorOptions } from "@visactor/vtable";
import { aggregate } from "@luma/formula";
import { useMemo, useState, useLayoutEffect } from "react";
import { tr } from "./i18n";
import { gridTheme, overflowTooltip } from "./grid-theme";

type Row = Record<string, string>;
export default function ColumnSummary({
  field,
  title,
  rows,
  groups,
  mode,
  label,
}: {
  field: string;
  title: string;
  rows: Row[];
  groups: Map<string, Row[]>;
  mode: string;
  label: string;
}) {
  const [host, mount] = useState<HTMLDivElement | null>(null);
  const [palette, repaint] = useState(0);
  useLayoutEffect(() => {
    const observer = new MutationObserver(() => repaint((n) => n + 1));
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "data-accent"],
    });
    return () => observer.disconnect();
  }, []);
  const grouped = groups.size > 0;
  const records = useMemo(
    () =>
      grouped
        ? [...groups.values()].map((list) => ({
            name: [list[0].__group, list[0].__subgroup]
              .filter(Boolean)
              .join(" / "),
            count: list.length,
            value: aggregate(
              list.map((r) => r[field] ?? ""),
              mode,
            ),
          }))
        : rows.map((r, i) => ({
            name: String(i + 1),
            count: 1,
            value: r[field] ?? "",
          })),
    [groups, rows, field, mode, grouped],
  );
  const overall = grouped ? tr("总体") : label;
  const options = useMemo<ListTableConstructorOptions | undefined>(() => {
    if (!host) return;
    const right = { textAlign: "right" as const, padding: 6, fontSize: 13 };
    return {
      records,
      theme: gridTheme(host),
      tooltip: overflowTooltip(),
      columns: [
        {
          field: "name",
          title: grouped ? tr("分组") : tr("序号"),
          width: grouped ? 108 : 80,
          style: { padding: 6, fontSize: 13 },
        },
        ...(grouped
          ? [
              {
                field: "count",
                title: tr("记录数"),
                width: 78,
                style: right,
                headerStyle: right,
              },
            ]
          : []),
        {
          field: "value",
          title: grouped ? label : title,
          width: grouped ? 90 : 196,
          style: right,
          headerStyle: right,
        },
      ],
      aggregation: ({ field: key }) => {
        if (key === "count")
          return { aggregationType: TYPES.AggregationType.SUM };
        if (key === "name")
          return {
            aggregationType: TYPES.AggregationType.CUSTOM,
            aggregationFun: () => overall,
          };
        return {
          aggregationType: TYPES.AggregationType.CUSTOM,
          // Preserve the original row order and weight, even for unequal groups.
          aggregationFun: (_values, source) =>
            aggregate(
              grouped
                ? rows.map((r) => r[field] ?? "")
                : source.map((r) => r.value),
              mode,
            ),
        };
      },
      showAggregationWhenEmpty: true,
      bottomFrozenRowCount: 1,
      defaultRowHeight: 32,
      defaultHeaderRowHeight: 32,
      widthMode: "adaptive",
      select: { disableSelect: true },
      resize: { columnResizeMode: "none" },
      overscrollBehavior: "auto",
    };
  }, [
    host,
    palette,
    records,
    grouped,
    overall,
    label,
    title,
    rows,
    field,
    mode,
  ]);
  return (
    <>
      <div
        className="column-summary overflow-hidden rounded-md border"
        ref={mount}
        style={{ height: 32 * (Math.min(6, records.length) + 2) + 3 }}
      >
        {options && <ListTable option={options} />}
      </div>
      <table className="sr-only">
        <thead>
          <tr>
            <th>{grouped ? tr("分组") : tr("序号")}</th>
            {grouped && <th>{tr("记录数")}</th>}
            <th>{grouped ? label : title}</th>
          </tr>
        </thead>
        <tbody>
          {records.map((r, i) => (
            <tr key={i}>
              <td>{r.name}</td>
              {grouped && <td>{r.count}</td>}
              <td>{r.value}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th>{overall}</th>
            {grouped && <td>{rows.length}</td>}
            <td>
              {aggregate(
                rows.map((r) => r[field] ?? ""),
                mode,
              )}
            </td>
          </tr>
        </tfoot>
      </table>
    </>
  );
}
