import { AccentPicker, useAppearance } from "./Appearance";
import { UpdateNotice } from "./UpdateNotice";
import { askAI, type Intent } from "./ai-client";
import { Bell, Sparkles } from "lucide-react";
import { space, profile, switchSpace, online } from "./spaces";
import { prefix } from "./spaces";
import { BrandMark, Wordmark } from "./Brand";
import { plan } from "@luma/automation";
import {
  remindersOf,
  applyRules,
  patchResources,
  type ResourcePatch,
} from "@luma/contracts";
import { Activity } from "./Activity";
import { ChangeFeed } from "./ChangeFeed";
import { copyNote, type NoteResource } from "@luma/contracts";
import { RevisionConflict } from "@luma/repository";
import { contributions } from "./contributions";
import { Templates } from "./Templates";
import { fromTemplate } from "./pageTemplates";
import { Breadcrumbs } from "./Breadcrumbs";
import { MobileHome, MobileNav } from "./Mobile";
import { RecentNotes } from "./RecentNotes";
import { SearchDialog } from "./SearchDialog";

import { tr } from "./i18n";
import { useSaveStatus } from "./saveStatus";
import { useCloud, Share, requestSync } from "./Cloud";
import { detailId } from "@luma/contracts";
import { detail } from "./data";
import {
  useLayoutEffect,
  useMemo,
  useState,
  useEffect,
  useRef,
  type ReactNode,
} from "react";
import { createRoot } from "react-dom/client";
import { Input } from "./ui/input";
import { Note } from "./Note";
import { Workspace } from "./References";
import {
  ChevronsUpDown,
  LogIn,
  LogOut,
  HardDrive,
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
  LayoutTemplate,
  Zap,
  Ellipsis,
  Sun,
  Moon,
  Monitor,
  ArrowUpRight,
  Pencil,
  FolderInput,
  Link2,
  Undo2,
  Redo2,
  History,
  Copy,
} from "lucide-react";
import { LocalRepository } from "@luma/repository";
import type { Resource, Change } from "@luma/contracts";
import { seed, create, extensions } from "./data";
import { lazy, Suspense } from "react";
const AIPanel = lazy(() => import("./AIPanel"));
const Inbox = lazy(() => import("./Inbox"));
import { Settings as Preferences } from "./Storage";
import { patches, clean } from "@luma/contracts";
const Versions = lazy(() => import("./Versions"));
const Flows = lazy(() => import("./Flows"));
const ResourceLibrary = lazy(() => import("./ResourceLibrary"));
const ImportCenter = lazy(() => import("./ImportCenter"));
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
  DropdownMenuSeparator,
} from "./ui/dropdown-menu";
import "@fontsource-variable/geist";
import "./style.css";

