import { useEffect, useState } from "react";
import {
  BookOpen,
  ClipboardList,
  FileText,
  FolderKanban,
  Pencil,
  Plus,
  Table2,
  Trash2,
} from "lucide-react";
import type { LocalRepository, TemplatePage } from "@luma/repository";
import { tr, phrase } from "./i18n";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { DialogDescription } from "./ui/dialog";
import { builtins, fromTemplate } from "./pageTemplates";

type Action = { mode: "save" | "rename" | "delete"; page: TemplatePage };
export function Templates({
  db,
  source,
  saving,
  close,
  create,
}: {
  db: LocalRepository;
  source?: TemplatePage;
  saving: boolean;
  close: () => void;
  create: (page: TemplatePage) => void;
}) {
  const [templates, setTemplates] = useState<TemplatePage[]>();
  const [action, setAction] = useState<Action | undefined>(
    saving && source ? { mode: "save", page: source } : undefined,
  );
  const [name, setName] = useState(source?.title ?? "");
  const [trash, showTrash] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [presets] = useState(builtins);
  useEffect(() => {
    if (action) return;
    let active = true;
    db.templates()
      .then((rows) => {
        if (active) setTemplates(rows);
      })
      .catch(() => {
        if (active) setError(tr("无法读取模板"));
      });
    return () => {
      active = false;
    };
  }, [action, db]);
  function edit(next?: Action) {
    setAction(next);
    setName(next?.page.title ?? "");
    setError("");
  }
  async function submit() {
    if (!action || busy) return;
    const { mode, page } = action;
    const title = name.trim();
    if (mode !== "delete" && !title) return;
    setBusy(true);
    setError("");
    try {
      if (mode === "save")
        await db.addTemplate(fromTemplate(page, title, null));
      if (mode === "rename") await db.renameTemplate(page.id, title);
      if (mode === "delete")
        await db.trashTemplate(page.id, page.revision, true);
      if (saving) close();
      else {
        setTemplates(undefined);
        edit();
      }
    } catch (e) {
      setError(
        tr(
          e instanceof DOMException && e.name === "ConstraintError"
            ? "模板名称已存在"
            : "无法更新模板，请重试",
        ),
      );
    } finally {
      setBusy(false);
    }
  }
  if (action) {
    const { page, mode } = action;
    return (
      <>
        <DialogDescription className="break-words">
          {mode === "delete"
            ? phrase("删除模板「{name}」？已创建的页面不会受影响。", page.title)
            : mode === "rename"
              ? tr("重命名模板")
              : page.kind === "table"
                ? tr(
                    "保留字段和视图，不复制记录和自动化。模板仅保存在本机工作区。",
                  )
                : tr(
                    "保留笔记正文，嵌入内容仍引用原资源。模板仅保存在本机工作区。",
                  )}
        </DialogDescription>
        <form
          className="flex flex-col items-stretch gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          {mode !== "delete" && (
            <Input
              autoFocus
              aria-label={tr("模板名称")}
              placeholder={tr("模板名称")}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setError("");
              }}
            />
          )}
          {error && <p role="alert">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => (saving ? close() : edit())}
            >
              {tr("取消")}
            </Button>
            <Button
              type="submit"
              variant={mode === "delete" ? "destructive" : "default"}
              disabled={busy || (mode !== "delete" && !name.trim())}
            >
              {mode === "delete" ? tr("确认删除模板") : tr("保存")}
            </Button>
          </div>
        </form>
      </>
    );
  }
  function row(item: TemplatePage, index?: number) {
    if (item.deleted)
      return (
        <div
          key={item.id}
          className="template-entry flex justify-between items-center p-2"
        >
          <span>{item.title}</span>
          <Button
            variant="outline"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await db.trashTemplate(item.id, item.revision, false);
                setTemplates(await db.templates());
                showTrash(false);
              } catch {
                setError(tr("无法更新模板，请重试"));
              } finally {
                setBusy(false);
              }
            }}
          >
            {tr("恢复")}
          </Button>
        </div>
      );
    const custom = index === undefined;
    const Icon = custom
      ? item.kind === "note"
        ? FileText
        : Table2
      : [ClipboardList, FolderKanban, BookOpen][index];
    const description =
      item.kind === "note"
        ? tr("笔记")
        : item.fields?.map((f) => f.title).join(" · ");
    return (
      <div key={item.id} className="flex min-w-0 items-center gap-1">
        <Button
          variant="ghost"
          aria-label={item.title}
          className="h-auto min-w-0 flex-1 justify-start gap-3 px-2 py-2 text-left"
          onClick={() => create(item)}
        >
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-background">
            <Icon />
          </span>
          <span className="grid min-w-0 gap-0.5">
            <span className="truncate">{item.title}</span>
            <span
              className="truncate text-xs font-normal text-muted-foreground"
              title={description}
            >
              {description}
            </span>
          </span>
        </Button>
        {custom && (
          <>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={phrase("重命名模板 {name}", item.title)}
              onClick={() => edit({ mode: "rename", page: item })}
            >
              <Pencil />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={phrase("删除模板 {name}", item.title)}
              onClick={() => edit({ mode: "delete", page: item })}
            >
              <Trash2 />
            </Button>
          </>
        )}
      </div>
    );
  }
  return (
    <div className="template-library min-w-0 max-h-[65dvh] overflow-y-auto">
      <DialogDescription className="px-2 text-xs">
        {tr("内置模板")}
      </DialogDescription>
      {presets.map(row)}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-1 border-t border-border px-2 pt-3">
        <span className="text-xs text-muted-foreground">
          {tr("我的模板 · 仅本机")}
        </span>
        <Button
          size="sm"
          variant="ghost"
          aria-pressed={trash}
          onClick={() => showTrash(!trash)}
        >
          {tr(trash ? "我的模板 · 仅本机" : "模板回收站")}
        </Button>
        {source && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => edit({ mode: "save", page: source })}
          >
            <Plus />
            {tr("保存当前页为模板")}
          </Button>
        )}
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : !templates ? (
        <p className="p-2">{tr("加载中…")}</p>
      ) : trash ? (
        templates.filter((t) => t.deleted).length ? (
          templates.filter((t) => t.deleted).map((item) => row(item))
        ) : (
          <p>{tr("暂无内容")}</p>
        )
      ) : templates.some((t) => !t.deleted) ? (
        templates.filter((t) => !t.deleted).map((item) => row(item))
      ) : (
        <p className="p-2 text-sm text-muted-foreground">
          {tr("将笔记或表格保存为模板，方便下次复用。")}
        </p>
      )}
    </div>
  );
}
