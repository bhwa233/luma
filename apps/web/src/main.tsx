import {
  DndContext,
  MouseSensor,
  TouchSensor,
  pointerWithin,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { SortableContext, useSortable } from "@dnd-kit/sortable";
import { byFavoriteOrder, moveFavorite } from "./favoriteOrder";
import { LinkedPage, LinkSettings, sourcesFor } from "./LinkSettings";
import { applyNoteDefaults, noteLibrary } from "@luma/contracts";
import { TagSidebar } from "./NoteLibraryControls";
import { FolderViews, folderRoute, type Mode } from "./FolderViews";
import {
  mapId,
  mapResource,
  isMapId,
  HOME_BOARD_ID,
  homeBoard,
  noteMapSchema,
  type NoteMapLayout as NoteMapState,
} from "@luma/contracts";
import { DirectoryTools, useDirectory } from "./DirectoryTools";
import { ChevronsDownUp, FolderPlus } from "lucide-react";
import { sharedTask } from "./share-target";
import { pageRoute } from "./page-route";
import {
  AccountSummary,
  ConnectionDetails,
  useConnection,
  WorkspaceTools,
} from "./SidebarStatus";
import { Tooltip } from "@base-ui/react/tooltip";
import { ScrollArea } from "./ui/scroll-area";
import { convertMap as mapToTable } from "@luma/contracts";
import { stageDraft, discardLocal, Drafts, useBackups } from "./Recovery";
import { transferRecords, type Transfer } from "@luma/contracts";
import { container, toPage, toBlocks, type PageStyle } from "@luma/contracts";
import { renderPreview } from "./preview";
import { validationMessage } from "./validation";
import { AccentPicker, useAppearance } from "./Appearance";
import { activateOnOpen, UpdateProvider, VersionEntry } from "./UpdateNotice";
import { askAI, type Intent } from "./ai-client";
import { Bell, Sparkles, InboxIcon } from "lucide-react";
import { space, profile, switchSpace, online } from "./spaces";
import { prefix } from "./spaces";
import { BrandMark } from "./Brand";
import { plan } from "@luma/automation";
import {
  remindersOf,
  mergeDuplicates,
  type MergeSelection,
  templateDetail,
  applyRules,
  patchResources,
  type ResourcePatch,
} from "@luma/contracts";
import { Activity } from "./Activity";
import { ChangeFeed } from "./ChangeFeed";
import { copyNote, copyDraftNote, type NoteResource } from "@luma/contracts";
import { RevisionConflict } from "@luma/repository";
import { contributions } from "./contributions";
import { Templates } from "./Templates";
import { fromTemplate } from "./pageTemplates";
import { Breadcrumbs } from "./Breadcrumbs";
import { MobileHome, MobileNav, useKeyboardInset } from "./Mobile";
import { recentKey, recentVisits, recordVisit } from "./recentCache";
import { RecentNotes } from "./RecentNotes";
import { SearchDialog } from "./SearchDialog";

import { locale, tr } from "./i18n";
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
  type DragEvent,
  type MouseEvent as ReactMouseEvent,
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
  ChevronsLeft,
  ChevronsRight,
  CircleUserRound,
  Plus,
  Search,
  FileText,
  Star,
  Folder,
  Settings,
  Trash2,
  Table2,
  LayoutDashboard,
  Workflow,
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
import {PageIcon,iconOf} from "./PageIcon";
import { SmilePlus } from "lucide-react";
const BatchIcons=lazy(()=>import("./BatchIcons"));
const IconPicker = lazy(()=>import("./IconPicker"));
const AIPanel = lazy(() => import("./AIPanel"));
// A failed split chunk must not unmount the offline directory.
const NoteMap = lazy(() => import("./NoteMap"));
const Workbench = lazy(() =>
  import("./Workbench").catch(() => ({
    default: () => (
      <Button variant="outline" onClick={() => location.reload()}>
        {tr("工作台加载失败，刷新重试")}
      </Button>
    ),
  })),
);
const Inbox = lazy(() => import("./Inbox"));
const CollectionHub = lazy(() => import("./CollectionHub"));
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
  DropdownMenuShortcut,
  DropdownMenuSeparator,
} from "./ui/dropdown-menu";
import "@fontsource-variable/geist";
import "./style.css";
import "./studio.css";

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
// Imported siblings may share the same rank. Only split the shorter tied
// run at the insertion point, keeping unrelated resources untouched.
function insertion(children: Resource[], pos: number) {
  const rank = (i: number) => children[i].order ?? 0;
  if (!pos) return { order: children.length ? rank(0) - 1 : 0 };
  if (pos === children.length) return { order: rank(pos - 1) + 1 };
  const left = rank(pos - 1),
    right = rank(pos);
  if (left < right) return { order: (left + right) / 2 };
  let start = pos - 1,
    end = pos + 1;
  while (start > 0 && rank(start - 1) === left) start--;
  while (end < children.length && rank(end) === right) end++;
  const locked = (r: Resource) => r.kind === "note" && r.pageStyle?.locked;
  const earlier = children.slice(start, pos),
    later = children.slice(pos, end);
  const shiftLeft =
    later.some(locked) ||
    (!earlier.some(locked) && earlier.length <= later.length);
  const run = shiftLeft ? earlier : later;
  if (run.some(locked)) return;
  const min = shiftLeft ? (start ? rank(start - 1) : left - 1) : left;
  const max = shiftLeft ? right : end < children.length ? rank(end) : right + 1;
  const step = (max - min) / (run.length + 2);
  return {
    order: shiftLeft ? max - step : min + step,
    related: run.map((r, i) => ({
      ...r,
      order: min + step * (i + (shiftLeft ? 1 : 2)),
      revision: r.revision + 1,
    })),
  };
}
const resourceDragType = "application/x-luma-resource";
const nameOf = (r: Resource) => r.title || tr("未命名") + kinds[r.kind];

function FavoriteRow({
  item,
  current,
  open,
}: {
  item: Resource;
  current?: string;
  open: (item: Resource) => void;
}) {
  const Icon = icons[item.kind];
  const { setNodeRef, listeners, isDragging, isOver, activeIndex, index } =
    useSortable({ id: item.id });
  const edge =
    isOver && !isDragging
      ? activeIndex < index
        ? "after"
        : "before"
      : undefined;
  return (
    <Button
      ref={setNodeRef}
      {...listeners}
      variant="plain"
      className="recent-link relative select-none [&_img]:pointer-events-none"
      data-dragging={isDragging || undefined}
      data-drop={edge}
      title={nameOf(item)}
      aria-label={nameOf(item)}
      aria-current={item.id === current ? "page" : undefined}
      onClick={() => open(item)}
    >
      <PageIcon item={item} fallback={<Icon />} />
      <span className="truncate">{nameOf(item)}</span>
    </Button>
  );
}

function SidebarFavorites({
  items,
  current,
  open,
  showAll,
  reorder,
  disabled,
}: {
  reorder: (items: Resource[]) => void;
  disabled: boolean;
  items: Resource[];
  current?: string;
  open: (item: Resource) => void;
  showAll: () => void;
}) {
  const [collapsed, setCollapsed] = useState(
    () => localStorage.getItem(prefix + "favorites-collapsed") === "1",
  );
  const favorites = useMemo(
    () => items.filter((item) => item.favorite).sort(byFavoriteOrder),
    [items],
  );
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 250, tolerance: 6 },
    }),
  );
  if (!favorites.length) return null;
  const Chevron = collapsed ? ChevronRight : ChevronDown;
  return (
    <section
      className="recent-notes sidebar-favorites"
      aria-label={tr("收藏列表")}
    >
      <div className="flex items-center">
        <Button
          variant="plain"
          className="recent-heading flex-1"
          aria-label={tr(collapsed ? "展开收藏" : "收起收藏")}
          aria-expanded={!collapsed}
          onClick={() => {
            localStorage.setItem(
              prefix + "favorites-collapsed",
              collapsed ? "0" : "1",
            );
            setCollapsed(!collapsed);
          }}
        >
          <Chevron />
          {tr("收藏")}
        </Button>
        <Button
          variant="plain"
          size="icon-sm"
          aria-label={tr("查看全部收藏")}
          title={tr("查看全部收藏")}
          onClick={showAll}
        >
          <ArrowUpRight />
        </Button>
      </div>
      {!collapsed && (
        <DndContext
          sensors={sensors}
          collisionDetection={pointerWithin}
          onDragEnd={({ active, over }) => {
            if (!over || disabled) return;
            const next = moveFavorite(
              favorites,
              String(active.id),
              String(over.id),
            );
            if (next) reorder(next);
          }}
        >
          <SortableContext
            items={favorites}
            disabled={disabled || favorites.length < 2}
          >
            {favorites.map((item) => (
              <FavoriteRow
                key={item.id}
                item={item}
                current={current}
                open={open}
              />
            ))}
          </SortableContext>
        </DndContext>
      )}
    </section>
  );
}

