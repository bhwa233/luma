import { byFavoriteOrder, moveFavorite } from "./favoriteOrder";
import {iconOf, PageIcon} from "./PageIcon";
import {
  iconImage,
  HOME_BOARD_ID,
  isMapId,
  noteLibrary,
  libraryPropertyFields,
  notePropertyCells,
  noteMeta,
  matchesNoteTag,
  withinNoteLibrary,
  relatedNoteIds,
  noteTargets,
  visibleNoteIds,
  withNoteMetadata,
  tagPath,
  type NoteMetadataPatch,
  projectNoteLibrary,
  withNoteLibrary,
  withNoteProperties,
  removeNoteProperty,
  noteLibraryViewSchema,
  libraryPath,
  type NoteLibrary,
  type NoteLibraryView,
  type NotePropertyField,
  type NotePropertyValues,
} from "@luma/contracts";
import { BoardSelect as Picker } from "./BoardSelect";
import {
  PropertyManager,
  NotePropertyEditor,
  ViewNameDialog,
} from "./NoteLibraryControls";
import type { CSSProperties } from "react";
import { container } from "@luma/contracts";
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  plainText,
  purgeTargets,
  readSheet,
  type Field,
  type Resource,
  type ResourcePatch,
  type TableView,
} from "@luma/contracts";
import { TYPES, TABLE_EVENT_TYPE, type ColumnsDefine } from "@visactor/vtable";
import {
  Check,
  Download,
  Ellipsis,
  FolderInput,
  GripVertical,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Square,
  SquareCheck,
  Star,
  Trash2,
  X,
  LayoutGrid,
  List,
  Table2,
  Hash,
} from "lucide-react";
import { Workspace } from "./References";
import { locale, tr } from "./i18n";
import { prefix } from "./spaces";
import { GridGutter, useCanvasGrid } from "./CanvasGrid";
import { Rules, RowHeight, project } from "./GridTools";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Popover, PopoverTrigger, PopoverContent } from "./ui/popover";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "./ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "./ui/dialog";
import { Surface } from "./ui/surface";
import { download } from "./download";

