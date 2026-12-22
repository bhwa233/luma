import { createPortal } from "react-dom";
import { useState, useRef, useLayoutEffect, useMemo } from "react";
import { ListTable, TABLE_EVENT_TYPE } from "@visactor/vtable";
import { Plus, Search, ArrowDownUp, Filter, X } from "lucide-react";
import type { Resource, Change, Field, TableView } from "@luma/contracts";
import { DateCell } from "./DateCell";
import { displayValue } from "./field-values";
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
  { id: "default", title: "默认视图", filter: "", sort: false },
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
  const { table, save } = props;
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
  const status = fields.find((f) => f.id === "status")!;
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

  const rows = useMemo(() => {
    const visible = table.rows.filter(
      (r) =>
        (!filter || r.cells.status === filter) &&
        displayValue(fields[0], r.cells.task ?? "", props.notes)
          .toLowerCase()
          .includes(query.toLowerCase()),
    );
    if (sort)
      visible.sort((a, b) =>
        (a.cells.due || "9999").localeCompare(b.cells.due || "9999"),
      );
    // VTable mutates its records. Keep the domain rows immutable for history.
    return visible.map((r) => ({ ...r.cells, id: r.id }));
  }, [table.rows, filter, query, sort, fields, props.notes]);
  useLayoutEffect(() => {
    latest.current = props;
  });
  useLayoutEffect(() => {
    const el = host.current!;
    const instance = new ListTable(el, {
      columns: gridColumns(fields, latest.current.notes, mount),
      records: [],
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

    function showCell(col: number, row: number, event?: MouseEvent) {
      const field = (latest.current.table.fields ?? initialFields)[col];
      if (!field || row < 0) return false;
      const record = instance.getCellOriginRecord(col, row);
      if (row > 0) {
        if (!record || field.type === "text") return false;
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
      if (left !== instance.scrollLeft || top !== instance.scrollTop)
        setTarget(undefined);
      left = instance.scrollLeft;
      top = instance.scrollTop;
    });
    instance.on(
      TABLE_EVENT_TYPE.CHANGE_CELL_VALUE,
      ({ col, row, changedValue }) => {
        const field = (latest.current.table.fields ?? initialFields)[col];
        const id = instance.getCellOriginRecord(col, row)?.id;
        if (id && field) write(id, field.id, String(changedValue ?? ""));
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
      el.removeEventListener("keydown", key, true);
      observer.disconnect();
      instance.release();
      grid.current = null;
    };
  }, [fields]);
  useLayoutEffect(() => {
    if (reveal.current) {
      grid.current!.scrollToCell({ col: fields.length - 1 });
      reveal.current = false;
    }
  }, [fields]);
  useLayoutEffect(() => {
    const instance = grid.current!;
    instance.setRecords(rows);
    if (inserted.current) {
      const index = rows.findIndex((r) => r.id === inserted.current);
      inserted.current = undefined;
      if (index >= 0) {
        instance.selectCell(0, index + 1);
        if (fields[0].type === "text") instance.startEditCell(0, index + 1);
        else {
          const { left, top, width, height } = instance.getCellRelativeRect(
            0,
            index + 1,
          );
          setTarget({
            field: fields[0],
            recordId: rows[index].id,
            anchor: { left, top, width, height },
          });
        }
      }
    }
  }, [rows, fields]);
  function add() {
    search("");

    const row = {
      id: crypto.randomUUID(),
      cells: { task: "", status: filter || states[0] || "" },
    };
    inserted.current = row.id;
    save(
      { ...latest.current.table, rows: [...latest.current.table.rows, row] },
      { op: "insert", row },
    );
  }
  return (
    <>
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
        <Views views={views} view={view} select={select} save={saveView} />
        <span />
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
          onClick={() => setMode(mode === "筛选" ? "" : "筛选")}
          disabled={!states.length}
          aria-pressed={!!filter}
        >
          <Filter />
          筛选
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => saveView({ ...view, sort: !sort })}
          disabled={!canSort}
          aria-pressed={sort}
        >
          <ArrowDownUp />
          {sort ? "日期升序" : "排序"}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          aria-label={`搜索${fields[0].title}`}
          onClick={() => setMode(mode === "搜索" ? "" : "搜索")}
        >
          <Search />
          搜索
        </Button>
      </div>
      {(mode || query || filter) && (
        <div className="tools">
          {(mode === "筛选" || filter) && (
            <Picker
              label={`按${status.title}筛选`}
              value={filter}
              options={[
                { label: `全部${status.title}`, value: "" },
                ...states.map((value, i) => ({
                  value,
                  label: value,
                  color: statusColors[i % statusColors.length],
                })),
              ]}
              change={(filter) => saveView({ ...view, filter })}
            />
          )}
          {(mode === "搜索" || query) && (
            <Input
              autoFocus
              className="max-w-60"
              value={query}
              onChange={(e) => search(e.target.value)}
              placeholder={`搜索${fields[0].title}`}
            />
          )}
          <Button
            variant="ghost"
            size="icon"
            aria-label="关闭并清除"
            onClick={() => {
              setMode("");
              search("");
              if (filter) saveView({ ...view, filter: "" });
            }}
          >
            <X />
          </Button>
        </div>
      )}
      <div className="scroll">
        <div className="sheet">
          <div
            ref={host}
            className="vgrid"
            role="region"
            aria-label="任务表格，方向键选择，回车编辑"
            style={{ height: headerHeight + rowHeight * rows.length + 1 }}
            onKeyDownCapture={(e) => {
              if (e.nativeEvent.isComposing) e.stopPropagation();
            }}
          />
          {target &&
            (target.recordId && target.field.type === "date" ? (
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
                  { label: "清空", value: "" },
                  ...(target.field.type === "note"
                    ? props.notes.map((n) => ({
                        value: n.id,
                        label: n.title || "未命名笔记",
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
          {rows.length === 0 && (
            <p className="empty">
              {table.rows.length ? "没有符合条件的任务" : "暂无任务"}
            </p>
          )}
          <Button variant="ghost" className="addrow" onClick={add}>
            <Plus />
            新增行
          </Button>
        </div>
      </div>
    </>
  );
}
