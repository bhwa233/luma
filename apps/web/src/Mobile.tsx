import {PageIcon} from "./PageIcon";
import { useContext, useEffect, useState, useRef } from "react";
import { type Resource } from "@luma/contracts";
import {
  Home,
  Plus,
  Search,
  Inbox,
  Sparkles,
  FileText,
  Camera,
  Images,
  Paperclip,
  Table2,
  CheckSquare,
  LayoutTemplate,
  NotebookPen,
  Folder,
  ChevronRight,
  RefreshCw,
} from "lucide-react";
import { Workspace } from "./References";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import { Picker } from "./TableControls";
import { locale, tr } from "./i18n";
import { prefix } from "./spaces";
import { create, doc } from "./data";
import { requestSync } from "./Cloud";
export function MobileHome({
  active,
  cloud,
}: {
  active: Resource[];
  cloud: string;
}) {
  const { db, items, open } = useContext(Workspace);
  const [recent, set] = useState<Resource[]>([]);
  const [folder, enter] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    db.editTimes(items).then((t) => {
      if (live)
        set([...items].sort((a, b) => t.get(b.id)! - t.get(a.id)!).slice(0, 5));
    });
    return () => {
      live = false;
    };
  }, [items, db]);
  function group(label: string, list: Resource[]) {
    return (
      <div className="mb-6">
        <h2 className="mb-2 text-sm text-muted-foreground">{label}</h2>
        <div className="divide-y divide-border rounded-xl border border-border overflow-hidden">
          {list.map((r) => {
            const Icon =
              r.kind === "folder"
                ? Folder
                : r.kind === "table"
                  ? Table2
                  : FileText;
            return (
              <Button
                key={r.id}
                variant="ghost"
                className="h-14 w-full gap-3 rounded-none justify-start text-left"
                onClick={() => {
                  const dest =
                    r.kind === "shortcut"
                      ? active.find((t) => t.id === r.target)
                      : r;
                  if (dest?.kind === "folder") enter(dest.id);
                  else open(r);
                }}
              >
                <PageIcon item={r} fallback={<Icon />}/>
                <span className="truncate flex-1">
                  {r.title || tr("未命名")}
                </span>
                <ChevronRight />
              </Button>
            );
          })}
          {!list.length && (
            <p className="p-3 text-muted-foreground">{tr("暂无内容")}</p>
          )}
        </div>
      </div>
    );
  }
  const parent = active.find((r) => r.id === folder);
  return (
    <section className="max-w-xl mx-auto px-5 py-4 pb-24">
      <Button
        variant="outline"
        className="mb-4 w-full"
        onClick={() => (location.hash = "/desk")}
      >
        <LayoutTemplate />
        {tr("工作台")}
      </Button>
      <Button
        variant="outline"
        className="mb-4 w-full"
        onClick={() => (location.hash = "/collect")}
      >
        <Inbox />
        {tr("收集箱")}
      </Button>
      {cloud && (
        <Button
          onClick={requestSync}
          variant="ghost"
          size="sm"
          className="mb-3"
        >
          <RefreshCw />
          {cloud} · {tr("重试同步")}
        </Button>
      )}
      {!folder && group(tr("最近编辑"), recent)}
      {!folder &&
        group(
          tr("收藏"),
          items.filter((r) => r.favorite),
        )}
      {folder && (
        <Button variant="ghost" onClick={() => enter(parent?.parent ?? null)}>
          ← {tr("返回上一级")}
        </Button>
      )}
      {group(
        parent?.title || tr("工作区目录"),
        active.filter((r) => r.parent === folder),
      )}
    </section>
  );
}
export function useKeyboardInset(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const visual = window.visualViewport;
    const resize = () =>
      document.documentElement.style.setProperty(
        "--keyboard",
        Math.max(
          0,
          innerHeight -
            (visual?.height ?? innerHeight) -
            (visual?.offsetTop ?? 0),
        ) + "px",
      );
    resize();
    visual?.addEventListener("resize", resize);
    visual?.addEventListener("scroll", resize);
    return () => {
      visual?.removeEventListener("resize", resize);
      visual?.removeEventListener("scroll", resize);
      document.documentElement.style.removeProperty("--keyboard");
    };
  }, [active]);
}