const kinds = {
  shortcut: tr("快捷方式"),
  folder: tr("文件夹"),
  note: tr("笔记"),
  table: tr("表格"),
};
const icons = {
  shortcut: ArrowUpRight,
  note: FileText,
  table: Table2,
  folder: Folder,
};
const nameOf = (r: Resource) => r.title || tr("未命名") + kinds[r.kind];
type Save = (next: Resource, change: Change) => void;
function Unread({ pages }: { pages: Resource[] }) {
  const [tick, refresh] = useState(0);
  const now = Date.now();
  const notices = useMemo(
    () => pages.flatMap(remindersOf).filter((m) => !m.read && !m.archived),
    [pages],
  );
  const due = notices.reduce(
    (t, m) => (m.due > now ? Math.min(t, m.due) : t),
    Infinity,
  );
  useEffect(() => {
    if (!Number.isFinite(due)) return;
    const timer = setTimeout(
      () => refresh((n) => n + 1),
      Math.min(2147483647, Math.max(0, due - Date.now() + 20)),
    );
    return () => clearTimeout(timer);
  }, [due, tick]);
  const unread = notices.filter((m) => m.due <= now).length;
  return unread ? (
    <small aria-hidden className="ml-auto text-[var(--blue)]">
      {unread}
    </small>
  ) : null;
}
function App({
  initial,
  db,
  partial,
  previewTree,
}: {
  initial: Resource[];
  db: LocalRepository;
  partial: boolean;
  previewTree?: HTMLElement;
}) {
  const [ready, loaded] = useState(!partial);
  const [items, setItems] = useState(initial);
  const current = useRef(new Map(initial.map((r) => [r.id, r])));
  const [id, setId] = useState(
    location.hash.slice(1).replace(/^memo=/, "") ||
      sessionStorage.getItem(prefix + "last-page") ||
      "intro",
  );
  const authRequested = useRef(false);
  const [panel, show] = useState("");
  const [tableContext, setTableContext] = useState<Intent>();
  const [ai, ask] = useState<Intent>(),
    [aiVisible, reveal] = useState(false);
  useEffect(() => {
    function handle(e: Event) {
      show("");
      ask({ ...(e as CustomEvent<Intent>).detail });
      reveal(true);
    }
    function shortcut(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "j") {
        e.preventDefault();
        askAI({ id, follow: true });
      }
    }
    window.addEventListener("luma-ai", handle);
    window.addEventListener("keydown", shortcut);
    return () => {
      window.removeEventListener("luma-ai", handle);
      window.removeEventListener("keydown", shortcut);
    };
  }, [id]);
  const [query, search] = useState("");
  const [parent, setParent] = useState<string | null>(null);
  const appearance = useAppearance(),
    theme = appearance.style.mode;
  const [width, setWidth] = useState(Number(localStorage.width) || 240);
  const [mobile, setMobile] = useState(
    () => matchMedia("(max-width: 760px)").matches,
  );
  const [hidden, hide] = useState(mobile);
  const [expanded, expand] = useState<string[]>(
    JSON.parse(localStorage[prefix + "expanded"] || '["work","luma"]'),
  );
  const [pending, setPending] = useState(0);
  const [conflicts, flag] = useState<string[]>([]);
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
  const pages = useMemo(
    () => active.filter((r) => r.kind !== "folder" && r.kind !== "shortcut"),
    [active],
  );
  const [context, menu] = useState<string>();
  const [moving, move] = useState<Resource>();
  const [directory, choose] = useState<string | null>(null);
  const [rename, label] = useState("");
  const [drop, over] = useState("");
  const sorted = useMemo(
    () => [...active].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
    [active],
  );
  function legal(r: Resource, target: string | null) {
    if (!target) return true;
    const parent = current.current.get(target);
    return (
      parent?.kind === "folder" &&
      !path(parent).some((v) => v.id === r.id || v.deleted)
    );
  }
  function relocate(
    r: Resource,
    target: string | null,
    before?: Resource,
    shortcut = false,
  ) {
    if (!legal(r, target) || before?.id === r.id) return;
    const children = sorted.filter((f) => f.parent === target && f.id !== r.id);
    const pos = before ? children.indexOf(before) : children.length;
    const prev = children[pos - 1]?.order ?? -1;
    const order = before ? (prev + (before.order ?? 0)) / 2 : prev + 1;
    if (shortcut) {
      const initial: Resource = {
        kind: "shortcut",
        target: r.id,
        title: r.title,
        id: crypto.randomUUID(),
        revision: 0,
        parent: target,
        order,
      };
      save(initial, { op: "create", initial });
    } else
      save(
        { ...r, parent: target, order },
        { op: "command", label: tr("移动资源") },
      );
    if (target)
      expand([
        ...new Set([
          ...expanded,
          ...path(current.current.get(target)!).map((x) => x.id),
        ]),
      ]);
    show("");
  }
  function resourceAction(r: Resource, mode: string) {
    move(r);
    label(r.title);
    choose(null);
    search("");
    show(mode);
  }

  const home = id === "/home",
    inbox = id === "/inbox";
  const auditLog = id === "/audit";
  const auditing = id === "/activity" || auditLog;
  const [keyFilter, filterKey] = useState("");
  useEffect(() => {
    function activity(event: Event) {
      filterKey((event as CustomEvent<string>).detail);
      show("");
      location.hash = "/audit";
      setId("/audit");
    }
    window.addEventListener("luma-key-activity", activity);
    return () => window.removeEventListener("luma-key-activity", activity);
  }, []);
  useEffect(() => {
    if (!auditLog) filterKey("");
  }, [auditLog]);
  const library =
    id === "/all" || id === "/favorites" || id === "/trash" ? id : undefined;
  const browsing = !!library || home || inbox;
  const libraryTitle = home
    ? tr("首页")
    : inbox
      ? tr("收件箱")
      : library === "/trash"
        ? tr("回收站")
        : library === "/favorites"
          ? tr("收藏")
          : tr("全部笔记");
  function libraryLink(route: string) {
    return {
      className: "nav aria-pressed:bg-muted",
      "aria-pressed": id === route,
      onClick: () => {
        location.hash = route;
        setId(route);
        if (innerWidth <= 760) hide(true);
      },
    };
  }
  const page =
    auditing || browsing
      ? undefined
      : (pages.find((x) => x.id === id) ?? pages[0]);
  useEffect(() => {
    if (ready && page) sessionStorage.setItem(prefix + "last-page", page.id);
  }, [ready, page?.id]);
  const openAI = () => askAI({ id: page?.id, follow: true });
  const directoryView = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const nav = directoryView.current;
    if (nav)
      nav.scrollTop = Number(sessionStorage.getItem(prefix + "tree-scroll"));
    // The editor now owns the tree. Release the detached read-only rows.
    if (ready) previewTree?.replaceChildren();
  }, [ready, hidden, previewTree]);
  const viewport = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    if (page?.kind !== "note") {
      el.scrollTop = 0;
      return;
    }
    const key = prefix + "reading:" + page.id;
    const remember = () => sessionStorage.setItem(key, String(el.scrollTop));
    el.scrollTop = Number(sessionStorage.getItem(key));
    el.addEventListener("scroll", remember);
    return () => el.removeEventListener("scroll", remember);
  }, [page?.id, page?.kind]);
  useEffect(() => {
    localStorage[prefix + "expanded"] = JSON.stringify(expanded);
  }, [expanded]);
  useEffect(() => {
    localStorage.width = width;
  }, [width]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        search("");
        show(tr("搜索"));
      }
    };
    const hash = () =>
      setId(location.hash.slice(1).replace(/^memo=/, "") || "intro");
    const media = matchMedia("(max-width: 760px)");
    const resize = () => {
      setMobile(media.matches);
      hide(media.matches);
    };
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
    if (!pending && !error && !conflicts.length) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [pending, error, conflicts]);
  type Action = { id: string; delta: ReturnType<typeof patches.diff> };
  const [{ undo, redo }] = useState(() => ({
    undo: [] as Action[],
    redo: [] as Action[],
  }));
  const [epoch, reset] = useState(0);
  const cloud = useCloud(
    db,
    (changes) => {
      changes = changes.filter((item) => !conflicts.includes(item.id));
      for (const item of changes) current.current.set(item.id, item);
      if (
        changes.some((i) => i.id === page?.id || i.detailOf?.table === page?.id)
      )
        reset((n) => n + 1);
      setItems([...current.current.values()]);
      undo.length = 0;
      redo.length = 0;
    },
    ready,
  );
  const saveStatus = useSaveStatus(
    !!pending,
    cloud,
    !!error || !!conflicts.length,
  );
  useEffect(() => {
    if (!partial) return;
    let alive = true;
    db.loadRemaining()
      .then((all) => {
        if (!alive) return;
        const complete = new Map(all.map((r) => [r.id, r]));
        const original = new Map(initial.map((r) => [r.id, r]));
        // Never replace an optimistic edit (or newly embedded resource) with
        // an earlier IndexedDB read. Commits still check their revision and epoch.
        for (const [id, value] of current.current) {
          if (original.get(id) !== value) complete.set(id, value);
        }
        const first = initial.at(-1)!;
        if (
          current.current.get(first.id) === first &&
          complete.get(first.id)?.revision !== first.revision
        )
          reset((n) => n + 1);
        current.current = complete;
        setItems([...complete.values()]);
        loaded(true);
      })
      .catch((e) => {
        if (alive) fail(tr(e.message));
      });
    return () => {
      alive = false;
    };
  }, [db, initial, partial]);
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
    commit(
      next,
      { op: "command", label: back ? tr("撤销") : tr("重做") },
      true,
    );
    if (!next.detailOf && next.kind !== "folder" && !next.deleted) open(next);
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        browsing ||
        auditing ||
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
    let next = {
      ...(change.op === "metadata" ? { ...previous!, ...change.patch } : item),
      revision: (previous?.revision ?? -1) + 1,
    } as Resource;
    if (
      !replaying &&
      previous?.kind === "table" &&
      next.kind === "table" &&
      !(change.op === "command" && change.restoredFrom)
    ) {
      const applied = applyRules(previous, next, "web");
      if (applied !== next && change.op === "cell")
        change = { op: "command", label: tr("编辑记录") };
      next = applied;
    }
    const related: Resource[] = [];
    const targets = new Map<string, Resource>();
    if (
      previous &&
      !replaying &&
      !next.deleted &&
      next.workflows?.length &&
      !(change.op === "command" && change.restoredFrom)
    ) {
      const flow = change.op === "command" ? change.runFlow : undefined;
      const result = plan(previous, next, [...current.current.values()], {
        origin: flow ? "manual" : "web",
        recordId: change.op === "command" ? change.runRecord : undefined,
        flow,
      });
      if (result.runs.length) {
        next = result.item;
        if (change.op === "cell")
          change = { op: "command", label: tr("自动化") };
        for (const target of result.related) {
          const prior = current.current.get(target.id);
          if (prior) targets.set(target.id, prior);
          related.push(target);
        }
      }
    }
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
    for (const target of related) current.current.set(target.id, target);
    if (related.length) {
      undo.length = 0;
      redo.length = 0;
      if (related.some((t) => t.kind === "note" && t.id === id))
        reset((n) => n + 1);
    }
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
    if (conflicts.includes(next.id)) return;
    setPending((n) => n + 1);
    return db
      .commit(next, change, related, previous, targets)
      .then(() => {
        requestSync();
        return true;
      })
      .catch((e) => {
        // Only roll back still-current optimistic targets. Preserve subsequent edits.
        if (
          change.op === "command" &&
          change.label === "Luma AI" &&
          previous &&
          current.current.get(next.id) === next
        ) {
          current.current.set(next.id, previous);
          setItems([...current.current.values()]);
          reset((n) => n + 1);
        }
        if (related.length) {
          for (const target of related) {
            if (current.current.get(target.id) !== target) continue;
            const before = targets.get(target.id);
            if (before) current.current.set(target.id, before);
            else current.current.delete(target.id);
          }
          if (
            previous &&
            next.kind === "table" &&
            current.current.get(next.id) === next
          )
            current.current.set(next.id, previous);
          setItems([...current.current.values()]);
        }
        if (e instanceof RevisionConflict && next.kind === "note") {
          flag((ids) => [...new Set([...ids, next.id])]);
          return;
        }
        fail(tr(e.message));
      })
      .finally(() => setPending((n) => n - 1));
  }
  async function batchResources(
    resources: Resource[],
    patch: ResourcePatch,
    label: string,
  ) {
    if (
      pending ||
      error ||
      !ready ||
      resources.some(
        (r) => current.current.get(r.id) !== r || conflicts.includes(r.id),
      )
    )
      return false;
    setPending((n) => n + 1);
    try {
      const next = patchResources(resources, patch, items);
      await db.commit(
        next[0],
        { op: "command", label },
        next.slice(1),
        resources[0],
        new Map(resources.map((r) => [r.id, r])),
        label,
      );
      for (const r of next)
        if (current.current.get(r.id)?.revision === r.revision - 1)
          current.current.set(r.id, r);
      setItems([...current.current.values()]);
      undo.length = redo.length = 0;
      requestSync();
      return true;
    } catch (e) {
      fail(tr((e as Error).message));
      return false;
    } finally {
      setPending((n) => n - 1);
    }
  }
  function duplicate(note: NoteResource) {
    const copy = copyNote(note, (note.title || tr("未命名")) + tr("（副本）"));
    save(copy, { op: "create", initial: copy });
    open(copy);
  }
  async function preserve(id: string) {
    const local = current.current.get(id);
    if (local?.kind !== "note") return;
    setPending((n) => n + 1);
    try {
      const copy = copyNote(local, local.title + tr("（冲突副本）"), null);
      await db.commit(copy, { op: "create", initial: copy });
      const original = await db.current(id);
      if (current.current.get(id) !== local) {
        current.current.set(copy.id, copy);
        setItems([...current.current.values()]);
        requestSync();
        return;
      }
      if (original) current.current.set(id, original);
      current.current.set(copy.id, copy);
      setItems([...current.current.values()]);
      undo.length = 0;
      redo.length = 0;
      flag((ids) => ids.filter((key) => key !== id));
      open(copy);
      requestSync();
    } catch (e) {
      fail(tr((e as Error).message));
    } finally {
      setPending((n) => n - 1);
    }
  }
  function patch(
    item: Resource,
    patch: Partial<Pick<Resource, "favorite" | "deleted" | "title">>,
  ) {
    save(item, { op: "metadata", patch });
  }
  function open(r: Resource) {
    if (r.kind === "shortcut") {
      const shortcutId = r.target;
      const target = active.find(
        (v) => v.id === shortcutId && v.kind !== "shortcut",
      );
      if (!target) {
        show(tr("快捷方式失效"));
        return;
      }
      r = target;
    }
    if (r.kind === "folder") {
      expand([...new Set([...expanded, ...path(r).map((x) => x.id)])]);
      show("");
      return;
    }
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
    kind: Exclude<Resource["kind"], "shortcut">,
    folder = page?.parent ?? null,
    label = "",
  ) {
    const resource = create(kind, folder, label);
    insert(resource);
    return resource.id;
  }
  function insert(resource: Resource) {
    const r = {
      ...resource,
      order: current.current.size,
    };
    save(r, { op: "create", initial: r });
    if (r.kind === "folder") {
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
          aria-label={target ? tr("在文件夹中新建") : tr("新建类型")}
          className="icon"
        >
          {target ? <Plus /> : <ChevronDown />}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-max min-w-44">
          {(["note", "table", "folder"] as const).map((k) => {
            const Icon = icons[k];
            return (
              <DropdownMenuItem
                key={k}
                onClick={() => {
                  if (k === "folder") {
                    setParent(target ?? page?.parent ?? null);
                    show(tr("新建文件夹"));
                  } else add(k, target ?? page?.parent ?? null);
                }}
              >
                <Icon />
                {tr("新建")}
                {kinds[k]}
              </DropdownMenuItem>
            );
          })}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={() => {
              setParent(target ?? page?.parent ?? null);
              show(tr("从模板创建"));
            }}
          >
            <LayoutTemplate />
            {tr("从模板创建")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }
  function tree(pid: string | null, depth = 0): ReactNode {
    return sorted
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
              draggable
              onContextMenu={(e) => {
                e.preventDefault();
                menu(r.id);
              }}
              onDragStart={(e) =>
                e.dataTransfer.setData("application/x-luma-resource", r.id)
              }
              onDragOver={(e) => {
                e.preventDefault();
                e.stopPropagation();
                over(r.id);
              }}
              onDragEnd={() => over("")}
              data-drop={drop === r.id ? "yes" : undefined}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                over("");
                const from = current.current.get(
                  e.dataTransfer.getData("application/x-luma-resource"),
                );
                if (from) {
                  const into =
                    isFolder &&
                    e.clientY - e.currentTarget.getBoundingClientRect().top > 7;
                  relocate(from, into ? r.id : r.parent, into ? undefined : r);
                }
              }}
            >
              <Button
                variant="plain"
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
              </Button>
              <DropdownMenu
                open={context === r.id}
                onOpenChange={(v) => menu(v ? r.id : undefined)}
              >
                <DropdownMenuTrigger
                  aria-label={nameOf(r) + tr("操作")}
                  className="icon"
                  style={{ right: isFolder ? 26 : 0 }}
                >
                  <Ellipsis />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-44">
                  <DropdownMenuItem
                    onClick={() => resourceAction(r, tr("重命名"))}
                  >
                    <Pencil />
                    {tr("重命名")}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => resourceAction(r, tr("移动到"))}
                  >
                    <FolderInput />
                    {tr("移动到")}
                  </DropdownMenuItem>
                  {r.kind !== "shortcut" && (
                    <DropdownMenuItem
                      onClick={() => resourceAction(r, tr("创建快捷方式"))}
                    >
                      <ArrowUpRight />
                      {tr("创建快捷方式")}
                    </DropdownMenuItem>
                  )}
                  {r.kind !== "folder" && (
                    <DropdownMenuItem
                      onClick={() =>
                        navigator.clipboard.writeText(
                          location.href.split("#")[0] +
                            "#" +
                            (r.kind === "shortcut" ? r.target : r.id),
                        )
                      }
                    >
                      <Link2 />
                      {tr("复制链接")}
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem onClick={() => patch(r, { deleted: true })}>
                    <Trash2 />
                    {tr("移到回收站")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              {isFolder && actions(r.id)}
            </div>
            {isFolder && opened && tree(r.id, depth + 1)}
          </div>
        );
      });
  }
  return (
    <Workspace.Provider
      value={{ db, items: pages, open, all: items, save, ready }}
    >
      <div className="workspace" aria-busy={!ready}>
        {!hidden && (
          <>
            <div className="veil" onClick={() => hide(true)} />
            <aside
              ref={(el) => {
                if (el) el.inert = !ready;
              }}
              style={{ width }}
            >
              <div className="brand">
                <Wordmark />
                <Button
                  variant="plain"
                  className="icon"
                  aria-label={tr("收起目录")}
                  onClick={() => hide(true)}
                >
                  <PanelLeft />
                </Button>
              </div>
              <div className="new">
                <Button variant="plain" onClick={() => add("note")}>
                  <Plus />
                  {tr("新建")}
                </Button>
                {actions(null)}
              </div>
              <Button
                variant="plain"
                className="nav search"
                onClick={() => {
                  search("");
                  show(tr("搜索"));
                }}
              >
                <Search />
                {tr("搜索")}
                <kbd>{navigator.platform.includes("Mac") ? "⌘" : "Ctrl "}K</kbd>
              </Button>
              <Button variant="plain" {...libraryLink("/inbox")}>
                <Bell />
                {tr("收件箱")}
                <Unread pages={pages} />
              </Button>
              <Button variant="plain" {...libraryLink("/all")}>
                <FileText />
                {tr("全部笔记")}
              </Button>
              <Button variant="plain" {...libraryLink("/favorites")}>
                <Star />
                {tr("收藏")}
              </Button>
              <Button
                variant="plain"
                className="nav aria-pressed:bg-muted"
                aria-pressed={auditing && !auditLog}
                onClick={() => {
                  location.hash = "/activity";
                  setId("/activity");
                  if (innerWidth <= 760) hide(true);
                }}
              >
                <History />
                {tr("AI 变更记录")}
              </Button>
              <Button
                variant="plain"
                className="nav"
                onClick={() => show(tr("工作区自动化"))}
              >
                <Zap />
                {tr("工作区自动化")}
              </Button>
              <div
                className="sidebar-pages"
                ref={directoryView}
                onScroll={(e) =>
                  sessionStorage.setItem(
                    prefix + "tree-scroll",
                    String(e.currentTarget.scrollTop),
                  )
                }
              >
                {ready && (
                  <RecentNotes
                    notes={notes}
                    db={db}
                    pending={pending > 0}
                    active={page?.id}
                    open={open}
                    nameOf={nameOf}
                  />
                )}
                <nav
                  aria-label={tr("目录")}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    over("");
                    const from = current.current.get(
                      e.dataTransfer.getData("application/x-luma-resource"),
                    );
                    if (from) relocate(from, null);
                  }}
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
                  {ready ? (
                    tree(null)
                  ) : (
                    <div
                      aria-hidden="true"
                      ref={(el) => {
                        if (el && previewTree) el.replaceChildren(previewTree);
                      }}
                    />
                  )}
                </nav>
              </div>
              <Button variant="plain" {...libraryLink("/trash")}>
                <Trash2 />
                {tr("回收站")}
              </Button>
              <div className="account-footer">
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        variant="plain"
                        className="account-trigger"
                        title={profile?.email ?? tr("切换工作区")}
                        aria-label={tr("切换工作区")}
                      />
                    }
                  >
                    <span
                      className="account-avatar"
                      data-tone={
                        profile
                          ? online
                            ? saveStatus.tone
                            : "offline"
                          : undefined
                      }
                    >
                      {profile ? (
                        (profile.name || profile.email)
                          .slice(0, 1)
                          .toUpperCase()
                      ) : (
                        <Monitor />
                      )}
                    </span>
                    <span className="account-label">
                      <strong>
                        {profile?.name || profile?.email || tr("本地工作区")}
                      </strong>
                      <span>{profile?.email || tr("仅本机")}</span>
                    </span>
                    <ChevronsUpDown className="size-3.5 text-muted-foreground" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    side="top"
                    align="start"
                    className="w-[max(218px,var(--anchor-width))] max-w-[calc(100vw-24px)]"
                  >
                    <div className="p-2 text-xs text-muted-foreground">
                      {profile
                        ? tr("个人工作区") + " · " + saveStatus.text
                        : tr("本地工作区")}
                    </div>
                    {(!cloud || cloud === tr("请重新登录")) && (
                      <DropdownMenuItem
                        onClick={() => {
                          authRequested.current = true;
                          show(tr("个人设置"));
                        }}
                      >
                        <LogIn />
                        {tr("登录同步")}
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem onClick={() => show(tr("个人设置"))}>
                      <Settings />
                      {tr("个人设置")}
                    </DropdownMenuItem>
                    {online && cloud !== tr("请重新登录") && (
                      <DropdownMenuItem
                        disabled={!!pending || !!error}
                        onClick={() => {
                          show(tr("个人设置"));
                          authRequested.current = true;
                        }}
                      >
                        <LogOut />
                        {tr(
                          localStorage.getItem(prefix + "separate")
                            ? "退出并切换到本地工作区"
                            : "退出登录",
                        )}
                      </DropdownMenuItem>
                    )}
                    {profile && (!cloud || cloud === tr("请重新登录")) && (
                      <DropdownMenuItem
                        disabled={!!pending || !!error}
                        onClick={() => switchSpace(null)}
                      >
                        <HardDrive />
                        {tr("切换到本地工作区")}
                      </DropdownMenuItem>
                    )}
                    {!profile && localStorage.getItem("luma-last") && (
                      <DropdownMenuItem
                        disabled={!!pending || !!error}
                        onClick={() =>
                          switchSpace(
                            JSON.parse(localStorage.getItem("luma-last")!),
                          )
                        }
                      >
                        <HardDrive />
                        {tr("打开保留的离线数据")}
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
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
        <main ref={viewport}>
          <header>
            {hidden && (
              <Button
                variant="plain"
                className="icon flex items-center"
                aria-label={tr("展开目录")}
                onClick={() => hide(false)}
              >
                <BrandMark />
              </Button>
            )}
            <Breadcrumbs
              key={page?.id ?? id}
              path={page ? path(page) : []}
              section={
                browsing
                  ? libraryTitle
                  : auditing
                    ? tr(auditLog ? "操作审计" : "AI 变更记录")
                    : undefined
              }
              items={sorted}
              ready={ready}
              nameOf={nameOf}
              open={open}
              add={add}
            />
            {!mobile && (
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={tr("打开 AI")}
                title="Luma AI · ⌘J"
                onClick={() => (aiVisible ? reveal(false) : openAI())}
              >
                <Sparkles className="text-[var(--blue)]" />
              </Button>
            )}
            {browsing ? (
              <small
                role="status"
                data-tone={saveStatus.tone}
                aria-busy={!!pending}
              >
                {saveStatus.text}
              </small>
            ) : auditing ? null : (
              <>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  disabled={!undo.length || !!error}
                  aria-label={tr("撤销")}
                  onClick={() => travel(true)}
                >
                  <Undo2 />
                </Button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  disabled={!redo.length || !!error}
                  aria-label={tr("重做")}
                  onClick={() => travel(false)}
                >
                  <Redo2 />
                </Button>
                <small
                  role="status"
                  data-tone={saveStatus.tone}
                  aria-busy={
                    !!pending ||
                    cloud === tr("等待同步") ||
                    cloud === tr("同步中…")
                  }
                >
                  {saveStatus.text}
                </small>
                {page && (
                  <>
                    <Button
                      variant="plain"
                      className="icon"
                      disabled={!ready}
                      aria-label={tr("收藏当前页面")}
                      aria-pressed={!!page.favorite}
                      onClick={() => patch(page, { favorite: !page.favorite })}
                    >
                      <Star fill={page.favorite ? "currentColor" : "none"} />
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="disabled:opacity-100"
                      disabled={!ready}
                      onClick={() => show(tr("分享"))}
                    >
                      {tr("分享")}
                    </Button>
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        className="icon"
                        disabled={!ready}
                        aria-label={tr("更多")}
                      >
                        <Ellipsis />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent
                        align="end"
                        className="w-max min-w-44"
                      >
                        <DropdownMenuItem
                          onClick={() => show(tr("保存为模板"))}
                        >
                          <LayoutTemplate />
                          {tr("保存为模板")}
                        </DropdownMenuItem>
                        {page.kind === "note" && (
                          <DropdownMenuItem onClick={() => duplicate(page)}>
                            <Copy />
                            {tr("复制笔记")}
                          </DropdownMenuItem>
                        )}
                        {contributions.commands
                          .filter((c) => c.slot === "page.more")
                          .map((c) => {
                            const Icon = {
                              history: History,
                              rename: Pencil,
                              trash: Trash2,
                            }[c.action];
                            return (
                              <DropdownMenuItem
                                key={c.id}
                                disabled={
                                  c.action === "history" &&
                                  (!!pending || !!error)
                                }
                                onClick={() =>
                                  contributions.run(c.id, {
                                    history: () => show(tr("版本历史")),
                                    rename: () => title.current?.select(),
                                    trash: () => patch(page, { deleted: true }),
                                  })
                                }
                              >
                                <Icon />
                                {tr(c.label)}
                              </DropdownMenuItem>
                            );
                          })}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </>
                )}
              </>
            )}
          </header>
          {conflicts.map((id) => (
            <div
              key={id}
              role="alert"
              className="flex gap-3 items-center text-sm"
            >
              <span>
                {current.current.get(id)?.title} ·{" "}
                {tr("其他窗口已修改此笔记，本窗口的修改尚未保存。")}
              </span>
              <Button
                size="sm"
                disabled={!!pending}
                onClick={() => preserve(id)}
              >
                {tr("另存为副本")}
              </Button>
            </div>
          ))}
          {error && <p role="alert">{error}</p>}
          {home ? (
            <MobileHome active={active} cloud={cloud} />
          ) : inbox ? (
            <Suspense fallback={null}>
              <Inbox batch={batchResources} />
            </Suspense>
          ) : library ? (
            <Suspense fallback={null}>
              <ResourceLibrary
                key={library}
                route={library}
                title={libraryTitle}
                active={active}
                batch={batchResources}
                create={() => add("note")}
                rename={(r) => resourceAction(r, tr("重命名"))}
                copy={(r) => {
                  if (r.kind === "note") duplicate(r);
                  if (r.kind === "table") {
                    const {
                      id,
                      title,
                      kind,
                      parent,
                      fields,
                      views,
                      rows,
                      primary,
                      detailMode,
                      counters,
                    } = r;
                    const newId = crypto.randomUUID();
                    insert(
                      clean({
                        id: newId,
                        title: title + tr("（副本）"),
                        kind,
                        parent,
                        fields: fields?.map((f) => ({
                          ...f,
                          targetTable:
                            f.targetTable === id ? newId : f.targetTable,
                          inverse: undefined,
                        })),
                        views,
                        rows,
                        primary,
                        detailMode,
                        counters,
                        revision: 0,
                      }),
                    );
                  }
                }}
                disabled={!!pending || !!error || !ready}
              />
            </Suspense>
          ) : auditing && !auditLog ? (
            <ChangeFeed
              items={pages}
              connected={!!cloud && cloud !== tr("请重新登录")}
              open={open}
              history={(r) => {
                open(r);
                show(tr("版本历史"));
              }}
            />
          ) : auditLog ? (
            <Activity
              key={keyFilter}
              initialClient={keyFilter}
              items={pages}
              connected={!!cloud && cloud !== tr("请重新登录")}
              settings={() => show(tr("个人设置"))}
              history={(r) => {
                open(r);
                show(tr("版本历史"));
              }}
            />
          ) : page ? (
            <section
              key={page.id + ":" + epoch}
              className={"page-" + page.kind}
            >
              <Input
                plain
                ref={title}
                aria-label={tr("标题")}
                placeholder={kinds[page.kind] + tr("标题")}
                value={page.title}
                onChange={(e) => patch(page, { title: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing)
                    document.querySelector<HTMLElement>(".tiptap")?.focus();
                }}
              />
              {page.kind === "note" && <Note item={page} save={save} />}
              {page.kind === "table" && (
                <Suspense fallback={<p>{tr("正在加载表格…")}</p>}>
                  <Grid
                    table={page}
                    notes={notes}
                    save={save}
                    open={open}
                    onContext={
                      aiVisible && ai?.follow ? setTableContext : undefined
                    }
                  />
                </Suspense>
              )}
            </section>
          ) : (
            <section className="note">
              <Button onClick={() => add("note")}>{tr("新建笔记")}</Button>
            </section>
          )}
        </main>
        {ai && (
          <div style={{ display: aiVisible ? "contents" : "none" }}>
            <Suspense fallback={null}>
              <AIPanel
                request={ai}
                current={
                  page?.kind === "table"
                    ? tableContext?.id === page.id
                      ? tableContext
                      : { id: page.id, rows: [], columns: [], readonly: true }
                    : { id: page?.id }
                }
                close={() => reveal(false)}
                configure={() => show(tr("个人设置"))}
                write={async (r) => {
                  const old = current.current.get(r.id);
                  if (
                    !old ||
                    old.deleted ||
                    old.revision !== r.revision ||
                    conflicts.includes(r.id) ||
                    error ||
                    !ready
                  )
                    return false;
                  const ok = await commit(
                    r,
                    { op: "command", label: "Luma AI" },
                    false,
                  );
                  if (ok && r.kind === "note") reset((n) => n + 1);
                  return !!ok;
                }}
              />
            </Suspense>
          </div>
        )}
        {mobile && hidden && !panel && (
          <MobileNav
            openAI={openAI}
            route={id}
            insert={insert}
            active={active}
            go={(v) => {
              location.hash = v;
              setId(v);
            }}
            panel={(name, target) => {
              search("");
              setParent(target);
              show(name);
            }}
          />
        )}
        <Dialog
          open={ready && !!panel}
          onOpenChange={(v) => {
            if (!v) {
              authRequested.current = false;
              show("");
            }
          }}
        >
          <DialogContent
            showCloseButton={panel !== tr("搜索")}
            className={
              panel === tr("分享")
                ? "grid-cols-[minmax(0,1fr)] max-h-[90dvh] overflow-auto sm:p-6 sm:gap-5 " +
                  (cloud && page?.kind === "table"
                    ? "sm:max-w-[720px]"
                    : "sm:max-w-lg")
                : panel === tr("导入与导出")
                  ? "sm:max-w-4xl grid-cols-[minmax(0,1fr)] max-h-[90dvh] overflow-auto"
                  : panel === tr("工作区自动化")
                    ? "sm:max-w-[1060px] grid-cols-[minmax(0,1fr)] max-h-[90dvh] overflow-auto sm:p-6"
                    : panel === tr("从模板创建") || panel === tr("保存为模板")
                      ? "sm:max-w-lg grid-cols-[minmax(0,1fr)]"
                      : panel === tr("搜索")
                        ? "finder-shell"
                        : panel === tr("版本历史")
                          ? "sm:max-w-5xl"
                          : panel === tr("个人设置")
                            ? "settings-shell sm:max-w-[960px] gap-0 p-0 overflow-hidden shadow-2xl"
                            : ""
            }
          >
            <DialogTitle
              className={
                panel === tr("个人设置") || panel === tr("搜索")
                  ? "sr-only"
                  : undefined
              }
            >
              {panel}
            </DialogTitle>
            {panel === tr("导入与导出") ? (
              <Suspense fallback={tr("加载中…")}>
                <ImportCenter
                  target={null}
                  undo={(rows, batch) =>
                    batchResources(rows, { undoImport: batch }, tr("撤销导入"))
                  }
                  commit={async (plan) => {
                    if (!plan.items.length || pending || error) throw Error();
                    setPending((n) => n + 1);
                    try {
                      const [first, ...rest] = plan.items;
                      await db.commit(
                        first,
                        { op: "create", initial: first },
                        rest,
                        undefined,
                        undefined,
                        tr("导入"),
                        plan.assets,
                      );
                      for (const r of plan.items) current.current.set(r.id, r);
                      setItems([...current.current.values()]);
                      requestSync();
                    } finally {
                      setPending((n) => n - 1);
                    }
                  }}
                />
              </Suspense>
            ) : panel === tr("工作区自动化") ? (
              <Suspense fallback={tr("加载中…")}>
                <Flows
                  initial={page?.id}
                  close={() => show("")}
                  connected={!!cloud && cloud !== tr("请重新登录")}
                />
              </Suspense>
            ) : panel === tr("从模板创建") || panel === tr("保存为模板") ? (
              <Templates
                db={db}
                source={
                  page?.kind === "note" || page?.kind === "table"
                    ? page
                    : undefined
                }
                saving={panel === tr("保存为模板")}
                close={() => show("")}
                create={(item) =>
                  insert(fromTemplate(item, item.title, parent))
                }
              />
            ) : panel === tr("重命名") && moving ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  patch(moving, { title: rename.trim() });
                  show("");
                }}
              >
                <Input
                  autoFocus
                  aria-label={tr("新名称")}
                  value={rename}
                  onChange={(e) => label(e.target.value)}
                />
                <Button disabled={!rename.trim()} type="submit">
                  {tr("保存")}
                </Button>
              </form>
            ) : panel === tr("快捷方式失效") ? (
              <p>{tr("原资源已移入回收站，恢复后可以重新打开。")}</p>
            ) : moving && [tr("移动到"), tr("创建快捷方式")].includes(panel) ? (
              <>
                <Input
                  autoFocus
                  placeholder={tr("筛选文件夹…")}
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
                <div className="grid gap-1 max-h-64 overflow-auto">
                  <Button
                    variant="ghost"
                    aria-pressed={!directory}
                    className="justify-start aria-pressed:bg-muted"
                    onClick={() => choose(null)}
                  >
                    {tr("根目录")}
                  </Button>
                  {sorted
                    .filter(
                      (f) =>
                        f.kind === "folder" &&
                        legal(moving, f.id) &&
                        f.title.toLowerCase().includes(query.toLowerCase()),
                    )
                    .map((f) => (
                      <Button
                        key={f.id}
                        variant="ghost"
                        className="justify-start aria-pressed:bg-muted"
                        aria-pressed={directory === f.id}
                        onClick={() => choose(f.id)}
                      >
                        <Folder />
                        {path(f).map(nameOf).join(" / ")}
                      </Button>
                    ))}
                </div>
                <Button
                  onClick={() =>
                    relocate(
                      moving,
                      directory,
                      undefined,
                      panel === tr("创建快捷方式"),
                    )
                  }
                >
                  {panel === tr("移动到") ? tr("确认移动") : tr("创建快捷方式")}
                </Button>
              </>
            ) : panel === tr("版本历史") && page ? (
              <Suspense fallback={tr("加载历史…")}>
                <Versions
                  db={db}
                  item={page}
                  save={save}
                  close={() => show("")}
                />
              </Suspense>
            ) : panel === tr("个人设置") ? (
              <Preferences
                exchange={() => show(tr("导入与导出"))}
                startAuth={authRequested.current}
                cloud={cloud}
                db={db}
                items={items}
                disabled={!!pending || !!error || !!conflicts.length}
              >
                <div className="theme-picker">
                  {[
                    ["light", tr("浅色"), Sun],
                    ["dark", tr("深色"), Moon],
                    ["system", tr("跟随系统"), Monitor],
                  ].map(([key, label, I]) => (
                    <Button
                      key={String(key)}
                      variant="ghost"
                      aria-pressed={theme === key}
                      data-mode={key}
                      data-search={String(label)}
                      onClick={() => appearance.change({ mode: String(key) })}
                    >
                      <span className="theme-sample" aria-hidden="true">
                        <span />
                        <span />
                      </span>
                      <span className="flex items-center gap-1.5">
                        <I />
                        {String(label)}
                      </span>
                    </Button>
                  ))}
                </div>
                <AccentPicker {...appearance} />
              </Preferences>
            ) : panel === tr("新建文件夹") ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const label = String(
                    new FormData(e.currentTarget).get("folder"),
                  ).trim();
                  if (label) add("folder", parent, label);
                }}
              >
                <Input
                  plain
                  required
                  autoFocus
                  name="folder"
                  placeholder={tr("文件夹名称")}
                />
                <Button type="submit">{tr("创建")}</Button>
              </form>
            ) : panel === tr("分享") && page && cloud ? (
              <Share
                items={items}
                key={page.id + ":" + page.revision}
                item={page}
                synced={cloud === tr("已同步") && !pending && !error}
              />
            ) : panel === tr("分享") ? (
              <>
                <DialogDescription>
                  {tr(
                    "页面保存在当前浏览器。在个人设置中连接云同步后可以创建只读链接。",
                  )}
                </DialogDescription>
                <Button
                  onClick={async () => {
                    await navigator.clipboard.writeText(location.href);
                    show("");
                  }}
                >
                  <Copy />
                  {tr("复制本地地址")}
                </Button>
              </>
            ) : panel === tr("搜索") ? (
              <SearchDialog
                activeId={page?.id}
                items={active}
                db={db}
                name={nameOf}
                path={path}
                open={open}
                close={() => show("")}
              />
            ) : null}
          </DialogContent>
        </Dialog>
      </div>
      {import.meta.env.PROD && (
        <UpdateNotice
          blocked={!ready || !!pending || !!error || conflicts.length > 0}
        />
      )}
    </Workspace.Provider>
  );
}
const root = createRoot(document.getElementById("root")!);
async function mount() {
  if (location.hash.startsWith("#/respond/")) {
    const { Respond } = await import("./FormStudio");
    root.render(<Respond token={location.hash.slice(10)} />);
    return;
  }
  const cached = await window.lumaStartup;
  delete window.lumaStartup;
  const id =
    location.hash.slice(1).replace(/^memo=/, "") ||
    sessionStorage.getItem(prefix + "last-page") ||
    "intro";
  const note = cached?.path.at(-1);
  const partial =
    !!cached &&
    cached.space === space &&
    note?.id === id &&
    note.kind === "note" &&
    !note.workflows?.some((f) => f.enabled && f.live?.trigger === "document");
  const db = new LocalRepository(space, partial ? cached.epoch : "");
  const initial = partial
    ? cached.path
    : await db.load(() => seed().map((item, order) => ({ ...item, order })));
  root.render(
    <App
      initial={initial}
      db={db}
      partial={partial}
      previewTree={partial ? cached.tree : undefined}
    />,
  );
}
mount().catch((e) =>
  root.render(
    <p role="alert">
      {tr("无法打开本地工作区：")}
      {String(e)}
    </p>,
  ),
);
