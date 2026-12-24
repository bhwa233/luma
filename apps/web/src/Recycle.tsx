import { useContext, useState, useEffect } from "react";
import {
  removedItems,
  restoreBatch,
  restoreRemoved,
  type Entry,
  type Resource,
} from "@luma/contracts";
import { Trash2 } from "lucide-react";
import { Workspace } from "./workspace-context";
import { Button } from "./ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { tr, locale } from "./i18n";

const names = {
  rows: "记录",
  fields: "字段",
  views: "视图",
  workflows: "工作流",
  rules: "自动化",
};
export function Recycle({
  resource,
  flows = false,
}: {
  resource: Resource;
  flows?: boolean;
}) {
  const { db, save, all } = useContext(Workspace);
  const [selected, pick] = useState<number[]>([]);
  const [open, show] = useState(false),
    [history, set] = useState<{
      log: Entry[];
      items: ReturnType<typeof removedItems>;
    }>(),
    [error, fail] = useState(false);
  const item = all.find((x) => x.id === resource.id);
  const title = tr(flows ? "自动化回收站" : "表格回收站");
  useEffect(() => {
    if (!open || !item) return;
    let live = true;
    fail(false);
    pick([]);
    set(undefined);
    let timer: ReturnType<typeof setTimeout>;
    const load = (attempt: number) =>
      db
        .history(item.id)
        .then(({ log }) => {
          if (live && log.at(-1)?.revision === item.revision)
            set({
              log,
              items: removedItems(item, log).filter(
                (r) => flows === (r.key === "workflows" || r.key === "rules"),
              ),
            });
          else if (
            live &&
            attempt < 5 &&
            (log.at(-1)?.revision ?? -1) < item.revision
          )
            timer = setTimeout(() => load(attempt + 1), 100 * (attempt + 1));
          else if (live) fail(true);
        })
        .catch(() => {
          if (live) fail(true);
        });
    void load(0);
    return () => {
      clearTimeout(timer);
      live = false;
    };
  }, [open, item, db, flows]);
  return (
    <Popover open={open} onOpenChange={show}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            title={title}
            aria-label={title}
          />
        }
      >
        <Trash2 />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="recycle-panel w-[min(420px,92vw)] max-h-[70vh] overflow-auto"
      >
        <strong>{title}</strong>
        {history && item && history.items.length > 1 && (
          <div className="flex gap-2 my-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                pick(
                  selected.length === Math.min(200, history.items.length)
                    ? []
                    : history.items.slice(0, 200).map((_, i) => i),
                )
              }
            >
              {tr(
                selected.length === Math.min(200, history.items.length)
                  ? "取消全选"
                  : "全选",
              )}
            </Button>
            <Button
              size="sm"
              disabled={!selected.length || selected.length > 200}
              onClick={() => {
                if (item.revision !== history.log.at(-1)?.revision) return;
                try {
                  const targets = selected.map((i) => history.items[i]);
                  save(restoreBatch(item, history.log, targets), {
                    op: "command",
                    restoredFrom: targets[0].event,
                    label: tr("批量恢复"),
                  });
                  show(false);
                } catch {
                  fail(true);
                }
              }}
            >
              {tr("批量恢复")} · {selected.length}
            </Button>
          </div>
        )}
        {error ? (
          <p role="alert">{tr("资源不可用")}</p>
        ) : !history ? (
          <p>{tr("加载中…")}</p>
        ) : !history.items.length ? (
          <p>{tr("暂无内容")}</p>
        ) : (
          history.items.map((r, i) => (
            <div
              key={r.event + r.key + r.id}
              className="flex gap-2 items-center py-2 border-b border-border"
            >
              {history.items.length > 1 && (
                <input
                  type="checkbox"
                  aria-label={tr("选择恢复") + " " + r.title}
                  checked={selected.includes(i)}
                  onChange={(e) =>
                    pick(
                      e.target.checked
                        ? [...selected, i]
                        : selected.filter((j) => j !== i),
                    )
                  }
                />
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate">{r.title}</p>
                <small>
                  {tr(names[r.key])} · {new Date(r.time).toLocaleString(locale)}
                </small>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  if (!item || item.revision !== history.log.at(-1)?.revision)
                    return;
                  try {
                    save(restoreRemoved(item, history.log, r), {
                      op: "command",
                      restoredFrom: r.event,
                      label: tr("恢复") + tr(names[r.key]),
                    });
                    show(false);
                  } catch {
                    fail(true);
                  }
                }}
              >
                {tr("恢复")}
              </Button>
            </div>
          ))
        )}
      </PopoverContent>
    </Popover>
  );
}
