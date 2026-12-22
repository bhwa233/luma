import { tr, phrase } from "./i18n";
import { readSheet, writeSheet } from "@luma/contracts";
import { useContext } from "react";
import { Workspace } from "./References";
import { LinkedCell } from "./LinkedCell";
import { calculate, special } from "./derived";
import { Layouts } from "./Layouts";
import { RecordDetail } from "./RecordDetail";
import { project, Rules, ColumnTools, Multi } from "./GridTools";
import Papa from "papaparse";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { GripVertical, Copy, Trash2 } from "lucide-react";
import { createPortal } from "react-dom";
import { useState, useRef, useLayoutEffect, useMemo } from "react";
import { ListTable, TABLE_EVENT_TYPE } from "@visactor/vtable";
import { Plus, Search, ArrowDownUp, Filter, X } from "lucide-react";
import type { Resource, Change, Field, TableView } from "@luma/contracts";
import { DateCell } from "./DateCell";
import { parseValue, displayValue } from "./field-values";
import {
  initialFields,
  gridColumns,
  statusColors,
  gridTheme,
  headerHeight,
  rowHeight,
} from "./table-adapter";
import { Button } from "./ui/button";
import { Picker, FieldEditor, Views } from "./TableControls";
import { Input } from "./ui/input";
const defaults: TableView[] = [
  { id: "default", title: tr("默认视图"), filter: "", sort: false },
];
type Target = {
  field: Field;
  recordId?: string;
  anchor: { left: number; top: number; width: number; height: number };
};
type TableData = Extract<Resource, { kind: "table" }>;
type Props = {
  table: TableData;
  notes: Resource[];
  save: (t: TableData, c: Change) => void;
  open: (n: Resource) => void;
};
export default function Grid(props: Props) {
  const table = useMemo(() => readSheet(props.table), [props.table]);
  return (
    <SheetGrid
      {...props}
      table={table}
      save={(next, c) => props.save(...writeSheet(next, c))}
    />
  );
}
function SheetGrid(props: Props) {
  const { table, save } = props;
  const { items } = useContext(Workspace);
  const projected = useMemo(() => calculate(table, items), [table, items]);
  const [opened, showDetail] = useState<string>();
  const record = table.rows.find((r) => r.id === opened);
  const [mount] = useState(() => document.createElement("div"));
  const host = useRef<HTMLDivElement>(null);
  const grid = useRef<ListTable | null>(null);
  const latest = useRef(props);
  const inserted = useRef<string>();
  const fields = table.fields ?? initialFields;
  const views = table.views ?? defaults;
  const viewKey = "table-view:" + table.id;
  const [active, setActive] = useState(() => localStorage.getItem(viewKey));
  const view = views.find((v) => v.id === active) ?? views[0];
  const { filter, sort } = view;
  const ordered = useMemo(() => {
    const map = new Map(fields.map((f) => [f.id, f]));
    return [...new Set([...(view.order ?? []), ...map.keys()])]
      .map((k) => map.get(k))
      .filter((f): f is Field => !!f);
  }, [fields, view.order]);
  const columns = useMemo(() => {
    const shown = ordered.filter((f) => !view.hidden?.includes(f.id));
    return shown.length ? shown : [fields[0]];
  }, [ordered, view.hidden, fields]);
  const [warning, warn] = useState("");
  const [menu, rowMenu] = useState<{ id: string; top: number; left: number }>();
  const [offset, scroll] = useState(0);
  const menuRow = table.rows.find((r) => r.id === menu?.id);
  const actions = useRef({ saveView, view });
  useLayoutEffect(() => {
    actions.current = { saveView, view };
  });
  function removeField(id: string) {
    if (id === "task") return;
    const viewsNext = views.map((v) => ({
      ...v,
      group: v.group === id ? "" : v.group,
      filter: id === "status" ? "" : v.filter,
      sort: id === "due" ? false : v.sort,
      conditions: v.conditions?.filter((c) => c.field !== id),
      sorts: v.sorts?.filter((c) => c.field !== id),
      order: v.order?.filter((x) => x !== id),
      hidden: v.hidden?.filter((x) => x !== id),
    }));
    save(
      {
        ...table,
        views: viewsNext,
        fields: fields.filter((f) => f.id !== id),
        rows: table.rows.map((r) => {
          const cells = { ...r.cells };
          delete cells[id];
          return { ...r, cells };
        }),
      },
      { op: "command", label: tr("删除字段") },
    );
  }
  function rowAction(
    action: "delete" | "copy" | "move",
    id: string,
    to?: string,
  ) {
    const list = table.rows.slice(),
      from = list.findIndex((r) => r.id === id);
    if (from < 0) return;
    if (action === "delete") list.splice(from, 1);
    if (action === "copy")
      list.splice(from + 1, 0, {
        id: crypto.randomUUID(),
        cells: { ...list[from].cells },
      });
    if (action === "move") {
      const index = list.findIndex((r) => r.id === to);
      if (index < 0 || from === index) return;
      list.splice(index, 0, ...list.splice(from, 1));
      const positions = new Map(list.map((r, i) => [r.id, i]));
      const visible = rows
        .map((r) => r.id)
        .sort((x, y) => positions.get(x)! - positions.get(y)!);
      let n = 0;
      const ids = new Set(visible);
      const values = new Map(list.map((r) => [r.id, r]));
      list.splice(
        0,
        list.length,
        ...table.rows.map((r) =>
          ids.has(r.id) ? values.get(visible[n++])! : r,
        ),
      );
    }
    rowMenu(undefined);
    save(
      { ...table, rows: list },
      {
        op: "command",
        copyFrom: action === "copy" ? id : undefined,
        label: {
          delete: tr("删除记录"),
          copy: tr("复制记录"),
          move: tr("拖动记录"),
        }[action],
      },
    );
  }

  const [target, setTarget] = useState<Target>();
  const reveal = useRef(false);
  function select(id: string) {
    localStorage.setItem(viewKey, id);
    setActive(id);
    search("");
    setMode("");
    setTarget(undefined);
  }
  function saveView(after: TableView | null) {
    const before = after
      ? (views.find((v) => v.id === after.id) ?? null)
      : view;
    const next = after
      ? before
        ? views.map((v) => (v === before ? after : v))
        : [...views, after]
      : views.filter((v) => v.id !== view.id);
    save({ ...table, views: next }, { op: "view", before, after });
    if (after?.id !== view.id) select(after?.id ?? "default");
  }
  const status = fields.find((f) => f.id === "status") ?? {
    title: tr("状态"),
    options: [],
  };
  const states = status.options ?? [];
  const canSort = fields.some((f) => f.id === "due" && f.type === "date");
  function saveField(
    after: Field,
    edits: Extract<Change, { op: "field" }>["edits"],
    renames: Map<string, string>,
  ) {
    const before = fields.find((f) => f.id === after.id) ?? null;
    reveal.current = !before;
    const values = new Map(edits.map((e) => [e.recordId, e.after]));
    const nextViews = views.map((v) => {
      if (
        v.conditions?.some((c) => c.field === after.id && renames.has(c.value))
      )
        v = {
          ...v,
          conditions: v.conditions.map((c) =>
            c.field === after.id
              ? { ...c, value: renames.get(c.value) ?? c.value }
              : c,
          ),
        };
      if (after.id === "status" && v.filter) {
        const filter = renames.get(v.filter) ?? v.filter;
        if (!after.options?.includes(filter)) return { ...v, filter: "" };
        if (filter !== v.filter) return { ...v, filter };
      }
      if (after.id === "due" && after.type !== "date" && v.sort)
        return { ...v, sort: false };
      return v;
    });
    const viewChanges = nextViews.flatMap((after, i) =>
      after === views[i] ? [] : [{ before: views[i], after }],
    );
    save(
      {
        ...table,
        views: nextViews,
        rows: table.rows.map((r) =>
          values.has(r.id)
            ? { ...r, cells: { ...r.cells, [after.id]: values.get(r.id)! } }
            : r,
        ),
        fields: before
          ? fields.map((f) => (f === before ? after : f))
          : [...fields, after],
      },
      { op: "field", before, after, edits, viewChanges },
    );
    if (after.id === "status" && !after.options) setMode("");
  }
  function write(id: string, field: string, after: string) {
    const { table, save } = latest.current;
    const record = table.rows.find((r) => r.id === id);
    const before = record?.cells[field] ?? "";
    if (!record || before === after) return;
    const next = {
      ...table,
      rows: table.rows.map((r) =>
        r === record ? { ...r, cells: { ...r.cells, [field]: after } } : r,
      ),
    };
    latest.current = { ...latest.current, table: next };
    save(next, {
      op: "cell",
      recordId: id,
      fieldId: field,
      before,
      after,
      causalParents: [],
    });
  }

  const [query, search] = useState("");
  const [mode, setMode] = useState("");

  const rows = useMemo(
    () => project(projected, fields, view, props.notes, query),
    [projected, fields, view, props.notes, query],
  );
  const grouped = view.group ? new Set(rows.map((r) => r.__group)).size : 0;
  const canMove = !view.group && !view.sort && !view.sorts?.length;
  useLayoutEffect(() => {
    latest.current = props;
  });
  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    // Keep IME candidate confirmation inside the input; VTable otherwise
    // commits the pre-edit text on Enter before compositionend.
    function composing(e: KeyboardEvent) {
      if (
        (e.isComposing || e.keyCode === 229) &&
        e.target instanceof HTMLInputElement &&
        mount.contains(e.target)
      )
        e.stopImmediatePropagation();
    }
    window.addEventListener("keydown", composing, true);
    const instance = new ListTable(el, {
      columns: gridColumns(columns, latest.current.notes, mount, view.widths),
      records: [],
      groupBy: view.group ? "__group" : undefined,
      hierarchyExpandLevel: 2,
      frozenColCount: Math.min(view.frozen ?? 0, columns.length - 1),
      // Adaptive width ends active edits on delayed container resize after filtering. Use percentage widths.
      widthMode: "standard",
      defaultHeaderRowHeight: headerHeight,
      defaultRowHeight: rowHeight,
      theme: gridTheme(el),
      hover: { highlightMode: "cell" },
      editCellTrigger: ["doubleclick", "keydown"],
      keyboardOptions: {
        editCellOnEnter: true,
        moveFocusCellOnEnter: false,
        moveSelectedCellOnArrowKeys: true,
        moveFocusCellOnTab: true,
        copySelected: true,
      },
    });
    grid.current = instance;
    scroll(0);
    instance.on(TABLE_EVENT_TYPE.RESIZE_COLUMN_END, ({ col, colWidths }) => {
      const { view, saveView } = actions.current;
      if (columns[col])
        saveView({
          ...view,
          widths: { ...view.widths, [columns[col].id]: colWidths[col] },
        });
    });
    instance.on(TABLE_EVENT_TYPE.CONTEXTMENU_CELL, ({ col, row }) => {
      const id = row > 0 && instance.getCellOriginRecord(col, row)?.id;
      if (!id) return;
      const { left, top } = instance.getCellRelativeRect(col, row);
      rowMenu({ id, left, top });
    });
    function paste(e: ClipboardEvent) {
      const target = e.target as HTMLElement;
      if (
        !el?.contains(target) ||
        target.closest("[contenteditable]") ||
        (target instanceof HTMLInputElement && target.style.opacity !== "0")
      )
        return;
      const range = instance.getSelectedCellRanges()[0];
      if (!range || range.start.row < 1) return;
      const text = e.clipboardData?.getData("text/plain");
      if (!text) return;
      e.preventDefault();
      e.stopPropagation();
      const parsed = Papa.parse<string[]>(text.replace(/\r?\n$/, ""), {
        delimiter: "\t",
      });
      if (parsed.errors.length) return warn(tr("剪贴板内容格式错误"));
      const { table, notes, save } = latest.current;
      const { view } = actions.current;
      const list = table.rows.slice();
      const indexes = new Map(list.map((r, i) => [r.id, i]));
      const height = Math.max(
        parsed.data.length,
        Math.abs(range.end.row - range.start.row) + 1,
      );
      const width = Math.max(
        parsed.data[0].length,
        Math.abs(range.end.col - range.start.col) + 1,
      );
      const x = Math.min(range.start.col, range.end.col),
        y = Math.min(range.start.row, range.end.row);
      if (
        x + width > columns.length ||
        parsed.data.some((r) => r.length !== parsed.data[0].length)
      )
        return warn(tr("粘贴区域超出可见列或列数不一致"));
      for (let i = 0; i < height; i++) {
        const source = parsed.data[i % parsed.data.length];
        const id =
          y + i < instance.rowCount
            ? instance.getCellOriginRecord(0, y + i)?.id
            : undefined;
        if (!id && view.group) return warn(tr("不能跨分组标题粘贴"));
        const index = id ? indexes.get(id) : list.length;
        if (index === undefined) return;
        const record = list[index] ?? {
          id: crypto.randomUUID(),
          cells: { status: view.filter || states[0] || "" },
        };
        const cells = { ...record.cells };
        for (let j = 0; j < width; j++) {
          const f = columns[x + j];
          if (special(f)) return warn(tr("关联、附件和计算字段不支持粘贴"));
          const value = parseValue(f, source[j % source.length], notes);
          if (value === undefined)
            return warn(
              tr("第 ") +
                (i + 1) +
                tr(" 行的「") +
                f.title +
                tr("」格式不正确，未写入任何值"),
            );
          cells[f.id] = value;
        }
        list[index] = { ...record, cells };
      }
      warn("");
      save(
        { ...table, rows: list },
        { op: "command", label: tr("批量粘贴 ") + height + tr(" 行") },
      );
    }
    document.addEventListener("paste", paste, true);

    function showCell(col: number, row: number, event?: MouseEvent) {
      const field = columns[col];
      if (!field || row < 0) return false;
      const record = instance.getCellOriginRecord(col, row);
      if (row > 0) {
        if (!record?.id) return false;
        if (
          field.type === "url" &&
          (event?.ctrlKey || event?.metaKey) &&
          /^https?:\/\//i.test(record[field.id])
        ) {
          window.open(record[field.id], "_blank", "noopener,noreferrer");
          return true;
        }
        if (["text", "url", "number"].includes(field.type)) return false;
        if (["formula", "lookup"].includes(field.type)) return true;
        if (field.type === "check") {
          write(record.id, field.id, record[field.id] === "1" ? "" : "1");
          return true;
        }
        if (field.type === "note" && (event?.ctrlKey || event?.metaKey)) {
          const linked = latest.current.notes.find(
            (n) => n.id === record[field.id],
          );
          if (linked) latest.current.open(linked);
          return true;
        }
      }
      const { left, top, width, height } = instance.getCellRelativeRect(
        col,
        row,
      );
      setTarget({
        field,
        recordId: row ? record.id : undefined,
        anchor: { left, top, width, height },
      });
      return true;
    }
    instance.on(TABLE_EVENT_TYPE.CLICK_CELL, ({ col, row, event }) =>
      showCell(col, row, event as MouseEvent),
    );
    function key(e: KeyboardEvent) {
      if (
        e.key !== "Enter" ||
        e.isComposing ||
        e.target instanceof HTMLInputElement
      )
        return;
      const cell = instance.getSelectedCellRanges()[0]?.start;
      if (cell && showCell(cell.col, cell.row)) {
        e.stopPropagation();
        e.preventDefault();
      }
    }
    el.addEventListener("keydown", key, true);
    // Resize also emits scroll events without changing the visible cells.
    let left = instance.scrollLeft,
      top = instance.scrollTop;
    instance.on(TABLE_EVENT_TYPE.SCROLL, () => {
      if (left !== instance.scrollLeft || top !== instance.scrollTop) {
        setTarget(undefined);
        rowMenu(undefined);
      }
      left = instance.scrollLeft;
      top = instance.scrollTop;
      scroll(top);
    });
    instance.on(
      TABLE_EVENT_TYPE.CHANGE_CELL_VALUE,
      ({ col, row, changedValue }) => {
        const field = columns[col];
        const id = instance.getCellOriginRecord(col, row)?.id;
        if (!id || !field || special(field)) return;
        const value = parseValue(
          field,
          String(changedValue ?? ""),
          latest.current.notes,
        );
        if (value === undefined) {
          warn("「" + field.title + tr("」格式不正确，已保留原值"));
          const record = instance.getCellOriginRecord(col, row);
          record[field.id] =
            latest.current.table.rows.find((r) => r.id === id)?.cells[
              field.id
            ] ?? "";
          instance.setRecords([...instance.records]);
          return;
        }
        warn("");
        write(id, field.id, value);
      },
    );
    const observer = new MutationObserver(() =>
      instance.updateTheme(gridTheme(el)),
    );
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => {
      window.removeEventListener("keydown", composing, true);
      el.removeEventListener("keydown", key, true);
      document.removeEventListener("paste", paste, true);
      observer.disconnect();
      instance.release();
      grid.current = null;
    };
  }, [columns, view.group, view.frozen, view.widths, view.layout]);
  useLayoutEffect(() => {
    if (reveal.current) {
      grid.current?.scrollToCell({ col: columns.length - 1 });
      reveal.current = false;
    }
  }, [fields]);
  useLayoutEffect(() => {
    const instance = grid.current;
    if (!instance) return;
    instance.setRecords(rows);
    if (inserted.current) {
      let index = -1;
      for (let i = 1; i < instance.rowCount; i++)
        if (instance.getCellOriginRecord(0, i)?.id === inserted.current) {
          index = i - 1;
          break;
        }
      const id = inserted.current;
      inserted.current = undefined;
      if (index >= 0) {
        instance.selectCell(0, index + 1);
        if (["text", "number", "url"].includes(columns[0].type))
          instance.startEditCell(0, index + 1);
        else {
          const { left, top, width, height } = instance.getCellRelativeRect(
            0,
            index + 1,
          );
          setTarget({
            field: columns[0],
            recordId: id,
            anchor: { left, top, width, height },
          });
        }
      }
    }
  }, [rows, columns, view.layout]);
  function add(extra: Record<string, string> = {}) {
    search("");

    const row = {
      id: crypto.randomUUID(),
      cells: {
        task: "",
        ...(states.length ? { status: filter || states[0] } : {}),
        ...extra,
      },
    };
    if (view.layout && view.layout !== "grid") showDetail(row.id);
    else inserted.current = row.id;
    save(
      { ...latest.current.table, rows: [...latest.current.table.rows, row] },
      { op: "insert", row },
    );
  }
  return (
    <>
      {record && (
        <RecordDetail
          table={table}
          fields={fields}
          row={projected.find((r) => r.id === record.id)!}
          write={write}
          close={() => {
            showDetail(undefined);
            grid.current?.getElement().focus();
          }}
        />
      )}
      {createPortal(
        <Input
          className="absolute rounded-none border-2 px-3 focus-visible:ring-0"
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === "a") e.stopPropagation();
          }}
        />,
        mount,
      )}
      <div className="tools">
        <Views
          fields={fields}
          views={views}
          view={view}
          select={select}
          save={saveView}
        />
        <span />

        <ColumnTools
          fields={ordered}
          view={view}
          save={saveView}
          mode={table.detailMode ?? "on_demand"}
          setMode={(v) =>
            save(
              {
                ...table,
                detailMode: v as import("@luma/contracts").DetailMode,
              },
              { op: "command", label: tr("设置行详情模式") },
            )
          }
          remove={removeField}
        />
        <FieldEditor
          rows={table.rows}
          notes={props.notes}
          fields={fields}
          close={() => setTarget(undefined)}
          save={saveField}
        />
        <Button
          size="sm"
          variant="ghost"
          onClick={() => setMode(mode === tr("筛选") ? "" : tr("筛选"))}

          aria-pressed={!!filter || !!view.conditions?.length}
        >
          <Filter />
          {tr("筛选")}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => saveView({ ...view, sort: !sort })}
          disabled={!canSort}
          aria-pressed={sort}
        >
          <ArrowDownUp />
          {sort ? tr("日期升序") : tr("排序")}
        </Button>
        <Rules sort fields={fields} view={view} save={saveView} />
        <Button
          size="sm"
          variant="ghost"
          aria-label={phrase("搜索{name}", fields[0].title)}
          onClick={() => setMode(mode === tr("搜索") ? "" : tr("搜索"))}
        >
          <Search />
          {tr("搜索")}
        </Button>
      </div>
      {(mode || query || filter) && (
        <div className="tools">
          {(mode === tr("筛选") || filter) && (
            <Rules fields={fields} view={view} save={saveView} />
          )}
          {!!states.length && (mode === tr("筛选") || filter) && (
            <Picker
              label={phrase("按{name}筛选", status.title)}
              value={filter}
              options={[
                { label: phrase("全部{name}", status.title), value: "" },
                ...states.map((value, i) => ({
                  value,
                  label: value,
                  color: statusColors[i % statusColors.length],
                })),
              ]}
              change={(filter) => saveView({ ...view, filter })}
            />
          )}
          {(mode === tr("搜索") || query) && (
            <Input
              autoFocus
              className="max-w-60"
              value={query}
              onChange={(e) => search(e.target.value)}
              placeholder={phrase("搜索{name}", fields[0].title)}
            />
          )}
          <Button
            variant="ghost"
            size="icon"
            aria-label={tr("关闭并清除")}
            onClick={() => {
              setMode("");
              search("");
              if (filter || view.conditions?.length)
                saveView({ ...view, conditions: [], filter: "" });
            }}
          >
            <X />
          </Button>
        </div>
      )}
      {warning && (
        <div role="alert">
          {warning}
          <Button size="icon-xs" variant="ghost" onClick={() => warn("")}>
            <X />
          </Button>
        </div>
      )}
      <div className="scroll">
        {view.layout && view.layout !== "grid" ? (
          <Layouts
            key={view.id}
            {...{ view, rows, fields, columns, write, add }}
            notes={props.notes}
            open={showDetail}
          />
        ) : (
          <div className="sheet">
            <div className="flex">
              {!view.group && (
                <div className="relative w-9 shrink-0 overflow-hidden text-xs text-muted-foreground border-r border-border">
                  <div className="relative z-10 grid h-9 place-items-center bg-muted border-b border-border">
                    #
                  </div>
                  {rows
                    .slice(
                      Math.floor(offset / rowHeight),
                      Math.ceil((offset + window.innerHeight) / rowHeight),
                    )
                    .map((r, i) => {
                      const index = i + Math.floor(offset / rowHeight);
                      return (
                        <Button
                          key={r.id}
                          variant="ghost"
                          size="sm"
                          className="absolute w-full border-b border-border rounded-none px-0 group"
                          style={{
                            height: rowHeight,
                            top: headerHeight + index * rowHeight - offset,
                          }}
                          aria-label={tr("第 ") + (index + 1) + tr(" 行操作")}
                          draggable={canMove}
                          onDragStart={(e) =>
                            e.dataTransfer.setData(
                              "application/x-luma-row",
                              r.id,
                            )
                          }
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={(e) => {
                            e.preventDefault();
                            if (canMove)
                              rowAction(
                                "move",
                                e.dataTransfer.getData(
                                  "application/x-luma-row",
                                ),
                                r.id,
                              );
                          }}
                          onClick={() =>
                            rowMenu({
                              id: r.id,
                              top: headerHeight + index * rowHeight - offset,
                              left: -36,
                            })
                          }
                        >
                          <span className="group-hover:hidden">
                            {index + 1}
                          </span>
                          <GripVertical className="hidden group-hover:block" />
                        </Button>
                      );
                    })}
                </div>
              )}
              <div className="relative flex-1 min-w-0">
                <div
                  ref={host}
                  className="vgrid"
                  role="region"
                  aria-label={tr("任务表格，方向键选择，回车编辑")}
                  style={{
                    height:
                      headerHeight + rowHeight * (rows.length + grouped) + 1,
                  }}
                  onKeyDownCapture={(e) => {
                    if (e.nativeEvent.isComposing) e.stopPropagation();
                  }}
                />
                {menu && menuRow && (
                  <Popover
                    open
                    onOpenChange={(v) => {
                      if (!v) rowMenu(undefined);
                    }}
                  >
                    <PopoverTrigger
                      aria-label={tr("当前行")}
                      className="absolute opacity-0"
                      style={{
                        left: menu.left,
                        top: menu.top,
                        width: 36,
                        height: rowHeight,
                      }}
                    />
                    <PopoverContent align="start" className="w-44 gap-1 p-1">
                      {table.detailMode !== "off" && (
                        <Button
                          variant="ghost"
                          className="justify-start"
                          onClick={() => {
                            showDetail(menu.id);
                            rowMenu(undefined);
                          }}
                        >
                          {tr("打开详情")}
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        className="justify-start"
                        onClick={() => rowAction("copy", menu.id)}
                      >
                        <Copy />
                        {tr("复制行")}
                      </Button>
                      <Button
                        variant="ghost"
                        className="justify-start text-red-500"
                        onClick={() => rowAction("delete", menu.id)}
                      >
                        <Trash2 />
                        {tr("删除行")}
                      </Button>
                    </PopoverContent>
                  </Popover>
                )}
                {target &&
                  (target.recordId && special(target.field) ? (
                    <LinkedCell
                      key={target.recordId + target.field.id}
                      field={target.field}
                      value={
                        table.rows.find((r) => r.id === target.recordId)?.cells[
                          target.field.id
                        ] ?? ""
                      }
                      anchor={target.anchor}
                      save={(v) => write(target.recordId!, target.field.id, v)}
                      close={() => setTarget(undefined)}
                    />
                  ) : target.recordId && target.field.type === "multi" ? (
                    <Multi
                      field={target.field}
                      value={
                        table.rows.find((r) => r.id === target.recordId)?.cells[
                          target.field.id
                        ] ?? ""
                      }
                      anchor={target.anchor}
                      save={(v) => write(target.recordId!, target.field.id, v)}
                      close={() => setTarget(undefined)}
                    />
                  ) : target.recordId && target.field.type === "date" ? (
                    <DateCell
                      key={target.field.id + target.recordId}
                      label={target.field.title}
                      anchor={target.anchor}
                      value={
                        table.rows.find((r) => r.id === target.recordId)?.cells[
                          target.field.id
                        ] ?? ""
                      }
                      save={(value) =>
                        write(target.recordId!, target.field.id, value)
                      }
                      close={() => setTarget(undefined)}
                    />
                  ) : target.recordId ? (
                    <Picker
                      key={target.field.id + target.recordId}
                      label={target.field.title}
                      anchor={target.anchor}
                      close={() => setTarget(undefined)}
                      value={
                        table.rows.find((r) => r.id === target.recordId)?.cells[
                          target.field.id
                        ] ?? ""
                      }
                      options={[
                        { label: tr("清空"), value: "" },
                        ...(target.field.type === "note"
                          ? props.notes.map((n) => ({
                              value: n.id,
                              label: n.title || tr("未命名笔记"),
                            }))
                          : (target.field.options ?? []).map((value, i) => ({
                              value,
                              label: value,
                              color:
                                target.field.id === "status"
                                  ? statusColors[i % statusColors.length]
                                  : undefined,
                            }))),
                      ]}
                      change={(value) =>
                        write(target.recordId!, target.field.id, value)
                      }
                    />
                  ) : (
                    <FieldEditor
                      rows={table.rows}
                      notes={props.notes}
                      key={target.field.id}
                      field={target.field}
                      fields={fields}
                      anchor={target.anchor}
                      close={() => setTarget(undefined)}
                      save={saveField}
                    />
                  ))}
              </div>
            </div>{" "}
            {rows.length === 0 && (
              <p className="empty">
                {table.rows.length ? tr("没有符合条件的任务") : tr("暂无任务")}
              </p>
            )}
            <Button variant="ghost" className="addrow" onClick={() => add()}>
              <Plus />
              {tr("新增行")}
            </Button>
            <div className="flex flex-wrap gap-4 text-xs border-t border-border text-muted-foreground px-3 py-2 bg-muted">
              <span>
                {tr("共")} {rows.length} {tr("条记录")}
              </span>
              {!!grouped && (
                <span>
                  {grouped} {tr("个分组")}
                </span>
              )}
              {columns
                .filter((f) => ["number", "check", "choice"].includes(f.type))
                .map((f) => (
                  <span key={f.id}>
                    {f.title} ·{" "}
                    {f.type === "number"
                      ? tr("合计 ") +
                        rows.reduce(
                          (sum, r) =>
                            sum +
                            Number((r as Record<string, string>)[f.id] || 0),
                          0,
                        )
                      : f.type === "check"
                        ? tr("已勾选 ") +
                          rows.filter(
                            (r) => (r as Record<string, string>)[f.id] === "1",
                          ).length
                        : f.options
                            ?.map(
                              (o) =>
                                o +
                                " " +
                                rows.filter(
                                  (r) =>
                                    (r as Record<string, string>)[f.id] === o,
                                ).length,
                            )
                            .join(" / ")}
                  </span>
                ))}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
