import { useState, useRef, useLayoutEffect, useMemo } from "react";
import { ListTable, TABLE_EVENT_TYPE } from "@visactor/vtable";
import { Plus, Table2, Search, ArrowDownUp, Filter, X } from "lucide-react";
import type { Resource, Change } from "@luma/contracts";
import { columns, states } from "./data";
import {
  gridColumns,
  gridTheme,
  headerHeight,
  rowHeight,
} from "./table-adapter";
import { Button } from "./ui/button";
type TableData = Extract<Resource, { kind: "table" }>;
type Props = {
  table: TableData;
  notes: Resource[];
  save: (t: TableData, c: Change) => void;
  open: (n: Resource) => void;
};
export default function Grid(props: Props) {
  const { table, save } = props;
  const host = useRef<HTMLDivElement>(null);
  const grid = useRef<ListTable | null>(null);
  const latest = useRef(props);
  const inserted = useRef<string>();
  const [filter, filterBy] = useState("");
  const [query, search] = useState("");
  const [mode, setMode] = useState("");
  const [sort, order] = useState(false);
  const rows = useMemo(() => {
    const visible = table.rows.filter(
      (r) =>
        (!filter || r.cells.status === filter) &&
        (r.cells.task ?? "").toLowerCase().includes(query.toLowerCase()),
    );
    if (sort)
      visible.sort((a, b) =>
        (a.cells.due || "9999").localeCompare(b.cells.due || "9999"),
      );
    // VTable mutates its records. Keep the domain rows immutable for history.
    return visible.map((r) => ({ ...r.cells, id: r.id }));
  }, [table.rows, filter, query, sort]);
  useLayoutEffect(() => {
    latest.current = props;
  });
  useLayoutEffect(() => {
    const el = host.current!;
    const instance = new ListTable(el, {
      columns: gridColumns(latest.current.notes),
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
    instance.on(TABLE_EVENT_TYPE.CLICK_CELL, ({ col, row, event }) => {
      if (row < 1) return;
      const e = event as MouseEvent;
      if (col === 4 && (e.ctrlKey || e.metaKey)) {
        const id = instance.getCellOriginRecord(col, row)?.note;
        const linked = latest.current.notes.find((n) => n.id === id);
        if (linked) latest.current.open(linked);
      } else if ([1, 2, 4].includes(col)) instance.startEditCell(col, row);
    });
    instance.on(
      TABLE_EVENT_TYPE.CHANGE_CELL_VALUE,
      ({ col, row, changedValue }) => {
        const { table, save } = latest.current;
        const id = instance.getCellOriginRecord(col, row)?.id;
        const record = table.rows.find((r) => r.id === id);
        if (!record || !columns[col]) return;
        const field = columns[col][0],
          before = record.cells[field] ?? "",
          after = String(changedValue ?? "");
        if (before === after) return;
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
      observer.disconnect();
      instance.release();
      grid.current = null;
    };
  }, []);
  useLayoutEffect(() => {
    const instance = grid.current!;
    instance.setRecords(rows);
    if (inserted.current) {
      const index = rows.findIndex((r) => r.id === inserted.current);
      inserted.current = undefined;
      if (index >= 0) {
        instance.selectCell(0, index + 1);
        instance.startEditCell(0, index + 1);
      }
    }
  }, [rows]);
  function add() {
    filterBy("");
    search("");
    order(false);
    const row = {
      id: crypto.randomUUID(),
      cells: { task: "", status: states[0] },
    };
    inserted.current = row.id;
    save(
      { ...latest.current.table, rows: [...latest.current.table.rows, row] },
      { op: "insert", row },
    );
  }
  return (
    <>
      <div className="tools">
        <Table2 />
        默认视图
        <span />
        <button
          onClick={() => setMode(mode === "筛选" ? "" : "筛选")}
          aria-pressed={!!filter}
        >
          <Filter />
          筛选
        </button>
        <button onClick={() => order(!sort)} aria-pressed={sort}>
          <ArrowDownUp />
          {sort ? "日期升序" : "排序"}
        </button>
        <button
          aria-label="搜索任务"
          onClick={() => setMode(mode === "搜索" ? "" : "搜索")}
        >
          <Search />
          搜索
        </button>
      </div>
      {(mode || query || filter) && (
        <div className="tools">
          {(mode === "筛选" || filter) && (
            <select
              aria-label="按状态筛选"
              value={filter}
              onChange={(e) => filterBy(e.target.value)}
            >
              <option value="">全部状态</option>
              {states.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          )}
          {(mode === "搜索" || query) && (
            <input
              autoFocus
              value={query}
              onChange={(e) => search(e.target.value)}
              placeholder="搜索任务"
            />
          )}
          <button
            aria-label="关闭并清除"
            onClick={() => {
              setMode("");
              search("");
              filterBy("");
            }}
          >
            <X />
          </button>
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