type Save = (
  next: Resource,
  change: Change,
) => Promise<boolean | void> | undefined;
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
    <small
      className="rail-unread"
      title={String(unread)}
      aria-label={String(unread)}
    />
  ) : null;
}
function App({
  initial,
  db,
  partial,
  previewTree,
  shareDraft,
}: {
  shareDraft?: string;
  initial: Resource[];
  db: LocalRepository;
  partial: boolean;
  previewTree?: HTMLElement;
}) {
  const [ready, loaded] = useState(!partial);
  useBackups(db, ready);
  const [items, setItems] = useState(initial);
  const current = useRef(new Map(initial.map((r) => [r.id, r])));
  const [id, setId] = useState(() => pageRoute(location.hash));
  const [catalogTag, setCatalogTag] = useState<string>();
  const [catalogEpoch, setCatalogEpoch] = useState(0);
  const authRequested = useRef(false);
  const [panel, show] = useState("");
  const [captureRequest, requestCapture] = useState<{selection:string;key:number;draft?:string} | undefined>(
    shareDraft ? { selection: "", key: Date.now(), draft: shareDraft } : undefined,
  );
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
      if (
        e.isComposing ||
        e.defaultPrevented ||
        document.querySelector('[role="dialog"],[role="alertdialog"]')
      )
        return;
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
  useKeyboardInset(mobile || aiVisible);
  const [hidden, hide] = useState(mobile);
  const [compact, setCompact] = useState(
    () => localStorage.getItem("luma-compact-rail") === "1",
  );
  const mini = !mobile && compact;
  function toggleRail() {
    if (mobile) return hide(true);
    localStorage.setItem("luma-compact-rail", compact ? "0" : "1");
    setCompact(!compact);
  }
  const [expanded, expand] = useState<string[]>(
    JSON.parse(localStorage[prefix + "expanded"] || '["work","luma"]'),
  );
  const [pending, setPending] = useState(0);
  const [conflicts, flag] = useState<string[]>([]);
  const [error, fail] = useState("");
  const [invalidRecord, rejectRecord] = useState("");
  const title = useRef<HTMLInputElement>(null);
  const path = (r: Resource): Resource[] => {
    const seen = new Set<string>();
    const result: Resource[] = [];
    for (
      let p: Resource | undefined = r;
      p && !seen.has(p.id);
      p = p.parent ? current.current.get(p.parent) : undefined
    ) {
      seen.add(p.id);
      result.push(p);
    }
    return result.reverse();
  };
  const active = useMemo(
    () =>
      items.filter(
        (r) =>
          r.id !== HOME_BOARD_ID &&
          !isMapId(r.id) &&
          !(r.kind === "note" && r.collection) &&
          !r.detailOf &&
          !path(r).some((x) => x.deleted),
      ),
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
  const [peek, previewPage] = useState<string>();
  const preview = notes.find((n) => n.id === peek);
  const [iconBatch, setIconBatch] = useState<Resource[]>();
  function suggestIcons(rows: Resource[]) {
    setIconBatch(rows.filter(r=>!r.deleted && !r.detailOf && r.kind!=="shortcut" &&
      !(r.kind==="note" && r.pageStyle?.locked)));
  }
  const [picking, pickIcon] = useState<{id:string; anchor:HTMLElement}>();
  const iconTarget = picking && items.find(r=>r.id===picking.id && !r.deleted);
  const [styling, stylePage] = useState(false);
  const [context, menu] = useState<string>();
  const [moving, move] = useState<Resource>();
  const [directory, choose] = useState<string | null>(null);
  const [rename, label] = useState("");
  const [dragging, drag] = useState("");
  const [drop, over] = useState<{
    id: string | null;
    mode: "inside" | "before" | "after";
  }>();
  useEffect(() => {
    if (!drop?.id || drop.mode !== "inside") return;
    const target = drop.id;
    if (
      expanded.includes(target) ||
      (!items.some((x) => x.parent === target && !x.deleted) &&
        current.current.get(target)?.kind !== "folder")
    )
      return;
    const timer = window.setTimeout(
      () => expand((ids) => (ids.includes(target) ? ids : [...ids, target])),
      600,
    );
    return () => window.clearTimeout(timer);
  }, [drop?.id, drop?.mode, expanded, items]);
  const sorted = useMemo(
    () => [...active].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
    [active],
  );
  const treeState = useDirectory(db, sorted, !!pending);
  const { settings, ordered, children } = treeState;
  const pageCounts = useMemo(() => {
    const totals = new Map<string, number>();
    if (settings.counts)
      for (const r of pages)
        for (const ancestor of path(r))
          if (ancestor.kind === "folder")
            totals.set(ancestor.id, (totals.get(ancestor.id) ?? 0) + 1);
    return totals;
  }, [pages, settings.counts]);
  function foldTree(open: boolean, root?: string) {
    const ids = treeState.branches(root);
    expand((prev) =>
      open
        ? [...new Set([...prev, ...ids])]
        : root
          ? prev.filter((id) => !ids.has(id))
          : [],
    );
  }
  const [picked, pick] = useState<string[]>([]);
  const anchor = useRef<string | undefined>(undefined);
  const ghost = useRef<HTMLDivElement>(null);
  const [batchMenu, positionMenu] = useState<{ x: number; y: number }>();
  const [notice, notifyBatch] = useState<{
    text: string;
    action: BatchAction;
  }>();
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => notifyBatch(undefined), 5000);
    return () => clearTimeout(timer);
  }, [notice]);
  const chosen = useMemo(() => {
    const ids = new Set(picked);
    if (!ids.size) return [];
    const group = notes.filter((n) => ids.has(n.id));
    if (group.length < 2) return group;
    // Order by the directory, even when selection started in recent notes.
    const rank = new Map(ordered.map((r, i) => [r.id, i]));
    const paths = new Map(
      group.map((r) => [r.id, path(r).map((x) => rank.get(x.id)!)]),
    );
    return group.sort((a, b) => {
      const x = paths.get(a.id)!,
        y = paths.get(b.id)!;
      for (let i = 0; i < Math.min(x.length, y.length); i++)
        if (x[i] !== y[i]) return x[i] - y[i];
      return x.length - y.length;
    });
  }, [picked, notes, ordered]);
  const chosenIds = new Set(chosen.map((n) => n.id));
  const roots = chosen.filter(
    (n) =>
      !path(n)
        .slice(0, -1)
        .some((x) => chosenIds.has(x.id)),
  );
  const multi = chosen.length > 1;
  const bulkDrag = multi && chosenIds.has(dragging);
  const countText = chosen.length + (locale === "en" ? " notes" : " 篇笔记");
  const lockedSelection = chosen.some((n) => n.pageStyle?.locked);
  function clearPicked() {
    anchor.current = undefined;
    pick([]);
    positionMenu(undefined);
  }
  useEffect(() => {
    if (!picked.length || panel || batchMenu || context) return;
    function outside(e: PointerEvent) {
      if (
        e.target instanceof Element &&
        !e.target.closest("aside .sidebar-directory,[role=menu],[role=dialog]")
      )
        clearPicked();
    }
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [picked.length, panel, batchMenu, context]);
  function selectNote(e: ReactMouseEvent<HTMLElement>, r: NoteResource) {
    const toggle = e.ctrlKey || e.metaKey;
    if (!toggle && !e.shiftKey) {
      clearPicked();
      anchor.current = r.id;
      openFromSidebar(r);
      return;
    }
    e.preventDefault();
    const list = e.currentTarget.closest("nav,.recent-notes");
    const ids = Array.from(
      list?.querySelectorAll<HTMLElement>("[data-note-id]") ?? [],
      (x) => x.dataset.noteId!,
    );
    const start = ids.indexOf(anchor.current ?? page?.id ?? "");
    const end = ids.indexOf(r.id);
    if (e.shiftKey && start >= 0 && end >= 0) {
      const range = ids.slice(Math.min(start, end), Math.max(start, end) + 1);
      pick(toggle ? [...new Set([...picked, ...range])] : range);
    } else {
      anchor.current = r.id;
      pick(
        chosenIds.has(r.id)
          ? picked.filter((id) => id !== r.id)
          : [...picked, r.id],
      );
    }
  }
  function selectionMenu(e: ReactMouseEvent<HTMLElement>, r: Resource) {
    if (!multi || !chosenIds.has(r.id)) return false;
    e.preventDefault();
    positionMenu({ x: e.clientX, y: e.clientY });
    return true;
  }
  async function applySelection(
    patch: ResourcePatch,
    label: string,
    before?: Resource,
  ) {
    if (!multi || pending || error || chosen.length !== picked.length) return;
    const moving = "parent" in patch;
    const group = moving || "deleted" in patch ? roots : chosen;
    if (lockedSelection && !("favorite" in patch)) {
      rejectRecord(tr("请先解锁页面"));
      return;
    }
    if (!group.length || chosen.some((r) => conflicts.includes(r.id))) return;
    try {
      const next: Resource[] = patchResources(group, patch, items);
      if (moving && before) {
        const siblings = sorted.filter(
          (r) => r.parent === patch.parent && !chosenIds.has(r.id),
        );
        const pos = siblings.indexOf(before);
        if (pos < 0) return;
        const slot = insertion(siblings, pos);
        if (!slot) throw Error("请先解锁页面");
        const edge = slot.related?.find((r) => r.id === before.id) ?? before;
        const step = ((edge.order ?? 0) - slot.order) / next.length;
        next.forEach((r, i) => (r.order = slot.order + i * step));
        if (slot.related) next.push(...slot.related);
      }
      if (await saveSelection(next, label)) {
        if (moving) revealParents(next);
        clearPicked();
        show("");
      }
    } catch (err) {
      rejectRecord(tr((err as Error).message));
    }
  }
  function legal(r: Resource, target: string | null) {
    if (!target) return true;
    const parent = current.current.get(target);
    return (
      container(parent) && !path(parent).some((v) => v.id === r.id || v.deleted)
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
    const placement = insertion(children, pos);
    if (!placement) {
      rejectRecord(tr("请先解锁页面"));
      return;
    }
    const { order, related } = placement;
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
      commit(
        { ...r, parent: target, order },
        { op: "command", label: tr("移动资源") },
        false,
        related,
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

  const desk = id === "/desk",
    home = id === "/home",
    noteMap = id === "/note-map",
    inbox = id === "/inbox",
    collect = id === "/collect" || id === "/daily";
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
  const route = /^\/folder\/([\w-]+)\/(list|cards|board)$/.exec(id);
  const folder = route
    ? active.find((r) => r.id === route[1] && r.kind === "folder")
    : undefined;
  const mode = route?.[2] as Mode;
  const owner = folder?.id ?? null;
  const sceneId = mapId(owner);
  const sceneRecord = items.find((r) => r.id === sceneId);
  const scoped = useMemo(() => {
    if (!folder) return ordered;
    const result: Resource[] = [],
      seen = new Set<string>(),
      queue = [folder];
    for (const r of queue) {
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      result.push(r);
      for (const child of children.get(r.id) ?? []) queue.push(child);
    }
    return result;
  }, [folder, children, ordered]);
  useEffect(() => {
    if (folder) localStorage.setItem(prefix + "folder-view:" + folder.id, mode);
  }, [folder, mode]);
  function goFolder(r: Resource, m?: Mode) {
    const target = folderRoute(r.id, m);
    location.hash = target;
    setId(target);
    show("");
    menu(undefined);
    if (innerWidth <= 760) hide(true);
  }
  const homePage = items.find((r) => r.id === HOME_BOARD_ID);
  useEffect(() => {
    if (!ready || (!desk && library !== "/all") || homePage) return;
    let cancelled = false;
    db.ensureHome(homeBoard(active, tr))
      .then((item) => {
        requestSync();
        if (cancelled || current.current.has(item.id)) return;
        current.current.set(item.id, item);
        setItems([...current.current.values()]);
      })
      .catch((e) => {
        if (!cancelled) fail(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, [db, ready, desk, library, homePage, active]);
  const browsing =
    !!library || home || inbox || desk || noteMap || collect || !!folder;
  const libraryTitle = collect
    ? tr("收集箱")
    : noteMap
      ? tr("笔记地图")
      : desk
        ? tr("工作台")
        : home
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
      className: "nav",
      "aria-pressed": id === route,
      onClick: () => {
        if (route === "/all") {
          setCatalogTag(undefined);
          setCatalogEpoch((x) => x + 1);
        }
        location.hash = route;
        setId(route);
        if (innerWidth <= 760) hide(true);
      },
    };
  }
  async function persistNoteMap(state: NoteMapState, expected: string) {
    const prior = current.current.get(sceneId);
    if (
      conflicts.includes(sceneId) ||
      (prior &&
        (prior.kind !== "note" ||
          prior.deleted ||
          !prior.pageStyle?.noteMap)) ||
      (owner && current.current.get(owner)?.kind !== "folder")
    )
      return false;
    const before =
      prior?.kind === "note" ? prior.pageStyle?.noteMap : undefined;
    if (
      (before ? JSON.stringify(noteMapSchema.parse(before)) : "") !== expected
    )
      return false;
    const next = mapResource(owner, noteMapSchema.parse(state));
    next.revision = (prior?.revision ?? -1) + 1;
    setPending((n) => n + 1);
    try {
      // Publish only after the durable transaction succeeds. Failed writes remain retryable.
      await db.commit(
        next,
        prior
          ? { op: "command", label: tr("笔记地图") }
          : { op: "create", initial: next },
        [],
        prior,
      );
      if (current.current.get(sceneId) === prior) {
        current.current.set(sceneId, next);
        setItems([...current.current.values()]);
      }
      requestSync();
      return true;
    } catch (e) {
      if (e instanceof RevisionConflict) {
        const latest = await db.current(sceneId);
        if (latest && current.current.get(sceneId) === prior) {
          current.current.set(sceneId, latest);
          setItems([...current.current.values()]);
        }
      }
      return false;
    } finally {
      setPending((n) => n - 1);
    }
  }
  const page =
    auditing || browsing
      ? undefined
      : (pages.find((x) => x.id === id) ?? pages[0]);
  useEffect(() => {
    if (
      !ready ||
      pending ||
      browsing ||
      auditing ||
      !items.some((r) => r.id === id) ||
      active.some((r) => r.id === id)
    )
      return;
    const target = page?.id ?? "/all";
    history.replaceState(null, "", "#" + target);
    setId(target);
    if (ai?.id === id && !ai.follow) {
      ask(undefined);
      reveal(false);
    }
  }, [id, items, active, ready, pending, browsing, auditing, page?.id, ai?.id]);
  const [visits, setVisits] = useState(() => recentVisits(prefix));
  useEffect(() => {
    if (ready && page) {
      sessionStorage.setItem(prefix + "last-page", page.id);
      setVisits(recordVisit(prefix, page.id));
    }
  }, [ready, page?.id]);
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === recentKey(prefix) || event.key === prefix + "opened-at")
        setVisits(recentVisits(prefix));
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  const openAI = () => askAI({ id: page?.id, follow: true });
  const directoryView = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const nav = directoryView.current;
    if (nav && !mini)
      nav.scrollTop = Number(sessionStorage.getItem(prefix + "sidebar-scroll"));
    // The editor now owns the tree. Release the detached read-only rows.
    if (ready) previewTree?.replaceChildren();
  }, [ready, hidden, previewTree, mini]);
  const lastDirectoryPage = useRef<string | null | undefined>(undefined);
  const [locating, locateId] = useState<string>();
  function locatePage() {
    if (!page) return;
    if (mini) toggleRail();
    hide(false);
    revealParents([page]);
    locateId(page.id);
  }
  useLayoutEffect(() => {
    if (!ready) return;
    const next = page?.id ?? null;
    if (
      lastDirectoryPage.current !== undefined &&
      lastDirectoryPage.current !== next &&
      settings.auto &&
      page
    ) {
      revealParents([page]);
      locateId(next ?? undefined);
    }
    lastDirectoryPage.current = next;
  }, [ready, page?.id, settings.auto]);
  useLayoutEffect(() => {
    if (!locating || mini || hidden) return;
    const el = directoryView.current?.querySelector(
      'nav [aria-current="page"]',
    );
    if (locating === page?.id)
      el?.scrollIntoView({ block: "nearest", inline: "nearest" });
    locateId(undefined);
  }, [locating, expanded, mini, hidden, page?.id]);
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
      if (
        e.isComposing ||
        e.defaultPrevented ||
        document.querySelector('[role="dialog"],[role="alertdialog"]')
      )
        return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        search("");
        show(tr("搜索"));
      }
    };
    const hash = () => {
      const draft=sharedTask(location.hash)
      if(draft){
        requestCapture({selection:"",draft,key:Date.now()})
        history.replaceState(history.state,"","/#/collect")
      }
      setId(pageRoute(location.hash))
    };
    const media = matchMedia("(max-width: 760px)");
    const resize = () => {
      setMobile(media.matches);
      hide(media.matches);
    };
    media.addEventListener("change", resize);
    window.addEventListener("keydown", key);
    const capture = () => {requestCapture({selection:"",key:Date.now()}); location.hash="/collect";setId("/collect")};
    window.addEventListener("luma-collect",capture);
    window.addEventListener("hashchange", hash);
    return () => {
      media.removeEventListener("change", resize);
      window.removeEventListener("keydown", key);
      window.removeEventListener("luma-collect",capture);
      window.removeEventListener("hashchange", hash);
    };
  }, []);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (pending || error || conflicts.length || db.writingAssets) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [pending, error, conflicts, db]);
  type Action = { id: string; delta: ReturnType<typeof patches.diff> };
  type BatchAction = { batch: Action[] };
  const [{ undo, redo }] = useState(() => ({
    undo: [] as (Action | BatchAction)[],
    redo: [] as (Action | BatchAction)[],
  }));
  const [epoch, reset] = useState(0);
  const [showRecent, setRecent] = useState(
    () => localStorage.getItem(prefix + "hide-recent") !== "1",
  );
  const { state: cloud, last } = useCloud(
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
  const statusInfo = useConnection(
    cloud,
    !!pending,
    !!error || !!conflicts.length,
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
    const action = stack.at(-1);
    if (!action || error || pending) return;
    notifyBatch(undefined);
    if ("batch" in action) {
      const resources: Resource[] = [];
      const next: Resource[] = [];
      for (const { id, delta } of action.batch) {
        const item = current.current.get(id);
        if (!item || !delta || item.purged) return;
        const updated = (
          back
            ? patches.unpatch(clean(item), structuredClone(delta))
            : patches.patch(clean(item), structuredClone(delta))
        ) as Resource;
        if (
          item.kind === "note" &&
          item.pageStyle?.locked &&
          (item.parent !== updated.parent ||
            item.order !== updated.order ||
            item.deleted !== updated.deleted)
        ) {
          rejectRecord(tr("请先解锁页面"));
          return;
        }
        resources.push(item);
        next.push({ ...updated, revision: item.revision + 1 });
      }
      void batchResources(
        resources,
        next,
        back ? tr("撤销") : tr("重做"),
        () => {
          if (stack.at(-1) === action) {
            stack.pop();
            (back ? redo : undo).push(action);
          }
          revealParents(next);
        },
      );
      return;
    }
    const value = current.current.get(action.id);
    if (!value || (value.kind === "note" && value.pageStyle?.locked)) return;
    stack.pop();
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
  function runPageCommand(command: string, item: Resource) {
    contributions.run(command, {
      history: () => show(tr("版本历史")),
      rename: () => title.current?.select(),
      trash: () => patch(item, { deleted: true }),
    });
  }
  const noteShortcut =
    page?.kind === "note" && !page.pageStyle?.board && !page.pageStyle?.locked;
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        !panel &&
        ready &&
        !e.isComposing &&
        !e.defaultPrevented &&
        (e.ctrlKey || e.metaKey) &&
        e.shiftKey &&
        !e.altKey &&
        !document.querySelector(
          '[role="menu"]:not([data-closed]),[role="dialog"]:not([data-closed])',
        )
      ) {
        if (e.code === "Enter") {
          e.preventDefault();
          requestCapture({selection:window.getSelection()?.toString()??"",key:Date.now()});
          location.hash="/collect";
          setId("/collect");
          if (innerWidth<=760) hide(true);
          return;
        }
        if (e.code === "KeyL" && page) {
          e.preventDefault();
          locatePage();
          return;
        }
        if (e.code === "KeyU") {
          e.preventDefault();
          foldTree(false);
          return;
        }
      }
      if (browsing || auditing || panel || e.isComposing || e.defaultPrevented)
        return;
      const el = e.target;
      if (!(el instanceof HTMLElement)) return;
      if (e.key === "Escape" && picked.length && !batchMenu && !context) {
        clearPicked();
        return;
      }
      if (e.key === "Delete") {
        if (picked.length) return;
        // Only the page background and its selected sidebar entry own this key.
        // Editors, embedded content and other controls keep their own Delete.
        if (
          e.repeat ||
          e.ctrlKey ||
          e.metaKey ||
          e.altKey ||
          e.shiftKey ||
          !noteShortcut ||
          !page ||
          page.id !== id ||
          pageRoute(location.hash) !== id ||
          !ready ||
          error ||
          conflicts.length ||
          peek ||
          aiVisible ||
          context ||
          (el !== document.body &&
            el !== viewport.current &&
            !el.matches('.sidebar-directory button[aria-current="page"]')) ||
          window.getSelection()?.isCollapsed === false ||
          document.querySelector(
            '[role="dialog"],[role="alertdialog"],[role="menu"],[data-popup-open]',
          )
        )
          return;
        e.preventDefault();
        runPageCommand("page.trash", page);
        return;
      }
      if (!(e.ctrlKey || e.metaKey)) return;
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
  function transfer(id: string, input: Transfer, token: string) {
    const source = current.current.get(id);
    if (source?.kind !== "table" || source.deleted || error || conflicts.length)
      throw Error("资源不可用");
    const plan = transferRecords(source, [...current.current.values()], input);
    if (plan.preview.token !== token) throw Error("数据已更新，请重新选择");
    return commit(
      plan.source,
      { op: "command", label: tr("跨表移动") },
      false,
      plan.related,
    );
  }
  function merge(tableId: string, selection: MergeSelection, token: string) {
    const table = current.current.get(tableId);
    if (table?.kind !== "table" || table.deleted || error || conflicts.length)
      throw Error("Unavailable");
    const plan = mergeDuplicates(
      table,
      [...current.current.values()],
      selection,
    );
    if (plan.preview.token !== token) throw Error("Stale preview");
    return commit(
      plan.target,
      { op: "command", label: tr("合并重复记录") },
      false,
      plan.related,
    );
  }
  function commit(
    item: Resource,
    change: Change,
    replaying: boolean,
    mergeTargets?: Resource[],
  ) {
    const previous = current.current.get(item.id);
    if (item.kind==="note" && item.collection &&
        (!ready || error || conflicts.includes(item.id) || (change.op==="create" ? !!previous : previous?.revision!==item.revision)))
      return Promise.resolve(false);
    if (
      change.op === "create" &&
      item.kind === "note" &&
      item.dailyDate &&
      previous
    ) {
      rejectRecord(tr("视图已更新，请重新打开"));
      return Promise.resolve(false);
    }
    if (
      change.op === "command" &&
      [
        tr("设置笔记属性与视图"),
        tr("编辑笔记属性"),
        tr("编辑笔记元数据"),
        tr("设置日记与任务"),
        tr("编辑任务来源"),
        tr("快速记录"),
      ].includes(change.label) &&
      previous?.revision !== item.revision
    ) {
      rejectRecord(tr("视图已更新，请重新打开"));
      return;
    }
    if (
      previous?.kind === "note" &&
      previous.pageStyle?.locked &&
      !(
        change.op === "metadata" &&
        Object.keys(change.patch).every((k) => k === "favorite")
      ) &&
      !(
        item.kind === "note" &&
        item.pageStyle?.locked === false &&
        change.op === "command" &&
        change.label === tr("页面设置")
      )
    ) {
      rejectRecord(tr("请先解锁页面"));
      return;
    }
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
    const related: Resource[] = mergeTargets ?? [];
    const targets = new Map<string, Resource>();
    for (const resource of related) {
      const prior = current.current.get(resource.id);
      if (prior) targets.set(prior.id, prior);
    }
    if (
      previous &&
      !replaying &&
      !next.deleted &&
      !mergeTargets &&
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
    for (const target of [next, ...related]) {
      if (target.kind !== "table" || target.deleted) continue;
      const message = validationMessage(target);
      if (message) {
        rejectRecord(message);
        reset((n) => n + 1);
        return;
      }
    }
    rejectRecord("");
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
    if (
      (replaying && !(change.op === "command" && change.label === "Luma AI")) ||
      (change.op === "command" && change.restoredFrom)
    )
      reset((n) => n + 1);
    for (const target of related) current.current.set(target.id, target);
    if (related.length) {
      undo.length = 0;
      redo.length = 0;
      if (
        !(change.op === "command" && change.label === "Luma AI") &&
        related.some((t) => t.kind === "note" && t.id === id)
      )
        reset((n) => n + 1);
    }
    if (next.kind === "table" && previous?.kind === "table") {
      const existing = new Set(previous.rows.map((r) => r.id));
      for (const row of next.rows) {
        if (
          existing.has(row.id) ||
          current.current.has(detailId(next.id, row.id))
        )
          continue;
        const sourceId =
          change.op === "command"
            ? (change.copySources?.[row.id] ?? change.copyFrom)
            : undefined;
        const source = sourceId
          ? current.current.get(detailId(next.id, sourceId))
          : undefined;
        const seeded =
          change.op === "command" &&
          change.recordTemplateId &&
          (!change.templateRowId || change.templateRowId === row.id)
            ? templateDetail(next, change.recordTemplateId, row.id)
            : undefined;
        if (next.detailMode !== "auto" && !source && !seeded) continue;
        const child = seeded ?? detail(next.id, row.id);
        if (source?.kind === "note") child.doc = structuredClone(source.doc);
        current.current.set(child.id, child);
        related.push(child);
      }
    }
    if (!previous && next.detailOf) change = { op: "create", initial: next };
    current.current.set(next.id, next);
    setItems([...current.current.values()]);
    const clearDraft = stageDraft(next);
    if (conflicts.includes(next.id)) return;
    setPending((n) => n + 1);
    return db
      .commit(
        next,
        change,
        related,
        previous,
        targets,
        mergeTargets && change.op === "command" ? change.label : undefined,
      )
      .then(() => {
        clearDraft?.();
        requestSync();
        return true;
      })
      .catch((e) => {
        // Only roll back still-current optimistic targets. Preserve subsequent edits.
        if (
          change.op === "command" &&
          (change.label === "Luma AI" || !!mergeTargets) &&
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
  function refreshAssistant(resources: Resource[]) {
    for (const r of resources) {
      const saved = current.current.get(r.id);
      if (
        saved?.kind === "note" &&
        !saved.deleted &&
        saved.revision === r.revision + 1
      )
        window.dispatchEvent(
          new CustomEvent("luma-note-commit", { detail: saved }),
        );
    }
  }
  async function batchResources(
    resources: Resource[],
    patch: ResourcePatch | Resource[],
    label: string,
    onCommitted?: () => void,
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
      if (
        ("deleted" in patch || "title" in patch) &&
        resources.some(
          (r) => r.kind === "note" && r.pageStyle?.locked && !r.deleted,
        )
      )
        throw Error("请先解锁页面");
      const next = Array.isArray(patch)
        ? patch
        : patchResources(resources, patch, items);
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
      if (onCommitted) onCommitted();
      else undo.length = redo.length = 0;
      requestSync();
      return true;
    } catch (e) {
      rejectRecord(tr((e as Error).message));
      return false;
    } finally {
      setPending((n) => n - 1);
    }
  }
  function revealParents(rows: Resource[]) {
    const parents = rows.flatMap((r) =>
      path(r)
        .slice(0, -1)
        .map((x) => x.id),
    );
    expand((ids) => [...new Set([...ids, ...parents])]);
  }
  async function saveSelection(next: Resource[], label: string) {
    const changed = next.filter((r) => {
      const old = current.current.get(r.id);
      return (
        old &&
        (old.parent !== r.parent ||
          old.order !== r.order ||
          !!old.deleted !== !!r.deleted ||
          !!old.favorite !== !!r.favorite)
      );
    });
    if (!changed.length) return true;
    const resources = changed.map((r) => current.current.get(r.id)!);
    const metadata = ({ parent, order, favorite, deleted }: Resource) =>
      clean({ parent, order, favorite, deleted });
    const batch = resources.map((r, i) => ({
      id: r.id,
      delta: patches.diff(metadata(r), metadata(changed[i])),
    }));
    return batchResources(resources, changed, label, () => {
      const action = { batch };
      undo.push(action);
      const result =
        label === tr("移动到")
          ? tr("已移动")
          : label === tr("收藏")
            ? tr("已收藏")
            : label === tr("取消收藏")
              ? tr("已取消收藏")
              : tr("已移到回收站");
      notifyBatch({ text: result + " · " + countText, action });
      if (undo.length > 200) undo.shift();
      redo.length = 0;
    });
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
      const copy = copyDraftNote(local, local.title + tr("（冲突副本）"));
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
      discardLocal(id);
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
  function openFromSidebar(r: Resource) {
    open(r, "sidebar");
  }
  function open(r: Resource, source: "sidebar" | "external" = "external") {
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
      goFolder(r);
      return;
    }
    location.hash = r.id;
    setId(r.id);
    show("");
    if (source === "sidebar") {
      // This navigation already has a visible origin. Mark the resolved
      // target as handled so the route effect leaves the tree in place.
      lastDirectoryPage.current = r.id;
      locateId(undefined);
    } else if (settings.auto && page?.id === r.id) {
      revealParents([r]);
      locateId(r.id);
    }
    if (innerWidth <= 760) hide(true);
  }
  function add(
    kind: Exclude<Resource["kind"], "shortcut">,
    folder = (route ? route[1] : page?.parent) ?? null,
    label = "",
  ) {
    const resource = applyNoteDefaults(
      create(kind, folder, label),
      noteLibrary(items),
      items,
    );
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
      if (mini) toggleRail();
      hide(false);
      expand([...new Set([...expanded, ...path(r).map((x) => x.id)])]);
      show("");
    } else {
      revealParents([r]);
      open(r);
      if (r.kind !== "note" || !r.pageStyle?.board)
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
  function convert(parent: NoteResource, blockId?: string, child?: Resource) {
    if (child && !confirm(tr("将子页面内容并入正文，并将原页面移入回收站？")))
      return;
    try {
      const actual = current.current.get(parent.id);
      if (
        actual?.kind !== "note" ||
        conflicts.includes(parent.id) ||
        (child && current.current.get(child.id) !== child)
      )
        throw Error("资源不可用");
      const result = blockId
        ? toPage(actual, blockId)
        : toBlocks(actual, child, items);
      void commit(
        result.parent,
        { op: "command", label: tr(blockId ? "转为子页面" : "转为正文块") },
        false,
        [result.child],
      );
      reset((n) => n + 1);
      expand([...new Set([...expanded, parent.id])]);
    } catch (error) {
      rejectRecord(tr((error as Error).message));
    }
  }
  function options(r: NoteResource) {
    return (
      <>
        <DropdownMenuItem
          disabled={r.pageStyle?.locked}
          onClick={() => add("note", r.id)}
        >
          {tr("新建子页面")}
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => window.open("#" + r.id, "_blank", "noopener")}
        >
          {tr("在新标签页打开")}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => previewPage(r.id)}>
          {tr("侧边预览")}
        </DropdownMenuItem>
      </>
    );
  }
  function iconButton(r: Resource, sidebar = false) {
    const size = sidebar ? 16 : r.kind === "folder" ? 14 : 28;
    const locked=r.kind==="note" && r.pageStyle?.locked;
    if (r.kind==="shortcut" || r.detailOf || locked)
      return sidebar ? null : <PageIcon item={r} size={size}/>;
    const Icon=icons[r.kind];
    const label=sidebar ? tr("更换图标")+" · "+nameOf(r) : tr(iconOf(r)?"更换图标":"添加图标");
    return <Button variant="plain" disabled={!ready} aria-label={label} title={sidebar ? tr("更换图标") : label}
      className={sidebar ? "tree-icon" : iconOf(r) ? "title-symbol" : "add-symbol"}
      onClick={e=>{e.stopPropagation();pickIcon({id:r.id,anchor:e.currentTarget})}}>
      <PageIcon item={r} size={size} fallback={sidebar?<Icon/>:<><SmilePlus size={14}/><span>{tr("添加图标")}</span></>}/>
    </Button>
  }
  function applyStyle(note: NoteResource, style: PageStyle) {
    save(
      { ...note, pageStyle: { ...note.pageStyle, ...style } },
      { op: "command", label: tr("页面设置") },
    );
  }
  function finishDrag() {
    drag("");
    over(undefined);
  }
  function dragProps(r: Resource) {
    return {
      "data-note-id": r.kind === "note" ? r.id : undefined,
      "data-picked": chosenIds.has(r.id) || undefined,
      draggable: !(r.kind === "note" && r.pageStyle?.locked),
      "data-dragging":
        (bulkDrag ? chosenIds.has(r.id) : dragging === r.id) || undefined,
      onDragStart(e: DragEvent<HTMLElement>) {
        if (multi && chosenIds.has(r.id)) {
          if (lockedSelection || pending || error) {
            e.preventDefault();
            if (lockedSelection) rejectRecord(tr("请先解锁页面"));
            return;
          }
          if (ghost.current)
            e.dataTransfer.setDragImage(ghost.current, -10, -8);
        } else clearPicked();
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData(resourceDragType, r.id);
        drag(r.id);
      },
      onDragEnd: finishDrag,
    };
  }
  function dropProps(r?: Resource) {
    const id = r?.id ?? null;
    function handle(e: DragEvent<HTMLElement>) {
      if (!dragging || !e.dataTransfer.types.includes(resourceDragType)) return;
      e.preventDefault();
      e.stopPropagation();
      const from = current.current.get(dragging);
      const box = e.currentTarget.getBoundingClientRect();
      const offset = e.clientY - box.top;
      const edge = container(r) ? 2 : box.height / 2;
      const mode = !r
        ? "inside"
        : offset < edge
          ? "before"
          : offset >= box.height - edge
            ? "after"
            : "inside";
      const target = !r || mode === "inside" ? id : r.parent;
      const valid =
        from &&
        !from.deleted &&
        from.id !== id &&
        (mode === "inside" ||
          (settings.sort === "manual" &&
            (!settings.folders ||
              (from.kind === "folder") === (r?.kind === "folder")))) &&
        legal(from, target) &&
        (!bulkDrag ||
          (!chosenIds.has(id ?? "") && roots.every((n) => legal(n, target))));
      if (e.type === "dragover" || e.type === "dragenter") {
        e.dataTransfer.dropEffect = valid ? "move" : "none";
        if (!valid) over(undefined);
        else if (drop?.id !== id || drop.mode !== mode) over({ id, mode });
        return;
      }
      finishDrag();
      if (
        !from ||
        !valid ||
        e.dataTransfer.getData(resourceDragType) !== from.id
      )
        return;
      let before = mode === "before" ? r : undefined;
      if (mode === "after" && r) {
        const siblings = sorted.filter(
          (x) =>
            x.parent === target &&
            (bulkDrag ? !chosenIds.has(x.id) : x.id !== from.id),
        );
        before = siblings[siblings.indexOf(r) + 1];
      }
      if (bulkDrag) {
        void applySelection({ parent: target }, tr("移动到"), before);
        return;
      }
      if (mode !== "inside" && from.parent === target) {
        const peers = sorted.filter((x) => x.parent === target);
        if (peers[peers.indexOf(from) + 1] === before) return;
      }
      relocate(from, target, before);
    }
    return {
      "data-drop": drop?.id === id ? drop.mode : undefined,
      onDragEnter: handle,
      onDragOver: handle,
      onDrop: handle,
      onDragLeave(e: DragEvent<HTMLElement>) {
        if (
          e.relatedTarget instanceof Node &&
          e.currentTarget.contains(e.relatedTarget)
        )
          return;
        over((last) => (last?.id === id ? undefined : last));
      },
    };
  }

  function tree(pid: string | null, depth = 0): ReactNode {
    return (children.get(pid) ?? []).map((r) => {
      const Icon = icons[r.kind],
        isFolder = r.kind === "folder",
        branch = r.kind === "note" && children.has(r.id),
        opened = expanded.includes(r.id);
      return (
        <div key={r.id}>
          <div
            className={
              "row " +
              (isFolder ? "folder-row " : "") +
              (r.id === (folder?.id ?? page?.id) ? "selected" : "")
            }
            style={{ marginLeft: depth * 14 }}
            {...dragProps(r)}
            onContextMenu={(e) => {
              e.preventDefault();
              if (selectionMenu(e, r)) return;
              clearPicked();
              menu(r.id);
            }}
            {...dropProps(r)}
          >
            <Button
              className={isFolder ? "folder-name" : undefined}
              variant="plain"
              title={nameOf(r)}
              aria-expanded={isFolder ? opened : undefined}
              aria-current={
                r.id === (folder?.id ?? page?.id) ? "page" : undefined
              }
              aria-pressed={r.kind === "note" ? chosenIds.has(r.id) : undefined}
              onClick={(e) =>
                r.kind === "note" ? selectNote(e, r) : openFromSidebar(r)
              }
              onDoubleClick={
                isFolder && !opened
                  ? () =>
                      expand((ids) =>
                        ids.includes(r.id) ? ids : [...ids, r.id],
                      )
                  : undefined
              }
            >
              {r.kind==="shortcut" || r.detailOf || (r.kind==="note" && r.pageStyle?.locked) ?
                <PageIcon item={r} fallback={<Icon/>}/> :
                <i className="size-4 shrink-0" aria-hidden="true"/>}
              <span>{nameOf(r)}</span>
              {isFolder && settings.counts && (
                <small>{pageCounts.get(r.id) ?? 0}</small>
              )}
            </Button>
            {iconButton(r,true)}
            {isFolder && (
              <Button
                className="folder-toggle"
                variant="plain"
                aria-expanded={opened}
                aria-label={(opened ? tr("收起") : tr("展开")) + nameOf(r)}
                onClick={() =>
                  expand(
                    opened
                      ? expanded.filter((x) => x !== r.id)
                      : [...expanded, r.id],
                  )
                }
              >
                {opened ? <ChevronDown /> : <ChevronRight />}
              </Button>
            )}
            {isFolder && (
              <Button
                variant="plain"
                className="icon folder-board"
                title={tr("在白板中打开")}
                aria-label={nameOf(r) + " " + tr("在白板中打开")}
                onClick={() => goFolder(r, "board")}
              >
                <Workflow />
              </Button>
            )}
            {branch && (
              <Button
                variant="plain"
                className="absolute right-7"
                aria-expanded={opened}
                aria-label={tr("子页面") + " " + nameOf(r)}
                onClick={() =>
                  expand(
                    opened
                      ? expanded.filter((x) => x !== r.id)
                      : [...expanded, r.id],
                  )
                }
              >
                {opened ? <ChevronDown /> : <ChevronRight />}
              </Button>
            )}
            {multi && chosenIds.has(r.id) ? (
              <Button
                variant="plain"
                className="icon"
                style={{ right: 0 }}
                aria-label={nameOf(r) + tr("操作")}
                onClick={(e) => {
                  const box = e.currentTarget.getBoundingClientRect();
                  positionMenu({ x: box.left, y: box.bottom });
                }}
              >
                <Ellipsis />
              </Button>
            ) : (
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
                  {isFolder && (
                    <>
                      <DropdownMenuItem onClick={() => goFolder(r, "board")}>
                        <Workflow />
                        {tr("在白板中打开")}
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={()=>suggestIcons(ordered.filter(node=>path(node).some(x=>x.id===r.id)))}>
                        <Sparkles/>{tr("AI 推荐图标")}
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => add("note", r.id)}>
                        <FileText />
                        {tr("新建笔记")}
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => add("table", r.id)}>
                        <Table2 />
                        {tr("新建多维表格")}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() => {
                          setParent(r.id);
                          show(tr("新建文件夹"));
                        }}
                      >
                        <FolderPlus />
                        {tr("新建子文件夹")}
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                    </>
                  )}
                  <DropdownMenuItem
                    disabled={r.kind === "note" && r.pageStyle?.locked}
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
                  {isFolder && (
                    <>
                      <DropdownMenuItem onClick={() => foldTree(true, r.id)}>
                        <ChevronsUpDown />
                        {tr("展开所有子目录")}
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => foldTree(false, r.id)}>
                        <ChevronsDownUp />
                        {tr("收起所有子目录")}
                      </DropdownMenuItem>
                    </>
                  )}
                  {r.kind === "note" && options(r)}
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
                  <DropdownMenuItem
                    disabled={r.kind === "note" && r.pageStyle?.locked}
                    onClick={() => patch(r, { deleted: true })}
                  >
                    <Trash2 />
                    {tr("移到回收站")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {isFolder && actions(r.id)}
          </div>
          {(isFolder || branch) && opened && tree(r.id, depth + 1)}
        </div>
      );
    });
  }
  const boardPage = page?.kind === "note" && !!page.pageStyle?.board;
  const pageTitle = page && (
    <Input
      readOnly={page.kind === "note" && page.pageStyle?.locked}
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
  );
  const workspace = (
    <Workspace.Provider
      value={{
        db,
        items: pages,
        saveLinked: (source, target) => {
          if (
            !ready ||
            pending ||
            error ||
            [source, target].some(
              (t) =>
                conflicts.includes(t.id) ||
                current.current.get(t.id)?.revision !== t.revision ||
                !pages.some((p) => p.id === t.id),
            )
          )
            return;
          const prior = current.current.get(target.id);
          if (prior?.kind !== "table") return;
          const related = applyRules(
            prior,
            { ...target, revision: target.revision + 1 },
            "web",
          );
          return commit(
            source,
            { op: "command", label: tr("新建关联记录") },
            false,
            [related],
          );
        },
        open,
        all: items,
        save,
        ready,
        merge,
        transfer,
        convertMap: (noteId, mapId) => {
          const n = current.current.get(noteId);
          if (n?.kind !== "note" || error || conflicts.length || !ready) return;
          const { note, table } = mapToTable(n, mapId, crypto.randomUUID());
          void commit(
            note,
            { op: "command", label: tr("转为多维表格") },
            false,
            [table],
          )?.then(() => reset((i) => i + 1));
        },
      }}
    >
      <div className="workspace" aria-busy={!ready}>
        {!hidden && (
          <>
            <div className="veil" onClick={() => hide(true)} />
            <aside
              ref={(el) => {
                if (el) el.inert = !ready;
              }}
              onClickCapture={(e) => {
                if (
                  picked.length &&
                  e.target instanceof Element &&
                  !e.target.closest("button,[data-note-id],[role=menu]")
                )
                  clearPicked();
              }}
              style={{ width: mini ? 56 : width }}
              className={mini ? "mini-rail" : undefined}
            >
              <div className="brand">
                {mini && <BrandMark />}
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        variant="plain"
                        className="account-trigger"
                        title={[
                          profile?.email,
                          statusInfo.name,
                          statusInfo.auth,
                          statusInfo.network,
                          statusInfo.sync,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                        aria-description={[
                          statusInfo.name,
                          statusInfo.auth,
                          statusInfo.network,
                          statusInfo.sync,
                        ].join(" · ")}
                        aria-label={tr("切换工作区")}
                      />
                    }
                  >
                    {mini ? (
                      <>
                        <CircleUserRound />
                        <i data-state={statusInfo.tone} />
                      </>
                    ) : (
                      <>
                        <BrandMark />
                        <AccountSummary info={statusInfo} />
                      </>
                    )}
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    side={mini ? "right" : "bottom"}
                    align={mini ? "end" : "start"}
                    className="w-[max(244px,var(--anchor-width))] max-w-[calc(100vw-24px)]"
                  >
                    <ConnectionDetails
                      info={statusInfo}
                      last={last}
                      sync={requestSync}
                    />
                    {(!cloud || cloud === tr("请重新登录")) && (
                      <DropdownMenuItem
                        onClick={() => {
                          authRequested.current = true;
                          show(tr("个人设置"));
                        }}
                      >
                        <LogIn />
                        {tr(statusInfo.expired ? "重新登录" : "登录同步")}
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem
                      onClick={() => {
                        localStorage.setItem(
                          prefix + "hide-recent",
                          showRecent ? "1" : "0",
                        );
                        setRecent(!showRecent);
                      }}
                    >
                      <History />
                      {tr(showRecent ? "隐藏最近打开" : "显示最近打开")}
                    </DropdownMenuItem>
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
                    <DropdownMenuSeparator />
                    <VersionEntry menu />
                  </DropdownMenuContent>
                </DropdownMenu>
                <Tooltip.Root>
                  <Tooltip.Trigger
                    delay={200}
                    render={
                      <Button
                        variant="plain"
                        className="icon"
                        aria-label={tr(mini ? "展开目录" : "收起目录")}
                        aria-expanded={!mini}
                        onClick={toggleRail}
                      />
                    }
                  >
                    {mini ? <ChevronsRight /> : <ChevronsLeft />}
                  </Tooltip.Trigger>
                  <Tooltip.Portal>
                    <Tooltip.Positioner
                      side="right"
                      sideOffset={10}
                      className="z-50"
                    >
                      <Tooltip.Popup className="rounded-md border border-border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-md">
                        {tr(mini ? "展开目录" : "收起目录")}
                      </Tooltip.Popup>
                    </Tooltip.Positioner>
                  </Tooltip.Portal>
                </Tooltip.Root>
              </div>
              <ScrollArea
                key={mini ? "mini" : "full"}
                rootClassName="sidebar-scroll"
                className="sidebar-pages"
                ref={directoryView}
                onScroll={
                  mini
                    ? undefined
                    : (e) =>
                        sessionStorage.setItem(
                          prefix + "sidebar-scroll",
                          String(e.currentTarget.scrollTop),
                        )
                }
              >
                <div className="rail-actions">
                  {" "}
                  <Button
                    variant="plain"
                    className="nav search"
                    aria-label={tr("搜索")}
                    title={tr("搜索")}
                    onClick={() => {
                      search("");
                      show(tr("搜索"));
                    }}
                  >
                    <Search />
                    <span>{tr("搜索")}</span>
                    <kbd>
                      {navigator.platform.includes("Mac") ? "⌘" : "Ctrl "}K
                    </kbd>
                  </Button>
                  <div className="new">
                    <Button
                      variant="plain"
                      aria-label={tr("新建")}
                      title={tr("新建")}
                      onClick={() => add("note")}
                    >
                      <Plus />
                    </Button>
                    {!mini && actions(null)}
                  </div>
                </div>{" "}
                <div
                  className="rail-shortcuts"
                  role="group"
                  aria-label={tr("快捷入口")}
                >
                  {(
                    [
                      [
                        "/desk",
                        LayoutDashboard,
                        tr("工作台"),
                        locale === "en" ? "Desk" : tr("工作台"),
                      ],
                      [
                        "/note-map",
                        Workflow,
                        tr("笔记地图"),
                        locale === "en" ? "Map" : tr("笔记地图"),
                      ],
                      ["/inbox", Bell, tr("收件箱"), tr("收件箱")],

                      [
                        "/favorites",
                        Star,
                        tr("收藏"),
                        locale === "en" ? "Stars" : tr("收藏"),
                      ],
                    ] as const
                  ).map(([route, Icon, label, caption]) => (
                    <Button
                      key={route}
                      variant="plain"
                      {...libraryLink(route)}
                      title={label}
                      aria-label={label}
                    >
                      <Icon style={{color:({"/desk":"#548fe5","/note-map":"#9b76e6","/inbox":"#e28a40","/favorites":"#ce9c29"})[route]}}/>
                      <span>{caption}</span>
                      {route === "/inbox" && <Unread pages={pages} />}
                    </Button>
                  ))}
                  <Button
                    variant="plain"
                    {...libraryLink("/collect")}
                    className="nav collect-shortcut"
                    aria-label={tr("收集箱")}
                    title={tr("收集箱")}
                  >
                    <InboxIcon style={{color:"#7255d9"}} />
                    <span>{tr("收集箱")}</span>
                  </Button>
                </div>
                <div className="sidebar-directory">
                  {ready && showRecent && (
                    <RecentNotes
                      dragProps={dragProps}
                      selectNote={selectNote}
                      contextMenu={selectionMenu}
                      picked={chosenIds}
                      mini={mini}
                      pages={pages}
                      visits={visits}
                      active={page?.id}
                      open={openFromSidebar}
                      nameOf={nameOf}
                    />
                  )}
                  {ready && !mini && (
                    <SidebarFavorites
                      items={pages}
                      disabled={!!pending || !!error}
                      reorder={(order) =>
                        batchResources(order, { reorder: true }, tr("自定义排序"))
                      }
                      current={folder?.id ?? page?.id}
                      open={openFromSidebar}
                      showAll={libraryLink("/favorites").onClick}
                    />
                  )}
                  {(ready || !previewTree) && (
                    <div
                      className="rail-directory-head"
                      onPointerDown={clearPicked}
                      {...dropProps()}
                    >
                      <span>{tr("目录")}</span>
                      {!mini && drop?.id !== null && (
                        <DirectoryTools
                          suggest={()=>suggestIcons(ordered)}
                          settings={settings}
                          update={treeState.update}
                          fold={foldTree}
                          locate={page ? locatePage : undefined}
                          create={() => {
                            setParent(null);
                            show(tr("新建文件夹"));
                          }}
                        />
                      )}
                      {drop?.id === null ? (
                        <span>{tr("移至根目录")}</span>
                      ) : (
                        <Button
                          variant="plain"
                          {...libraryLink("/all")}
                          title={tr("全部笔记")}
                          aria-label={tr("全部笔记")}
                        >
                          <FileText style={{color:"#7785dc"}} />
                          <span>{tr("全部笔记")}</span>
                        </Button>
                      )}
                    </div>
                  )}
                  {!mini && (
                    <nav
                      aria-label={tr("目录")}
                      {...dropProps()}
                      data-drop={undefined}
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
                            if (el && previewTree)
                              el.replaceChildren(previewTree);
                          }}
                        />
                      )}
                    </nav>
                  )}
                  {!mini && ready && (
                    <TagSidebar
                      ensureHome={async () => {
                        if (!current.current.has(HOME_BOARD_ID)) {
                          const item = await db.ensureHome(
                            homeBoard(active, tr),
                          );
                          current.current.set(item.id, item);
                          setItems([...current.current.values()]);
                          requestSync();
                        }
                      }}
                      active={library === "/all" ? catalogTag : undefined}
                      onSelect={(tag) => {
                        setCatalogTag(tag);
                        setCatalogEpoch((x) => x + 1);
                        location.hash = "/all";
                        setId("/all");
                        if (innerWidth <= 760) hide(true);
                      }}
                    />
                  )}
                </div>
              </ScrollArea>
              <div className="rail-footer">
                <WorkspaceTools
                  mini={mini}
                  pages={pages}
                  active={auditing && !auditLog}
                  activity={() => {
                    location.hash = "/activity";
                    setId("/activity");
                    if (innerWidth <= 760) hide(true);
                  }}
                  automation={() => show(tr("工作区自动化"))}
                />

                <Button
                  variant="plain"
                  {...libraryLink("/trash")}
                  title={tr("回收站")}
                  aria-label={tr("回收站")}
                >
                  <Trash2 />
                  <span className="sr-only">{tr("回收站")}</span>
                </Button>
                {!mini && (
                  <Button
                    variant="plain"
                    className="nav"
                    title={tr("个人设置")}
                    aria-label={tr("个人设置")}
                    onClick={() => show(tr("个人设置"))}
                  >
                    <Settings />
                  </Button>
                )}
              </div>
              {!mini && (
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
              )}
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
            {page && !folder && !iconOf(page) && (page.kind==="table"||boardPage||mobile) && iconButton(page)}
            {desk && homePage && !iconOf(homePage) && iconButton(homePage)}
            <Breadcrumbs
              folderIcon={folder && iconButton(folder)}
              enterFolder={folder ? (r) => goFolder(r, mode) : undefined}
              key={page?.id ?? id}
              path={
                folder ? path(folder) : page && !boardPage ? path(page) : []
              }
              section={
                folder
                  ? undefined
                  : boardPage
                    ? tr("工作台")
                    : browsing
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
                    {page.kind === "note" && (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        disabled={!ready || page.pageStyle?.locked}
                        aria-label={tr("页面设置")}
                        title={tr("页面设置")}
                        aria-haspopup="dialog"
                        onClick={() => stylePage(true)}
                      >
                        <Settings />
                      </Button>
                    )}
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
                        {page.kind === "note" && (
                          <>
                            {options(page)}
                            <DropdownMenuItem
                              onClick={() =>
                                applyStyle(page, {
                                  locked: !page.pageStyle?.locked,
                                })
                              }
                            >
                              {tr(
                                page.pageStyle?.locked
                                  ? "解锁页面"
                                  : "锁定页面",
                              )}
                            </DropdownMenuItem>
                          </>
                        )}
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
                                  (page.kind === "note" &&
                                    !!page.pageStyle?.locked &&
                                    ["rename", "trash"].includes(c.action)) ||
                                  (c.action === "history" &&
                                    (!!pending || !!error))
                                }
                                onClick={() => runPageCommand(c.id, page)}
                                aria-keyshortcuts={
                                  c.action === "trash" && noteShortcut
                                    ? "Delete"
                                    : undefined
                                }
                              >
                                <Icon />
                                {tr(c.label)}
                                {c.action === "trash" && noteShortcut && (
                                  <DropdownMenuShortcut aria-hidden="true">
                                    Delete
                                  </DropdownMenuShortcut>
                                )}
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
          {ready && (
            <Drafts
              db={db}
              disabled={!!pending || !!error}
              recover={async (copy) => {
                const ok = await commit(
                  copy,
                  { op: "create", initial: copy },
                  false,
                );
                if (ok) open(copy);
                return !!ok;
              }}
            />
          )}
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
          {invalidRecord && (
            <div
              className="flex items-center gap-2 text-sm text-destructive px-4"
              role="alert"
            >
              {invalidRecord}
              <Button
                size="xs"
                variant="ghost"
                onClick={() => rejectRecord("")}
              >
                {tr("关闭")}
              </Button>
            </div>
          )}
          {folder && (
            <FolderViews
              mode={mode}
              items={children.get(folder.id) ?? []}
              counts={children}
              change={(m) => goFolder(folder, m)}
              open={open}
              add={() => add("note", folder.id)}
            />
          )}
          {folder && mode !== "board" ? null : noteMap || folder ? (
            <Suspense fallback={<p>{tr("加载中…")}</p>}>
              {ready && (
                <NoteMap
                  key={sceneId}
                  owner={owner}
                  resources={scoped}
                  initial={
                    sceneRecord?.kind === "note"
                      ? sceneRecord.pageStyle?.noteMap
                      : undefined
                  }
                  dark={
                    theme === "dark" ||
                    (theme === "system" &&
                      matchMedia("(prefers-color-scheme: dark)").matches)
                  }
                  open={(r) =>
                    r.kind === "folder" ? goFolder(r, "board") : open(r)
                  }
                  move={(r) => resourceAction(r, tr("移动到"))}
                  persist={persistNoteMap}
                />
              )}
            </Suspense>
          ) : desk ? (
            <section className="page-note wide-note">
              <Suspense fallback={null}>
                {homePage?.kind === "note" && (
                  <Workbench
                    page={homePage}
                    icon={iconOf(homePage) && iconButton(homePage)}
                    insert={insert}
                  />
                )}
              </Suspense>
            </section>
          ) : home ? (
            <MobileHome active={active} cloud={cloud} />
          ) : collect ? (
            <Suspense fallback={null}>
              <CollectionHub convert={(clip,target,archive)=>{
                const prior=current.current.get(target.id);
                if(!ready || error || conflicts.length || current.current.get(clip.id)?.revision!==clip.revision ||
                   (prior && (prior.kind!=="note" || prior.pageStyle?.locked || prior.revision!==target.revision || prior.deleted)) ||
                   (target.parent && !active.some(r=>r.id===target.parent))) return;
                const related=archive&&!clip.collection.archived ? [{...clip,collection:{...clip.collection,archived:true},revision:clip.revision+1}]:[];
                return commit(target,prior?{op:"command",label:tr("转为笔记")}:{op:"create",initial:target},false,related)
              }} captureRequest={captureRequest} onCaptureOpened={()=>requestCapture(undefined)} />
            </Suspense>
          ) : inbox ? (
            <Suspense fallback={null}>
              <Inbox batch={batchResources} />
            </Suspense>
          ) : library ? (
            <Suspense fallback={null}>
              <ResourceLibrary
                key={library}
                route={library}
                tagScope={catalogTag}
                tagEpoch={catalogEpoch}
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
              className={
                "page-" +
                page.kind +
                (page.kind === "note" && page.pageStyle?.fullWidth
                  ? " wide-note"
                  : "")
              }
            >
              {page.kind === "note" && (
                <>
                  {page.pageStyle?.cover && (
                    <div
                      className="page-cover"
                      data-cover={page.pageStyle.cover}
                    />
                  )}
                  {page.pageStyle?.locked && (
                    <Button
                      variant="ghost"
                      onClick={() => applyStyle(page, { locked: false })}
                    >
                      {tr("解锁页面")}
                    </Button>
                  )}
                  <Dialog open={styling} onOpenChange={stylePage}>
                    <DialogContent>
                      <DialogTitle>{tr("页面设置")}</DialogTitle>
                      {styling &&
                        !page.pageStyle?.locked &&
                        !page.pageStyle?.board && (
                          <LinkSettings
                            sources={sourcesFor(page.doc, sorted)}
                            value={page.pageStyle?.linkage}
                            save={(linkage) => applyStyle(page, { linkage })}
                          />
                        )}
                      <div>
                        <label htmlFor="page-icon-input">{tr("页面图标")}</label>
                        <span className="flex gap-2 items-center"><PageIcon item={page} size={24}/>
                        <Input id="page-icon-input"
                          maxLength={16}
                          placeholder="📖"
                          value={page.pageStyle?.icon && page.pageStyle.icon.length<=16 && !page.pageStyle.icon.startsWith("lucide:") ? page.pageStyle.icon : ""}
                          onChange={(e) =>
                            applyStyle(page, { icon: e.target.value })
                          }
                        />
                        <Button variant="outline" size="sm" onClick={()=>{
                          const anchor=title.current;
                          if(anchor){stylePage(false);pickIcon({id:page.id,anchor});}
                        }}>{tr("选择图标")}</Button>
                        </span>
                      </div>
                      <div>
                        {tr("封面")}
                        <div className="flex gap-2 mt-2">
                          {(
                            ["", "dawn", "forest", "ocean", "violet"] as const
                          ).map((v, i) => (
                            <Button
                              key={v}
                              variant="outline"
                              className="flex-1 aria-pressed:ring-2"
                              data-cover={v}
                              aria-label={tr(
                                ["无封面", "日出", "森林", "海洋", "紫罗兰"][i],
                              )}
                              aria-pressed={(page.pageStyle?.cover ?? "") === v}
                              onClick={() => applyStyle(page, { cover: v })}
                            >
                              {!v && tr("无")}
                            </Button>
                          ))}
                        </div>
                      </div>
                      <Button
                        variant="outline"
                        aria-pressed={!!page.pageStyle?.fullWidth}
                        onClick={() =>
                          applyStyle(page, {
                            fullWidth: !page.pageStyle?.fullWidth,
                          })
                        }
                      >
                        {page.pageStyle?.fullWidth ? "✓ " : ""}
                        {tr("全宽")}
                      </Button>
                      <Button onClick={() => stylePage(false)}>
                        {tr("完成")}
                      </Button>
                    </DialogContent>
                  </Dialog>
                </>
              )}
              {!boardPage && (
                <div className={page.kind === "table" ? "table-title" : "note-title"}>
                  {(iconOf(page) || (page.kind === "note" && !mobile)) && iconButton(page)}
                  {pageTitle}
                </div>
              )}
              {page.kind === "note" && (
                <>
                  {page.pageStyle?.board ? (
                    <Suspense fallback={null}>
                      <Workbench
                        page={page}
                        icon={iconOf(page) && iconButton(page)}
                        title={pageTitle}
                        insert={insert}
                      />
                    </Suspense>
                  ) : (
                    <LinkedPage page={page} items={sorted}>
                      <Note
                        item={page}
                        save={save}
                        createChild={() => add("note", page.id)}
                        convert={(id) => convert(page, id)}
                      />
                    </LinkedPage>
                  )}
                  {sorted
                    .filter((r) => r.parent === page.id)
                    .map((r) => (
                      <div
                        key={r.id}
                        className="flex gap-2 items-center border-t py-1"
                      >
                        <Button
                          variant="ghost"
                          className="flex-1 justify-start truncate"
                          onClick={() => open(r)}
                        >
                          <ArrowUpRight />
                          {nameOf(r)}
                        </Button>
                        {r.kind === "note" && (
                          <>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => previewPage(r.id)}
                            >
                              {tr("侧边预览")}
                            </Button>
                            <Button
                              disabled={page.pageStyle?.locked}
                              variant="ghost"
                              size="sm"
                              onClick={() => convert(page, undefined, r)}
                            >
                              {tr("转为正文块")}
                            </Button>
                          </>
                        )}
                      </div>
                    ))}
                </>
              )}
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
        {preview?.kind === "note" && (
          <Dialog
            open
            onOpenChange={(v) => {
              if (!v) previewPage(undefined);
            }}
          >
            <DialogContent className="left-auto right-0 translate-x-0 h-dvh rounded-none overflow-y-auto content-start">
              <DialogTitle>{nameOf(preview)}</DialogTitle>
              <Button
                variant="outline"
                onClick={() => {
                  previewPage(undefined);
                  open(preview);
                }}
              >
                {tr("打开页面")}
              </Button>
              <div
                className="tiptap"
                dangerouslySetInnerHTML={{
                  __html: renderPreview(preview.doc, Infinity),
                }}
              />
            </DialogContent>
          </Dialog>
        )}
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
                    : {
                        id: page?.id,
                        readonly:
                          page?.kind === "note" && !!page.pageStyle?.locked,
                      }
                }
                close={() => reveal(false)}
                configure={() => show(tr("个人设置"))}
                writePlan={async (next, reverting) => {
                  if (!ready || pending || error || !next.length) return false;
                  const previous = next.map((r) => current.current.get(r.id));
                  if (
                    next.some((r, j) => {
                      const old = previous[j];
                      return (
                        conflicts.includes(r.id) ||
                        (old
                          ? old.revision !== r.revision ||
                            (old.deleted && !reverting) ||
                            (old.kind === "note" && old.pageStyle?.locked)
                          : r.revision !== 0 || reverting)
                      );
                    })
                  )
                    return false;
                  if (
                    next.length > 1 &&
                    next.some((r) => r.workflows?.some((w) => w.enabled))
                  )
                    return false;
                  const [first, ...rest] = next;
                  const related = rest.map((r, j) => {
                    const old = previous[j + 1];
                    if (!old) return r;
                    const next =
                      !reverting && old.kind === "table" && r.kind === "table"
                        ? applyRules(old, r, "web")
                        : r;
                    return { ...next, revision: r.revision + 1 };
                  });
                  const ok = await commit(
                    first,
                    previous[0]
                      ? { op: "command", label: "Luma AI" }
                      : { op: "create", initial: first },
                    reverting,
                    related.length ? related : undefined,
                  );
                  if (ok) refreshAssistant(next);
                  return !!ok;
                }}
                write={async (r) => {
                  const old = current.current.get(r.id);
                  if (
                    !old ||
                    old.deleted ||
                    (old.kind === "note" && old.pageStyle?.locked) ||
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
                  if (ok) refreshAssistant([r]);
                  return !!ok;
                }}
              />
            </Suspense>
          </div>
        )}
        {mobile && hidden && !panel && !aiVisible && !preview && !styling && (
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
        {multi && (
          <>
            <div ref={ghost} className="selection-ghost" aria-hidden="true">
              <Copy size={14} />
              {countText}
            </div>
            <DropdownMenu
              open={!!batchMenu}
              onOpenChange={(open) => {
                if (!open) positionMenu(undefined);
              }}
            >
              <DropdownMenuTrigger
                tabIndex={-1}
                aria-hidden="true"
                className="fixed size-px opacity-0 pointer-events-none"
                style={{ left: batchMenu?.x, top: batchMenu?.y }}
              />
              <DropdownMenuContent align="start" className="w-44">
                <div className="px-2 py-1 text-xs text-muted-foreground">
                  {tr("已选")} {countText}
                </div>
                <DropdownMenuItem onClick={()=>suggestIcons(chosen)}>
                  <Sparkles/>{tr("AI 推荐图标")}
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={lockedSelection || !!pending}
                  onClick={() => {
                    choose(null);
                    search("");
                    show(tr("批量移动"));
                  }}
                >
                  <FolderInput />
                  {tr("移动到")}
                </DropdownMenuItem>
                {[true, false].map((value) => (
                  <DropdownMenuItem
                    key={String(value)}
                    disabled={
                      !!pending || chosen.every((n) => !!n.favorite === value)
                    }
                    onClick={() =>
                      void applySelection(
                        { favorite: value },
                        value ? tr("收藏") : tr("取消收藏"),
                      )
                    }
                  >
                    <Star fill={value ? "none" : "currentColor"} />
                    {value ? tr("收藏") : tr("取消收藏")}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  variant="destructive"
                  disabled={lockedSelection || !!pending}
                  onClick={() => show(tr("批量移到回收站"))}
                >
                  <Trash2 />
                  {tr("移到回收站")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        )}
        {notice && undo.at(-1) === notice.action && (
          <div
            aria-live="polite"
            className="fixed bottom-5 left-1/2 z-50 flex -translate-x-1/2 items-center gap-4 rounded-lg bg-popover p-2 pl-3 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10"
          >
            {notice.text}
            <Button
              variant="secondary"
              size="xs"
              disabled={!!pending}
              onClick={() => travel(true)}
            >
              {tr("撤销")} (Ctrl+Z)
            </Button>
          </div>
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
            showCloseButton={panel !== tr("搜索") && panel !== tr("版本历史")}
            className={
              panel === tr("分享")
                ? "max-sm:top-auto max-sm:bottom-0 max-sm:translate-y-0 max-sm:max-w-full max-sm:rounded-b-none grid-cols-[minmax(0,1fr)] max-h-[90dvh] overflow-auto sm:p-6 sm:gap-5 " +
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
                          ? "version-shell h-dvh"
                          : panel === tr("个人设置")
                            ? "settings-shell sm:max-w-[960px] gap-0 p-0 overflow-hidden shadow-2xl"
                            : ""
            }
          >
            <DialogTitle
              className={
                panel === tr("个人设置") || panel === tr("搜索") || panel === tr("版本历史")
                  ? "sr-only"
                  : undefined
              }
            >
              {panel === tr("批量移动") || panel === tr("批量移到回收站")
                ? panel + " · " + countText
                : panel}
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
                      const priors = new Map(
                        plan.items
                          .filter((r) => r.revision)
                          .map((r) => [r.id, current.current.get(r.id)!]),
                      );
                      for (const item of plan.items)
                        if (
                          item.revision &&
                          priors.get(item.id)?.revision !== item.revision - 1
                        )
                          throw Error();
                      await db.commit(
                        first,
                        first.revision
                          ? { op: "command", label: tr("增量导入") }
                          : { op: "create", initial: first },
                        rest,
                        priors.get(first.id),
                        priors,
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
            ) : panel === tr("批量移到回收站") ? (
              <>
                <DialogDescription>
                  {tr("可从回收站恢复，或在操作后立即撤销。")}
                </DialogDescription>
                <div className="flex justify-end gap-2">
                  <Button variant="outline" onClick={() => show("")}>
                    {tr("取消")}
                  </Button>
                  <Button
                    variant="destructive"
                    disabled={!multi || !!pending || lockedSelection}
                    onClick={() =>
                      void applySelection({ deleted: true }, tr("移到回收站"))
                    }
                  >
                    {tr("移到回收站")}
                  </Button>
                </div>
              </>
            ) : panel === tr("批量移动") ||
              (moving && [tr("移动到"), tr("创建快捷方式")].includes(panel)) ? (
              <>
                <Input
                  autoFocus
                  placeholder={tr("筛选文件夹…")}
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
                <div className="folder-destinations grid gap-1 max-h-64 overflow-auto">
                  <Button
                    variant="ghost"
                    aria-pressed={!directory}
                    className="folder-choice justify-start"
                    onClick={() => choose(null)}
                  >
                    {tr("根目录")}
                  </Button>
                  {sorted
                    .filter(
                      (f) =>
                        container(f) &&
                        (panel === tr("批量移动")
                          ? roots.every((n) => legal(n, f.id))
                          : legal(moving!, f.id)) &&
                        f.title.toLowerCase().includes(query.toLowerCase()),
                    )
                    .map((f) => (
                      <Button
                        key={f.id}
                        variant="ghost"
                        className="folder-choice justify-start"
                        aria-pressed={directory === f.id}
                        onClick={() => choose(f.id)}
                      >
                        <Folder />
                        {path(f).map(nameOf).join(" / ")}
                      </Button>
                    ))}
                </div>
                <div className="flex justify-end gap-2">
                  {panel === tr("批量移动") && (
                    <Button variant="outline" onClick={() => show("")}>
                      {tr("取消")}
                    </Button>
                  )}
                  <Button
                    disabled={
                      panel === tr("批量移动") &&
                      (!multi || !!pending || lockedSelection)
                    }
                    onClick={() =>
                      panel === tr("批量移动")
                        ? void applySelection(
                            { parent: directory },
                            tr("移动到"),
                          )
                        : relocate(
                            moving!,
                            directory,
                            undefined,
                            panel === tr("创建快捷方式"),
                          )
                    }
                  >
                    {panel !== tr("创建快捷方式")
                      ? tr("确认移动")
                      : tr("创建快捷方式")}
                  </Button>
                </div>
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
            ) : panel === tr("分享") && cloud === tr("请重新登录") ? (
              <DialogDescription>{tr("请重新登录")}</DialogDescription>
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
                    "页面保存在当前浏览器。在个人设置中连接云同步后可以创建分享链接。",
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
                details={items.filter((r) => !!r.detailOf && !r.deleted)}
                catalog={homePage}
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
      {iconBatch && <Suspense fallback={null}>
        <BatchIcons rows={iconBatch} apply={batchResources} close={()=>setIconBatch(undefined)}/>
      </Suspense>}
      {picking && iconTarget && <Suspense fallback={null}>
        <IconPicker key={picking.id} item={iconTarget} anchor={picking.anchor}
          close={()=>pickIcon(undefined)}
          apply={icon=>{
            const live=current.current.get(picking.id);
            pickIcon(undefined);
            if(!live || live.deleted || live.kind==="shortcut" || live.detailOf ||
              (live.kind==="note" && live.pageStyle?.locked) || (iconOf(live)??"")===icon) return;
            save({...live,pageStyle:{...live.pageStyle,icon}}, {op:"command",label:tr("页面图标")});
          }}/>
      </Suspense>}
    </Workspace.Provider>
  );
  return (
    <UpdateProvider
      writing={() => db.writingAssets}
      blocked={
        !ready || !!pending || !!error || conflicts.length > 0 ||
        cloud === tr("同步中…") || cloud === tr("等待同步") ||
        cloud === tr("同步冲突，请检查本地修改")
      }
    >
      {workspace}
    </UpdateProvider>
  );
}
const root = createRoot(document.getElementById("root")!);
async function mount() {
  if (await activateOnOpen()) {
    location.reload();
    return;
  }
  if (location.hash.startsWith("#/respond/")) {
    const { Respond } = await import("./FormStudio");
    root.render(<Respond token={location.hash.slice(10)} />);
    return;
  }
  const cached = await window.lumaStartup;
  delete window.lumaStartup;
  const shareDraft = sharedTask(location.hash);
  if (shareDraft) history.replaceState(history.state, "", "/#/collect");
  const id = pageRoute(location.hash);
  const note = cached?.path.at(-1);
  const partial =
    !!cached &&
    cached.space === space &&
    note?.id === id &&
    note.kind === "note" &&
    !note.workflows?.some((f) => f.enabled && f.live?.trigger === "document");
  const db = new LocalRepository(space, partial ? cached.epoch : "", () =>
    root.render(
      <p role="alert">{tr("请关闭其他 Luma 标签页或窗口，工作区升级后将自动打开。")}</p>,
    ),
  );
  const initial = partial
    ? cached.path
    : await db.load(() => seed().map((item, order) => ({ ...item, order })));
  root.render(
    <App
      initial={initial}
      shareDraft={shareDraft}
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
