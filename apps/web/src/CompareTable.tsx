import { MasterDetailPlugin } from "@visactor/vtable-plugins";
import { ListTable } from "@visactor/react-vtable";
import type { ListTableConstructorOptions } from "@visactor/vtable";
import type { Field, Resource } from "@luma/contracts";
import { useMemo, useState } from "react";
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogDescription,
} from "./ui/dialog";
import { Switch } from "./ui/switch";
import { Picker } from "./TableControls";
import { tr } from "./i18n";
import { displayValue } from "./field-values";
import { adjacentMerge } from "./comparison";
import { gridTheme, overflowTooltip } from "./grid-theme";

export default function CompareTable({
  fields,
  rows,
  notes,
  storage,
  close,
}: {
  fields: Field[];
  rows: Record<string, string>[];
  notes: Resource[];
  storage?: string;
  close: () => void;
}) {
  const [host, mount] = useState<HTMLDivElement | null>(null);
  const [prefs, set] = useState(() => {
    const saved = storage ? localStorage.getItem(storage) : null;
    return {
      transpose: saved?.startsWith("1:") ?? false,
      merge: saved?.slice(2) ?? "",
    };
  });
  const { transpose, merge } = prefs;
  function update(next: typeof prefs) {
    set(next);
    if (storage)
      localStorage.setItem(storage, Number(next.transpose) + ":" + next.merge);
  }
  const col = fields.findIndex((f) => f.id === merge);
  const records = useMemo(
    () =>
      rows.map((r) =>
        Object.fromEntries(
          fields.map((f, i) => [
            "v" + i,
            displayValue(f, r[f.id] ?? "", notes),
          ]),
        ),
      ),
    [fields, rows, notes],
  );
  const detail = !transpose && col < 0;
  const option = useMemo<ListTableConstructorOptions | undefined>(
    () =>
      host
        ? {
            records: detail
              ? records.map((r) => ({
                  ...r,
                  children: fields.map((f, i) => ({
                    name: f.title,
                    value: r["v" + i],
                  })),
                }))
              : records,
            plugins: detail
              ? [
                  new MasterDetailPlugin({
                    detailTableOptions: () => ({
                      columns: [
                        {
                          title: tr("字段"),
                          field: "name",
                          width: 100,
                          style: { padding: [9, 8, 9, 8] },
                        },
                        {
                          title: tr("值"),
                          field: "value",
                          width: Math.max(128, host.clientWidth - 126),
                          style: {
                            padding: [9, 8, 9, 8],
                            autoWrapText: true,
                            lineClamp: 3,
                          },
                        },
                      ],
                      widthMode: "standard",
                      defaultRowHeight: "auto",
                      defaultHeaderRowHeight: 32,
                      style: {
                        height: 196,
                        margin: [6, 8, 6, 14],
                      },
                      keyboardOptions: { pasteValueToCell: false },
                      resize: { columnResizeMode: "none" },
                    }),
                  }),
                ]
              : [],
            transpose,
            theme: gridTheme(host).extends({
              scrollStyle: { visible: "always" },
            }),
            tooltip: overflowTooltip(),
            columns: fields.map((f, i) => ({
              field: "v" + i,
              title: f.title,
              width: 128,
              style: { textStick: i === col },
            })),
            customMergeCell:
              col < 0
                ? undefined
                : adjacentMerge(
                    records.map((r) => r["v" + col]),
                    col,
                    transpose,
                  ),
            frozenColCount: transpose ? 1 : 0,
            defaultColWidth: 128,
            defaultHeaderColWidth: 100,
            defaultRowHeight: 38,
            defaultHeaderRowHeight: 38,
            widthMode: "standard",
            autoFillWidth: true,
            resize: { columnResizeMode: "none" },
            keyboardOptions: { pasteValueToCell: false },
          }
        : undefined,
    [host, records, fields, col, transpose, detail],
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        style={{
          height:
            "min(85dvh, " +
            Math.min(
              680,
              Math.max(
                detail && records.length ? 510 : 300,
                144 + 38 * (transpose ? fields.length : records.length + 1),
              ),
            ) +
            "px)",
        }}
        className="sm:max-w-5xl grid-rows-[auto_auto_minmax(0,1fr)] gap-3 p-3 sm:p-5"
      >
        <div className="flex items-center gap-2 pr-7">
          <DialogTitle>{tr("对照阅读")}</DialogTitle>
          <span className="text-xs rounded bg-muted px-2 py-1">
            {tr("共 ")}
            {rows.length}
            {tr(" 条记录")}
          </span>
          <DialogDescription className="text-xs text-[var(--blue)]">
            <span className="hidden sm:inline">
              {tr("只读预览当前可见数据")}
            </span>
            <span className="sm:hidden">{tr("只读")}</span>
          </DialogDescription>
        </div>
        <div className="flex items-center gap-2 text-xs min-w-0 flex-wrap">
          <Switch
            aria-label={tr("转置")}
            checked={transpose}
            onCheckedChange={(transpose) => update({ ...prefs, transpose })}
          />
          {tr("转置")}
          <span className="ml-auto hidden sm:inline">
            {tr("合并相邻相同值")}
          </span>
          <div className="ml-auto sm:ml-0 max-w-[46vw] min-w-0 [&_button]:max-w-full">
            <Picker
              label={tr("合并相邻相同值")}
              value={col < 0 ? "" : merge}
              change={(merge) => update({ ...prefs, merge })}
              options={[
                { value: "", label: tr("不合并") },
                ...fields.map((f) => ({ label: f.title, value: f.id })),
              ]}
            />
          </div>
        </div>
        <div
          ref={mount}
          className="comparison min-w-0 min-h-0 overflow-hidden rounded-md border"
        >
          {!rows.length ? (
            <div className="grid h-full place-items-center text-muted-foreground">
              {tr("当前筛选条件下暂无可见数据")}
            </div>
          ) : (
            option && <ListTable key={JSON.stringify(prefs)} option={option} />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
