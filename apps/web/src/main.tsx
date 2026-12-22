import { detailId } from "@luma/contracts";
import { detail } from "./data";
import { useMemo, useState, useEffect, useRef, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { Note } from "./Note";
import { Workspace, searchText } from "./References";
import {
  ChevronDown,
  ChevronRight,
  PanelLeft,
  Plus,
  Search,
  FileText,
  Star,
  Folder,
  Settings,
  Trash2,
  Table2,
  Ellipsis,
  Sun,
  Moon,
  Monitor,
  RotateCcw,
  Undo2,
  Redo2,
  History,
  Copy,
} from "lucide-react";
import { LocalRepository } from "@luma/repository";
import type { Resource, Change } from "@luma/contracts";
import { seed, create, extensions } from "./data";
import { lazy, Suspense } from "react";
import { Settings as Preferences } from "./Storage";
import { patches, clean } from "@luma/contracts";
const Versions = lazy(() => import("./Versions"));
const Grid = lazy(() => import("./Grid"));
import { Button } from "./ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "./ui/dialog";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "./ui/dropdown-menu";
import "@fontsource-variable/geist";
import "./style.css";
const db = new LocalRepository();
const kinds = { folder: "文件夹", note: "笔记", table: "表格" };
const icons = { note: FileText, table: Table2, folder: Folder };
const nameOf = (r: Resource) => r.title || "未命名" + kinds[r.kind];
type Save = (next: Resource, change: Change) => void;
function App({ initial }: { initial: Resource[] }) {
  const [items, setItems] = useState(initial);
  const current = useRef(new Map(initial.map((r) => [r.id, r])));
  const [id, setId] = useState(location.hash.slice(1) || "intro");
  const [panel, show] = useState("");
  const [query, search] = useState("");
  const [parent, setParent] = useState<string | null>(null);
  const [theme, setTheme] = useState(localStorage.theme || "system");
  const [width, setWidth] = useState(Number(localStorage.width) || 240);
  const [hidden, hide] = useState(matchMedia("(max-width: 760px)").matches);
  const [expanded, expand] = useState<string[]>(
    JSON.parse(localStorage.expanded || '["work","luma"]'),
  );
  const [pending, setPending] = useState(0);
  const [error, fail] = useState("");
  const title = useRef<HTMLInputElement>(null);
  const path = (r: Resource): Resource[] =>
    r.parent ? [...path(current.current.get(r.parent)!), r] : [r];
  const active = useMemo(
    () => items.filter((r) => !r.detailOf && !path(r).some((x) => x.deleted)),
    [items],
  );
  const notes = useMemo(
    () => active.filter((r) => r.kind === "note"),
    [active],
  );
  const pages = active.filter((r) => r.kind !== "folder");
  const page = pages.find((x) => x.id === id) ?? pages[0];
  useEffect(() => {
    localStorage.expanded = JSON.stringify(expanded);
  }, [expanded]);
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme:dark)");
    const apply = () =>
      (document.documentElement.dataset.theme =
        theme === "system" ? (media.matches ? "dark" : "light") : theme);
    apply();
    media.addEventListener("change", apply);
    localStorage.theme = theme;
    return () => media.removeEventListener("change", apply);
  }, [theme]);
  useEffect(() => {
    localStorage.width = width;
  }, [width]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        search("");
        show("搜索");
      }
    };
    const hash = () => setId(location.hash.slice(1));
    const media = matchMedia("(max-width: 760px)");
    const resize = () => hide(media.matches);
    media.addEventListener("change", resize);
    window.addEventListener("keydown", key);
    window.addEventListener("hashchange", hash);
    return () => {
      media.removeEventListener("change", resize);
      window.removeEventListener("keydown", key);
      window.removeEventListener("hashchange", hash);
    };
  }, []);
  useEffect(() => {
    if (!pending && !error) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [pending, error]);
  type Action = { id: string; delta: ReturnType<typeof patches.diff> };
  const [{ undo, redo }] = useState(() => ({
    undo: [] as Action[],
    redo: [] as Action[],
  }));
  const [epoch, reset] = useState(0);
  function travel(back: boolean) {
    const stack = back ? undo : redo;
    const action = stack.pop();
    if (!action || error) return;
    const value = current.current.get(action.id)!;
    const next = action.delta
      ? ((back
          ? patches.unpatch(clean(value), structuredClone(action.delta))
          : patches.patch(
              clean(value),
              structuredClone(action.delta),
            )) as Resource)
      : { ...value, deleted: back };
    (back ? redo : undo).push(action);
    commit(next, { op: "command", label: back ? "撤销" : "重做" }, true);
    if (!next.detailOf && next.kind !== "folder" && !next.deleted) open(next);
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        panel ||
        e.isComposing ||
        e.defaultPrevented ||
        !(e.ctrlKey || e.metaKey)
      )
        return;
      const el = e.target as HTMLElement;
      if (el.closest('input,textarea,[contenteditable],[role="dialog"]'))
        return;
      const k = e.key.toLowerCase();
      if (k === "z" || k === "y") {
        e.preventDefault();
        travel(k === "z" && !e.shiftKey);
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  const save: Save = (item, change) => commit(item, change, false);
  function commit(item: Resource, change: Change, replaying: boolean) {
    const previous = current.current.get(item.id);
    const next = {
      ...(change.op === "metadata" ? { ...previous!, ...change.patch } : item),
      revision: (previous?.revision ?? -1) + 1,
    } as Resource;
    if (!replaying) {
      const delta = previous
        ? patches.diff(
            clean({ ...previous, revision: 0 }),
            clean({ ...next, revision: 0 }),
          )
        : undefined;
      if (previous && !delta) return;
      undo.push({ id: next.id, delta });
      if (undo.length > 200) undo.shift();
      redo.length = 0;
    }
    if (replaying || (change.op === "command" && change.restoredFrom))
      reset((n) => n + 1);
    const related: Resource[] = [];
    if (next.kind === "table" && previous?.kind === "table") {
      const existing = new Set(previous.rows.map((r) => r.id));
      const source =
        change.op === "command" && change.copyFrom
          ? current.current.get(detailId(next.id, change.copyFrom))
          : undefined;
      for (const row of next.rows) {
        if (
          existing.has(row.id) ||
          current.current.has(detailId(next.id, row.id))
        )
          continue;
        if (next.detailMode !== "auto" && !source) continue;
        const child = detail(next.id, row.id);
        if (source?.kind === "note") child.doc = structuredClone(source.doc);
        current.current.set(child.id, child);
        related.push(child);
      }
    }
    if (!previous && next.detailOf) change = { op: "create", initial: next };
    current.current.set(next.id, next);
    setItems([...current.current.values()]);
    setPending((n) => n + 1);
    db.commit(next, change, related)
      .catch((e) => fail(e.message))
      .finally(() => setPending((n) => n - 1));
  }
  function patch(
    item: Resource,
    patch: Partial<Pick<Resource, "favorite" | "deleted" | "title">>,
  ) {
    save(item, { op: "metadata", patch });
  }
  function open(r: Resource) {
    location.hash = r.id;
    setId(r.id);
    show("");
    expand([
      ...new Set([
        ...expanded,
        ...path(r)
          .slice(0, -1)
          .map((a) => a.id),
      ]),
    ]);
    if (innerWidth <= 760) hide(true);
  }
  function add(
    kind: Resource["kind"],
    folder = page?.parent ?? null,
    label = "",
  ) {
    const r = { ...create(kind, folder, label), order: current.current.size };
    save(r, { op: "create", initial: r });
    if (kind === "folder") {
      expand([...new Set([...expanded, ...path(r).map((x) => x.id)])]);
      show("");
    } else {
      open(r);
      requestAnimationFrame(() => title.current?.focus());
    }
  }
  function actions(target: string | null) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={target ? "在文件夹中新建" : "新建类型"}
          className="icon"
        >
          {target ? <Plus /> : <ChevronDown />}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {(["note", "table", "folder"] as const).map((k) => {
            const Icon = icons[k];
            return (
              <DropdownMenuItem
                key={k}
                onClick={() => {
                  if (k === "folder") {
                    setParent(target ?? page?.parent ?? null);
                    show("新建文件夹");
                  } else add(k, target ?? page?.parent ?? null);
                }}
              >
                <Icon />
                新建{kinds[k]}
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }
  function tree(pid: string | null, depth = 0): ReactNode {
    return active
      .filter((r) => r.parent === pid)
      .map((r) => {
        const Icon = icons[r.kind],
          isFolder = r.kind === "folder",
          opened = expanded.includes(r.id);
        return (
          <div key={r.id}>
            <div
              className={"row " + (r.id === page?.id ? "selected" : "")}
              style={{ marginLeft: depth * 16 }}
            >
              <button
                title={nameOf(r)}
                aria-expanded={isFolder ? opened : undefined}
                aria-current={r.id === page?.id ? "page" : undefined}
                onClick={() =>
                  isFolder
                    ? expand(
                        opened
                          ? expanded.filter((x) => x !== r.id)
                          : [...expanded, r.id],
                      )
                    : open(r)
                }
              >
                {isFolder &&
                  (opened ? (
                    <ChevronDown size={13} />
                  ) : (
                    <ChevronRight size={13} />
                  ))}
                <Icon />
                <span>{nameOf(r)}</span>
                {isFolder && (
                  <small>
                    {pages.filter((p) => path(p).includes(r)).length}
                  </small>
                )}
              </button>
              {isFolder && actions(r.id)}
            </div>
            {isFolder && opened && tree(r.id, depth + 1)}
          </div>
        );
      });
  }
  const list =
    panel === "回收站"
      ? items.filter((r) => r.deleted)
      : pages.filter((r) =>
          panel === "收藏"
            ? r.favorite
            : panel === "搜索"
              ? searchText(r).includes(query.toLowerCase())
              : true,
        );
  return (
    <Workspace.Provider value={{ db, items: pages, open, all: items, save }}>
      <div className="workspace">
        {!hidden && (
          <>
            <div className="veil" onClick={() => hide(true)} />
            <aside style={{ width }}>
              <div className="brand">
                <b>
                  <i />
                  Luma
                </b>
                <button
                  className="icon"
                  aria-label="收起目录"
                  onClick={() => hide(true)}
                >
                  <PanelLeft />
                </button>
              </div>
              <div className="new">
                <button onClick={() => add("note")}>
                  <Plus />
                  新建
                </button>
                {actions(null)}
              </div>
              <button
                className="nav search"
                onClick={() => {
                  search("");
                  show("搜索");
                }}
              >
                <Search />
                搜索
                <kbd>{navigator.platform.includes("Mac") ? "⌘" : "Ctrl "}K</kbd>
              </button>
              <button className="nav" onClick={() => show("全部笔记")}>
                <FileText />
                全部笔记
              </button>
              <button className="nav" onClick={() => show("收藏")}>
                <Star />
                收藏
              </button>
              <nav
                aria-label="目录"
                onKeyDown={(e) => {
                  if (!["ArrowDown", "ArrowUp"].includes(e.key)) return;
                  e.preventDefault();
                  const rows = Array.from(
                    e.currentTarget.querySelectorAll<HTMLButtonElement>(
                      ".row>button:first-child",
                    ),
                  );
                  rows[
                    rows.indexOf(e.target as HTMLButtonElement) +
                      (e.key === "ArrowUp" ? -1 : 1)
                  ]?.focus();
                }}
              >
                {tree(null)}
              </nav>
              <button className="nav" onClick={() => show("回收站")}>
                <Trash2 />
                回收站
              </button>
              <button className="nav" onClick={() => show("个人设置")}>
                <Settings />
                个人设置
              </button>
              <div
                className="resize"
                onDoubleClick={() => setWidth(240)}
                onPointerDown={(e) =>
                  e.currentTarget.setPointerCapture(e.pointerId)
                }
                onPointerMove={(e) => {
                  if (e.currentTarget.hasPointerCapture(e.pointerId))
                    setWidth(Math.max(208, Math.min(e.clientX, 360)));
                }}
              />
            </aside>
          </>
        )}
        <main>
          <header>
            {hidden && (
              <button
                className="icon"
                aria-label="展开目录"
                onClick={() => hide(false)}
              >
                <PanelLeft />
              </button>
            )}
            <div className="crumb">
              {page &&
                path(page).map((r) => <span key={r.id}>{nameOf(r)}</span>)}
            </div>
            <Button
              size="icon-sm"
              variant="ghost"
              disabled={!undo.length || !!error}
              aria-label="撤销"
              onClick={() => travel(true)}
            >
              <Undo2 />
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              disabled={!redo.length || !!error}
              aria-label="重做"
              onClick={() => travel(false)}
            >
              <Redo2 />
            </Button>
            <small role="status">
              {error ? "保存异常" : pending ? "保存中…" : "已保存到本地"}
            </small>
            {page && (
              <>
                <button
                  className="icon"
                  aria-label="收藏当前页面"
                  aria-pressed={!!page.favorite}
                  onClick={() => patch(page, { favorite: !page.favorite })}
                >
                  <Star fill={page.favorite ? "currentColor" : "none"} />
                </button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => show("分享")}
                >
                  分享
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger className="icon" aria-label="更多">
                    <Ellipsis />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      disabled={!!pending || !!error}
                      onClick={() => show("版本历史")}
                    >
                      <History />
                      版本历史
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => title.current?.select()}>
                      重命名
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() => patch(page, { deleted: true })}
                    >
                      <Trash2 />
                      移到回收站
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </>
            )}
          </header>
          {error && <p role="alert">{error}</p>}
          {page ? (
            <section
              key={page.id + ":" + epoch}
              className={"page-" + page.kind}
            >
              <input
                ref={title}
                aria-label="标题"
                placeholder={kinds[page.kind] + "标题"}
                value={page.title}
                onChange={(e) => patch(page, { title: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing)
                    document.querySelector<HTMLElement>(".tiptap")?.focus();
                }}
              />
              {page.kind === "note" && <Note item={page} save={save} />}
              {page.kind === "table" && (
                <Suspense fallback={<p>正在加载表格…</p>}>
                  <Grid table={page} notes={notes} save={save} open={open} />
                </Suspense>
              )}
            </section>
          ) : (
            <section className="note">
              <Button onClick={() => add("note")}>新建笔记</Button>
            </section>
          )}
        </main>
        <Dialog
          open={!!panel}
          onOpenChange={(v) => {
            if (!v) show("");
          }}
        >
          <DialogContent
            className={
              panel === "版本历史"
                ? "sm:max-w-5xl"
                : panel === "个人设置"
                  ? "sm:max-w-2xl"
                  : ""
            }
          >
            <DialogTitle>{panel}</DialogTitle>
            {panel === "版本历史" && page ? (
              <Suspense fallback="加载历史…">
                <Versions
                  db={db}
                  item={page}
                  save={save}
                  close={() => show("")}
                />
              </Suspense>
            ) : panel === "个人设置" ? (
              <Preferences
                db={db}
                items={items}
                disabled={!!pending || !!error}
              >
                <div className="choices">
                  {[
                    ["light", "浅色", Sun],
                    ["dark", "深色", Moon],
                    ["system", "跟随系统", Monitor],
                  ].map(([key, label, I]) => (
                    <Button
                      key={String(key)}
                      variant={theme === key ? "default" : "outline"}
                      onClick={() => setTheme(key)}
                    >
                      <I />
                      {String(label)}
                    </Button>
                  ))}
                </div>
              </Preferences>
            ) : panel === "新建文件夹" ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const label = String(
                    new FormData(e.currentTarget).get("folder"),
                  ).trim();
                  if (label) add("folder", parent, label);
                }}
              >
                <input
                  required
                  autoFocus
                  name="folder"
                  placeholder="文件夹名称"
                />
                <Button type="submit">创建</Button>
              </form>
            ) : panel === "分享" ? (
              <>
                <DialogDescription>
                  页面仅保存在当前浏览器，暂时无法生成公开链接。
                </DialogDescription>
                <Button
                  onClick={async () => {
                    await navigator.clipboard.writeText(location.href);
                    show("");
                  }}
                >
                  <Copy />
                  复制本地地址
                </Button>
              </>
            ) : (
              <>
                {panel === "搜索" && (
                  <input
                    autoFocus
                    placeholder="搜索标题…"
                    value={query}
                    onChange={(e) => search(e.target.value)}
                  />
                )}
                <div className="results">
                  {list.length
                    ? list.map((r) => {
                        const Icon = icons[r.kind];
                        return (
                          <button
                            key={r.id}
                            className="nav"
                            onClick={() =>
                              panel === "回收站"
                                ? patch(r, { deleted: false })
                                : open(r)
                            }
                          >
                            <Icon />
                            {nameOf(r)}
                            {panel === "回收站" && <RotateCcw />}
                          </button>
                        );
                      })
                    : "暂无内容"}
                </div>
              </>
            )}
          </DialogContent>
        </Dialog>
      </div>
    </Workspace.Provider>
  );
}
const root = createRoot(document.getElementById("root")!);
db.load(seed().map((item, order) => ({ ...item, order })))
  .then((initial) => root.render(<App initial={initial} />))
  .catch((e) =>
    root.render(<p role="alert">无法打开本地工作区：{String(e)}</p>),
  );
