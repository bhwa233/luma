import { copySheetData } from "./copySheet";
import { lazy, Suspense, useState, useContext } from "react";
import { ArrowLeftRight } from "lucide-react";
import Papa from "papaparse";
import {
  initialFields,
  assignOptionColors,
  writeSheet,
  type Field,
  type Row,
  type SheetResource,
} from "@luma/contracts";
import { Workspace } from "./References";
import { Picker } from "./TableControls";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { tr } from "./i18n";
import { downloadTable } from "./table-files";
import type { ListTable } from "@visactor/vtable";
import { displayValue, dateValue, parseValue } from "./field-values";
import { special } from "./derived";
export async function importRows(file: File): Promise<string[][]> {
  if (/\.xlsx$/i.test(file.name)) {
    const { Workbook } = await import("exceljs");
    const book = new Workbook();
    await book.xlsx.load(await file.arrayBuffer());
    const sheet = book.worksheets[0],
      rows: string[][] = [];
    sheet.eachRow((row) =>
      rows.push(
        Array.from({ length: sheet.columnCount }, (_, i) => {
          const c = row.getCell(i + 1);
          return c.value instanceof Date
            ? c.value.toISOString().slice(0, 10)
            : c.text;
        }),
      ),
    );
    return rows;
  }
  const result = Papa.parse<string[]>(await file.text(), {
    skipEmptyLines: "greedy",
    delimiter: ",",
  });
  if (result.errors.length) throw Error();
  return result.data;
}
export function inferField(title: string, values: string[]): Field {
  const a = values.filter(Boolean);
  return {
    id: crypto.randomUUID(),
    title,
    type: !a.length
      ? "text"
      : a.every((v) => dateValue(v))
        ? "date"
        : a.every((v) => /^-?(0|[1-9]\d*)(\.\d+)?$/.test(v) && v.length < 16)
          ? "number"
          : a.every((v) => /^https?:\/\//.test(v))
            ? "url"
            : "text",
  };
}
const Workbook = lazy(() => import("./Workbook"));
export function Exchange({
  grid,
  table,
  columns,
  rows,
  all,
  append,
}: {
  grid: React.RefObject<ListTable | null>;
  table: SheetResource;
  columns: Field[];
  rows: (Record<string, string> & { id: string })[];
  all: Row[];
  append: (rows: Row[], fields: Field[]) => void;
}) {
  const { save, open, items } = useContext(Workspace);
  const [workbook, setWorkbook] = useState<(string | number)[][]>();
  const [visible, toggle] = useState(false),
    [data, load] = useState<string[][]>([]),
    [mapping, map] = useState<string[]>([]),
    [newTable, create] = useState(false),
    [title, name] = useState(""),
    [message, report] = useState(""),
    [busy, lock] = useState(false);
  const fields = table.fields ?? initialFields,
    targets = fields.filter((f) => !special(f) && !f.system);
  const notes = items.filter((n) => n.kind === "note");
  async function exportFile(full: boolean, excel: boolean) {
    lock(true);
    report("");
    try {
      const list = full ? fields : columns,
        body = full ? all.map((r) => r.cells) : rows;
      const lines = [
        list.map((f) => f.title),
        ...body.map((r) =>
          list.map((f) => displayValue(f, r[f.id] ?? "", notes)),
        ),
      ];
      const base = table.title || tr("未命名");
      await downloadTable(base, lines, excel, () => {
        const instance = grid.current;
        const aligned =
          !full &&
          instance &&
          !instance.isReleased &&
          !instance.options.groupBy &&
          instance.columnHeaderLevelCount === 1 &&
          instance.colCount === columns.length &&
          instance.rowCount === lines.length &&
          columns.every((f, i) => instance.getTableIndexByField(f.id) === i) &&
          rows.every(
            (r, i) => instance.getCellOriginRecord(0, i + 1)?.id === r.id,
          );
        return aligned ? instance : null;
      });
    } catch {
      report(tr("表头或数据无效"));
    } finally {
      lock(false);
    }
  }
  function make(next: SheetResource) {
    const item = writeSheet(next, { op: "command", label: tr("导入") })[0];
    save(item, { op: "create", initial: item });
    toggle(false);
    open(item);
  }
  function duplicate(full: boolean) {
    const { parent, title, primary, views, detailMode, counters } = table;
    const newId = crypto.randomUUID();
    make({
      id: newId,
      parent,
      kind: "table",
      title: title + tr("（副本）"),
      ...copySheetData(table, newId, full),
      primary,
      views,
      detailMode,
      counters: full ? counters : undefined,
      revision: 0,
    });
  }
  function submit() {
    let line = 1;
    try {
      const out = newTable
        ? data[0].map((h, i) =>
            inferField(
              h,
              data.slice(1).map((r) => r[i]),
            ),
          )
        : mapping.map((id) => targets.find((f) => f.id === id));
      const cols = out.filter((f): f is Field => !!f);
      if (!cols.length || new Set(cols.map((f) => f.id)).size !== cols.length)
        throw Error();
      const updates = new Map<string, Field>();
      if (!newTable)
        out.forEach((field, j) => {
          if (!field || !["choice", "multi"].includes(field.type)) return;
          const options = new Set(field.options);
          for (const line of data.slice(1)) {
            const raw = line[j] ?? "";
            for (const v of field.type === "multi" ? raw.split(/[,，]/) : [raw])
              if (v.trim()) options.add(v.trim());
          }
          if (options.size === (field.options?.length ?? 0)) return;
          const updated = {
            ...field,
            options: [...options],
            optionIds: [...options].map(
              (_, i) => field.optionIds?.[i] ?? crypto.randomUUID(),
            ),
          };
          assignOptionColors(updated, field);
          updates.set(field.id, updated);
        });
      const records = data.slice(1).map((cells, i) => {
        line = i + 2;
        const row: Row = { id: crypto.randomUUID(), cells: {} };
        out.forEach((field, j) => {
          if (!field) return;
          const parsed = parseValue(
            updates.get(field.id) ?? field,
            cells[j],
            notes,
          );
          if (parsed === undefined) throw Error();
          row.cells[field.id] = parsed;
        });
        return row;
      });
      if (newTable)
        make({
          kind: "table",
          title,
          parent: table.parent,
          id: crypto.randomUUID(),
          fields: cols,
          rows: records,
          revision: 0,
        });
      else
        append(
          records,
          fields.map((f) => updates.get(f.id) ?? f),
        );
      toggle(false);
      load([]);
    } catch {
      report(tr("表头或数据无效") + " · " + line);
    }
  }
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        title={tr("导入导出")}
        aria-label={tr("导入导出")}
        onClick={() => {
          load([]);
          report("");
          toggle(true);
        }}
      >
        <ArrowLeftRight />
        <span>{tr("导入导出")}</span>
      </Button>
      {workbook && (
        <Suspense fallback={tr("加载中…")}>
          <Workbook
            title={table.title || tr("未命名")}
            data={workbook}
            close={() => setWorkbook(undefined)}
          />
        </Suspense>
      )}
      <Dialog open={visible} onOpenChange={toggle}>
        <DialogContent className="studio exchange-config sm:max-w-2xl overflow-auto max-h-[88dvh]">
          <DialogTitle>{tr("数据交换")}</DialogTitle>
          {[false, true].map((full) => (
            <div key={String(full)} className="flex gap-2 items-center">
              <span className="flex-1">
                {tr(full ? "导出全部记录" : "导出当前视图")}
              </span>
              {["CSV", "Excel"].map((fmt) => (
                <Button
                  key={fmt}
                  disabled={busy}
                  variant="outline"
                  size="sm"
                  onClick={() => exportFile(full, fmt === "Excel")}
                >
                  {fmt}
                </Button>
              ))}
            </div>
          ))}
          <Button
            disabled={busy}
            onClick={() => {
              const copy = [
                columns.map((f) => f.title),
                ...rows.map((r) =>
                  columns.map((f) => {
                    const value = displayValue(f, r[f.id] ?? "", notes);
                    return f.type === "number" &&
                      value.trim() &&
                      Number.isFinite(+value)
                      ? +value
                      : value;
                  }),
                ),
              ];
              toggle(false);
              setWorkbook(copy);
            }}
          >
            {tr("在电子表格中打开副本")}
          </Button>
          <small>
            {tr("使用当前可见行列创建本地工作簿，不回写原表，不云同步。")}
          </small>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => duplicate(false)}>
              {tr("复制表结构")}
            </Button>
            <Button variant="outline" onClick={() => duplicate(true)}>
              {tr("复制整表")}
            </Button>
          </div>
          <small>{tr("只导入首个工作表。首行为字段名。")}</small>
          <Input
            type="file"
            aria-label={tr("导入预览")}
            accept=".csv,.xlsx"
            disabled={busy}
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              load([]);
              report("");
              lock(true);
              try {
                const next = await importRows(file);
                if (
                  next.length < 2 ||
                  next[0].some((v) => !v.trim()) ||
                  new Set(next[0]).size !== next[0].length ||
                  next.some((r) => r.length !== next[0].length)
                )
                  throw Error();
                name(file.name.replace(/\.[^.]*$/, ""));
                load(next);
                const mapped = next[0].map(
                  (v) => targets.find((f) => f.title === v)?.id ?? "",
                );
                map(mapped);
                create(!mapped.every(Boolean));
              } catch {
                report(tr("表头或数据无效"));
              } finally {
                lock(false);
              }
            }}
          />
          {data.length > 1 && (
            <>
              <Picker
                label={tr("导入")}
                value={newTable ? "new" : "append"}
                options={[
                  { value: "new", label: tr("导入为新表") },
                  { value: "append", label: tr("追加到当前表") },
                ]}
                change={(v) => create(v === "new")}
              />
              <div className="exchange-preview max-h-72 overflow-auto">
                {data[0].map((h, i) => (
                  <div className="grid grid-cols-3 gap-2 py-1" key={i}>
                    <b>{h}</b>
                    <span className="truncate">{data[1][i]}</span>
                    {!newTable && (
                      <Picker
                        label={h}
                        value={mapping[i]}
                        options={[
                          { value: "", label: tr("忽略此列") },
                          ...targets.map((f) => ({
                            value: f.id,
                            label: f.title,
                          })),
                        ]}
                        change={(id) =>
                          map(mapping.map((x, k) => (i === k ? id : x)))
                        }
                      />
                    )}
                  </div>
                ))}
              </div>
              <Button onClick={submit}>
                {tr("导入")} · {data.length - 1} {tr("条记录")}
              </Button>
            </>
          )}
          {message && <span role="alert">{message}</span>}
        </DialogContent>
      </Dialog>
    </>
  );
}
