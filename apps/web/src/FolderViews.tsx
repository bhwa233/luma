import {PageIcon} from "./PageIcon";
import {
  List,
  LayoutGrid,
  Workflow,
  Plus,
  Folder,
  FileText,
  Table2,
  ArrowUpRight,
  Ellipsis,
} from "lucide-react";
import { plainText, type Resource } from "@luma/contracts";
import { tr } from "./i18n";
import { prefix } from "./spaces";
import { Button } from "./ui/button";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "./ui/dropdown-menu";
import "./folder-views.css";

const modes = {
  list: [List, "列表"],
  cards: [LayoutGrid, "卡片"],
  board: [Workflow, "白板"],
} as const;
export type Mode = keyof typeof modes;
export function folderRoute(folder: string, mode?: Mode) {
  const saved = localStorage.getItem(prefix + "folder-view:" + folder);
  return (
    "/folder/" +
    folder +
    "/" +
    (mode ?? (saved === "cards" || saved === "board" ? saved : "list"))
  );
}
export function FolderViews({
  mode,
  items,
  counts,
  change,
  open,
  add,
}: {
  mode: Mode;
  items: Resource[];
  counts: Map<string | null, Resource[]>;
  change: (m: Mode) => void;
  open: (item: Resource) => void;
  add: () => void;
}) {
  return (
    <>
      <div className="folder-tabs" role="group" aria-label={tr("文件夹视图")}>
        {(Object.keys(modes) as Mode[]).map((m) => {
          const [Icon, label] = modes[m];
          return (
            <Button
              key={m}
              size="sm"
              variant={mode === m ? "secondary" : "ghost"}
              aria-pressed={mode === m}
              onClick={() => change(m)}
            >
              <Icon />
              {tr(label)}
            </Button>
          );
        })}
        <Button
          className="ml-auto"
          size="sm"
          onClick={add}
          aria-label={tr("新建笔记")}
        >
          <Plus />
          <span>{tr("新建笔记")}</span>
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger className="folder-more" aria-label={tr("更多")}>
            <Ellipsis />
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem onClick={() => change("board")}>
              <Workflow />
              {tr("在白板中打开")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {mode !== "board" &&
        (items.length ? (
          <div className={"folder-items " + mode}>
            {items.map((r) => {
              const Icon = {
                folder: Folder,
                note: FileText,
                table: Table2,
                shortcut: ArrowUpRight,
              }[r.kind];
              const count = counts.get(r.id)?.length ?? 0;
              const info =
                r.kind === "folder"
                  ? count + " " + tr("个下级资源")
                  : r.kind === "table"
                    ? r.rows.length + " " + tr("条记录")
                    : r.kind === "note"
                      ? plainText(r.doc).replace(/\s+/g, " ").slice(0, 120)
                      : tr("快捷方式");
              return (
                <Button variant="plain" key={r.id} onClick={() => open(r)}>
                  <PageIcon item={r} fallback={<Icon />}/>
                  <strong>{r.title || tr("未命名")}</strong>
                  <small>
                    {tr(
                      {
                        folder: "文件夹",
                        note: "笔记",
                        table: "多维表格",
                        shortcut: "快捷方式",
                      }[r.kind],
                    )}
                    {r.kind === "folder" ? " · " + count : ""}
                  </small>
                  {mode === "cards" && <p>{info}</p>}
                </Button>
              );
            })}
          </div>
        ) : (
          <div className="folder-empty">
            <Folder />
            {tr("此文件夹暂无内容")}
            <Button size="sm" onClick={add}>
              <Plus />
              {tr("新建笔记")}
            </Button>
          </div>
        ))}
    </>
  );
}
