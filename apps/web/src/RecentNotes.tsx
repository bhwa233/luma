import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight, FileText } from "lucide-react";
import type { NoteResource } from "@luma/contracts";
import type { LocalRepository } from "@luma/repository";
import { Button } from "./ui/button";
import { prefix } from "./spaces";
import { tr } from "./i18n";
import { recentIds, recentLimit } from "./recentCache";

export function RecentNotes({
  notes,
  db,
  pending,
  active,
  open,
  nameOf,
}: {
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
          rows.slice(0, more ? recentLimit : 3).map((note) => (
            <Button
              key={note.id}
              variant="plain"
              className="recent-link"
              title={nameOf(note)}
              aria-current={active === note.id ? "page" : undefined}
              onClick={() => open(note)}
            >
              <FileText />
              <span className="truncate">{nameOf(note)}</span>
            </Button>
          ))
        ) : (
          <small>{tr("暂无编辑记录")}</small>
        ))}
    </section>
  );
}
