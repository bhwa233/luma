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
import { TABLE_EVENT_TYPE, type ColumnsDefine } from "@visactor/vtable";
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
  title,
  active,
  batch,
  disabled,
  create,
  rename,
  copy,
}: Props) {
  const { all, items, open, db } = useContext(Workspace);
  const trash = route === "/trash",
    fav = route === "/favorites";
  const key = prefix + "library:" + route;
  const [memory] = useState(() => {
    const v = state.get(route) ?? { query: "", type: "all", offset: 0 };
    state.set(route, v);
    return v;
  });
  const [view, setView] = useState<TableView>(() =>
    preferences(key, {
      id: route,
      title,
      filter: "",
      sort: false,
      sorts: [{ field: trash || fav ? "marked" : "edited", desc: true }],
      hidden: trash || fav ? ["created", ...(trash ? ["edited"] : [])] : [],
    }),
  );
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
        ? all.filter((r) => r.deleted && !r.purged && !r.detailOf)
        : fav
          ? items.filter((r) => r.favorite)
          : items,
    [all, items, trash, fav],
  );
  const byId = useMemo(() => new Map(all.map((r) => [r.id, r])), [all]);
  const path = (r: Resource) => {
    const names = [];
    let p = r.parent;
    while (p) {
      const folder = byId.get(p);
      if (!folder) break;
      names.unshift(folder.title || tr("未命名"));
      p = folder.parent;
    }
    return names.join(" / ") || tr("根目录");
  };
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
    ],
    [trash, fav],
  );
  const manual = fav && !view.sorts?.length;
  const canDrag =
    manual && type === "all" && !query && !view.conditions?.length && !disabled;
  const rows = useMemo(() => {
    const list = entries.filter((r) => type === "all" || type === r.kind);
    if (manual)
      list.sort(
        (a, b) => (a.favoriteOrder ?? Infinity) - (b.favoriteOrder ?? Infinity),
      );
    return project(
      list.map((r) => {
        const t = times?.get(r.id);
        return {
          id: r.id,
          cells: {
            name: r.title || tr("未命名"),
            path: path(r),
            edited: iso(t?.edited),
            created: iso(t?.created),
            marked: iso(t?.marked),
            symbol: symbols[r.kind],
            star: r.favorite && !fav && !trash ? "  ☆" : "",
          },
        };
      }),
      fields,
      view,
      [],
      query.trim(),
    );
  }, [entries, type, times, view, query, fields, manual, byId]);
  const selectedIds = useMemo(() => new Set(selected), [selected]);
  const picked = rows
    .filter((r) => selectedIds.has(r.id))
    .map((r) => byId.get(r.id)!);
  const selecting = mode || !!picked.length;
  const height = mobile ? 64 : (view.height ?? 42);
  function save(v: TableView) {
    localStorage.setItem(key, JSON.stringify(v));
    setView(v);
  }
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
  const latest = useRef({ activate, byId, view, selectedIds });
  useLayoutEffect(() => {
    latest.current = { activate, byId, view, selectedIds };
    memory.query = query;
    memory.type = type;
  }, [activate]);
  const columns = useMemo<ColumnsDefine>(() => {
    const visible = fields.filter(
      (f) => f.id === "name" || (!mobile && !view.hidden?.includes(f.id)),
    );
    return visible.map((f, i) => ({
      field: f.id,
      title:
        f.title +
        (view.sorts?.[0]?.field === f.id
          ? view.sorts[0].desc
            ? " ↓"
            : " ↑"
          : ""),
      width: mobile
        ? "100%"
        : (view.widths?.[f.id] ??
          (visible.length === 1
            ? "100%"
            : i === 0
              ? "43%"
              : 57 / (visible.length - 1) + "%")),
      fieldFormat: (r: Record<string, string>) =>
        f.id === "name"
          ? r.symbol +
            "   " +
            r.name +
            r.star +
            (mobile
              ? "\n" +
                r.path +
                " · " +
                when(r[trash || fav ? "marked" : "edited"])
              : "")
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
  }, [fields, mobile, view]);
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
            save({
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
        if (r) latest.current.activate(r);
      });
      instance.on(TABLE_EVENT_TYPE.RESIZE_COLUMN_END, ({ col, colWidths }) => {
        const field = instance.getHeaderField(col, 0),
          v = latest.current.view;
        if (typeof field === "string" && colWidths[col] > 0)
          save({ ...v, widths: { ...v.widths, [field]: colWidths[col] } });
      });
    },
    [columns, height],
    rows,
    !view.widths || mobile,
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
    if (!canDrag || id === target) return;
    const order = rows.map((r) => r.id),
      from = order.indexOf(id),
      to = order.indexOf(target);
    if (from < 0 || to < 0) return;
    order.splice(from, 1);
    order.splice(to, 0, id);
    void run(
      order.map((k) => byId.get(k)!),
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
              <div className="flex items-center text-muted-foreground">
                <Rules {...{ fields, view, save }} label={tr("筛选")} />
                <Rules {...{ fields, view, save }} sort label={tr("排序")} />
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
            value={query}
            onChange={(e) => {
              search(e.target.value);
              reset();
            }}
          />
        )}
        {error && <p role="alert">{error}</p>}
        <div className="flex flex-1 min-h-0 relative">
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
