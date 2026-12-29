import { capturePositions, placeRows } from "./held-rows";
import { bindGridViewport } from "./grid-viewport";
import { bindQuickInsert, pasteExpansion } from "./grid-insert";
import { additionalTextFields, insertFieldOrder } from "@luma/contracts";
import { overflowTooltip } from "./grid-theme";
import { gridMedia } from "./grid-media";
import { bindHeaderHighlight } from "./grid-highlights";
import { SearchComponent } from "@visactor/vtable-search";
import { measureGrid, headerGroups, type GridGeometry } from "./grid-layout";
import { PageFind, activeDialog, findShortcut } from "./PageFind";
import { ConfirmChange } from "./ConfirmChange";
import {
  columnWidths,
  selectedColumns,
  bindSizing,
  type WidthAction,
} from "./column-widths";
import { WidthDialog, widthMenu, type SizeTarget } from "./ColumnSizing";
import { TransferRecords } from "./TransferRecords";
import { RefreshCw, TableCellsSplit } from "lucide-react";
import { frozenColumns } from "@luma/contracts";
import RangeTools, { type RangeTarget } from "./RangeTools";
import { useEffect, lazy as lazyView, Suspense as ViewLoader } from "react";
const ColumnSummary = lazyView(() => import("./ColumnSummary"));
const CompareTable = lazyView(() => import("./CompareTable"));
const MapView = lazyView(() => import("./MapView"));
const Timeline = lazyView(() => import("./Timeline"));
const Charts = lazyView(() => import("./Charts"));
import { RequiredRecord, checkNewRow } from "./FieldRules";
import type { Row } from "@luma/contracts";
import { TreeGutter } from "./TreeGutter";
import {
  hierarchy,
  treeEnabled,
  treeStats,
  setParent,
  removeRows,
} from "@luma/contracts";
import { IndentIncrease, IndentDecrease, CornerDownRight } from "lucide-react";
import { format } from "date-fns";
import { RecordTemplates } from "./RecordTemplates";
import { recordFromTemplate } from "@luma/contracts";
import type { Intent } from "./ai-client";
import { ViewStyle } from "./ViewStyle";
import { RichCell } from "./RichFields";
const FormStudio = lazyView(() =>
  import("./FormStudio").then((m) => ({ default: m.FormStudio })),
);
const Recycle = lazyView(() =>
  import("./Recycle").then((m) => ({ default: m.Recycle })),
);
import { FormulaCache } from "@luma/formula";
import { prefix } from "./spaces";
const Exchange = lazyView(() =>
  import("./Exchange").then((m) => ({ default: m.Exchange })),
);
const Automation = lazyView(() =>
  import("./Automation").then((m) => ({ default: m.Automation })),
);
import { tr, phrase } from "./i18n";
import {
  duplicateFields,
  duplicateRecords,
  removeFields,
  primaryField,
  fieldUsers,
  readSheet,
  writeSheet,
} from "@luma/contracts";
import { useContext } from "react";
import { Workspace } from "./workspace-context";
import { LinkedCell } from "./LinkedCell";
import { calculate, special, aggregate } from "./derived";
import { Layouts } from "./Layouts";
const RecordDetail = lazyView(() =>
  import("./RecordDetail").then((m) => ({ default: m.RecordDetail })),
);
import { ChoicePicker } from "./ChoicePicker";
import { project, Rules, ColumnTools } from "./GridTools";
import Papa from "papaparse";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Surface } from "./ui/surface";
import { groupTags } from "./grid-tags";
import { isStatus } from "@luma/contracts";
import { optionColor } from "./optionColors";
import { GridMenu } from "./GridMenu";
import {
  GripVertical,
  Copy,
  Trash2,
  Square,
  SquareCheck,
  Pencil,
  Layers,
  PanelLeftClose,
  PanelRightClose,
  PanelTopClose,
  PanelBottomClose,
  SquareArrowOutUpRight,
} from "lucide-react";
import { createPortal } from "react-dom";
import { useState, useRef, useLayoutEffect, useMemo } from "react";
import { useLink, revealLinked } from "./link-runtime";
import { useCanvasGrid, GridGutter } from "./CanvasGrid";
import { TABLE_EVENT_TYPE, TYPES, type ListTable } from "@visactor/vtable";
import { Plus, Search, ArrowDownUp, ArrowUp, ArrowDown, Filter, X } from "lucide-react";
import type { Resource, Change, Field, TableView } from "@luma/contracts";
import { DateCell } from "./DateCell";
import { parseValue, displayValue } from "./field-values";
import {
  initialFields,
  gridColumns,
  conditionalStyle,
  headerHeight,
  rowHeight as defaultHeight,
} from "./table-adapter";
import { Button } from "./ui/button";
import { Picker, FieldEditor, Views } from "./TableControls";
import { Input } from "./ui/input";
// Group headers and collapsed children change the mapping from records to rows.
function recordCell(grid: ListTable, id: string, field: string) {
  if (!grid.options.groupBy) {
    const cell = grid.getCellAddress({ id }, field);
    if (
      cell?.row >= grid.columnHeaderLevelCount &&
      grid.getCellOriginRecord(cell.col, cell.row)?.id === id
    )
      return cell;
    return;
  }
  const col = grid.getTableIndexByField(field);
  if (col < 0) return;
  for (let row = grid.columnHeaderLevelCount; row < grid.rowCount; row++)
    if (grid.getCellOriginRecord(col, row)?.id === id) return { col, row };
}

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
  requiredKey?: string;
  onContext?: (value: Intent) => void;
  embedded?: {
    linkId?: string;
    picker: React.ReactNode;
    view: TableView;
    save: (view: TableView) => void;
  };
  table: TableData;
  notes: Resource[];
  save: (t: TableData, c: Change) => void;
  open: (n: Resource) => void;
};
export default function Grid(props: Props) {
  const table = useMemo(() => readSheet(props.table), [props.table]);
  return (
    <Surface.Provider value="grid">
      <SheetGrid
        {...props}
        table={table}
        save={(next, c) => props.save(...writeSheet(next, c))}
      />
    </Surface.Provider>
  );
}
function SheetGrid(props: Props) {
  const { table } = props;
  const workspace = useContext(Workspace);
  const { items, guest } = workspace;
  const schema = !guest || guest === "full";
  const cache = useMemo(() => new FormulaCache(), [table.id]);
  const projected = useMemo(
    () => calculate(table, items, cache),
    [table, items, cache],
  );
  const [opened, showDetail] = useState<string>();
  useLayoutEffect(() => {
    if (guest) return;
    function consume() {
      const key = prefix + "reminder-row:" + table.id;
      const row = sessionStorage.getItem(key);
      if (row && !props.embedded) {
        showDetail(row);
        sessionStorage.removeItem(key);
      }
    }
    consume();
    window.addEventListener("luma-record", consume);
    return () => window.removeEventListener("luma-record", consume);
  }, [table.id, props.embedded, guest]);
  const record = table.rows.find((r) => r.id === opened);
  const [mount] = useState(() => document.createElement("div"));

  const latest = useRef(props);
  const inserted = useRef<string>();
  const fields = table.fields ?? initialFields;
  const views = table.views ?? defaults;
  const viewKey = prefix + "table-view:" + table.id;
  const [active, setActive] = useState(() =>
    guest ? null : localStorage.getItem(viewKey),
  );
  const view =
    props.embedded?.view ?? views.find((v) => v.id === active) ?? views[0];
  const phoneMedia = useMemo(
    () => matchMedia("(max-width:760px) and (pointer:coarse)"),
    [],
  );
  const [phone, setPhone] = useState(phoneMedia.matches);
  useEffect(() => {
    const update = () => setPhone(phoneMedia.matches);
    phoneMedia.addEventListener("change", update);
    update();
    return () => phoneMedia.removeEventListener("change", update);
  }, [phoneMedia]);
  useEffect(() => {
    if (guest || props.embedded) return;
    const follow = () => {
      const id = views.find(
        (v) =>
          location.hash ===
          "#" + table.id + "/view/" + encodeURIComponent(v.id),
      )?.id;
      if (id && id !== view.id) select(id);
    };
    follow();
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, [table.id, guest, props.embedded, views, view.id]);
  const [mobileList, setMobileList] = useState(true);
  const canSwitchList =
    phone && !props.embedded && (!view.layout || view.layout === "grid");
  const locked = view.locked || (!guest && view.readOnly);
  const save: Props["save"] = (t, c) => {
    if (
      (view.readOnly && !(guest && c.op === "view")) ||
      (locked && c.op === "view")
    ) {
      warn(tr("请先解锁视图"));
      return;
    }
    if (canHold && t.rows !== table.rows && c.op !== "view") {
      setHeld({
        scope,
        positions: capturePositions(
          table.rows,
          t.rows,
          rows,
          positions,
          !!(sort || view.sorts?.length || tree),
        ),
      });
    }
    return props.save(t, c);
  };
  function runButton(field: Field, rowId: string) {
    const current = latest.current.table;
    const flow = current.workflows?.find(
      (w) => w.id === field.flowId && w.enabled && w.live?.trigger === "manual",
    );
    if (!flow || !current.rows.some((r) => r.id === rowId))
      return warn(tr("请先发布并启用手动工作流"));
    latest.current.save(current, {
      op: "command",
      runFlow: flow.id,
      runRecord: rowId,
      label: field.title,
    });
  }
  const asList = canSwitchList && mobileList;
  const fullPage =
    !props.embedded && !asList && (!view.layout || view.layout === "grid");
  const primary = primaryField(table);
  const rowHeight = view.height ?? defaultHeight;
  const manualHeights =
    !!view.rowHeights && Object.keys(view.rowHeights).length > 0;
  const canSizeRows = !guest && !locked && !view.group;
  const [geometry, setGeometry] = useState<GridGeometry>();
  const variable =
    manualHeights ||
    !!view.autoRowHeight ||
    !!view.columnGroups?.some((g) => !g.collapsed);
  const [resizingRow, setResizingRow] = useState<GridGeometry>();
  const layout = resizingRow ?? (variable ? geometry : undefined);
  const { filter, sort } = view;
  const ordered = useMemo(() => {
    const map = new Map(fields.map((f) => [f.id, f]));
    return [...new Set([...(view.order ?? []), ...map.keys()])]
      .map((k) => map.get(k))
      .filter((f): f is Field => !!f);
  }, [fields, view.order]);
  const columns = useMemo(() => {
    const collapsed = new Set(
      view.columnGroups?.filter((g) => g.collapsed).flatMap((g) => g.fields),
    );
    const shown = ordered.filter(
      (f) => !view.hidden?.includes(f.id) && !collapsed.has(f.id),
    );
    return shown.length ? shown : [fields[0]];
  }, [ordered, view.hidden, view.columnGroups, fields]);
  const [picked, pick] = useState<string[]>([]),
    [batch, setBatch] = useState(false),
    [key, choose] = useState(""),
    [value, input] = useState("");
  const [stats, showStats] = useState("");
  const [comparing, compare] = useState(false);
  const [moving, transfer] = useState<string[]>();
  const [rangeTarget, rangeDialog] = useState<RangeTarget>();
  const [temporary, quick] = useState<{ field: string; value: string }>();
  const [warning, warn] = useState("");
  const [fillMenu, setFillMenu] = useState<{
    left: number;
    top: number;
    run: (series: boolean) => void;
  }>();
  const [menu, setMenu] = useState<
    { left: number; top: number } & (
      | { field: Field; anchor: Target["anchor"]; indices: number[] }
      | {
          id: string;
          cell?: Field;
          rangeIds?: string[];
          rangeFields?: string[];
        }
    )
  >();
  function closeMenu() {
    // Dismissing the previous menu must not close the one just opened.
    setMenu((current) => (current === menu ? undefined : current));
  }
  const menuFields =
    menu && "field" in menu
      ? menu.indices.map((i) => columns[i]).filter(Boolean)
      : [];
  const includesPrimary = menuFields.some((f) => f.id === primary.id);
  function sortActions(field: string) {
    const others = (view.sorts ?? []).filter((rule) => rule.field !== field);
    const legacy = field === "due" && view.sort;
    const active = legacy || others.length !== (view.sorts?.length ?? 0);
    function apply(desc?: boolean) {
      closeMenu();
      saveView({
        ...view,
        sort: legacy ? false : view.sort,
        sorts: desc === undefined ? others : [{ field, desc }, ...others],
      });
    }
    return [
      { icon: ArrowUp, label: tr("升序"), run: () => apply(false) },
      { icon: ArrowDown, label: tr("降序"), run: () => apply(true) },
      ...(active ? [{ icon: X, label: tr("取消此列排序"), run: () => apply() }] : []),
    ];
  }
  function insertField(ref: Field, action: "left" | "right") {
    if (locked) return;
    const id = crypto.randomUUID(),
      base = tr("新字段");
    let title = base;
    for (let n = 2; fields.some((f) => f.title === title); n++)
      title = base + " " + n;
    const added: Field = { id, title, type: "text" };
    const order = ordered.map((f) => f.id);
    order.splice(order.indexOf(ref.id) + (action === "left" ? 0 : 1), 0, id);
    save(
      {
        ...table,
        fields: [...fields, added],
        views: views.map((v) => (v === view ? { ...v, order } : v)),
      },
      {
        op: "command",
        label: tr(action === "left" ? "左侧插入字段" : "右侧插入字段"),
      },
    );
    setMenu(undefined);
  }
  function copyFields() {
    if (locked || guest || props.embedded || !menuFields.length) return;
    const next = duplicateFields(
      table,
      view,
      menuFields.map((f) => f.id),
      tr("（副本）"),
    );
    save({ ...table, ...next }, { op: "command", label: tr("复制字段") });
    setMenu(undefined);
  }
  const [offset, scroll] = useState(0);

  const actions = useRef({ saveView, view });
  useLayoutEffect(() => {
    actions.current = { saveView, view };
  });
  const [deleting, confirmDelete] = useState<Field[]>();
  function removeField(input: string | string[]) {
    if (guest || props.embedded || locked) return;
    try {
      const next = removeFields(
        table,
        items,
        typeof input === "string" ? [input] : input,
      );
      save({ ...table, ...next }, { op: "command", label: tr("删除字段") });
    } catch (error) {
      warn(tr("此字段仍被使用 · ") + tr((error as Error).message));
    }
  }
  function copyRows() {
    if (view.readOnly || !menuRows.length) return;
    const { rows, copySources } = duplicateRecords(table.rows, menuRows);
    save(
      { ...table, rows },
      { op: "command", label: tr("复制记录"), copySources },
    );
    setMenu(undefined);
  }
  function rowAction(action: "delete" | "move", id: string, to?: string) {
    const list = table.rows.slice(),
      from = list.findIndex((r) => r.id === id);
    if (from < 0) return;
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
    setMenu(undefined);
    save(
      {
        ...table,
        rows:
          action === "delete" ? removeRows(table.rows, new Set([id])) : list,
      },
      {
        op: "command",

        label: {
          delete: tr("删除记录"),

          move: tr("拖动记录"),
        }[action],
      },
    );
  }

  const [target, setTarget] = useState<Target>();
  const [inserting, positionField] = useState<{
    anchor: Target["anchor"];
    before?: string;
    viewId: string;
  }>();
  const [expansion, confirmExpansion] = useState<{
    description: string;
    apply: () => void;
  }>();

  const reveal = useRef(false);
  function select(id: string) {
    if (!guest) {
      localStorage.setItem(viewKey, id);
      if (
        !props.embedded &&
        location.hash.startsWith("#" + table.id + "/view/")
      )
        history.replaceState(
          history.state,
          "",
          "#" + table.id + "/view/" + encodeURIComponent(id),
        );
    }
    setActive(id);
    positionField(undefined);
    confirmExpansion(undefined);
    quick(undefined);
    rangeDialog(undefined);
    setBatch(false);
    pick([]);
    search("");
    setMode("");
    setTarget(undefined);
  }
  function saveView(
    after: TableView | null,
    style = false,
    targetId = view.id,
  ) {
    const before = views.find((v) => v.id === (after?.id ?? targetId)) ?? null;
    if (
      !after &&
      (!before || guest || before.id === "default" || views.length < 2)
    )
      return;
    if (
      !style &&
      (props.embedded
        ? locked
        : before?.locked ||
          (!guest && before?.readOnly) ||
          (!before && view.readOnly))
    ) {
      warn(tr("请先解锁视图"));
      return;
    }
    if (props.embedded) {
      if (after) props.embedded.save(after);
      return;
    }
    const next = after
      ? before
        ? views.map((v) => (v === before ? after : v))
        : [...views, after]
      : views.filter((v) => v.id !== targetId);
    props.save({ ...table, views: next }, { op: "view", before, after });
    if (!before && after) select(after.id);
    if (!after && view.id === targetId)
      select(next[Math.min(views.indexOf(view), next.length - 1)].id);
  }
  const status = fields.find((f) => f.id === "status") ?? {
    id: "status",
    type: "choice" as const,
    title: tr("状态"),
    options: [],
  };
  const states = status.options ?? [];
  const showDateShortcut = (sort || !view.sorts?.length) &&
    fields.some((f) => f.id === "due" && f.type === "date");
  function saveField(
    after: Field,
    edits: Extract<Change, { op: "field" }>["edits"],
    renames: Map<string, string>,
    beforeId?: string,
  ) {
    const before = fields.find((f) => f.id === after.id) ?? null;
    if (
      after.id === primary.id &&
      !["text", "url", "number", "date", "choice"].includes(after.type)
    )
      return warn(tr("请先更换主字段"));
    if (
      before &&
      (before.type !== after.type ||
        before.targetTable !== after.targetTable ||
        before.inverse !== after.inverse ||
        before.system !== after.system)
    ) {
      const users = fieldUsers(items, table, after.id, "convert");
      if (users.length) {
        warn(tr("此字段仍被使用 · ") + users.join(" / "));
        return;
      }
    }
    if (beforeId && (!fields.some((f) => f.id === beforeId) || locked))
      return warn(tr("选区已变化"));
    reveal.current = !before && !beforeId;
    const values = new Map(edits.map((e) => [e.recordId, e.after]));
    const nextViews = views.map((v) => {
      if (beforeId && v.id === view.id)
        v = {
          ...v,
          order: insertFieldOrder(fields, v.order, beforeId, after.id),
        };
      const rename = (c: import("@luma/contracts").Condition) => {
        if (c.field !== after.id) return c;
        const value =
          c.op === "hasAny"
            ? c.value
                .split(/[,，]/)
                .map((k) => renames.get(k.trim()) ?? k.trim())
                .join("，")
            : (renames.get(c.value) ?? c.value);
        return value === c.value ? c : { ...c, value };
      };
      if (renames.size) {
        const conditions = v.conditions?.map(rename),
          extraConditions = v.extraConditions?.map(rename);
        const highlights = v.highlights?.map((h) => ({
          ...h,
          conditions: h.conditions.map(rename),
        }));
        if (
          conditions?.some((c, i) => c !== v.conditions![i]) ||
          extraConditions?.some((c, i) => c !== v.extraConditions![i]) ||
          highlights?.some((h, i) =>
            h.conditions.some((c, j) => c !== v.highlights![i].conditions[j]),
          )
        )
          v = { ...v, conditions, extraConditions, highlights };
      }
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
  function write(id: string, field: string, after: string, updated?: Field) {
    if (view.readOnly) return;
    const { table, save } = latest.current;
    const record = table.rows.find((r) => r.id === id);
    const before = record?.cells[field] ?? "";
    if (
      !record ||
      table.fields?.find((f) => f.id === field)?.system ||
      (before === after && !updated)
    )
      return;
    if (updated) {
      // Adding a choice and assigning it is a single undoable field change.
      saveField(
        updated,
        [{ recordId: id, before, after, causalParents: [] }],
        new Map(),
      );
      return;
    }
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

  const tree = treeEnabled(view) && !asList;
  const graph = useMemo(() => hierarchy(table.rows), [table.rows]);
  const summaries = useMemo(
    () =>
      tree
        ? treeStats(projected, view.treeMetric, view.treeAverage)
        : new Map(),
    [tree, projected, view.treeMetric, view.treeAverage],
  );
  const [folded, fold] = useState(new Set<string>());
  useLayoutEffect(
    () => fold(new Set()),
    [view.id, query, view.filter, view.conditions, view.extraConditions],
  );
  function reparent(id: string, parentId: string | null) {
    if (view.readOnly) return;
    setMenu(undefined);
    try {
      const next = setParent(table.rows, id, parentId);
      if (parentId)
        fold((previous) => {
          const result = new Set(previous);
          result.delete(parentId);
          return result;
        });
      save(
        { ...table, rows: next },
        { op: "command", label: tr("调整记录层级") },
      );
      warn("");
    } catch {
      warn(tr("不能将记录移至自身或子记录下"));
    }
  }
  const link = useLink(props.embedded?.linkId);
  const byRecord = useMemo(
    () => new Map(table.rows.map((r, i) => [r.id, i])),
    [table.rows],
  );
  function pickLinked(id: string) {
    return link.emit(byRecord.get(id));
  }
  const linked = link.selection;
  const filterLink = linked?.action === "filter" ? linked : undefined;
  const currentRows = useMemo(
    () =>
      project(
        temporary
          ? projected.filter(
              (r) => (r.cells[temporary.field] ?? "") === temporary.value,
            )
          : projected,
        fields,
        view,
        props.notes,
        query,
        tree ? folded : undefined,
      ).filter(
        (r) => !filterLink || filterLink.indices.has(byRecord.get(r.id)!),
      ),
    [
      filterLink,
      byRecord,
      temporary,
      projected,
      fields,
      view,
      props.notes,
      query,
      tree,
      folded,
    ],
  );
  const gridView = !view.layout || view.layout === "grid";
  const canHold =
    gridView &&
    !view.readOnly &&
    !!(
      query ||
      filterLink ||
      temporary ||
      filter ||
      view.conditions?.length ||
      view.extraConditions?.length ||
      sort ||
      view.sorts?.length ||
      view.group
    );
  const scope = JSON.stringify([
    table.id,
    view.id,
    canHold,
    query,
    temporary,
    filter,
    view.conditions,
    view.extraConditions,
    view.matchAny,
    view.extraAny,
    view.eitherGroup,
    sort,
    view.sorts,
    view.group,
    view.subgroup,
    view.hideEmptyGroups,
    tree,
    tree ? [...folded] : null,
    filterLink && [...filterLink.indices],
  ]);
  const [held, setHeld] = useState<{
    scope: string;
    positions: ReturnType<typeof capturePositions>;
  }>();
  const positions = useMemo(
    () => (held?.scope === scope ? held.positions : new Map<string, never>()),
    [held, scope],
  );
  const {
    rows,
    hidden,
    count: pendingCount,
  } = useMemo(
    () => placeRows(currentRows, projected, positions),
    [currentRows, projected, positions],
  );
  useLayoutEffect(() => {
    if (held && (!pendingCount || held.scope !== scope)) setHeld(undefined);
  }, [held, scope, pendingCount]);
  function treeActions(id: string) {
    const parent = graph.byId.get(id)?.parentId;
    const previous = rows[rows.findIndex((r) => r.id === id) - 1];
    let sibling = previous ? graph.byId.get(previous.id) : undefined;
    while (sibling?.parentId && sibling.parentId !== parent)
      sibling = graph.byId.get(sibling.parentId);
    if (sibling?.parentId !== parent) sibling = undefined;
    return [
      {
        label: tr("新建子记录"),
        icon: CornerDownRight,
        disabled: view.readOnly,
        run: () => {
          setMenu(undefined);
          fold((old) => {
            const next = new Set(old);
            next.delete(id);
            return next;
          });
          add({}, undefined, undefined, id);
        },
      },
      {
        label: tr("缩进为子记录"),
        icon: IndentIncrease,
        disabled: view.readOnly || !sibling,
        run: () => {
          if (sibling) reparent(id, sibling.id);
        },
      },
      {
        label: tr("提升一级"),
        icon: IndentDecrease,
        disabled: view.readOnly || !parent,
        run: () => {
          if (parent) reparent(id, graph.byId.get(parent)?.parentId ?? null);
        },
      },
      {
        label: tr("移至顶层"),
        icon: Layers,
        disabled: view.readOnly || !parent,
        run: () => reparent(id, null),
      },
    ];
  }
  const countGroups = (rows: typeof currentRows) =>
    view.group
      ? new Set(rows.map((r) => r.__group)).size +
        (view.subgroup
          ? new Set(rows.map((r) => JSON.stringify([r.__group, r.__subgroup])))
              .size
          : 0)
      : 0;
  const grouped = countGroups(rows);
  const currentGroups = rows === currentRows ? grouped : countGroups(currentRows);
  const buckets = useMemo(() => {
    const groups = new Map<string, typeof rows>();
    if (view.group)
      for (const row of currentRows) {
        const key = JSON.stringify([row.__group, row.__subgroup]);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key)!.push(row);
      }
    return groups;
  }, [view.group, currentRows]);
  const checked = rows.filter((r) => picked.includes(r.id)).map((r) => r.id);
  const editable = fields.filter(
    (f) =>
      !special(f) && !f.system && f.type !== "button" && f.type !== "location",
  );
  const batchField = editable.find((f) => f.id === key) ?? editable[0];
  const menuRows =
    menu && "id" in menu
      ? (menu.rangeIds ?? (checked.includes(menu.id) ? checked : [menu.id]))
      : [];
  function batchWrite(remove = false, selection = checked) {
    const result = remove
      ? undefined
      : parseValue(batchField, value, props.notes);
    if (!remove && result === undefined) {
      warn(tr("输入格式有误，已保留原值"));
      return;
    }
    const ids = new Set(selection);
    const rows = remove
      ? removeRows(table.rows, ids)
      : table.rows.map((r) =>
          !ids.has(r.id)
            ? r
            : { ...r, cells: { ...r.cells, [batchField.id]: result! } },
        );
    save(
      { ...table, rows },
      { op: "command", label: tr(remove ? "批量删除" : "批量修改") },
    );
    pick([]);
    input("");
    warn("");
  }
  const canMove =
    !guest &&
    !view.readOnly &&
    rows.length === table.rows.length &&
    !view.group &&
    !view.sort &&
    !view.sorts?.length;
  useLayoutEffect(() => {
    latest.current = { ...props, save };
  });
  const [sizing, size] = useState<SizeTarget>();
  const sizingRequest = useRef(0);
  async function resizeColumns(
    mode: WidthAction,
    indices = columns.map((_, i) => i),
  ) {
    const instance = grid.current;
    if (
      !instance ||
      actions.current.view.locked ||
      actions.current.view.readOnly
    )
      return;
    const request = ++sizingRequest.current,
      current = actions.current.view;
    const valid = () =>
      request === sizingRequest.current &&
      grid.current === instance &&
      current === actions.current.view;
    const widths = await columnWidths(
      instance,
      columns,
      current.widths,
      mode,
      indices,
      valid,
    );
    if (widths && valid()) actions.current.saveView({ ...current, widths });
  }
  function exactWidth(col: number, mobile = false) {
    const instance = grid.current;
    if (!instance || !columns[col]) return;
    setTarget(undefined);
    setMenu(undefined);
    size({
      fieldId: columns[col].id,
      viewId: view.id,
      title: columns[col].title,
      width: Math.round(instance.getColWidth(col)),
      mobile,
    });
  }
  const sizingCol =
    sizing && sizing.viewId === view.id
      ? columns.findIndex((f) => f.id === sizing.fieldId)
      : -1;
  const automaticWidths = !columns.some((field) => view.widths?.[field.id]);
  const quickRow =
    !tree &&
    !view.readOnly &&
    !view.group &&
    !view.sort &&
    !view.sorts?.length &&
    rows.length === table.rows.length;
  const addAt = useRef(add);
  addAt.current = add;
  const canReorder = schema && !locked && !view.readOnly && !asList;
  const media = useMemo(
    () =>
      !guest && columns.some((f) => f.type === "attachment")
        ? gridMedia()
        : undefined,
    [guest, columns, table.id],
  );
  const styles = useMemo(
    () =>
      conditionalStyle(
        rows,
        fields,
        view.highlights,
        canHold ? hidden : undefined,
      ),
    [rows, fields, view.highlights, canHold, hidden],
  );
  const styleRef = useRef(styles);
  styleRef.current = styles;
  const emptyText = table.rows.length
    ? tr("没有符合条件的记录")
    : tr("暂无记录");
  const { host, grid } = useCanvasGrid(
    () => ({
      ...(styles
        ? {
            customCellStyle: [
              {
                id: "luma-rules",
                style: (args) => styleRef.current?.(args) ?? {},
              },
            ],
            // Include up to two grouping levels per record and grouped headers.
            customCellStyleArrangement: [
              {
                customStyleId: "luma-rules",
                cellPosition: {
                  range: {
                    start: { col: 0, row: 1 },
                    end: {
                      col: columns.length - 1,
                      row: table.rows.length * 3 + 2,
                    },
                  },
                },
              },
            ],
          }
        : {}),
      columns: headerGroups(
        gridColumns(
          columns,
          latest.current.notes,
          mount,
          view.widths,
          view,
          fields,
          media,
        ),
        columns,
        view,
      ),
      dragOrder: {
        dragHeaderMode: canReorder ? "column" : "none",
        validateDragOrderOnEnd: (source, target) =>
          source.row === target.row &&
          source.row === (grid.current?.columnHeaderLevelCount ?? 1) - 1,
      },
      // The menu consumes range bounds, never a full matrix of selected cells.
      eventOptions: {
        preventDefaultContextMenu: true,
        contextmenuReturnAllSelectedCells: false,
      },
      overscrollBehavior: "auto",
      disableDblclickAutoResizeColWidth: true,
      select: { outsideClickDeselect: false, disableHeaderSelect: canReorder },
      ...groupTags(fields, view),
      groupBy: view.group
        ? view.subgroup
          ? ["__group", "__subgroup"]
          : "__group"
        : undefined,
      excelOptions: { fillHandle: !view.group && !view.readOnly },
      hierarchyExpandLevel: 3,
      ...frozenColumns(view, columns.length),
      limitMinHeight: 32,
      resize: { rowResizeMode: canSizeRows ? "body" : "none" },
      defaultRowHeight: view.autoRowHeight ? "auto" : rowHeight,
      autoWrapText: manualHeights || !!view.autoRowHeight || rowHeight > 42,
      customComputeRowHeight:
        view.autoRowHeight || manualHeights
          ? (args) => {
              const { row, table } = args;
              if (row < table.columnHeaderLevelCount) return headerHeight;
              if (manualHeights) {
                const id = table.getCellOriginRecord(0, row)?.id;
                const height = id && view.rowHeights?.[id];
                if (typeof height === "number") return height;
              }
              return view.autoRowHeight
                ? Math.max(defaultHeight, (args.realHeight ?? 0) + 12)
                : rowHeight;
            }
          : undefined,
      hover: { highlightMode: "cell" },
      tooltip: overflowTooltip(),
      editCellTrigger: ["doubleclick", "keydown"],
      // VTable joins rows with CRLF. Use one line ending for records and
      // quoted multiline fields so clipboard parsers agree on the boundary.
      formatCopyValue: (value: string) => value.replace(/\r\n?/g, "\n"),
      keyboardOptions: {
        getCopyCellValue: {
          value: (col: number, row: number): string => {
            const field = columns[col];
            const value =
              field &&
              (field.sparkline || field.type === "attachment") &&
              row >= (grid.current?.columnHeaderLevelCount ?? 1)
                ? grid.current?.getCellOriginValue(col, row)
                : grid.current?.getCellValue(col, row);
            if (value == null || value instanceof Promise) return "";
            const text = String(value);
            return /[\t\r\n"]/.test(text)
              ? Papa.unparse([[text]], { delimiter: "\t" })
              : text;
          },
        },
        editCellOnEnter: true,
        moveFocusCellOnEnter: false,
        moveSelectedCellOnArrowKeys: true,
        moveFocusCellOnTab: true,
        copySelected: true,
      },
    }),
    (instance, el) => {
      const releaseMedia = media?.bind(
        instance,
        columns,
        workspace.db,
        () => latest.current.table.rows,
      );
      const releaseHighlight = bindHeaderHighlight(instance, el);
      const releaseInsert = bindQuickInsert(
        instance,
        quickRow
          ? (index) => {
              if (index >= 0 && index <= latest.current.table.rows.length)
                addAt.current({}, undefined, undefined, undefined, index);
            }
          : undefined,
        canReorder && !props.embedded
          ? (index) => {
              if (index < 0 || index > columns.length) return;
              const { left, width, height, top } = instance.getCellRelativeRect(
                Math.min(columns.length - 1, index),
                0,
              );
              positionField({
                viewId: view.id,
                before: columns[index]?.id,
                anchor: {
                  left: columns[index] ? left : left + width - 1,
                  top,
                  width: 1,
                  height,
                },
              });
            }
          : undefined,
      );

      // Keep IME candidate confirmation inside the input; VTable otherwise
      // commits the pre-edit text on Enter before compositionend.
      function composing(e: KeyboardEvent) {
        if (
          (e.isComposing || e.keyCode === 229) &&
          ((e.target instanceof HTMLInputElement && mount.contains(e.target)) ||
            (e.target instanceof HTMLTextAreaElement && el.contains(e.target)))
        )
          e.stopImmediatePropagation();
      }
      window.addEventListener("keydown", composing, true);
      type Range = {
        start: { col: number; row: number };
        end: { col: number; row: number };
      };
      function selected() {
        const r = instance.getSelectedCellRanges()[0];
        if (
          !r ||
          r.start.row < instance.columnHeaderLevelCount ||
          r.end.row < instance.columnHeaderLevelCount
        )
          return;
        return {
          start: {
            col: Math.min(r.start.col, r.end.col),
            row: Math.min(r.start.row, r.end.row),
          },
          end: {
            col: Math.max(r.start.col, r.end.col),
            row: Math.max(r.start.row, r.end.row),
          },
        };
      }
      let source: Range | undefined;
      function applyRange(
        fill?: Range,
        range = selected(),
        series?: Map<number, string[]>,
      ) {
        if (actions.current.view.readOnly) return;
        if (!range) return;
        const edits = new Map<string, Record<string, string>>();
        for (let y = range.start.row; y <= range.end.row; y++) {
          const row = instance.getCellOriginRecord(0, y);
          if (!row?.id) return;
          const cells: Record<string, string> = {};
          for (let x = range.start.col; x <= range.end.col; x++) {
            if (
              fill &&
              x >= fill.start.col &&
              x <= fill.end.col &&
              y >= fill.start.row &&
              y <= fill.end.row
            )
              continue;
            const f = columns[x];
            if (!f || special(f) || f.system)
              return warn(tr("选区包含只读字段"));
            let raw = "";
            if (fill) {
              const wrap = (n: number, start: number, end: number) =>
                start +
                ((((n - start) % (end - start + 1)) + end - start + 1) %
                  (end - start + 1));
              const col = wrap(x, fill.start.col, fill.end.col),
                r = wrap(y, fill.start.row, fill.end.row);
              raw =
                instance.getCellOriginRecord(col, r)?.[columns[col].id] ?? "";
              const values = series?.get(x);
              if (values)
                raw =
                  values[
                    y < fill.start.row
                      ? y - range.start.row
                      : y - fill.end.row - 1
                  ];
            }
            const parsed = parseValue(f, raw, latest.current.notes);
            if (parsed === undefined)
              return warn(tr("输入格式有误，已保留原值"));
            cells[f.id] = parsed;
          }
          edits.set(row.id, cells);
        }
        const { table, save } = latest.current;
        save(
          {
            ...table,
            rows: table.rows.map((r) =>
              edits.has(r.id)
                ? { ...r, cells: { ...r.cells, ...edits.get(r.id) } }
                : r,
            ),
          },
          { op: "command", label: tr(fill ? "填充选区" : "清空选区") },
        );
      }
      instance.on(TABLE_EVENT_TYPE.MOUSEDOWN_FILL_HANDLE, () => {
        source = structuredClone(selected());
      });
      instance.on(TABLE_EVENT_TYPE.DRAG_FILL_HANDLE_END, () => {
        const fill = source,
          range = selected();
        source = undefined;
        if (!fill || !range || view.readOnly || view.group) return;
        const up = range.start.row < fill.start.row;
        const length = up
          ? fill.start.row - range.start.row
          : range.end.row - fill.end.row;
        if (
          length <= 0 ||
          range.start.col !== fill.start.col ||
          range.end.col !== fill.end.col
        )
          return applyRange(fill, range);
        const inputs = new Map<number, string[]>();
        for (let col = fill.start.col; col <= fill.end.col; col++) {
          const f = columns[col];
          if (
            !f ||
            !["number", "date", "text"].includes(f.type) ||
            special(f) ||
            f.system
          )
            continue;
          const values = Array.from(
            { length: fill.end.row - fill.start.row + 1 },
            (_, i) =>
              String(
                instance.getCellOriginRecord(col, fill.start.row + i)?.[f.id] ??
                  "",
              ),
          );
          if (values.some((v) => !v.trim())) continue;
          if (
            f.type === "text" &&
            (!/\d+$/.test(values[0]) ||
              values.some(
                (v) =>
                  !v.match(/\d+$/) ||
                  v.replace(/\d+$/, "") !== values[0].replace(/\d+$/, ""),
              ))
          )
            continue;
          inputs.set(col, values);
        }
        if (!inputs.size) return applyRange(fill, range);
        const { left, top, width, height } = instance.getCellRelativeRect(
          range.end.col,
          up ? range.start.row : range.end.row,
        );
        const snapshot = latest.current.table;
        const records = instance.records;
        const valid = () =>
          instance === grid.current &&
          latest.current.table === snapshot &&
          instance.records === records;
        setFillMenu({
          left: left + width,
          top: top + height,
          run: async (series) => {
            setFillMenu(undefined);
            if (!valid()) return;
            if (!series) return applyRange(fill, range);
            try {
              const { fillSeries } = await import("./fill-series");
              if (!valid()) return;
              const values = new Map<number, string[]>();
              for (const [col, seeds] of inputs)
                values.set(col, fillSeries(columns[col], seeds, length, up));
              applyRange(fill, range, values);
            } catch {
              warn(tr("输入格式有误，已保留原值"));
            }
          },
        });
      });
      instance.on(TABLE_EVENT_TYPE.SELECTED_CLEAR, () => showStats(""));
      instance.on(TABLE_EVENT_TYPE.SELECTED_CELL, () => {
        const range = selected();
        if (
          !range ||
          (range.start.col === range.end.col &&
            range.start.row === range.end.row)
        )
          return showStats("");
        let count = 0,
          numbers = 0,
          sum = 0;
        for (let r = range.start.row; r <= range.end.row; r++) {
          const record = instance.getCellOriginRecord(range.start.col, r);
          if (!record?.id) continue;
          for (let c = range.start.col; c <= range.end.col; c++) {
            const field = columns[c];
            const value = record[field.id];
            if (value == null || !String(value).trim()) continue;
            count++;
            if (
              ["number", "formula", "lookup"].includes(field.type) &&
              Number.isFinite(Number(value))
            ) {
              numbers++;
              sum += Number(value);
            }
          }
        }
        const parts = [tr("计数") + " " + count];
        if (numbers) {
          const format = new Intl.NumberFormat(undefined, {
            maximumFractionDigits: 8,
          });
          parts.push(
            tr("求和") + " " + format.format(sum),
            tr("平均值") + " " + format.format(sum / numbers),
          );
        }
        showStats(parts.join("　"));
      });
      function openMenu(
        col: number,
        row: number,
        event?: MouseEvent | PointerEvent | TouchEvent,
      ) {
        const field = columns[col];
        if (
          row >= 0 &&
          row < instance.columnHeaderLevelCount - 1 &&
          instance.getCellRange(col, row).end.row === row
        )
          return;
        if ((view.readOnly || !schema) && row < instance.columnHeaderLevelCount)
          return;
        if (!field || row < 0) return;
        const { left, top, width, height } = instance.getCellRelativeRect(
          col,
          row,
        );
        const rect = instance.getElement().getBoundingClientRect();
        const point =
          event && "clientX" in event && event.button === 2
            ? { left: event.clientX - rect.left, top: event.clientY - rect.top }
            : { left, top: top + height };
        setTarget(undefined);
        if (row < instance.columnHeaderLevelCount)
          setMenu({
            ...point,
            field,
            indices:
              event && sizingEvents
                ? sizingEvents.menuColumns(col)
                : selectedColumns(instance, col),
            anchor: { left, top, width, height },
          });
        else {
          const id = instance.getCellOriginRecord(col, row)?.id;
          if (!id) return;
          const range = selected();
          let rangeIds: string[] | undefined, rangeFields: string[] | undefined;
          if (
            range &&
            (range.start.row !== range.end.row ||
              range.start.col !== range.end.col) &&
            row >= range.start.row &&
            row <= range.end.row &&
            col >= range.start.col &&
            col <= range.end.col
          ) {
            const ids = new Set<string>();
            for (let y = range.start.row; y <= range.end.row; y++) {
              const key = instance.getCellOriginRecord(col, y)?.id;
              if (key) ids.add(key);
            }
            if (ids.has(id)) {
              rangeIds = [...ids];
              rangeFields = columns
                .slice(range.start.col, range.end.col + 1)
                .map((f) => f.id);
            }
          }
          setMenu({ ...point, id, cell: field, rangeIds, rangeFields });
        }
      }
      instance.on(TABLE_EVENT_TYPE.CONTEXTMENU_CELL, ({ col, row, event }) => {
        event?.preventDefault();
        openMenu(col, row, event);
      });
      const sizingEvents = locked
        ? undefined
        : bindSizing(
            instance,
            el,
            (cols) => resizeColumns("fit", cols),
            (col) => exactWidth(col, true),
          );
      scroll(0);
      if (canReorder)
        instance.on(
          TABLE_EVENT_TYPE.CHANGE_HEADER_POSITION,
          ({ source, target }) => {
            const { view, saveView } = actions.current;
            if (
              source.col === target.col ||
              !columns[source.col] ||
              !columns[target.col] ||
              view.locked ||
              view.readOnly
            )
              return;
            const ids = columns.map((f) => f.id);
            const visible = new Set(ids);
            ids.splice(target.col, 0, ...ids.splice(source.col, 1));
            let n = 0;
            const order = ordered.map((f) =>
              visible.has(f.id) ? ids[n++] : f.id,
            );
            setTarget(undefined);
            setMenu(undefined);
            saveView({ ...view, order });
          },
        );
      if (canSizeRows)
        instance.on(TABLE_EVENT_TYPE.AFTER_RENDER, () => {
          if (instance.stateManager.isResizeRow())
            setResizingRow(measureGrid(instance));
        });
      if (canSizeRows)
        instance.on(TABLE_EVENT_TYPE.RESIZE_ROW_END, ({ row, rowHeight }) => {
          setResizingRow(undefined);
          const { view, saveView } = actions.current;
          const id = instance.getCellOriginRecord(0, row)?.id;
          if (
            !id ||
            view.locked ||
            view.readOnly ||
            !Number.isFinite(rowHeight)
          )
            return;
          const height = Math.max(32, Math.min(640, Math.round(rowHeight)));
          if (height !== rowHeight) instance.setRowHeight(row, height);
          if (height !== view.rowHeights?.[id])
            saveView({
              ...view,
              rowHeights: { ...view.rowHeights, [id]: height },
            });
        });
      instance.on(TABLE_EVENT_TYPE.RESIZE_COLUMN_END, ({ col, colWidths }) => {
        const { view, saveView } = actions.current;
        if (
          !view.locked &&
          !view.readOnly &&
          columns[col] &&
          sizingEvents?.changed(col, colWidths[col])
        )
          saveView({
            ...view,
            widths: { ...view.widths, [columns[col].id]: colWidths[col] },
          });
      });

      async function addAttachments(col: number, row: number, files: File[]) {
        const f = columns[col],
          id = instance.getCellOriginRecord(col, row)?.id;
        if (actions.current.view.readOnly || !id || f?.type !== "attachment")
          return;
        try {
          const list: string[] = [];
          for (const file of files) {
            const a = await workspace.db.putAsset(file);
            list.push(a.id, a.name);
          }
          const current = latest.current.table;
          if (
            actions.current.view.readOnly ||
            current.id !== table.id ||
            !current.fields?.some(
              (x) => x.id === f.id && x.type === "attachment",
            )
          )
            return;
          const before = current.rows.find((r) => r.id === id)?.cells[f.id];
          write(
            id,
            f.id,
            JSON.stringify([...JSON.parse(before || "[]"), ...list]),
          );
        } catch (e) {
          warn(e instanceof Error ? tr(e.message) : tr("操作失败"));
        }
      }
      function dragFiles(e: DragEvent) {
        if (e.dataTransfer?.types.includes("Files")) e.preventDefault();
      }
      function dropFiles(e: DragEvent) {
        if (!e.dataTransfer?.files.length || !el) return;
        e.preventDefault();
        const rect = el.getBoundingClientRect();
        const { col, row } = instance.getCellAtRelativePosition(
          e.clientX - rect.left,
          e.clientY - rect.top,
        );
        void addAttachments(col, row, Array.from(e.dataTransfer.files));
      }
      el.addEventListener("dragover", dragFiles);
      el.addEventListener("drop", dropFiles);
      async function paste(e: ClipboardEvent) {
        if (actions.current.view.readOnly) return;
        const target = e.target as HTMLElement;
        if (
          !el?.contains(target) ||
          target.isContentEditable ||
          target instanceof HTMLTextAreaElement ||
          (target instanceof HTMLInputElement && target.style.opacity !== "0")
        )
          return;
        const range = instance.getSelectedCellRanges()[0];
        if (!range || range.start.row < instance.columnHeaderLevelCount) return;
        if (e.clipboardData?.files.length) {
          e.preventDefault();
          e.stopPropagation();
          void addAttachments(
            range.start.col,
            range.start.row,
            Array.from(e.clipboardData.files),
          );
          return;
        }
        const text = e.clipboardData?.getData("text/plain");
        if (!text) return;
        e.preventDefault();
        e.stopPropagation();
        const parsed = Papa.parse<string[]>(text.replace(/\r?\n$/, ""), {
          delimiter: "\t",
        });
        if (!parsed.data.length) return;
        if (parsed.errors.length) return warn(tr("剪贴板内容格式错误"));
        const { table, notes, save } = latest.current;
        const { view } = actions.current;
        const templateId =
          table.recordDefaults?.["view-" + view.id] ??
          table.recordDefaults?.table;
        const template = table.recordTemplates?.find(
          (t) => t.id === templateId,
        );
        let seeded = false;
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
        if (parsed.data.some((r) => r.length !== parsed.data[0].length))
          return warn(tr("粘贴列数不一致"));
        if (x + width > columns.length && (!canReorder || props.embedded))
          return warn(tr("扩展列需要字段管理权限"));
        const current = () =>
          grid.current === instance &&
          latest.current.table === table &&
          actions.current.view === view;
        let added: Field[] = [];
        let extraRows = 0;
        if (x + width > columns.length || y + height > instance.rowCount) {
          if (width > 500 || height > 50000) return warn(tr("请分批修改"));
          try {
            const plan = await pasteExpansion(
              instance.rowCount,
              columns.length,
              y,
              x,
              parsed.data,
            );
            if (!current()) return warn(tr("选区已变化"));
            extraRows = plan.rows;
            if (
              guest &&
              (plan.columns + fields.length > 100 ||
                plan.rows + table.rows.length > 5000 ||
                height + plan.columns > 500)
            )
              return warn(tr("请分批修改"));
            added = additionalTextFields(
              table.fields ?? initialFields,
              plan.columns,
              tr("字段"),
            );
          } catch {
            return warn(tr("剪贴板内容格式错误"));
          }
        }
        const targets = columns.concat(added);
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
            cells: states.length ? { status: view.filter || states[0] } : {},
          };
          const cells = { ...record.cells };
          if (!list[index] && template) {
            if (template.doc && table.detailMode === "off")
              return warn(tr("请先开启详情正文"));
            try {
              const row = recordFromTemplate(
                table,
                template.id,
                record.id,
                format(new Date(), "yyyy-MM-dd"),
              );
              Object.assign(
                cells,
                readSheet({ ...table, views: [], rows: [row] }).rows[0].cells,
              );
              seeded = true;
            } catch {
              return warn(tr("记录模板不可用，请检查模板设置"));
            }
          }
          for (let j = 0; j < width; j++) {
            const f = targets[x + j];
            if (special(f) || f.system)
              return warn(tr("关联、附件和计算字段不支持粘贴"));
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
        if (
          props.requiredKey &&
          list
            .slice(table.rows.length)
            .some((r) => !r.cells[props.requiredKey!]?.trim())
        )
          return warn(tr("新增记录缺少键字段"));
        function apply() {
          confirmExpansion(undefined);
          if (!current()) return warn(tr("选区已变化"));
          save(
            {
              ...table,
              rows: list,
              ...(added.length
                ? { fields: [...(table.fields ?? initialFields), ...added] }
                : {}),
            },
            {
              op: "command",
              label: tr("批量粘贴 ") + height + tr(" 行"),
              ...(seeded ? { recordTemplateId: template?.id } : {}),
            },
          );
        }
        if (!added.length) return apply();
        confirmExpansion({
          apply,
          description:
            tr("将新增 {columns} 个文本字段和 {rows} 条记录。")
              .replace("{columns}", String(added.length))
              .replace("{rows}", String(extraRows)) +
            " " +
            added
              .slice(0, 6)
              .map((f) => f.title)
              .join("、") +
            (added.length > 6 ? "…" : "") +
            (guest ? "" : " · " + tr("整批保存，可撤销。")),
        });
      }
      document.addEventListener("paste", paste, true);

      function showCell(col: number, row: number, event?: MouseEvent) {
        const field = columns[col];
        if (
          row >= 0 &&
          row < instance.columnHeaderLevelCount - 1 &&
          instance.getCellRange(col, row).end.row === row
        )
          return false;
        if (
          !field ||
          row < 0 ||
          (!schema && row < instance.columnHeaderLevelCount)
        )
          return false;
        const record = instance.getCellOriginRecord(col, row);
        if (view.readOnly) {
          if (
            row >= instance.columnHeaderLevelCount &&
            record?.id &&
            field.type === "attachment"
          )
            showDetail(record.id);
          return true;
        }
        if (row >= instance.columnHeaderLevelCount) {
          if (!record?.id) return false;
          if (
            field.type === "url" &&
            (event?.ctrlKey || event?.metaKey) &&
            /^https?:\/\//i.test(record[field.id])
          ) {
            window.open(record[field.id], "_blank", "noopener,noreferrer");
            return true;
          }
          if (field.type === "button") {
            if (!event) runButton(field, record.id);
            return true;
          }
          if (field.system) return true;
          if (field.multiline && field.type === "text" && !field.display)
            return false;
          if (field.multiline) {
            showDetail(record.id);
            return true;
          }
          if (!field.display && ["text", "url", "number"].includes(field.type))
            return false;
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
          recordId:
            row >= instance.columnHeaderLevelCount ? record.id : undefined,
          anchor: { left, top, width, height },
        });
        return true;
      }
      // Button cells also emit CLICK_CELL. Only the native button target
      // should run a workflow. Keyboard activation stays in showCell.
      instance.on(TABLE_EVENT_TYPE.BUTTON_CLICK, ({ col, row, event }) => {
        if (
          actions.current.view.readOnly ||
          row < instance.columnHeaderLevelCount ||
          (event instanceof MouseEvent && event.detail > 1)
        )
          return;
        const field = columns[col];
        const id = instance.getCellOriginRecord(col, row)?.id;
        if (field?.type === "button" && id) runButton(field, id);
      });
      instance.on(TABLE_EVENT_TYPE.CLICK_CELL, ({ col, row, event }) =>
        row < instance.columnHeaderLevelCount &&
        event &&
        sizingEvents?.suppress(event as MouseEvent)
          ? true
          : showCell(col, row, event as MouseEvent),
      );
      function key(e: KeyboardEvent) {
        if (e.target instanceof HTMLTextAreaElement) return;
        if (
          (e.ctrlKey || e.metaKey) &&
          e.key.toLowerCase() === "h" &&
          !e.isComposing
        ) {
          e.preventDefault();
          e.stopPropagation();
          rangeLauncher.current("replace");
          return;
        }
        if (
          (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) &&
          !e.isComposing &&
          !(e.target instanceof HTMLInputElement)
        ) {
          const cell = instance.getSelectedCellRanges()[0]?.start;
          if (cell) {
            e.preventDefault();
            e.stopPropagation();
            openMenu(cell.col, cell.row);
          }
          return;
        }
        if (
          e.key === "Delete" &&
          !e.isComposing &&
          !(e.target instanceof HTMLInputElement)
        ) {
          e.preventDefault();
          applyRange();
          return;
        }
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
          setMenu(undefined);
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
          if (!id || !field || special(field) || field.system) return;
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
      const releaseViewport = fullPage
        ? bindGridViewport(instance, el, viewKey + ":scroll:" + view.id)
        : undefined;
      return () => {
        releaseViewport?.();
        releaseMedia?.();
        releaseHighlight();
        releaseInsert?.();
        sizingEvents?.cleanup();
        window.removeEventListener("keydown", composing, true);
        el.removeEventListener("keydown", key, true);
        el?.removeEventListener("dragover", dragFiles);
        el?.removeEventListener("drop", dropFiles);
        document.removeEventListener("paste", paste, true);
      };
    },
    [
      media,
      columns,
      canReorder,
      quickRow,
      !!props.embedded,
      view.id,
      view.readOnly,
      view.locked,
      view.highlights,
      styles ? table.rows.length : 0,
      view.subgroup,
      view.group,
      view.frozen,
      view.rightFrozenColCount,
      view.autoRowHeight,
      canSizeRows,
      view.rowHeights,
      view.columnGroups,
      view.widths,
      view.layout,
      asList,
      rowHeight,
    ],
    rows,
    automaticWidths,
    emptyText,
    false,
    columns.some(
      (f) =>
        f.type === "check" ||
        f.type === "button" ||
        f.display === "progress" ||
        !!f.sparkline ||
        f.type === "attachment",
    ),
  );
  useLayoutEffect(() => {
    const instance = grid.current,
      el = host.current;
    if (!instance || !el || !variable) return;
    let previous = "";
    const measure = () => {
      const next = measureGrid(instance);
      const key = JSON.stringify(next);
      if (key !== previous) {
        previous = key;
        setGeometry(next);
      }
    };
    const listener = instance.on(TABLE_EVENT_TYPE.AFTER_RENDER, measure);
    // A first observer delivery can arrive while a user is editing.
    // The canvas already owns width-only refits in useCanvasGrid.
    let lastHeight = el.clientHeight;
    const resize = new ResizeObserver(() => {
      if (el.clientHeight !== lastHeight) {
        lastHeight = el.clientHeight;
        instance.resize();
      }
      measure();
    });
    resize.observe(el);
    measure();
    return () => {
      resize.disconnect();
      if (grid.current === instance) instance.off(listener);
    };
  }, [grid, host, variable, rows, columns, view, asList, canReorder]);
  // Only the active, top-level table contributes to the workspace assistant.
  useLayoutEffect(() => {
    const publish = props.onContext;
    if (!publish || props.embedded) return;
    const instance = grid.current;
    const ids = rows.map((r) => r.id),
      visible = new Set(ids);
    function refresh() {
      const selected = new Map<string, Set<string>>();
      if (instance) {
        for (const { start, end } of instance.getSelectedCellRanges()) {
          const top = Math.min(start.row, end.row),
            bottom = Math.max(start.row, end.row);
          if (top < instance.columnHeaderLevelCount) continue;
          for (let y = top; y <= bottom && selected.size < 50; y++) {
            const id = instance.getCellOriginRecord(0, y)?.id;
            if (!id || !visible.has(id)) continue;
            const fields = selected.get(id) ?? new Set<string>();
            for (
              let x = Math.min(start.col, end.col);
              x <= Math.max(start.col, end.col);
              x++
            )
              if (columns[x]) fields.add(columns[x].id);
            if (fields.size) selected.set(id, fields);
          }
        }
      }
      const cells = Array.from(selected, ([row, fields]) => ({
        row,
        columns: [...fields],
      }));
      // Preserve view order and include focused rows even beyond the normal sample.
      const sample = new Set(selected.keys());
      for (const id of ids) {
        if (sample.size >= 50) break;
        sample.add(id);
      }
      publish!({
        id: table.id,
        readonly: !!view.readOnly,
        view: {
          id: view.id,
          title: view.title,
          layout: asList ? "list" : (view.layout ?? "grid"),
          total: ids.length,
        },
        rows: ids.filter((id) => sample.has(id)),
        columns: columns.map((f) => f.id),
        cells,
      });
    }
    refresh();
    if (!instance) return;
    const events = [
      instance.on(TABLE_EVENT_TYPE.SELECTED_CELL, refresh),
      instance.on(TABLE_EVENT_TYPE.SELECTED_CLEAR, refresh),
    ];
    return () => {
      for (const event of events) instance.off(event);
    };
  }, [
    props.onContext,
    props.embedded,
    table.id,
    rows,
    columns,
    view,
    asList,
    grid,
  ]);
  useLayoutEffect(() => {
    if (reveal.current) {
      grid.current?.scrollToCell({ col: columns.length - 1 });
      reveal.current = false;
    }
  }, [fields]);
  useLayoutEffect(() => {
    if (guest) return;
    function highlight(event: Event) {
      const detail = (event as CustomEvent<{ table: string; row: string }>)
        .detail;
      const instance = grid.current;
      if (!instance || detail.table !== table.id || !columns.length) return;
      const cell = recordCell(instance, detail.row, columns[0].id);
      if (cell) {
        instance.selectCell(cell.col, cell.row, false, false, true);
        event.preventDefault();
      }
    }
    window.addEventListener("luma-ai-row", highlight);
    return () => window.removeEventListener("luma-ai-row", highlight);
  }, [table, columns, guest]);
  useLayoutEffect(() => {
    const instance = grid.current;
    if (!instance) return;
    showStats("");
    if (inserted.current) {
      const id = inserted.current;
      inserted.current = undefined;
      const cell = columns.length && recordCell(instance, id, columns[0].id);
      if (cell) {
        const { col, row } = cell;
        instance.selectCell(col, row);
        if (["text", "number", "url"].includes(columns[0].type))
          instance.startEditCell(col, row);
        else {
          const { left, top, width, height } = instance.getCellRelativeRect(
            col,
            row,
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
  const [pendingRow, requestRow] = useState<{
    row: Row;
    index?: number;
    templateId: string | null;
    draftFields?: Map<string, Field>;
  }>();
  function add(
    extra: Record<string, string> = {},
    draftFields?: Map<string, Field>,
    templateId: string | null = view.layout === "form"
      ? null
      : (table.recordDefaults?.["view-" + view.id] ??
        table.recordDefaults?.table ??
        null),
    parentId?: string,
    index = latest.current.table.rows.length,
  ) {
    // Clearing search here would reset all held rows before the new editor opens.
    if (!gridView) search("");
    const id = crypto.randomUUID();
    const template = table.recordTemplates?.find((t) => t.id === templateId);
    if (template?.doc && table.detailMode === "off")
      return warn(tr("请先开启详情正文"));
    const seeded = template
      ? readSheet({
          ...table,
          views: [],
          rows: [
            recordFromTemplate(
              table,
              template.id,
              id,
              format(new Date(), "yyyy-MM-dd"),
            ),
          ],
        }).rows[0].cells
      : {};

    const row = {
      id,
      parentId,
      cells: {
        [primary.id]: "",
        ...(states.length ? { status: filter || states[0] } : {}),
        ...seeded,
        ...extra,
      },
    };
    if (view.layout === "form") {
      const problem = checkNewRow(
        { ...table, fields: fields.map((f) => draftFields?.get(f.id) ?? f) },
        row,
      );
      if (problem) return warn(problem);
    } else if (
      fields.some((f) => f.constraints) &&
      !draftFields?.size &&
      checkNewRow(table, row)
    ) {
      requestRow({ row, templateId, draftFields, index });
      return;
    }
    if (template || parentId) showDetail(row.id);
    else if (view.layout === "form") inserted.current = undefined;
    else if (asList || (view.layout && view.layout !== "grid"))
      showDetail(row.id);
    else inserted.current = row.id;
    return save(
      {
        ...latest.current.table,
        ...(draftFields?.size
          ? { fields: fields.map((f) => draftFields.get(f.id) ?? f) }
          : {}),
        rows: [
          ...latest.current.table.rows.slice(0, index),
          row,
          ...latest.current.table.rows.slice(index),
        ],
      },
      template
        ? {
            op: "command",
            label: tr("从记录模板新建"),
            recordTemplateId: template.id,
            templateRowId: row.id,
          }
        : { op: "insert", row },
    );
  }
  const rangeLauncher = useRef(launchRange);
  rangeLauncher.current = launchRange;
  function launchRange(kind: RangeTarget["kind"], row?: string, field?: Field) {
    const instance = grid.current;
    const range = instance?.getSelectedCellRanges()[0];
    let ids: string[] = [],
      selectedFields: string[] = [];
    if (
      range &&
      instance &&
      range.start.row >= instance.columnHeaderLevelCount &&
      range.end.row >= instance.columnHeaderLevelCount
    ) {
      for (
        let y = Math.min(range.start.row, range.end.row);
        y <= Math.max(range.start.row, range.end.row);
        y++
      ) {
        const id = instance.getCellOriginRecord(0, y)?.id;
        if (id) ids.push(id);
      }
      selectedFields = columns
        .slice(
          Math.min(range.start.col, range.end.col),
          Math.max(range.start.col, range.end.col) + 1,
        )
        .map((f) => f.id);
    }
    if (ids.length === 1 && selectedFields.length === 1 && !row) {
      ids = [];
      selectedFields = [];
    }
    if (row && menu && "id" in menu) {
      ids = menuRows;
      selectedFields = menu.rangeFields ?? (field ? [field.id] : []);
    } else if (field) {
      ids = checked;
      selectedFields = menuFields.length
        ? menuFields.map((f) => f.id)
        : [field.id];
    } else if (checked.length) ids = checked;
    rangeDialog({
      kind: view.readOnly && kind !== "copy" ? "locate" : kind,
      ids,
      fields: selectedFields,
    });
    setMenu(undefined);
  }
  function locate(id: string, field: string) {
    rangeDialog(undefined);
    const instance = grid.current;
    if (!instance || !columns.some((f) => f.id === field)) return;
    const cell = recordCell(instance, id, field);
    if (!cell) return;
    instance.scrollToCell(cell);
    instance.selectCell(cell.col, cell.row);
    instance.getElement().focus();
  }
  const panel = useRef<HTMLDivElement>(null);
  const targetRow =
    linked && rows.find((r) => linked.indices.has(byRecord.get(r.id)!));
  useEffect(() => {
    if (!linked || linked.local) return;
    if (linked.scroll) revealLinked(panel.current);
    if (!targetRow || !columns.length || !gridView) return;
    const instance = grid.current;
    if (!instance) return;
    const cell = recordCell(instance, targetRow.id, columns[0].id);
    if (cell) {
      instance.scrollToCell(cell);
      instance.selectCells([
        { start: cell, end: { row: cell.row, col: columns.length - 1 } },
      ]);
    }
  }, [linked, targetRow?.id]);
  useEffect(() => {
    const instance = grid.current;
    if (!instance || !link.port) return;
    let timer: number | undefined;
    const handler = instance.on(
      TABLE_EVENT_TYPE.CLICK_CELL,
      ({ row, col, event }) => {
        clearTimeout(timer);
        if (
          row < instance.columnHeaderLevelCount ||
          !event ||
          event.detail > 1 ||
          !["text", "number"].includes(columns[col]?.type) ||
          columns[col].multiline
        )
          return;
        const id = instance.getCellOriginRecord(col, row)?.id;
        if (id) timer = window.setTimeout(() => pickLinked(id), 300);
      },
    );
    return () => {
      clearTimeout(timer);
      instance.off(handler);
    };
  }, [link.port, gridView, byRecord, columns]);
  useLayoutEffect(() => {
    const el = panel.current;
    const main = el?.closest("main");
    if (
      !main ||
      !el ||
      props.embedded ||
      (view.layout !== "board" && view.layout !== "calendar")
    )
      return;
    main.scrollTop = 0;
    const fit = () => {
      el.style.height =
        Math.max(
          240,
          main.getBoundingClientRect().bottom -
            el.getBoundingClientRect().top -
            main.scrollTop -
            parseFloat(getComputedStyle(main).paddingBottom),
        ) + "px";
    };
    const observer = new ResizeObserver(fit);
    observer.observe(main);
    for (const child of el.parentElement!.children)
      if (child !== el) observer.observe(child);
    fit();
    return () => {
      observer.disconnect();
      el.style.removeProperty("height");
    };
  }, [view.id, view.layout, !!props.embedded]);
  const [finding, setFinding] = useState<string | null>(null);
  const [totalHits, setTotalHits] = useState(0);
  const finder = useRef<SearchComponent | null>(null);
  const [current, setCurrent] = useState(0);
  const filterInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (props.embedded || record) return;
    function open(e: KeyboardEvent) {
      if (!findShortcut(e) || activeDialog()) return;
      e.preventDefault();
      e.stopPropagation();
      if (grid.current) setFinding((value) => value ?? "");
      else setMode(tr("搜索"));
      const input = grid.current
        ? document.querySelector<HTMLInputElement>("[data-table-find] input")
        : filterInput.current;
      input?.focus();
      input?.select();
    }
    window.addEventListener("keydown", open, true);
    return () => window.removeEventListener("keydown", open, true);
  }, [props.embedded, record, grid]);
  useEffect(() => {
    setFillMenu(undefined);
    setResizingRow(undefined);
  }, [rows, columns, view.id, asList]);
  useEffect(() => setFinding(null), [view.id, view.layout, asList, opened]);
  function showHit(result: ReturnType<SearchComponent["search"]>) {
    setTotalHits(result.results.length);
    setCurrent(result.index);
    const hit = result.results[result.index];
    if (hit?.col != null && hit.row != null)
      grid.current?.selectCell(hit.col, hit.row);
  }
  useLayoutEffect(() => {
    const instance = grid.current;
    if (!instance || !finding) {
      setTotalHits(0);
      setCurrent(0);
      return;
    }
    const term = finding.toLowerCase();
    const accent = getComputedStyle(instance.getElement())
      .getPropertyValue("--blue")
      .trim();
    const plugin = new SearchComponent({
      table: instance,
      skipHeader: true,
      autoJump: true,
      scrollOption: { duration: 0 },
      highlightCellStyle: { bgColor: accent + "24" } as TYPES.CellStyle,
      focusHighlightCellStyle: { bgColor: accent + "40" } as TYPES.CellStyle,
      queryMethod: (_q, _value, pos) => {
        if (!pos) return false;
        const record = instance.getCellOriginRecord(pos.col, pos.row);
        const field = columns[pos.col];
        return !!(
          field &&
          record?.id &&
          displayValue(field, record[field.id] ?? "", props.notes)
            .toLowerCase()
            .includes(term)
        );
      },
    });
    finder.current = plugin;
    showHit(plugin.search(finding));
    return () => {
      if (grid.current === instance) plugin.clear();
      finder.current = null;
    };
  }, [grid, finding, rows, columns, props.notes, view, canReorder, asList]);
  const addField = (
    <FieldEditor
      compact={gridView}
      tableId={table.id}
      rows={table.rows}
      notes={props.notes}
      fields={fields}
      close={() => setTarget(undefined)}
      save={saveField}
    />
  );
  const batchToggle = (
    <Button
      size="icon-sm"
      variant="ghost"
      className="batch-toggle"
      aria-label={tr("多选记录")}
      title={tr("多选记录")}
      aria-pressed={batch}
      onClick={() => {
        pick([]);
        setBatch(!batch);
      }}
    >
      {batch ? <SquareCheck /> : <Square />}
    </Button>
  );
  return (
    <>
      {expansion && (
        <ConfirmChange
          title="扩展表格并粘贴？"
          description={expansion.description}
          confirm="扩展并粘贴"
          accept={expansion.apply}
          dismiss={() => confirmExpansion(undefined)}
        />
      )}
      {deleting && (
        <ConfirmChange
          danger
          title={
            deleting.length === 1
              ? tr("删除字段") + "「" + deleting[0].title + "」？"
              : tr("删除选中的 {n} 列？").replace(
                  "{n}",
                  String(deleting.length),
                )
          }
          description={
            tr("将删除「") +
            deleting.map((f) => f.title).join("、") +
            tr("」及整列数据，影响所有视图。")
          }
          confirm="确认删除字段"
          dismiss={() => confirmDelete(undefined)}
          accept={() => {
            confirmDelete(undefined);
            removeField(deleting.map((f) => f.id));
          }}
        />
      )}
      {sizing && !locked && sizingCol >= 0 && (
        <WidthDialog
          target={sizing}
          close={() => size(undefined)}
          apply={(value) => {
            size(undefined);
            if (typeof value === "number")
              saveView({
                ...view,
                widths: { ...view.widths, [sizing.fieldId]: value },
              });
            else
              resizeColumns("fit", value === "one" ? [sizingCol] : undefined);
          }}
        />
      )}
      {moving && (
        <TransferRecords
          source={table.id}
          ids={moving}
          close={() => {
            transfer(undefined);
            pick([]);
          }}
        />
      )}
      {rangeTarget && (
        <RangeTools
          initial={rangeTarget}
          readOnly={view.readOnly}
          table={table}
          columns={columns}
          rows={rows.map((r) => ({
            id: r.id,
            cells: r as Record<string, string>,
          }))}
          close={() => rangeDialog(undefined)}
          locate={locate}
          apply={(next, label) => {
            save(next, { op: "command", label });
            rangeDialog(undefined);
            pick([]);
          }}
        />
      )}
      {pendingRow && (
        <RequiredRecord
          table={table}
          row={pendingRow.row}
          close={() => requestRow(undefined)}
          create={(cells) => {
            requestRow(undefined);
            add(
              cells,
              pendingRow.draftFields,
              pendingRow.templateId,
              pendingRow.row.parentId,
              pendingRow.index,
            );
          }}
        />
      )}
      {record && (
        <ViewLoader fallback={null}>
          <RecordDetail
            key={record.id}
            table={table}
            fields={fields}
            row={projected.find((r) => r.id === record.id)!}
            readOnly={view.readOnly}
            runButton={(f) => runButton(f, record.id)}
            parentChange={
              tree || record.parentId || graph.children.has(record.id)
                ? (id) => reparent(record.id, id)
                : undefined
            }
            navigate={showDetail}
            comment={(comments) =>
              save(
                {
                  ...table,
                  rows: table.rows.map((r) =>
                    r.id === record.id ? { ...r, comments } : r,
                  ),
                },
                { op: "command", label: tr("记录备注") },
              )
            }
            write={write}
            close={() => {
              showDetail(undefined);
              grid.current?.getElement().focus();
            }}
          />
        </ViewLoader>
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
      {finding !== null && gridView && !asList && (
        <div data-table-find="">
          <PageFind
            label={tr("查找表格")}
            needle={finding}
            change={setFinding}
            index={current}
            total={totalHits}
            step={(d) => {
              if (finder.current)
                showHit(d > 0 ? finder.current.next() : finder.current.prev());
            }}
            close={() => {
              setFinding(null);
              grid.current?.getElement().focus({ preventScroll: true });
            }}
          />
        </div>
      )}
      {!guest && !props.embedded && !view.readOnly && (
        <div className="table-actions">
          <ViewLoader fallback={null}>
            <Recycle resource={table} />
            <Automation
              fields={fields}
              table={table}
              save={(rules) =>
                save(
                  { ...table, rules },
                  { op: "command", label: tr("自动化") },
                )
              }
            />
            <Exchange
              grid={grid}
              table={table}
              rows={rows}
              all={projected}
              columns={columns}
              append={(newRows, fields) =>
                save(
                  { ...table, fields, rows: [...table.rows, ...newRows] },
                  { op: "command", label: tr("导入") },
                )
              }
            />
          </ViewLoader>
        </div>
      )}
      <div className="tools view-tools">
        {!locked && !props.embedded && view.layout === "form" && (
          <ViewLoader fallback={null}>
            <FormStudio table={table} view={view} save={saveView} />
          </ViewLoader>
        )}
        {canSwitchList && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => setMobileList(!mobileList)}
          >
            {tr(asList ? "切换到网格" : "切换到列表")}
          </Button>
        )}
        {filterLink && (
          <Button size="sm" variant="ghost" onClick={link.clear}>
            清除联动筛选
          </Button>
        )}
        {linked && !linked.local && !targetRow && linked.indices.size > 0 && (
          <small role="status">关联记录不在当前视图</small>
        )}
        {props.embedded ? (
          props.embedded.picker
        ) : (
          <Views
            fields={fields}
            views={views}
            view={view}
            select={select}
            tableId={table.id}
            save={(after, id) => saveView(after, false, id)}
            reorder={(views) =>
              !guest &&
              props.save(
                { ...table, views },
                { op: "command", label: tr("移动视图") },
              )
            }
          />
        )}
        <span />
        {!guest && !view.readOnly && view.layout !== "form" && (
          <RecordTemplates
            key={"templates-" + view.id}
            table={table}
            viewId={view.id}
            add={(id) => add({}, undefined, id)}
          />
        )}
        {!guest && (
          <ViewStyle
            key={view.id}
            fields={fields}
            view={view}
            save={(v) => saveView(v, true)}
          />
        )}
        {schema && !gridView && !view.readOnly && addField}
        {gridView && view.group && batchToggle}
        {gridView && !props.embedded && (
          <Button size="sm" variant="ghost" onClick={() => compare(true)}>
            <TableCellsSplit size={14} />
            {tr("对照阅读")}
          </Button>
        )}
        {gridView && comparing && (
          <ViewLoader fallback={tr("加载中…")}>
            <CompareTable
              key={view.id}
              fields={columns}
              rows={rows}
              notes={props.notes}
              storage={guest ? undefined : viewKey + ":comparison:" + view.id}
              close={() => compare(false)}
            />
          </ViewLoader>
        )}
        {!locked && (
          <>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setMode(mode === tr("筛选") ? "" : tr("筛选"))}

              aria-pressed={
                !!filter ||
                !!view.conditions?.length ||
                !!view.extraConditions?.length
              }
            >
              <Filter />
              {tr("筛选")}
            </Button>
            <div className="flex items-center sort-controls">
              {showDateShortcut && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => saveView({ ...view, sort: !sort })}
                  aria-pressed={sort}
                >
                  <ArrowDownUp />
                  {sort ? tr("日期升序") : tr("排序")}
                </Button>
              )}
              <Rules
                sort
                fields={fields}
                view={view}
                save={saveView}
                showSortLabel={!showDateShortcut}
              />
            </div>
            {!guest && (
              <ColumnTools
                visible={columns}
                resize={gridView && !asList ? resizeColumns : undefined}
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
                primary={primary.id}
                changePrimary={(primary) =>
                  save(
                    { ...table, primary },
                    { op: "command", label: tr("主字段") },
                  )
                }
                remove={removeField}
              />
            )}
          </>
        )}
        {/* Reserve the button footprint so the first edit cannot wrap the toolbar and shift the grid. */}
        {canHold && (
          <Button
            className={pendingCount ? undefined : "invisible"}
            disabled={!pendingCount}
            aria-hidden={!pendingCount}
            variant="ghost"
            size="sm"
            aria-label={tr("更新视图") + " (" + pendingCount + ")"}
            title={tr(
              "{count} 条记录的位置或可见性已变化，点击重新应用筛选和排序。",
            ).replace("{count}", String(pendingCount))}
            onClick={() => setHeld(undefined)}
          >
            <RefreshCw className="text-primary" />
            <span className="max-sm:hidden">{tr("更新视图")}</span>
            <span className="sm:hidden">{tr("更新")}</span>
            <span className="rounded bg-primary/10 px-1.5 text-xs text-primary tabular-nums">
              {pendingCount}
            </span>
          </Button>
        )}
        {gridView && !asList && (
          <Button
            size="icon-sm"
            variant="ghost"
            title={tr("选区工具")}
            aria-label={tr("选区工具")}
            onClick={() => launchRange("replace")}
          >
            <TableCellsSplit />
          </Button>
        )}
        <Button
          size="icon-sm"
          variant="ghost"
          title={tr("搜索")}
          aria-pressed={!!query || mode === tr("搜索")}
          aria-label={phrase("搜索{name}", primary.title)}
          onClick={() => setMode(mode === tr("搜索") ? "" : tr("搜索"))}
        >
          <Search />
        </Button>
      </div>
      {!!view.columnGroups?.length && (
        <div className="flex gap-1 px-3 flex-wrap">
          {view.columnGroups.map((g, i) => (
            <Button
              key={i}
              size="xs"
              variant="ghost"
              disabled={locked}
              aria-expanded={!g.collapsed}
              onClick={() =>
                saveView({
                  ...view,
                  columnGroups: view.columnGroups?.map((x) =>
                    x === g ? { ...g, collapsed: !g.collapsed } : x,
                  ),
                })
              }
            >
              {g.collapsed ? "▸" : "▾"} {g.title} · {g.fields.length}
            </Button>
          ))}
        </div>
      )}
      {temporary && (
        <div className="tools">
          <Button variant="outline" size="sm" onClick={() => quick(undefined)}>
            {tr("临时筛选")} ·{" "}
            {fields.find((f) => f.id === temporary.field)?.title} ·{" "}
            {temporary.value || tr("未填写")} ×
          </Button>
        </div>
      )}
      {(view.group || view.layout === "board") && !locked && (
        <div className="tools">
          <label>
            <input
              type="checkbox"
              checked={!!view.hideEmptyGroups}
              onChange={(e) =>
                saveView({ ...view, hideEmptyGroups: e.target.checked })
              }
            />{" "}
            {tr(
              view.layout === "board" ? "隐藏没有记录的分组" : "隐藏空值分组",
            )}
          </label>
        </div>
      )}
      {(mode || query || filter) && (
        <div className="tools">
          {!locked && (mode === tr("筛选") || filter) && (
            <>
              <Rules fields={fields} view={view} save={saveView} />
              {!!view.conditions?.length && !!view.extraConditions?.length && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    saveView({ ...view, eitherGroup: !view.eitherGroup })
                  }
                >
                  {tr(view.eitherGroup ? "或" : "且")}
                </Button>
              )}
              <Rules
                secondary
                fields={fields}
                view={{
                  ...view,
                  conditions: view.extraConditions,
                  matchAny: view.extraAny,
                }}
                save={(v) =>
                  saveView({
                    ...view,
                    extraConditions: v.conditions,
                    extraAny: v.matchAny,
                  })
                }
              />
            </>
          )}
          {!locked && !!states.length && (mode === tr("筛选") || filter) && (
            <Picker
              label={phrase("按{name}筛选", status.title)}
              value={filter}
              options={[
                { label: phrase("全部{name}", status.title), value: "" },
                ...states.map((value, i) => ({
                  value,
                  label: value,
                  color: optionColor(status, i),
                  status: isStatus(status),
                })),
              ]}
              change={(filter) => saveView({ ...view, filter })}
            />
          )}
          {(mode === tr("搜索") || query) && (
            <Input
              autoFocus
              ref={filterInput}
              className="max-w-60"
              value={query}
              onChange={(e) => search(e.target.value)}
              placeholder={phrase("搜索{name}", primary.title)}
            />
          )}
          <Button
            variant="ghost"
            size="icon"
            aria-label={tr("关闭并清除")}
            onClick={() => {
              setMode("");
              search("");
              if (
                filter ||
                view.conditions?.length ||
                view.extraConditions?.length
              )
                saveView({
                  ...view,
                  conditions: [],
                  extraConditions: [],
                  filter: "",
                });
            }}
          >
            <X />
          </Button>
        </div>
      )}
      {batch && (
        <div className="tools flex-wrap">
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              pick(checked.length === rows.length ? [] : rows.map((r) => r.id))
            }
          >
            {tr("选择当前结果")} ({checked.length})
          </Button>
          {!guest && !view.readOnly && (
            <Button
              variant="outline"
              size="sm"
              disabled={!checked.length}
              onClick={() => transfer(checked)}
            >
              {tr("跨表移动")}
            </Button>
          )}
          {batchField && (
            <>
              <div>
                <Picker
                  label={tr("批量字段")}
                  value={batchField.id}
                  change={choose}
                  options={editable.map((f) => ({
                    value: f.id,
                    label: f.title,
                  }))}
                />
              </div>
              <Input
                className="max-w-40"
                placeholder={tr("批量写入值")}
                value={value}
                onChange={(e) => input(e.target.value)}
              />
              <Button
                variant="outline"
                size="sm"
                disabled={!checked.length}
                onClick={() => batchWrite()}
              >
                {tr("批量修改")}
              </Button>
            </>
          )}
          <Button
            variant="outline"
            size="sm"
            disabled={!checked.length}
            onClick={() => {
              if (confirm(tr("删除所选记录？"))) batchWrite(true);
            }}
          >
            {tr("批量删除")}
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
      <div
        ref={panel}
        data-panel={props.embedded ? undefined : view.layout}
        className={
          fullPage
            ? "scroll grid-scroll page-grid"
            : gridView && !asList
              ? "scroll grid-scroll"
              : "scroll"
        }
      >
        {view.layout === "map" ? (
          <ViewLoader fallback={null}>
            <MapView
              blockId={props.embedded?.linkId}
              linkage={
                link.port
                  ? {
                      focus:
                        linked && !linked.local && !filterLink
                          ? targetRow?.id
                          : undefined,
                      pick: pickLinked,
                      clear: link.clear,
                      change: linked,
                    }
                  : undefined
              }
              key={view.id}
              table={table}
              view={view}
              ids={rows.map((r) => r.id)}
              saveView={saveView}
              save={(next) =>
                save(next, { op: "command", label: tr("编辑地点") })
              }
              open={showDetail}
              add={add}
              embedded={!!props.embedded}
            />
          </ViewLoader>
        ) : view.layout === "timeline" || view.layout === "gantt" ? (
          <ViewLoader fallback={null}>
            <Timeline
              key={view.id}
              table={table}
              view={view}
              rows={rows as Record<string, string>[]}
              primary={primary}
              open={showDetail}
              save={(next, label) => save(next, { op: "command", label })}
              embedded={!!props.embedded}
              saveView={saveView}
            />
          </ViewLoader>
        ) : view.layout === "chart" || view.layout === "dashboard" ? (
          <ViewLoader fallback={null}>
            <Charts
              link={(ids) => link.emit(ids.map((id) => byRecord.get(id)!))}
              key={view.id}
              view={view}
              fields={fields}
              primary={primary}
              open={showDetail}
              rows={rows.map((r) => ({
                id: r.id,
                cells: r as Record<string, string>,
              }))}
              save={saveView}
            />
          </ViewLoader>
        ) : asList || (view.layout && view.layout !== "grid") ? (
          <Layouts
            hidden={hidden}
            primary={primary}
            table={table}
            key={view.id}
            {...{ rows, fields, columns, write, add }}
            view={asList ? { ...view, layout: "list" } : view}
            notes={props.notes}
            selected={targetRow?.id}
            open={(id) => {
              if (!pickLinked(id) || targetRow?.id === id) showDetail(id);
            }}
          />
        ) : (
          <div className="sheet canvas-sheet">
            <div className="flex">
              {!view.group && link.port?.numbers && (
                <GridGutter
                  rows={rows}
                  geometry={layout}
                  height={rowHeight}
                  offset={offset}
                  header="POI"
                  width={44}
                  className="border-r border-border"
                >
                  {(r, _, style) => {
                    const number = link.port!.numbers![byRecord.get(r.id)!];
                    return (
                      <Button
                        key={r.id}
                        variant="ghost"
                        size="sm"
                        disabled={!number}
                        aria-label={number ? "定位 POI " + number : undefined}
                        className="absolute w-full border-b border-border rounded-none px-0"
                        style={style}
                        onClick={() => pickLinked(r.id)}
                      >
                        {number ? (
                          <span className="rounded-full px-1 min-w-5 text-xs text-white bg-[var(--blue)]">
                            {number}
                          </span>
                        ) : (
                          "—"
                        )}
                      </Button>
                    );
                  }}
                </GridGutter>
              )}
              {!view.group && (
                <GridGutter
                  rows={rows}
                  geometry={layout}
                  height={rowHeight}
                  offset={offset}
                  header={batchToggle}
                  className="border-r border-border"
                >
                  {(r, index, style) => (
                    <Button
                      key={r.id}
                      variant="ghost"
                      size="sm"
                      className="absolute w-full border-b border-border rounded-none px-0 group"
                      style={style}
                      aria-label={tr("第 ") + (index + 1) + tr(" 行操作")}
                      draggable={tree ? !view.readOnly : canMove}
                      onDragStart={(e) =>
                        e.dataTransfer.setData("application/x-luma-row", r.id)
                      }
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (tree && !view.readOnly) {
                          const source = e.dataTransfer.getData(
                            "application/x-luma-row",
                          );
                          if (source) reparent(source, r.id);
                        } else if (canMove)
                          rowAction(
                            "move",
                            e.dataTransfer.getData("application/x-luma-row"),
                            r.id,
                          );
                      }}
                      aria-pressed={picked.includes(r.id)}
                      onClick={() =>
                        batch
                          ? pick(
                              picked.includes(r.id)
                                ? picked.filter((id) => id !== r.id)
                                : [...picked, r.id],
                            )
                          : setMenu({
                              id: r.id,
                              top: Number(style.top),
                              left: -36,
                            })
                      }
                    >
                      <span className={batch ? "" : "group-hover:hidden"}>
                        {batch
                          ? picked.includes(r.id)
                            ? "☑"
                            : "☐"
                          : index + 1}
                      </span>
                      {!batch && (
                        <GripVertical className="hidden group-hover:block" />
                      )}
                    </Button>
                  )}
                </GridGutter>
              )}
              {tree && (
                <TreeGutter
                  {...{
                    rows,
                    stats: summaries,
                    tree: graph,
                    folded,
                    fold,
                    offset,
                    geometry: layout,
                    height: rowHeight,
                    move: reparent,
                    readOnly: view.readOnly,
                    metric: fields.find((f) => f.id === view.treeMetric)?.title,
                    average: view.treeAverage,
                  }}
                />
              )}
              <div className="relative flex-1 min-w-0">
                <div
                  ref={host}
                  className="vgrid"
                  data-suspend-grid-ime={
                    menu || fillMenu || finding !== null ? true : undefined
                  }
                  role="region"
                  aria-label={tr("任务表格，方向键选择，回车编辑")}
                  style={{
                    height: fullPage
                      ? undefined
                      : layout && rows.length
                        ? layout.total + 1
                        : (layout?.header ?? headerHeight) +
                          (rows.length
                            ? rowHeight * (rows.length + grouped)
                            : 54) +
                          1,
                  }}
                  onKeyDownCapture={(e) => {
                    if (e.nativeEvent.isComposing) e.stopPropagation();
                  }}
                />
                {!rows.length && (
                  <p className="sr-only" aria-live="polite">
                    {emptyText}
                  </p>
                )}
                {fillMenu && (
                  <GridMenu
                    point={fillMenu}
                    title={tr("填充选区")}
                    close={() => setFillMenu(undefined)}
                    restoreFocus={() => grid.current?.getElement().focus()}
                    groups={[
                      [
                        {
                          label: tr("复制单元格"),
                          icon: Copy,
                          run: () => fillMenu.run(false),
                        },
                        {
                          label: tr("填充序列"),
                          icon: ArrowDownUp,
                          run: () => fillMenu.run(true),
                        },
                      ],
                    ]}
                  />
                )}
                {menu &&
                  ("field" in menu ? (
                    <GridMenu
                      point={menu}
                      field={menu.field}
                      key={menu.left + ":" + menu.top}
                      close={closeMenu}
                      restoreFocus={() => grid.current?.getElement().focus()}
                      groups={[
                        [
                          {
                            icon: Pencil,
                            label: tr("编辑字段"),
                            run: () => {
                              setMenu(undefined);
                              setTarget({
                                field: menu.field,
                                anchor: menu.anchor,
                              });
                            },
                          },
                          ...(guest || props.embedded
                            ? []
                            : [
                                {
                                  icon: Copy,
                                  label:
                                    menuFields.length > 1
                                      ? tr("复制选中的 {n} 列").replace(
                                          "{n}",
                                          String(menuFields.length),
                                        )
                                      : tr("复制字段"),
                                  disabled: locked,
                                  run: copyFields,
                                },
                              ]),
                        ],
                        guest || props.embedded
                          ? []
                          : [
                              {
                                icon: PanelLeftClose,
                                label: tr("左侧插入字段"),
                                disabled: locked,
                                run: () => insertField(menu.field, "left"),
                              },
                              {
                                icon: PanelRightClose,
                                label: tr("右侧插入字段"),
                                disabled: locked,
                                run: () => insertField(menu.field, "right"),
                              },
                            ],
                        locked ? [] : sortActions(menu.field.id),
                        widthMenu(
                          menu.indices.length > 1,
                          !!locked,
                          () => resizeColumns("fit", menu.indices),
                          () => resizeColumns("fit"),
                          () => exactWidth(columns.indexOf(menu.field)),
                        ),
                        [
                          {
                            icon: Layers,
                            label: tr("选区工具"),
                            run: () =>
                              launchRange("replace", undefined, menu.field),
                          },
                          {
                            icon: Layers,
                            label: tr("按此字段分组"),
                            run: () => {
                              saveView({
                                ...view,
                                group: menu.field.id,
                                subgroup: "",
                              });
                              setMenu(undefined);
                            },
                          },
                        ],
                        guest ||
                        props.embedded ||
                        (menuFields.length === 1 &&
                          menu.field.id === primary.id)
                          ? []
                          : [
                              {
                                icon: Trash2,
                                label: includesPrimary
                                  ? tr("含主字段，无法删除")
                                  : menuFields.length > 1
                                    ? tr("删除选中的 {n} 列").replace(
                                        "{n}",
                                        String(menuFields.length),
                                      )
                                    : tr("删除字段"),
                                destructive: true,
                                disabled: !!locked || includesPrimary,
                                run: () => {
                                  setMenu(undefined);
                                  confirmDelete(menuFields);
                                },
                              },
                            ],
                      ]}
                    />
                  ) : (
                    table.rows.some((r) => r.id === menu.id) && (
                      <GridMenu
                        point={menu}
                        key={menu.left + ":" + menu.top}
                        close={closeMenu}
                        restoreFocus={() => grid.current?.getElement().focus()}
                        groups={[
                          [
                            ...(table.detailMode === "off"
                              ? []
                              : [
                                  {
                                    icon: SquareArrowOutUpRight,
                                    label: tr("打开详情"),
                                    run: () => {
                                      showDetail(menu.id);
                                      setMenu(undefined);
                                    },
                                  },
                                ]),
                            {
                              icon: Copy,
                              label:
                                menuRows.length > 1
                                  ? tr("复制选中的 {n} 行").replace(
                                      "{n}",
                                      String(menuRows.length),
                                    )
                                  : tr("复制行"),
                              disabled: view.readOnly,
                              run: copyRows,
                            },
                          ],
                          [
                            {
                              icon: Copy,
                              label: tr("复制选项"),
                              run: () =>
                                launchRange("copy", menu.id, menu.cell),
                            },
                            {
                              icon: TableCellsSplit,
                              label: tr("选区工具"),
                              run: () =>
                                launchRange("replace", menu.id, menu.cell),
                            },
                            ...(menu.cell
                              ? [
                                  {
                                    icon: Filter,
                                    label: tr("只看相同值"),
                                    run: () => {
                                      const field = menu.cell!.id;
                                      quick({
                                        field,
                                        value:
                                          projected.find(
                                            (r) => r.id === menu.id,
                                          )?.cells[field] ?? "",
                                      });
                                      setMenu(undefined);
                                    },
                                  },
                                ]
                              : []),
                          ],
                          [
                            {
                              icon: SquareArrowOutUpRight,
                              label:
                                menuRows.length > 1
                                  ? tr("跨表移动 {n} 行").replace(
                                      "{n}",
                                      String(menuRows.length),
                                    )
                                  : tr("跨表移动"),
                              disabled: !!guest || view.readOnly,
                              run: () => {
                                transfer(menuRows);
                                setMenu(undefined);
                              },
                            },
                          ],
                          tree ? treeActions(menu.id) : [],
                          [-1, 1].map((dir) => ({
                            icon: dir > 0 ? PanelBottomClose : PanelTopClose,
                            label: tr(dir > 0 ? "下方插入行" : "上方插入行"),
                            disabled: !canMove,
                            run: () => {
                              add(
                                {},
                                undefined,
                                undefined,
                                tree
                                  ? graph.byId.get(menu.id)?.parentId
                                  : undefined,
                                table.rows.findIndex((r) => r.id === menu.id) +
                                  (dir > 0 ? 1 : 0),
                              );
                              setMenu(undefined);
                            },
                          })),
                          [
                            {
                              icon: Trash2,
                              label:
                                menuRows.length > 1
                                  ? tr("删除选中的 {rows} 行").replace(
                                      "{rows}",
                                      String(menuRows.length),
                                    )
                                  : tr("删除行"),
                              disabled: view.readOnly,
                              destructive: true,
                              run: () => {
                                if (menuRows.length === 1)
                                  return rowAction("delete", menu.id);
                                if (
                                  confirm(
                                    tr(
                                      "确认删除选中的 {rows} 条完整记录？",
                                    ).replace(
                                      "{rows}",
                                      String(menuRows.length),
                                    ),
                                  )
                                )
                                  batchWrite(true, menuRows);
                              },
                            },
                          ],
                        ]}
                      />
                    )
                  ))}
                {inserting && inserting.viewId === view.id && canReorder && (
                  <FieldEditor
                    tableId={table.id}
                    rows={table.rows}
                    notes={props.notes}
                    fields={fields}
                    anchor={inserting.anchor}
                    close={() => positionField(undefined)}
                    save={(field, edits, renames) =>
                      saveField(field, edits, renames, inserting.before)
                    }
                  />
                )}
                {target &&
                  (target.recordId &&
                  (target.field.type === "location" || target.field.display) ? (
                    <RichCell
                      key={target.recordId + target.field.id}
                      field={target.field}
                      anchor={target.anchor}
                      value={
                        table.rows.find((r) => r.id === target.recordId)?.cells[
                          target.field.id
                        ] ?? ""
                      }
                      save={(v) => write(target.recordId!, target.field.id, v)}
                      close={() => setTarget(undefined)}
                    />
                  ) : target.recordId && special(target.field) ? (
                    <LinkedCell
                      recordId={target.recordId}
                      tableId={table.id}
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
                  ) : target.recordId &&
                    (target.field.type === "multi" ||
                      target.field.type === "choice") ? (
                    <ChoicePicker
                      key={target.recordId + ":" + target.field.id}
                      field={target.field}
                      value={
                        table.rows.find((r) => r.id === target.recordId)?.cells[
                          target.field.id
                        ] ?? ""
                      }
                      anchor={target.anchor}
                      save={(v, updated) =>
                        write(target.recordId!, target.field.id, v, updated)
                      }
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
                              color: optionColor(target.field, i),
                              status: isStatus(target.field),
                            }))),
                      ]}
                      change={(value) =>
                        write(target.recordId!, target.field.id, value)
                      }
                    />
                  ) : (
                    <FieldEditor
                      tableId={table.id}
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
              {schema && !view.readOnly && (
                <div className="field-column">{addField}</div>
              )}
            </div>
            <Button
              variant="ghost"
              className="addrow"
              disabled={view.readOnly}
              onClick={() => add()}
            >
              <Plus />
              {tr("新增行")}
            </Button>
            {fullPage && (
              <div className="grid-horizontal">
                <div />
              </div>
            )}
            <div className="grid-summary sticky bottom-0 z-20 flex gap-4 overflow-x-auto whitespace-nowrap text-xs border-t border-border text-muted-foreground px-3 py-2 bg-muted">
              <span>
                {tr("共")} {currentRows.length} {tr("条记录")}
              </span>
              {!!currentGroups && (
                <span>
                  {currentGroups} {tr("个分组")}
                </span>
              )}
              {columns
                .filter((f) => ["number", "check", "choice"].includes(f.type))
                .map((f) => (
                  <span key={f.id}>
                    {f.title} ·{" "}
                    {f.type === "number" ? (
                      <NumericSummary
                        key={view.id}
                        field={f}
                        rows={currentRows}
                        groups={buckets}
                        mode={view.stats?.[f.id] ?? "sum"}
                        change={
                          locked || guest || props.embedded
                            ? undefined
                            : (m) =>
                                saveView({
                                  ...view,
                                  stats: { ...view.stats, [f.id]: m },
                                })
                        }
                      />
                    ) : f.type === "check" ? (
                      tr("已勾选 ") +
                      currentRows.filter(
                        (r) => (r as Record<string, string>)[f.id] === "1",
                      ).length
                    ) : (
                      f.options
                        ?.map(
                          (o) =>
                            o +
                            " " +
                            currentRows.filter(
                              (r) => (r as Record<string, string>)[f.id] === o,
                            ).length,
                        )
                        .join(" / ")
                    )}
                  </span>
                ))}
              {stats && (
                <span className="ml-auto tabular-nums" aria-live="polite">
                  {stats}
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  );
}

function NumericSummary({
  field,
  rows,
  groups,
  mode: saved,
  change,
}: {
  field: Field;
  rows: Record<string, string>[];
  groups: Map<string, Record<string, string>[]>;
  mode: string;
  change?: (v: string) => void;
}) {
  const [local, select] = useState<string>();
  const mode = change ? saved : (local ?? saved);
  const options = ["sum", "avg", "min", "max", "count"].map((value, i) => ({
    value,
    label: tr(["合计 ", "平均值", "最小值", "最大值", "计数"][i]).trim(),
  }));
  const label =
    options.find((o) => o.value === mode)?.label ?? options[0].label;
  return (
    <Popover>
      <PopoverTrigger className="cursor-pointer hover:underline">
        {label}{" "}
        {aggregate(
          rows.map((r) => r[field.id] ?? ""),
          mode,
        )}
      </PopoverTrigger>
      <PopoverContent
        side="top"
        className="w-[min(300px,94vw)] max-h-[min(80dvh,var(--available-height))] overflow-auto"
      >
        <div className="flex items-center gap-2">
          <span className="shrink-0 text-muted-foreground">
            {tr("统计方式")}
          </span>
          <Picker
            label={tr("统计方式")}
            value={mode}
            options={options}
            change={change ?? select}
          />
        </div>
        <ViewLoader fallback={tr("加载中…")}>
          <ColumnSummary
            field={field.id}
            title={field.title}
            rows={rows}
            groups={groups}
            mode={mode}
            label={label}
          />
        </ViewLoader>
      </PopoverContent>
    </Popover>
  );
}