type Route = "/all" | "/favorites" | "/trash";
type Props = {
  route: Route;
  tagScope?: string;
  tagEpoch?: number;
  title: string;
  active: Resource[];
  disabled: boolean;
  batch: (
    resources: Resource[],
    patch: ResourcePatch,
    label: string,
  ) => Promise<boolean>;
  create: () => void;
  rename: (r: Resource) => void;
  copy: (r: Resource) => void;
};
const kinds = {
  all: tr("全部"),
  note: tr("笔记"),
  table: tr("多维表格"),
  folder: tr("文件夹"),
  shortcut: tr("快捷方式"),
};
const symbols = { note: "▤", table: "▦", folder: "▱", shortcut: "↗" };
const state = new Map<Route, { type: string; query: string; offset: number }>();
const date = new Intl.DateTimeFormat(locale, {
  month: "short",
  day: "numeric",
});
const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
function when(value: string) {
  if (!value) return "—";
  const t = Date.parse(value),
    m = Math.floor((Date.now() - t) / 60000);
  return m < 1
    ? tr("刚刚")
    : m < 60
      ? relative.format(-m, "minute")
      : m < 1440
        ? relative.format(-Math.floor(m / 60), "hour")
        : m < 2880
          ? relative.format(-1, "day")
          : date.format(t);
}
function preview(r: Resource, all: Resource[]) {
  if (r.kind === "note") return plainText(r.doc);
  if (r.kind === "table")
    return readSheet(r)
      .rows.map((row) => Object.values(row.cells).join(" · "))
      .join("\n");
  if (r.kind === "shortcut") return all.find((x) => x.id === r.target)?.title;
  return all
    .filter((x) => x.parent === r.id && !x.purged)
    .map((x) => x.title)
    .join("\n");
}
function iso(time?: number) {
  return time ? new Date(time).toISOString() : "";
}
function preferences(key: string, defaults: TableView) {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(key) ?? "{}") };
  } catch {
    return defaults;
  }
}
export default function ResourceLibrary({
  route,
  tagScope,
  tagEpoch,
  title,
  active,
  batch,
  disabled,
  create,
  rename,
  copy,
}: Props) {
  const {
    all,
    items,
    open,
    db,
    save: saveResource,
    ready,
  } = useContext(Workspace);
  const isCatalog = route === "/all";
  const config = useMemo(() => noteLibrary(all), [all]);
  const home = all.find((r) => r.id === HOME_BOARD_ID);
  const trash = route === "/trash",
    fav = route === "/favorites";
  const key = prefix + "library:" + route;
  const [memory] = useState(() => {
    const v = state.get(route) ?? { query: "", type: "all", offset: 0 };
    state.set(route, v);
    return v;
  });
  const defaults: TableView = {
    id: route,
    title,
    filter: "",
    sort: false,
    sorts: fav
      ? undefined
      : [{ field: trash ? "marked" : "edited", desc: true }],
    hidden: trash || fav ? ["created", ...(trash ? ["edited"] : [])] : [],
  };
  const [savedView, setView] = useState<TableView>(() =>
    preferences(key, defaults),
  );
  const useTimeOrder =
    fav &&
    !savedView.sorts &&
    !items.some((item) => item.favorite && item.favoriteOrder != null);
  const view = useMemo(
    () =>
      useTimeOrder
        ? { ...savedView, sorts: [{ field: "marked", desc: true }] }
        : savedView,
    [savedView, useTimeOrder],
  );
  const [selectedView, setSelectedView] = useState("");
  const [tagId, setTagId] = useState<string | undefined>(tagScope);
  const [within, setWithin] = useState<string>();
  const [linkedTo, setLinkedTo] = useState<string>();
  const related = useMemo(() => isCatalog && linkedTo ? relatedNoteIds(all, linkedTo) : undefined, [isCatalog, all, linkedTo]);
  const linkChoices = useMemo(() => isCatalog ? noteTargets(all, "", undefined, 20000) : [], [isCatalog, all]);
  const linkVisible = useMemo(() => visibleNoteIds(all), [all]);
  useEffect(() => {
    if (isCatalog && tagEpoch) {
      setTagId(tagScope);
      setSelectedView("");
      setBaseNamedView(undefined);
      setWithin(undefined);
      setLinkedTo(undefined);
      const prefs = preferences(key, defaults);
      if (tagScope) {
        setView({
          ...prefs,
          conditions: undefined,
          extraConditions: undefined,
          matchAny: undefined,
          extraAny: undefined,
          eitherGroup: undefined,
          group: undefined,
        });
        tab("note");
        search("");
        toggle(false);
      } else {
        setView(prefs);
        tab(memory.type);
        search(memory.query);
        toggle(!!memory.query);
      }
    }
  }, [tagEpoch]);
  const [viewDialog, setViewDialog] = useState<{
    mode: "new" | "rename";
    view?: NoteLibraryView;
  }>();
  const [propertyEditor, setPropertyEditor] = useState<{
    note: Resource;
    field?: string;
    anchor?: CSSProperties;
  }>();
  const [deleteView, setDeleteView] = useState<NoteLibraryView>();
  const [baseNamedView, setBaseNamedView] = useState<NoteLibraryView>();
  const [type, tab] = useState(memory.type),
    [query, search] = useState(memory.query),
    [offset, scroll] = useState(memory.offset);
  const [selected, pick] = useState<string[]>([]),
    [mode, select] = useState(false),
    [showSearch, toggle] = useState(!!query);
  const [modal, show] = useState<{
    action: "move" | "preview" | "purge";
    items: Resource[];
  }>();
  const blocked = useMemo(() => {
    const ids = new Set(
      modal?.action === "move" ? modal.items.map((r) => r.id) : [],
    );
    const children = new Map<string, string[]>();
    for (const r of active)
      if (r.parent) {
        const group = children.get(r.parent) ?? [];
        group.push(r.id);
        children.set(r.parent, group);
      }
    for (const id of ids)
      for (const child of children.get(id) ?? []) ids.add(child);
    return ids;
  }, [modal, active]);
  const [mobile, compact] = useState(innerWidth <= 760);
  const [times, stamp] =
    useState<
      Map<string, { created: number; edited: number; marked: number }>
    >();
  const [error, fail] = useState("");
  const entries = useMemo(
    () =>
      trash
        ? all.filter(
            (r) => r.deleted && !r.purged && !r.detailOf && !isMapId(r.id),
          )
        : fav
          ? items.filter((r) => r.favorite && !isMapId(r.id))
          : items.filter((r) => !isMapId(r.id)),
    [all, items, trash, fav],
  );
  const byId = useMemo(() => new Map(all.map((r) => [r.id, r])), [all]);
  const path = (r: Resource) => libraryPath(r, byId) || tr("根目录");
  useEffect(() => {
    const media = matchMedia("(max-width:760px)");
    const change = () => compact(media.matches);
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, []);
  useEffect(() => {
    let live = true;
    db.libraryTimes(entries, trash ? "deleted" : fav ? "favorite" : undefined)
      .then((v) => {
        if (live) stamp(v);
      })
      .catch(() => {
        if (live) fail(tr("读取时间失败"));
      });
    return () => {
      live = false;
    };
  }, [db, entries, trash, fav]);
  const fields = useMemo<Field[]>(
    () => [
      { id: "name", title: tr("名称"), type: "text" },
      { id: "path", title: tr(trash ? "原始位置" : "所属目录"), type: "text" },
      ...(trash
        ? [{ id: "marked", title: tr("删除时间"), type: "date" as const }]
        : []),
      { id: "edited", title: tr("最后编辑"), type: "date" },
      ...(fav
        ? [{ id: "marked", title: tr("收藏时间"), type: "date" as const }]
        : []),
      { id: "created", title: tr("创建时间"), type: "date" },
      ...(isCatalog
        ? libraryPropertyFields(config).map((f) =>
            f.id === "tags" || f.id === "aliases"
              ? { ...f, title: tr(f.title) }
              : f,
          )
        : []),
    ],
    [trash, fav, isCatalog, config],
  );
  const activeIds = useMemo(() => new Set(fields.map((f) => f.id)), [fields]);
  const [cardLimit, setCardLimit] = useState(200);
  const alternate =
    isCatalog && (view.layout === "list" || view.layout === "gallery");
  const visibleView = useMemo(
    () => ({
      ...view,
      group: view.group && activeIds.has(view.group) ? view.group : undefined,
      conditions: view.conditions?.filter((c) => activeIds.has(c.field)),
      extraConditions: view.extraConditions?.filter((c) =>
        activeIds.has(c.field),
      ),
      sorts: view.sorts?.filter((c) => activeIds.has(c.field)),
      hidden: view.hidden?.filter((id) => activeIds.has(id)),
      widths:
        view.widths &&
        Object.fromEntries(
          Object.entries(view.widths).filter(([id]) => activeIds.has(id)),
        ),
    }),
    [view, activeIds],
  );
  const manual = fav && !view.sorts?.length;
  const canDrag =
    manual && type === "all" && !query && !view.conditions?.length && !disabled;
  const rows = useMemo(() => {
    const list = entries.filter(
      (r) =>
        (type === "all" || type === r.kind) &&
        (!isCatalog || !tagId || matchesNoteTag(r, config, tagId)) &&
        (!isCatalog || !within || withinNoteLibrary(r, within, byId)) &&
        (!related || related.has(r.id)),
    );
    if (manual) list.sort(byFavoriteOrder);
    const records = list.map((r) => {
      const t = times?.get(r.id);
      return {
        id: r.id,
        cells: {
          name: r.title || tr("未命名"),
          path: path(r),
          edited: iso(t?.edited),
          created: iso(t?.created),
          marked: iso(t?.marked),
          symbol: iconImage(iconOf(r)) ? "" : iconOf(r) || symbols[r.kind],
          star: r.favorite && !fav && !trash ? "  ☆" : "",
          ...(isCatalog ? notePropertyCells(r, config, byId) : {}),
        },
      };
    });
    if (isCatalog)
      return projectNoteLibrary(
        records,
        fields,
        visibleView,
        query.trim(),
        locale,
      ).map((r) => ({ ...r.cells, id: r.id }));
    return project(records, fields, visibleView, [], query.trim());
  }, [
    entries,
    type,
    times,
    visibleView,
    query,
    fields,
    manual,
    byId,
    isCatalog,
    config,
    tagId,
    within,
    related,
  ]);
  const selectedIds = useMemo(() => new Set(selected), [selected]);
  const picked = rows
    .filter((r) => selectedIds.has(r.id))
    .map((r) => byId.get(r.id)!);
  const selecting = mode || !!picked.length;
  const height = mobile ? 64 : (view.height ?? 42);
  function save(v: TableView) {
    if (!selectedView || !isCatalog)
      localStorage.setItem(key, JSON.stringify(v));
    setView(v);
  }
  async function saveConfig(next: NoteLibrary) {
    if (disabled || !ready || !home) return false;
    try {
      const updated = withNoteLibrary(home, next);
      if (JSON.stringify(config) === JSON.stringify(updated.noteLibraryConfig))
        return true;
      return (
        (await saveResource(updated, {
          op: "command",
          label: tr("设置笔记属性与视图"),
        })) === true
      );
    } catch {
      fail(tr("保存失败，请重试"));
      return false;
    }
  }
  function snapshot(title: string, id: string) {
    return noteLibraryViewSchema.parse({
      id,
      title,
      filter: "",
      sort: false,
      query,
      kind: type,
      tagId,
      within,
      linkedTo,
      layout: ["list", "gallery"].includes(visibleView.layout ?? "")
        ? visibleView.layout
        : "grid",
      group: visibleView.group,
      conditions: visibleView.conditions,
      extraConditions: visibleView.extraConditions,
      matchAny: visibleView.matchAny,
      extraAny: visibleView.extraAny,
      eitherGroup: visibleView.eitherGroup,
      sorts: visibleView.sorts,
      hidden: visibleView.hidden,
      widths:
        visibleView.widths &&
        Object.fromEntries(
          Object.entries(visibleView.widths).map(([id, w]) => [
            id,
            Math.max(40, Math.min(2000, w)),
          ]),
        ),
      height: visibleView.height,
    });
  }
  function chooseView(next?: NoteLibraryView) {
    setSelectedView(next?.id ?? "");
    setBaseNamedView(next);
    if (next) {
      setView(next);
      setTagId(next.tagId);
      setWithin(next.within);
      setLinkedTo(next.linkedTo);
      tab(next.kind);
      search(next.query);
      toggle(!!next.query);
    } else {
      setView(preferences(key, defaults));
      setTagId(undefined);
      setWithin(undefined);
      setLinkedTo(undefined);
      tab(memory.type);
      search(memory.query);
      toggle(!!memory.query);
    }
    reset();
  }
  async function saveNamedView(name: string, existing?: NoteLibraryView) {
    if (
      config.views.some(
        (v) =>
          v.id !== existing?.id &&
          v.title.toLocaleLowerCase() === name.toLocaleLowerCase(),
      )
    )
      return false;
    // A concurrently edited view must not be overwritten by a stale draft.
    if (
      existing &&
      JSON.stringify(config.views.find((v) => v.id === existing.id)) !==
        JSON.stringify(existing)
    ) {
      fail(tr("视图已更新，请重新打开"));
      return false;
    }
    const next = snapshot(name, existing?.id ?? "nv-" + crypto.randomUUID());
    const views = existing
      ? config.views.map((v) => (v.id === next.id ? next : v))
      : [...config.views, next];
    if (!(await saveConfig({ ...config, views }))) return false;
    chooseView(next);
    return true;
  }
  function openProperties(r: Resource, field?: string, anchor?: CSSProperties) {
    if (
      disabled ||
      r.kind !== "note" ||
      isMapId(r.id) ||
      r.detailOf ||
      r.pageStyle?.locked
    )
      return;
    setPropertyEditor({ note: r, field, anchor });
  }
  async function saveProperties(patch: NotePropertyValues) {
    return saveMetadata({ properties: patch });
  }
  async function saveMetadata(patch: NoteMetadataPatch) {
    const current = propertyEditor && byId.get(propertyEditor.note.id);
    if (
      !current ||
      current.revision !== propertyEditor!.note.revision ||
      disabled
    )
      return false;
    const next = withNoteMetadata(current, config, patch, items);
    if (
      current.kind === "note" &&
      JSON.stringify(noteMeta(current)) === JSON.stringify(noteMeta(next))
    )
      return true;
    return (
      (await saveResource(next, {
        op: "command",
        label: tr("编辑笔记元数据"),
      })) === true
    );
  }
  useEffect(() => {
    if (
      selectedView &&
      ready &&
      !config.views.some((v) => v.id === selectedView)
    )
      chooseView();
  }, [selectedView, ready, config.views]);
  function clear() {
    pick([]);
    select(false);
  }
  function check(id: string) {
    pick((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }
  function activate(r: Resource) {
    if (selecting) check(r.id);
    else if (trash) show({ action: "preview", items: [r] });
    else open(r);
  }
  const latest = useRef({
    activate,
    byId,
    view: visibleView,
    selectedIds,
    save,
    openProperties,
    selecting,
    config,
  });
  useLayoutEffect(() => {
    latest.current = {
      activate,
      byId,
      view: visibleView,
      selectedIds,
      save,
      openProperties,
      selecting,
      config,
    };
    if (!selectedView || !isCatalog) {
      memory.query = query;
      memory.type = type;
    }
  });
  const columns = useMemo<ColumnsDefine>(() => {
    const visible = fields.filter(
      (f) =>
        f.id === "name" || (!mobile && !visibleView.hidden?.includes(f.id)),
    );
    return visible.map((f, i) => ({
      field: f.id,
      title:
        f.title +
        (visibleView.sorts?.[0]?.field === f.id
          ? visibleView.sorts[0].desc
            ? " ↓"
            : " ↑"
          : ""),
      width: mobile
        ? "100%"
        : (visibleView.widths?.[f.id] ??
          (isCatalog && config.fields.length
            ? i === 0
              ? 260
              : f.id.startsWith("np-")
                ? 160
                : 140
            : visible.length === 1
              ? "100%"
              : i === 0
                ? "43%"
                : 57 / (visible.length - 1) + "%")),
      icon: f.id === "name" ? ({table, col, row}) => {
        const item=latest.current.byId.get(table.getCellOriginRecord(col,row)?.id);
        const src=iconImage(iconOf(item));
        if (!src || !item) return;
        return {type:"image", name:"page-"+item.id+"-"+item.revision,src,
          positionType:TYPES.IconPosition.contentLeft,width:16,height:16,marginRight:7};
      } : undefined,
      fieldFormat: (r: Record<string, string>) =>
        f.id === "name"
          ? (r.symbol ? r.symbol + "   " : "") +
            r.name +
            r.star +
            (mobile
              ? "\n" +
                r.path +
                " · " +
                when(r[trash || fav ? "marked" : "edited"])
              : "")
          : f.id.startsWith("np-")
            ? f.type === "check"
              ? r[f.id] === "true"
                ? "☑"
                : r[f.id] === "false"
                  ? "☐"
                  : ""
              : (r[f.id] ?? "")
            : f.type === "date"
              ? when(r[f.id])
              : r[f.id],
      style: {
        cursor: "pointer",
        bgColor: ({ row, table, col }) =>
          latest.current.selectedIds.has(
            table.getCellOriginRecord(col, row)?.id,
          )
            ? (document.documentElement.dataset.accent ?? "#8B5CF6") + "24"
            : table.theme.underlayBackgroundColor,
        padding: [0, 8, 0, 8],
        ...(mobile ? { lineHeight: 23 } : {}),
        ...(i ? { fontSize: 13 } : {}),
      },
    }));
  }, [fields, mobile, visibleView, isCatalog, config.fields.length]);
  const emptyText = tr(times ? "暂无内容" : "加载中…");
  const { host, grid } = useCanvasGrid(
    () => ({
      columns,
      defaultRowHeight: height,
      enableLineBreak: mobile,
      autoWrapText: false,
      hover: { highlightMode: "row" },
      select: { disableSelect: true },
      resize: { columnResizeMode: mobile ? "none" : "all" },
    }),
    (instance) => {
      instance.on(TABLE_EVENT_TYPE.SCROLL, () => {
        memory.offset = instance.scrollTop;
        scroll(instance.scrollTop);
      });
      instance.on(TABLE_EVENT_TYPE.CLICK_CELL, ({ col, row }) => {
        if (row === 0) {
          const field = instance.getHeaderField(col, row);
          if (typeof field === "string") {
            const v = latest.current.view;
            latest.current.save({
              ...v,
              sorts: [
                {
                  field,
                  desc:
                    v.sorts?.[0]?.field === field ? !v.sorts[0].desc : false,
                },
              ],
            });
          }
          return;
        }
        const r = latest.current.byId.get(
          instance.getCellOriginRecord(col, row)?.id,
        );
        if (!r) return;
        const field = instance.getHeaderField(col, 0);
        if (
          !latest.current.selecting &&
          typeof field === "string" &&
          latest.current.config.fields.some((f) => f.id === field) &&
          isCatalog
        ) {
          const { left, top, width, height } = instance.getCellRelativeRect(
            col,
            row,
          );
          latest.current.openProperties(r, field, { left, top, width, height });
          return;
        }
        latest.current.activate(r);
      });
      instance.on(TABLE_EVENT_TYPE.RESIZE_COLUMN_END, ({ col, colWidths }) => {
        const field = instance.getHeaderField(col, 0),
          v = latest.current.view;
        if (typeof field === "string" && colWidths[col] > 0)
          latest.current.save({
            ...v,
            widths: { ...v.widths, [field]: colWidths[col] },
          });
      });
    },
    [columns, height, alternate],
    rows,
    (!view.widths && !(isCatalog && config.fields.length)) || mobile,
    emptyText,
    true,
  );
  useLayoutEffect(() => {
    if (times && grid.current) {
      grid.current.scrollTop = memory.offset;
      scroll(grid.current.scrollTop);
    }
  }, [times, columns, rows]);
  useLayoutEffect(() => {
    grid.current?.renderWithRecreateCells();
  }, [selectedIds]);
  function reset() {
    memory.offset = 0;
    setCardLimit(200);
    scroll(0);
    clear();
  }
  async function run(targets: Resource[], patch: ResourcePatch, label: string) {
    if (await batch(targets, patch, tr(label))) {
      clear();
      show(undefined);
    }
  }
  function drop(id: string, target: string) {
    if (!canDrag) return;
    const order = moveFavorite(rows, id, target);
    if (!order) return;
    void run(
      order.map((row) => byId.get(row.id)!),
      { reorder: true },
      "自定义排序",
    );
  }
  function actions(targets: Resource[], menu = false, compact = false) {
    const first = targets[0],
      star = !targets.every((r) => r.favorite);
    function action(
      label: string,
      icon: React.ReactNode,
      fn: () => void,
      danger = false,
    ) {
      const text = tr(label);
      return menu ? (
        <DropdownMenuItem disabled={disabled} onClick={fn}>
          {icon}
          {text}
        </DropdownMenuItem>
      ) : (
        <Button
          disabled={disabled}
          aria-label={compact ? text + " " + first.title : text}
          title={text}
          size={compact ? "icon-sm" : "sm"}
          variant={danger ? "destructive" : "ghost"}
          onClick={fn}
        >
          {icon}
          <span className={compact ? "sr-only" : "hidden md:inline"}>
            {text}
          </span>
        </Button>
      );
    }
    if (trash)
      return (
        <>
          {action("恢复", <RotateCcw />, () =>
            run(targets, { deleted: false }, "恢复"),
          )}
          {action(
            "永久删除",
            <Trash2 />,
            () => show({ action: "purge", items: purgeTargets(targets, all) }),
            true,
          )}
        </>
      );
    return (
      <>
        {menu && action("重命名", null, () => rename(first))}
        {menu && action("复制", null, () => copy(first))}
        {menu && isCatalog && first.kind === "note" && (
          <DropdownMenuItem
            disabled={disabled || first.pageStyle?.locked}
            onClick={() => openProperties(first)}
          >
            {tr("编辑笔记属性")}
          </DropdownMenuItem>
        )}
        {action("移动到", <FolderInput />, () =>
          show({ action: "move", items: targets }),
        )}
        {action(star ? "收藏" : "取消收藏", <Star />, () =>
          run(targets, { favorite: star }, star ? "收藏" : "取消收藏"),
        )}
        {action("导出", <Download />, () =>
          download("Luma-" + title + ".json", JSON.stringify(targets, null, 2)),
        )}
        {action(
          "移到回收站",
          <Trash2 />,
          () => run(targets, { deleted: true }, "移到回收站"),
          true,
        )}
      </>
    );
  }
  return (
    <Surface.Provider value="grid">
      <section
        aria-label={title}
        className="library flex flex-col px-4 md:px-10"
      >
        <div className="flex items-center gap-3 pt-4 pb-6">
          <h1 className="font-semibold tracking-tight text-2xl md:text-3xl">
            {title}
          </h1>
          <span className="text-muted-foreground mr-auto">{rows.length}</span>
          {mobile && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => (selecting ? clear() : select(true))}
            >
              {tr(selecting ? "取消" : "选择")}
            </Button>
          )}
          {trash ? (
            <Button
              disabled={!entries.length || disabled}
              size="sm"
              variant="destructive"
              onClick={() =>
                show({ action: "purge", items: purgeTargets(entries, all) })
              }
            >
              <Trash2 />
              {tr("清空回收站")}
            </Button>
          ) : (
            !fav && (
              <Button size="sm" variant="outline" onClick={create}>
                <Plus />
                {tr("新建笔记")}
              </Button>
            )
          )}
        </div>
        {isCatalog && !selecting && (
          <div className="flex min-w-0 gap-1 items-center border-b border-border">
            <div
              className="flex overflow-x-auto min-w-0 items-center gap-1 mr-auto"
              aria-label={tr("命名视图")}
            >
              <Button
                variant="plain"
                size="sm"
                aria-pressed={!selectedView}
                className="shrink-0 rounded-none border-b-2 border-transparent aria-pressed:border-current"
                onClick={() => {
                  if (selectedView) chooseView();
                }}
              >
                {tr("默认视图")}
              </Button>
              {config.views.map((v) => (
                <div className="flex shrink-0 items-center" key={v.id}>
                  <Button
                    variant="plain"
                    size="sm"
                    className="rounded-none border-b-2 border-transparent aria-pressed:border-current"
                    aria-pressed={selectedView === v.id}
                    onClick={() => chooseView(v)}
                  >
                    {v.title}
                  </Button>
                  {selectedView === v.id && (
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        render={
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label={v.title + " " + tr("视图操作")}
                          />
                        }
                      >
                        <Ellipsis />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="start">
                        <DropdownMenuItem
                          onClick={() =>
                            setViewDialog({ mode: "rename", view: v })
                          }
                        >
                          {tr("重命名")}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => setDeleteView(v)}
                          variant="destructive"
                        >
                          {tr("删除视图")}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
              ))}
            </div>
            <Button
              size="icon-sm"
              variant="ghost"
              disabled={disabled || !home || config.views.length >= 30}
              aria-label={tr("新建视图")}
              onClick={() => setViewDialog({ mode: "new" })}
            >
              <Plus />
            </Button>
            {selectedView && (
              <Button
                variant="ghost"
                size="sm"
                disabled={disabled || !baseNamedView}
                onClick={() => {
                  if (baseNamedView)
                    void saveNamedView(baseNamedView.title, baseNamedView);
                }}
              >
                {tr("保存视图")}
              </Button>
            )}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-1 border-b border-border min-h-11">
          {selecting ? (
            <>
              <Button variant="ghost" size="sm" onClick={clear}>
                <X />
                {tr("已选")} {picked.length}
              </Button>
              {!!picked.length && actions(picked)}
            </>
          ) : (
            <>
              <div className="flex mr-auto gap-4 overflow-auto">
                {Object.entries(kinds)
                  .filter(([k]) => trash || !["folder", "shortcut"].includes(k))
                  .map(([k, v]) => (
                    <Button
                      key={k}
                      variant="plain"
                      aria-pressed={type === k}
                      className="whitespace-nowrap text-muted-foreground h-11 border-b-2 border-transparent aria-pressed:border-current aria-pressed:text-foreground"
                      onClick={() => {
                        tab(k);
                        reset();
                      }}
                    >
                      {v}
                    </Button>
                  ))}
              </div>
              <div className="flex items-center flex-wrap text-muted-foreground">
                <Rules
                  fields={fields}
                  view={visibleView}
                  save={save}
                  label={tr("筛选")}
                />
                <Rules
                  fields={fields}
                  view={visibleView}
                  save={save}
                  sort
                  label={tr("排序")}
                />
                {fav && (
                  <Button
                    size="sm"
                    aria-label={tr("自定义排序")}
                    variant={manual ? "secondary" : "ghost"}
                    onClick={() =>
                      save({
                        ...view,
                        sorts: manual ? [{ field: "marked", desc: true }] : [],
                      })
                    }
                  >
                    <GripVertical />
                    {!mobile && tr("自定义排序")}
                  </Button>
                )}
                {!mobile && (
                  <Popover>
                    <PopoverTrigger
                      render={<Button variant="ghost" size="sm" />}
                    >
                      <SlidersHorizontal />
                      {tr("显示设置")}
                    </PopoverTrigger>
                    <PopoverContent align="end">
                      <RowHeight {...{ view, save }} />
                      {fields.slice(1).map((f) => {
                        const hidden = view.hidden ?? [],
                          off = hidden.includes(f.id);
                        return (
                          <Button
                            key={f.id}
                            variant="ghost"
                            className="w-full justify-between"
                            aria-pressed={!off}
                            onClick={() =>
                              save({
                                ...view,
                                hidden: off
                                  ? hidden.filter((x) => x !== f.id)
                                  : [...hidden, f.id],
                              })
                            }
                          >
                            {f.title}
                            {!off && <Check />}
                          </Button>
                        );
                      })}
                      <Button
                        variant="ghost"
                        onClick={() => save({ ...view, widths: undefined })}
                      >
                        {tr("重置列宽")}
                      </Button>
                    </PopoverContent>
                  </Popover>
                )}
                {isCatalog && (
                  <PropertyManager
                    config={config}
                    disabled={disabled || !home}
                    hidden={visibleView.hidden ?? []}
                    toggle={(id) => {
                      const hidden = visibleView.hidden ?? [];
                      save({
                        ...visibleView,
                        hidden: hidden.includes(id)
                          ? hidden.filter((x) => x !== id)
                          : [...hidden, id],
                      });
                    }}
                    change={async (field) =>
                      saveConfig({
                        ...config,
                        fields: config.fields.some((f) => f.id === field.id)
                          ? config.fields.map((f) =>
                              f.id === field.id ? field : f,
                            )
                          : [...config.fields, field],
                      })
                    }
                    remove={async (id) => {
                      const next = removeNoteProperty(config, id);
                      if (!(await saveConfig(next))) return false;
                      if (selectedView)
                        setBaseNamedView(
                          next.views.find((v) => v.id === selectedView),
                        );
                      return true;
                    }}
                  />
                )}
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={tr("搜索")}
                  onClick={() => {
                    toggle(!showSearch);
                    search("");
                    reset();
                  }}
                >
                  {showSearch ? <X /> : <Search />}
                </Button>
              </div>
            </>
          )}
        </div>
        {showSearch && !selecting && (
          <Input
            autoFocus
            placeholder={tr("搜索")}
            maxLength={isCatalog ? 500 : undefined}
            value={query}
            onChange={(e) => {
              search(e.target.value);
              reset();
            }}
          />
        )}
        {isCatalog && !selecting && (
          <div className="flex flex-wrap items-center gap-2 py-2 border-b border-border">
            <div className="inline-flex rounded-md border border-border p-0.5">
              {(
                [
                  ["grid", Table2, "表格"],
                  ["list", List, "列表"],
                  ["gallery", LayoutGrid, "画册"],
                ] as const
              ).map(([layout, Icon, label]) => (
                <Button
                  key={layout}
                  variant={
                    (view.layout ?? "grid") === layout ? "secondary" : "ghost"
                  }
                  size="sm"
                  aria-pressed={(view.layout ?? "grid") === layout}
                  onClick={() => {
                    save({ ...visibleView, layout });
                    reset();
                  }}
                >
                  <Icon />
                  {tr(label)}
                </Button>
              ))}
            </div>
            <Popover>
              <PopoverTrigger render={<Button variant="outline" size="sm" />}>
                <Hash />
                {tagId ? tagPath(config.tags ?? [], tagId) : tr("标签范围")}
                {within
                  ? " · " + (byId.get(within)?.title ?? tr("已删除"))
                  : ""}
                {linkedTo ? " · " + (linkVisible.has(linkedTo) ? byId.get(linkedTo)?.title : tr("引用不可用")) : ""}
              </PopoverTrigger>
              <PopoverContent
                align="start"
                className="w-72 max-w-[calc(100vw-24px)]"
              >
                <strong>{tr("查询范围")}</strong>
                <Picker
                  label={tr("标签范围")}
                  value={tagId ?? ""}
                  options={[
                    { value: "", label: tr("全部标签") },
                    ...(config.tags ?? [])
                      .filter((t) => !t.mergedInto)
                      .map((t) => ({
                        value: t.id,
                        label: tagPath(config.tags ?? [], t.id),
                      })),
                  ]}
                  change={(v) => {
                    setTagId(v || undefined);
                    reset();
                  }}
                />
                <Picker
                  label={tr("目录范围")}
                  value={within ?? ""}
                  options={[
                    { value: "", label: tr("全部目录") },
                    ...active
                      .filter((r) => r.kind === "folder" || r.kind === "note")
                      .map((r) => ({
                        value: r.id,
                        label:
                          (libraryPath(r, byId)
                            ? libraryPath(r, byId) + " / "
                            : "") + r.title,
                      })),
                  ]}
                  change={(v) => {
                    setWithin(v || undefined);
                    reset();
                  }}
                />
                <Picker
                  label={tr("关联笔记")}
                  value={linkedTo ?? ""}
                  options={[
                    { value: "", label: tr("全部关联") },
                    ...(linkedTo && !linkVisible.has(linkedTo) ? [{ value: linkedTo, label: tr("引用不可用"), disabled: true }] : []),
                    ...linkChoices.map(({ note, path }) => ({ value: note.id, label: (path ? path + " / " : "") + note.title + " · " + note.id.slice(-8) })),
                  ]}
                  change={(v) => {
                    setLinkedTo(v || undefined);
                    reset();
                  }}
                />
                <span className="text-xs text-muted-foreground">{tr("筛选双向直接正文及手工关联。")}</span>
              </PopoverContent>
            </Popover>
            {alternate && (
              <Picker
                label={tr("分组")}
                value={visibleView.group ?? ""}
                options={[
                  { value: "", label: tr("不分组") },
                  ...fields.map((f) => ({ value: f.id, label: f.title })),
                ]}
                change={(v) => save({ ...visibleView, group: v || undefined })}
              />
            )}
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        {alternate ? (
          <div
            className="flex-1 min-h-0 overflow-auto py-3"
            aria-label={tr(view.layout === "gallery" ? "笔记画册" : "笔记列表")}
          >
            {!rows.length && (
              <p className="text-center py-6 text-muted-foreground">
                {emptyText}
              </p>
            )}
            {(() => {
              const groups = new Map<string, typeof rows>();
              for (const row of rows.slice(0, cardLimit)) {
                const key = visibleView.group
                  ? (row as Record<string, string>)[visibleView.group] ||
                    tr("未填写")
                  : "";
                const group = groups.get(key);
                if (group) group.push(row);
                else groups.set(key, [row]);
              }
              return [...groups].map(([group, records]) => (
                <section key={group} className="mb-3">
                  {group && (
                    <h3 className="py-2 text-sm text-muted-foreground">
                      {group} · {records.length}
                    </h3>
                  )}
                  <div
                    className={
                      view.layout === "gallery"
                        ? "grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3"
                        : "flex flex-col gap-1"
                    }
                  >
                    {records.map((row) => {
                      const r = byId.get(row.id)!;
                      const data = row as Record<string, string>,
                        meta = noteMeta(r);
                      return (
                        <article
                          key={r.id}
                          className="border border-border rounded-lg p-3 min-w-0 flex gap-2 items-start bg-background"
                        >
                          {selecting && (
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              aria-label={tr("选择") + " " + r.title}
                              aria-pressed={selectedIds.has(r.id)}
                              onClick={() => check(r.id)}
                            >
                              {selectedIds.has(r.id) ? (
                                <SquareCheck />
                              ) : (
                                <Square />
                              )}
                            </Button>
                          )}
                          <button
                            className="flex-1 text-left min-w-0 outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
                            onClick={() => activate(r)}
                          >
                            <div className="flex justify-between gap-2">
                              <PageIcon item={r}/><strong className="truncate flex-1">
                                {r.title || tr("未命名")}
                              </strong>
                              <span className="text-xs text-muted-foreground whitespace-nowrap">
                                {when(data.edited)}
                              </span>
                            </div>
                            {view.layout === "gallery" && (
                              <p className="text-sm text-muted-foreground line-clamp-2 my-2">
                                {r.kind === "note"
                                  ? plainText(r.doc).slice(0, 240)
                                  : tr("多维表格")}
                              </p>
                            )}
                            {data.tags && (
                              <div className="flex flex-wrap gap-1 my-1">
                                {data.tags.split("，").map((t) => (
                                  <span
                                    key={t}
                                    className="bg-muted rounded px-2 py-0.5 text-xs"
                                  >
                                    #{t}
                                  </span>
                                ))}
                              </div>
                            )}
                            {meta.aliases?.length && (
                              <div className="text-xs text-muted-foreground truncate">
                                {tr("别名")}: {meta.aliases.join("，")}
                              </div>
                            )}
                            <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs mt-1 text-muted-foreground">
                              {config.fields
                                .filter(
                                  (f) =>
                                    !visibleView.hidden?.includes(f.id) &&
                                    data[f.id],
                                )
                                .slice(0, 5)
                                .map((f) => (
                                  <span
                                    key={f.id}
                                    className="truncate max-w-full"
                                  >
                                    {f.title}: {data[f.id]}
                                  </span>
                                ))}
                            </div>
                          </button>
                          {!selecting && (
                            <DropdownMenu>
                              <DropdownMenuTrigger
                                render={
                                  <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    aria-label={r.title + tr("操作")}
                                  />
                                }
                              >
                                <Ellipsis />
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                {actions([r], true)}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          )}
                        </article>
                      );
                    })}
                  </div>
                </section>
              ));
            })()}
            {rows.length > cardLimit && (
              <Button
                variant="ghost"
                className="w-full"
                onClick={() => setCardLimit(cardLimit + 200)}
              >
                {tr("加载更多")}
              </Button>
            )}
          </div>
        ) : (
          <div className="flex flex-1 min-h-0 relative isolate">
            <GridGutter
              rows={rows}
              offset={offset}
              height={height}
              header={
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={tr("全选")}
                  disabled={!rows.length}
                  onClick={() =>
                    picked.length === rows.length
                      ? clear()
                      : pick(rows.map((r) => r.id))
                  }
                >
                  {picked.length && picked.length === rows.length ? (
                    <SquareCheck />
                  ) : (
                    <Square />
                  )}
                </Button>
              }
            >
              {(r, i, style) => (
                <Button
                  key={r.id}
                  className="absolute w-full border-b rounded-none border-border text-muted-foreground aria-pressed:text-[var(--blue)]"
                  variant="ghost"
                  style={style}
                  draggable={canDrag}
                  onDragStart={(e) =>
                    e.dataTransfer.setData("application/x-favorite", r.id)
                  }
                  onDragOver={(e) => {
                    if (canDrag) e.preventDefault();
                  }}
                  onDrop={(e) =>
                    drop(e.dataTransfer.getData("application/x-favorite"), r.id)
                  }
                  aria-label={tr("选择") + " " + byId.get(r.id)?.title}
                  aria-pressed={selectedIds.has(r.id)}
                  onClick={() => check(r.id)}
                >
                  {selectedIds.has(r.id) ? (
                    <SquareCheck />
                  ) : canDrag ? (
                    <GripVertical />
                  ) : (
                    <Square />
                  )}
                </Button>
              )}
            </GridGutter>
            <div className="min-w-0 flex-1 relative">
              <div ref={host} className="h-full w-full" aria-label={title} />
              {propertyEditor && (
                <NotePropertyEditor
                  key={propertyEditor.note.id + (propertyEditor.field ?? "")}
                  note={propertyEditor.note}
                  fields={config.fields.filter(
                    (f) =>
                      !propertyEditor.field || f.id === propertyEditor.field,
                  )}
                  anchor={propertyEditor.anchor}
                  mobile={mobile}
                  close={() => setPropertyEditor(undefined)}
                  resources={items}
                  config={!propertyEditor.field ? config : undefined}
                  saveMetadata={
                    !propertyEditor.field ? saveMetadata : undefined
                  }
                  save={saveProperties}
                />
              )}

              {!rows.length && (
                <p className="sr-only" aria-live="polite">
                  {emptyText}
                </p>
              )}
            </div>
            <GridGutter
              rows={rows}
              offset={offset}
              height={height}
              header={null}
              className={
                trash && !mobile ? "!w-24" : fav && !mobile ? "!w-16" : ""
              }
            >
              {(row, i, style) => {
                const r = byId.get(row.id)!;
                return (
                  <div
                    key={r.id}
                    style={style}
                    className="absolute flex items-center justify-center w-full border-b border-border"
                  >
                    <Button
                      className="sr-only focus:not-sr-only focus:absolute focus:z-20 focus:bg-background"
                      variant="plain"
                      onClick={() => activate(r)}
                    >
                      {r.title || tr("未命名")}
                    </Button>
                    {selecting ? null : trash && !mobile ? (
                      actions([r], false, true)
                    ) : (
                      <>
                        {fav && !mobile && (
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            disabled={disabled}
                            aria-label={tr("取消收藏") + " " + r.title}
                            onClick={() =>
                              run([r], { favorite: false }, "取消收藏")
                            }
                          >
                            <Star className="text-[var(--blue)]" />
                          </Button>
                        )}
                        <DropdownMenu>
                          <DropdownMenuTrigger
                            render={
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                aria-label={r.title + tr("操作")}
                              />
                            }
                          >
                            <Ellipsis />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            {actions([r], true)}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </>
                    )}
                  </div>
                );
              }}
            </GridGutter>
          </div>
        )}
        {alternate && propertyEditor && (
          <NotePropertyEditor
            key={propertyEditor.note.id + (propertyEditor.field ?? "")}
            note={propertyEditor.note}
            fields={config.fields.filter(
              (f) => !propertyEditor.field || f.id === propertyEditor.field,
            )}
            anchor={propertyEditor.anchor}
            mobile={mobile}
            close={() => setPropertyEditor(undefined)}
            resources={items}
            config={!propertyEditor.field ? config : undefined}
            saveMetadata={!propertyEditor.field ? saveMetadata : undefined}
            save={saveProperties}
          />
        )}
        {viewDialog && (
          <ViewNameDialog
            initial={viewDialog.view?.title ?? ""}
            title={tr(viewDialog.mode === "rename" ? "重命名视图" : "新建视图")}
            close={() => setViewDialog(undefined)}
            save={(name) =>
              viewDialog.mode === "rename" && viewDialog.view
                ? (async () => {
                    const target = viewDialog.view!;
                    if (
                      config.views.some(
                        (v) =>
                          v.id !== target.id &&
                          v.title.toLocaleLowerCase() ===
                            name.toLocaleLowerCase(),
                      )
                    )
                      return false;
                    if (
                      !(await saveConfig({
                        ...config,
                        views: config.views.map((v) =>
                          v.id === target.id ? { ...v, title: name } : v,
                        ),
                      }))
                    )
                      return false;
                    if (selectedView === target.id)
                      setBaseNamedView({ ...target, title: name });
                    return true;
                  })()
                : saveNamedView(name)
            }
          />
        )}
        {deleteView && (
          <Dialog
            open
            onOpenChange={(v) => {
              if (!v) setDeleteView(undefined);
            }}
          >
            <DialogContent>
              <DialogTitle>{tr("删除视图")}</DialogTitle>
              <DialogDescription>
                {deleteView.title} · {tr("仅删除视图，笔记及其属性不受影响。")}
              </DialogDescription>
              <div className="flex justify-end gap-2">
                <Button
                  variant="outline"
                  onClick={() => setDeleteView(undefined)}
                >
                  {tr("取消")}
                </Button>
                <Button
                  variant="destructive"
                  onClick={async () => {
                    if (
                      await saveConfig({
                        ...config,
                        views: config.views.filter(
                          (v) => v.id !== deleteView.id,
                        ),
                      })
                    ) {
                      setDeleteView(undefined);
                      if (selectedView === deleteView.id) chooseView();
                    }
                  }}
                >
                  {tr("确认删除")}
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        )}
        <Dialog
          open={!!modal}
          onOpenChange={(v) => {
            if (!v) show(undefined);
          }}
        >
          {modal && (
            <DialogContent>
              <DialogTitle>
                {modal.action === "preview"
                  ? modal.items[0].title
                  : tr(modal.action === "move" ? "移动到" : "永久删除") +
                    " · " +
                    modal.items.length}
              </DialogTitle>
              {modal.action === "preview" ? (
                <>
                  <DialogDescription>
                    {tr("原始位置")} · {path(modal.items[0])}
                    {modal.items[0].parent &&
                      !active.some((r) => r.id === modal.items[0].parent) &&
                      tr("原目录仍在回收站时，所选内容将恢复到根目录。")}
                  </DialogDescription>
                  <div className="whitespace-pre-wrap max-h-[45vh] overflow-auto">
                    {preview(modal.items[0], all)}
                  </div>
                  <div>{actions(modal.items)}</div>
                </>
              ) : modal.action === "move" ? (
                <div className="folder-destinations max-h-[50vh] overflow-auto">
                  {[
                    null,
                    ...active
                      .filter(container)
                      .filter((r) => !blocked.has(r.id)),
                  ].map((f) => (
                    <Button
                      className="w-full justify-start"
                      variant="ghost"
                      key={f?.id ?? "/"}
                      onClick={() =>
                        run(modal.items, { parent: f?.id ?? null }, "移动到")
                      }
                    >
                      {f ? path(f) + " / " + f.title : tr("根目录")}
                    </Button>
                  ))}
                </div>
              ) : (
                <>
                  <DialogDescription>
                    {tr("所选内容及其子项将无法恢复。历史和备份仍可能保留。")}
                  </DialogDescription>
                  <p className="max-h-32 overflow-auto">
                    {modal.items.map((r) => r.title).join(" · ")}
                  </p>
                  <Button
                    variant="destructive"
                    disabled={disabled}
                    onClick={() =>
                      run(modal.items, { purge: true }, "永久删除")
                    }
                  >
                    {tr("确认永久删除")}
                  </Button>
                </>
              )}
            </DialogContent>
          )}
        </Dialog>
      </section>
    </Surface.Provider>
  );
}