export function MobileNav({
  openAI,
  active,
  insert,
  panel,
  go,
  route,
}: {
  active: Resource[];
  insert: (r: Resource) => void;
  panel: (v: string, parent: string | null) => void;
  go: (v: string) => void;
  route: string;
  openAI: () => void;
}) {
  const { db, ready } = useContext(Workspace);
  const [opened, show] = useState(false),
    [busy, wait] = useState(false),
    [error, warn] = useState(""),
    [parent, move] = useState(
      localStorage.getItem(prefix + "quick-folder") || "",
    );
  const input = useRef<HTMLInputElement>(null);
  const folders = active.filter((r) => r.kind === "folder");
  const target = folders.find((r) => r.id === parent)?.id ?? null;
  async function add(mode: string, file?: File) {
    wait(true);
    warn("");
    try {
      const r = create(
        mode === "table" ? "table" : "note",
        target,
        file?.name ?? "",
      );
      if (r.kind === "note") {
        if (mode === "task")
          r.doc = doc([
            {
              type: "taskList",
              content: [
                {
                  type: "taskItem",
                  attrs: { checked: false },
                  content: [{ type: "paragraph" }],
                },
              ],
            },
          ]);
        if (file) {
          const a = await db.putAsset(file);
          r.doc = doc([
            { type: "resourceEmbed", attrs: { title: file.name, asset: a.id } },
            { type: "paragraph" },
          ]);
        }
      }
      insert(r);
      show(false);
    } catch (e) {
      warn(tr((e as Error).message));
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <nav className="mobile-nav" aria-label={tr("移动导航")}>
        {(
          [
            [Home, "首页", "/home"],
            [Search, "搜索", "search"],
            [Sparkles, "AI", "ai"],
            [Inbox, "收件箱", "/inbox"],
            [Plus, "快速记录", "new"],
          ] as const
        ).map(([Icon, label, id]) => (
          <Button
            key={id}
            variant="ghost"
            disabled={!ready}
            aria-label={id === "ai" ? tr("打开 AI") : tr(label)}
            aria-pressed={id.startsWith("/") ? route === id : undefined}
            className="h-14 min-w-0 px-0 flex-col text-xs aria-pressed:text-[var(--blue)]"
            onClick={() =>
              id === "search"
                ? panel(tr("搜索"), null)
                : id === "new"
                  ? show(true)
                  : id === "ai"
                    ? openAI()
                    : go(id)
            }
          >
            <Icon className={id === "ai" ? "text-[var(--blue)]" : undefined} />
            {id === "new" && locale === "en" ? tr("新建") : tr(label)}
          </Button>
        ))}
      </nav>
      <Dialog open={opened} onOpenChange={show}>
        <DialogContent className="mobile-sheet">
          <DialogTitle>{tr("快速记录")}</DialogTitle>
          <Picker
            label={tr("默认记录位置")}
            value={target ?? ""}
            options={[
              { value: "", label: tr("根目录") },
              ...folders.map((r) => ({ value: r.id, label: r.title })),
            ]}
            change={(v) => {
              move(v);
              localStorage.setItem(prefix + "quick-folder", v);
            }}
          />
          <div className="quick-actions grid grid-cols-3 gap-2">
            {(
              [
                [FileText, "新建笔记", "note"],
                [NotebookPen, "快速收集", "collect"],
                [CheckSquare, "新建待办", "task"],
                [Table2, "新建表格", "table"],
                [Camera, "拍照记录", "camera"],
                [Images, "从相册选择", "photo"],
                [Paperclip, "上传附件", "file"],
                [LayoutTemplate, "从模板创建", "templates"],
              ] as const
            ).map(([Icon, label, id]) => (
              <Button
                key={id}
                variant="outline"
                className="flex-col h-16 text-xs"
                disabled={busy}
                onClick={() => {
                  if (id === "collect") { show(false); window.dispatchEvent(new Event("luma-collect")); return; }
                  if (id === "templates") {
                    show(false);
                    panel(tr("从模板创建"), target);
                    return;
                  }
                  if (["camera", "photo", "file"].includes(id)) {
                    const el = input.current!;
                    el.accept = id === "file" ? "" : "image/*";
                    if (id === "camera")
                      el.setAttribute("capture", "environment");
                    else el.removeAttribute("capture");
                    el.click();
                  } else void add(id);
                }}
              >
                <Icon />
                {tr(label)}
              </Button>
            ))}
          </div>
          {error && <p role="alert">{error}</p>}
          <input
            ref={input}
            hidden
            type="file"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void add("note", f);
              e.target.value = "";
            }}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}
