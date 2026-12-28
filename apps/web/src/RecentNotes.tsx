import {PageIcon} from "./PageIcon";
import {
  type HTMLAttributes,
  type MouseEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { ChevronDown, ChevronRight, FileText, Clock3 } from "lucide-react";
import type { NoteResource } from "@luma/contracts";
import type { LocalRepository } from "@luma/repository";
import { Button } from "./ui/button";
import { prefix } from "./spaces";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { tr, locale } from "./i18n";
import { recentIds, recentLimit } from "./recentCache";

function elapsed(time: number, now: number) {
  const minutes = Math.floor((now - time) / 60000);
  if (minutes < 1) return tr("刚刚");
  if (minutes < 60) return minutes + (locale === "en" ? "m" : "分钟前");
  if (minutes < 1440)
    return Math.floor(minutes / 60) + (locale === "en" ? "h" : "小时前");
  return Math.floor(minutes / 1440) + (locale === "en" ? "d" : "天前");
}
export function RecentNotes({
  dragProps,
  selectNote,
  contextMenu,
  picked,
  mini,
  notes,
  db,
  pending,
  active,
  open,
  nameOf,
}: {
  picked: Set<string>;
  selectNote: (e: MouseEvent<HTMLElement>, note: NoteResource) => void;
  contextMenu: (e: MouseEvent<HTMLElement>, note: NoteResource) => void;
  dragProps: (
    note: NoteResource,
  ) => Pick<
    HTMLAttributes<HTMLButtonElement>,
    "draggable" | "onDragStart" | "onDragEnd"
  >;
  mini: boolean;
  notes: NoteResource[];
  db: LocalRepository;
  pending: boolean;
  active?: string;
  open: (note: NoteResource) => void;
  nameOf: (note: NoteResource) => string;
}) {
  const [collapsed, setCollapsed] = useState(
    () => localStorage.getItem(prefix + "recent-collapsed") === "1",
  );
  const [more, setMore] = useState(
    () => localStorage.getItem(prefix + "recent-more") === "1",
  );
  const [ids, setIds] = useState(() => recentIds(prefix));
  const cache = useRef(new Map<string, { revision: number; time: number }>());
  useEffect(() => {
    if (pending) return;
    let live = true;
    const changed = notes.filter(
      (n) => cache.current.get(n.id)?.revision !== n.revision,
    );
    async function refresh() {
      const updates = changed.length
        ? await db.noteEditTimes(changed)
        : new Map<string, number>();
      if (!live) return;
      const next = new Map<string, { revision: number; time: number }>();
      for (const { id, revision } of notes)
        next.set(id, {
          revision,
          time: updates.get(id) ?? cache.current.get(id)?.time ?? 0,
        });
      cache.current = next;
      const recent = [...next]
        .filter(([, v]) => v.time > 0)
        .sort(([a, x], [b, y]) => y.time - x.time || a.localeCompare(b))
        .slice(0, recentLimit)
        .map(([id]) => id);
      setIds(recent);
      sessionStorage.setItem(prefix + "recent-notes", JSON.stringify(recent));
    }
    void refresh().catch(() => {
      /* Keep the last preview if local history is unavailable. */
    });
    return () => {
      live = false;
    };
  }, [db, notes, pending]);
  const rows = ids.flatMap((id) => notes.find((n) => n.id === id) ?? []);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);
  if (mini)
    return (
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="plain"
              className="nav"
              title={tr("最近编辑")}
              aria-label={tr("最近编辑")}
            />
          }
        >
          <Clock3 />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side="right"
          align="start"
          sideOffset={12}
          className="w-56"
        >
          {rows.length ? (
            rows.map((note) => (
              <DropdownMenuItem key={note.id} onClick={() => open(note)}>
                <PageIcon item={note} fallback={<FileText />}/>
                <span className="truncate">{nameOf(note)}</span>
              </DropdownMenuItem>
            ))
          ) : (
            <DropdownMenuItem disabled>{tr("暂无编辑记录")}</DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  const Chevron = collapsed ? ChevronRight : ChevronDown;
  return (
    <section aria-label={tr("最近编辑")} className="recent-notes">
      <div className="recent-header">
        <Button
          variant="plain"
          className="recent-heading"
          aria-expanded={!collapsed}
          onClick={() => {
            localStorage.setItem(
              prefix + "recent-collapsed",
              collapsed ? "0" : "1",
            );
            setCollapsed(!collapsed);
          }}
        >
          {tr("最近编辑")}
          <Chevron />
        </Button>
        {!collapsed && rows.length > 3 && (
          <Button
            variant="plain"
            className="recent-more"
            aria-label={tr(more ? "收起最近编辑" : "查看更多")}
            aria-expanded={more}
            onClick={() => {
              localStorage.setItem(prefix + "recent-more", more ? "0" : "1");
              setMore(!more);
            }}
          >
            {tr(more ? "收起" : "查看更多")}
          </Button>
        )}
      </div>
      {!collapsed &&
        (rows.length ? (
          rows.slice(0, more ? recentLimit : 3).map((note) => {
            const time = cache.current.get(note.id)?.time;
            return (
              <Button
                key={note.id}
                variant="plain"
                {...dragProps(note)}
                className="recent-link"
                aria-label={nameOf(note)}
                title={nameOf(note)}
                aria-current={active === note.id ? "page" : undefined}
                aria-pressed={picked.has(note.id)}
                onContextMenu={(e) => contextMenu(e, note)}
                onClick={(e) => selectNote(e, note)}
              >
                <PageIcon item={note} fallback={<FileText />}/>
                <span className="truncate">{nameOf(note)}</span>
                {!!time && (
                  <time
                    dateTime={new Date(time).toISOString()}
                    title={new Date(time).toLocaleString(locale)}
                  >
                    {elapsed(time, now)}
                  </time>
                )}
              </Button>
            );
          })
        ) : (
          <small>{tr("暂无编辑记录")}</small>
        ))}
    </section>
  );
}
