import { useContext, useState, useEffect } from "react";
import {
  removedItems,
  restoreRemoved,
  type Entry,
  type Resource,
} from "@luma/contracts";
import { Trash2 } from "lucide-react";
import { Workspace } from "./References";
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
    set(undefined);
    db.history(item.id)
      .then(({ log }) => {
        if (live && log.at(-1)?.revision === item.revision)
          set({
            log,
            items: removedItems(item, log).filter(
              (r) => flows === (r.key === "workflows" || r.key === "rules"),
            ),
          });
        else if (live) fail(true);
      })
      .catch(() => {
        if (live) fail(true);
      });
    return () => {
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
      <PopoverContent align="end" className="w-80 max-h-[60vh] overflow-auto">
        <strong>{title}</strong>
        {error ? (
          <p role="alert">{tr("资源不可用")}</p>
        ) : !history ? (
          <p>{tr("加载中…")}</p>
        ) : !history.items.length ? (
          <p>{tr("暂无内容")}</p>
        ) : (
          history.items.map((r) => (
            <div
              key={r.event + r.key + r.id}
              className="flex gap-2 items-center py-2 border-b border-border"
            >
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
