import {PageIcon} from "./PageIcon";
import { Fragment, useId, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  Ellipsis,
  FilePlus2,
  FileText,
  Folder,
  FolderPlus,
  Search,
  Table2,
  X,
} from "lucide-react";
import type { Resource } from "@luma/contracts";
import { tr } from "./i18n";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import "./breadcrumbs.css";

const icons = {
  folder: Folder,
  note: FileText,
  table: Table2,
  shortcut: ArrowUpRight,
};
type Props = {
  folderIcon?: React.ReactNode;
  enterFolder?: (r: Resource) => void;
  path: Resource[];
  section?: string;
  items: Resource[];
  ready: boolean;
  nameOf: (item: Resource) => string;
  open: (item: Resource) => void;
  add: (
    kind: "note" | "table" | "folder",
    parent: string | null,
    title?: string,
  ) => string;
};
export function Breadcrumbs(props: Props) {
  const { path, ready, nameOf } = props;
  const root = useRef<HTMLDivElement>(null);
  const [width, resize] = useState(0);
  useLayoutEffect(() => {
    const el = root.current!;
    const observer = new ResizeObserver(() => resize(el.clientWidth));
    resize(el.clientWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const [opened, setOpened] = useState<string>();
  // On a narrow header keep the current page accessible even with the sidebar closed.
  const limit = width < 245 ? 1 : width < 390 ? 2 : width < 520 ? 3 : 4;
  const start = limit === 1 ? 0 : 1;
  const end = path.length - (limit > 2 ? 2 : 1);
  const hidden = path.length > limit ? path.slice(start, end) : [];
  const levels = path.map((r) => ({
    key: r.id,
    label: nameOf(r),
    parent: r.parent,
  }));
  if (hidden.length)
    levels.splice(start, hidden.length, {
      key: "...",
      label: tr("更多层级"),
      parent: null,
    });
  if (!path.length) {
    if (!props.section || limit > 1)
      levels.push({ key: "/root", label: tr("工作区"), parent: null });
    if (props.section)
      levels.push({ key: "/section", label: props.section, parent: null });
  }
  return (
    <div
      className="crumb breadcrumb-path"
      ref={root}
      role="group"
      aria-label={tr("页面路径")}
    >
      {levels.map(({ key, label, parent }, i) => {
        const collapsed = key === "...";
        const currentFolder = props.enterFolder && i === levels.length - 1;
        const ancestor = path.find((r) => r.id === key);
        if (
          props.enterFolder &&
          ancestor?.kind === "folder" &&
          i < levels.length - 1
        )
          return (
            <Fragment key={key}>
              {i > 0 && <b aria-hidden="true">/</b>}
              <Button
                variant="plain"
                className="crumb-item"
                title={label}
                onClick={() => props.enterFolder?.(ancestor)}
              >
                <PageIcon item={ancestor} size={14} />
                <span className="crumb-label">{label}</span>
              </Button>
            </Fragment>
          );
        return (
          <Fragment key={key}>
            {i > 0 && <b aria-hidden="true">/</b>}
            {currentFolder && props.folderIcon}
            <Popover
              open={opened === key}
              onOpenChange={(v) =>
                setOpened((prev) => (v ? key : prev === key ? undefined : prev))
              }
            >
              <PopoverTrigger
                disabled={!ready}
                title={label}
                aria-label={label}
                aria-current={i === levels.length - 1 ? "page" : undefined}
                className={collapsed ? "crumb-more" : "crumb-item"}
                render={<Button variant="plain" />}
              >
                {!collapsed ? (
                  <>
                    {!currentFolder && <PageIcon item={ancestor} size={14} />}
                    <span className="crumb-label">{label}</span>
                    <ChevronDown />
                  </>
                ) : (
                  <Ellipsis />
                )}
              </PopoverTrigger>
              <PopoverContent
                align="start"
                sideOffset={6}
                aria-label={tr("切换页面")}
                className="breadcrumb-picker w-72 gap-1 p-1.5"
                initialFocus={false}
              >
                <DirectoryPicker
                  {...props}
                  start={collapsed ? undefined : parent}
                  hidden={hidden}
                  close={() => setOpened(undefined)}
                />
              </PopoverContent>
            </Popover>
          </Fragment>
        );
      })}
    </div>
  );
}

function DirectoryPicker({
  path,
  items,
  nameOf,
  open,
  add,
  start,
  hidden,
  close,
}: Props & {
  close: () => void;
  start: string | null | undefined;
  hidden: Resource[];
}) {
  const [parent, setParent] = useState(start);
  const [query, search] = useState("");
  const [folder, setFolder] = useState<string>();
  const [cursor, highlight] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useId();
  const levels = parent === undefined;
  const directory = items.find((r) => r.id === parent);
  const title = levels
    ? tr("页面路径")
    : directory
      ? nameOf(directory)
      : tr("工作区");
  const candidates = levels ? hidden : items.filter((r) => r.parent === parent);
  const needle = query.trim().toLowerCase();
  const rows = needle
    ? candidates.filter((r) => nameOf(r).toLowerCase().includes(needle))
    : candidates;
  const active = Math.min(cursor, rows.length - 1);
  const current = path.at(-1)?.id;

  function visit(id: string | null | undefined) {
    setParent(id);
    search("");
    highlight(0);
    setFolder(undefined);
    input.current?.focus();
  }
  function select(r: Resource) {
    if (levels) return visit(r.parent);
    const target =
      r.kind === "shortcut" ? items.find((other) => other.id === r.target) : r;
    if (target?.kind === "folder") return visit(target.id);
    close();
    open(r);
  }
  function back() {
    if (folder !== undefined) {
      visit(parent);
      return;
    }
    if (directory) visit(directory.parent);
  }
  useLayoutEffect(() => {
    document
      .getElementById(list + "-" + active)
      ?.scrollIntoView({ block: "nearest" });
  }, [active, parent, query, list]);
  return (
    <>
      <div className="flex items-center gap-1 px-1 text-xs font-medium text-muted-foreground">
        {directory || folder !== undefined ? (
          <Button
            size="icon-xs"
            variant="ghost"
            onClick={back}
            aria-label={tr("返回上一级")}
          >
            <ArrowLeft />
          </Button>
        ) : (
          <Folder className="mx-1 size-3.5" />
        )}
        <span className="truncate flex-1" title={title}>
          {title}
        </span>
        <Button
          size="icon-xs"
          variant="ghost"
          onClick={close}
          aria-label={tr("关闭")}
        >
          <X />
        </Button>
      </div>
      {folder !== undefined ? (
        <form
          className="p-1"
          onSubmit={(e) => {
            e.preventDefault();
            if (folder.trim())
              visit(add("folder", parent ?? null, folder.trim()));
          }}
        >
          <Input
            autoFocus
            aria-label={tr("文件夹名称")}
            placeholder={tr("文件夹名称")}
            value={folder}
            onChange={(e) => setFolder(e.target.value)}
          />
          <Button size="sm" type="submit" disabled={!folder.trim()}>
            {tr("创建")}
          </Button>
        </form>
      ) : (
        <>
          <div className="flex items-center gap-2 px-2 border-b border-border pb-1">
            <Search className="size-3.5 text-muted-foreground" />
            <Input
              ref={input}
              plain
              autoFocus
              role="combobox"
              aria-haspopup="listbox"
              aria-expanded
              aria-controls={list}
              aria-activedescendant={
                active >= 0 ? list + "-" + active : undefined
              }
              className="h-8 min-w-0 w-full text-sm outline-none"
              autoComplete="off"
              aria-label={tr("搜索当前目录")}
              placeholder={tr("搜索当前目录")}
              value={query}
              onChange={(e) => {
                search(e.target.value);
                highlight(0);
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  if (rows.length)
                    highlight(
                      (active +
                        (e.key === "ArrowDown" ? 1 : -1) +
                        rows.length) %
                        rows.length,
                    );
                } else if (e.key === "Enter" && rows[active]) {
                  e.preventDefault();
                  select(rows[active]);
                } else if (
                  !query &&
                  e.key === "ArrowRight" &&
                  rows[active]?.kind === "folder"
                ) {
                  e.preventDefault();
                  select(rows[active]);
                } else if (
                  !query &&
                  (e.key === "ArrowLeft" || e.key === "Backspace") &&
                  directory
                ) {
                  e.preventDefault();
                  back();
                }
              }}
            />
          </div>
          <div
            role="listbox"
            id={list}
            aria-label={title}
            className="min-h-0 max-h-64 overflow-y-auto"
          >
            {rows.map((row, i) => {
              const Icon = icons[row.kind];
              return (
                <Button
                  key={row.id}
                  id={list + "-" + i}
                  tabIndex={-1}
                  role="option"
                  aria-selected={row.id === current}
                  variant="ghost"
                  size="sm"
                  title={nameOf(row)}
                  className="h-8 w-full justify-start px-2 font-normal"
                  data-highlighted={i === active || undefined}
                  onPointerMove={() => {
                    if (i !== active) highlight(i);
                  }}
                  onClick={() => select(row)}
                >
                  <PageIcon item={row} fallback={<Icon className="text-muted-foreground" />}/>
                  <span className="truncate">{nameOf(row)}</span>
                  {row.id === current ? (
                    <Check className="ml-auto" />
                  ) : row.kind === "folder" ? (
                    <ChevronRight className="ml-auto text-muted-foreground" />
                  ) : null}
                </Button>
              );
            })}
            {!rows.length && (
              <p className="px-2 py-4 text-center text-xs text-muted-foreground">
                {tr(needle ? "没有匹配的内容" : "暂无内容")}
              </p>
            )}
          </div>
          {!levels && (
            <div className="flex items-center gap-1 border-t border-border pt-1">
              {(["note", "table", "folder"] as const).map((kind) => {
                const Icon = {
                  note: FilePlus2,
                  table: Table2,
                  folder: FolderPlus,
                }[kind];
                const label = tr(
                  { note: "新建笔记", table: "新建表格", folder: "新建文件夹" }[
                    kind
                  ],
                );
                return (
                  <Button
                    key={kind}
                    className="flex-1 px-1 text-xs text-muted-foreground"
                    variant="ghost"
                    size="sm"
                    aria-label={label}
                    title={label}
                    onClick={() => {
                      if (kind === "folder") {
                        setFolder(query.trim());
                        return;
                      }
                      close();
                      add(kind, parent ?? null);
                    }}
                  >
                    <Icon />
                    {tr(
                      { note: "笔记", table: "表格", folder: "文件夹" }[kind],
                    )}
                  </Button>
                );
              })}
            </div>
          )}
        </>
      )}
    </>
  );
}
