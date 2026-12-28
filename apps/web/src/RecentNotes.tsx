import { PageIcon } from "./PageIcon";
import {
  type HTMLAttributes,
  type MouseEvent,
  useEffect,
  useState,
} from "react";
import {
  ChevronDown,
  ChevronRight,
  FileText,
  Table2,
  Clock3,
} from "lucide-react";
import type { NoteResource, Resource } from "@luma/contracts";

import { Button } from "./ui/button";
import { prefix } from "./spaces";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { tr, locale } from "./i18n";
import { recentLimit } from "./recentCache";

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
  pages,
  visits,
  active,
  open,
  nameOf,
}: {
  picked: Set<string>;
  selectNote: (e: MouseEvent<HTMLElement>, note: NoteResource) => void;
  contextMenu: (e: MouseEvent<HTMLElement>, note: Resource) => void;
  dragProps: (
    note: Resource,
  ) => Pick<
    HTMLAttributes<HTMLButtonElement>,
    "draggable" | "onDragStart" | "onDragEnd"
  >;
  mini: boolean;
  pages: Resource[];
  visits: Map<string, number>;
  active?: string;
  open: (note: Resource) => void;
  nameOf: (note: Resource) => string;
}) {
  const [collapsed, setCollapsed] = useState(
    () => localStorage.getItem(prefix + "recent-collapsed") === "1",
  );
  const rows: Resource[] = [];
  for (const id of visits.keys()) {
    const page = pages.find((item) => item.id === id);
    if (page) rows.push(page);
    if (rows.length === recentLimit) break;
  }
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
              title={tr("最近打开")}
              aria-label={tr("最近打开")}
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
                <PageIcon
                  item={note}
                  fallback={note.kind === "table" ? <Table2 /> : <FileText />}
                />
                <span className="truncate">{nameOf(note)}</span>
              </DropdownMenuItem>
            ))
          ) : (
            <DropdownMenuItem disabled>{tr("暂无打开记录")}</DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  const Chevron = collapsed ? ChevronRight : ChevronDown;
  return (
    <section aria-label={tr("最近打开")} className="recent-notes">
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
        {tr("最近打开")}
        <Chevron />
      </Button>
      {!collapsed &&
        (rows.length ? (
          rows.map((note) => {
            const time = visits.get(note.id);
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
                onClick={(e) =>
                  note.kind === "note" ? selectNote(e, note) : open(note)
                }
              >
                <PageIcon
                  item={note}
                  fallback={note.kind === "table" ? <Table2 /> : <FileText />}
                />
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
          <small>{tr("暂无打开记录")}</small>
        ))}
    </section>
  );
}
