import { useEffect, useMemo, useState } from "react";
import type { Resource } from "@luma/contracts";
import type { LocalRepository } from "@luma/repository";
import {
  Sparkles,
  ArrowUpDown,
  ChevronsDownUp,
  ChevronsUpDown,
  Ellipsis,
  FolderPlus,
  LocateFixed,
  SlidersHorizontal,
} from "lucide-react";
import { Tooltip } from "@base-ui/react/tooltip";
import { tr, locale } from "./i18n";
import { prefix } from "./spaces";
import { Button } from "./ui/button";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuCheckboxItem,
  DropdownMenuSeparator,
} from "./ui/dropdown-menu";

const sorts = {
  manual: "手动排序",
  name: "名称排序",
  edited: "最近编辑",
  created: "创建时间",
};
const toggles = {
  counts: "显示笔记数量",
  auto: "自动定位当前笔记",
  folders: "文件夹优先",
};
type Settings = Record<keyof typeof toggles, boolean> & {
  sort: keyof typeof sorts;
};
const key = prefix + "directory-settings";
const defaults: Settings = {
  sort: "manual",
  auto: true,
  counts: true,
  folders: false,
};
export function useDirectory(
  db: LocalRepository,
  items: Resource[],
  pending: boolean,
) {
  const [settings, set] = useState<Settings>(() => {
    try {
      return { ...defaults, ...JSON.parse(localStorage.getItem(key) || "{}") };
    } catch {
      return defaults;
    }
  });
  function update(change: Partial<Settings>) {
    const next = { ...settings, ...change };
    set(next);
    localStorage.setItem(key, JSON.stringify(next));
  }
  const [times, stamp] = useState(
    new Map<string, { created: number; edited: number }>(),
  );
  const { sort, folders } = settings;
  useEffect(() => {
    if (pending || !(sort === "edited" || sort === "created")) return;
    let live = true;
    db.libraryTimes(items)
      .then((t) => {
        if (live) stamp(t);
      })
      .catch(() => {
        if (live) stamp(new Map());
      });
    return () => {
      live = false;
    };
  }, [db, items, sort, pending]);
  const ordered = useMemo(() => {
    const collator = new Intl.Collator(locale, {
      numeric: true,
      sensitivity: "base",
    });
    return [...items].sort((a, b) => {
      if (
        folders &&
        a.kind !== b.kind &&
        (a.kind === "folder" || b.kind === "folder")
      )
        return a.kind === "folder" ? -1 : 1;
      if (sort === "name") return collator.compare(a.title, b.title);
      if (sort === "created" || sort === "edited")
        return (times.get(b.id)?.[sort] ?? 0) - (times.get(a.id)?.[sort] ?? 0);
      return 0;
    });
  }, [items, sort, folders, times]);
  const children = useMemo(() => {
    const byParent = new Map<string | null, Resource[]>();
    for (const r of ordered) {
      const rows = byParent.get(r.parent) ?? [];
      rows.push(r);
      byParent.set(r.parent, rows);
    }
    return byParent;
  }, [ordered]);
  function branches(root?: string) {
    const stack = root
      ? [root]
      : (children.get(null) ?? [])
          .filter((x) => x.kind === "folder" || children.has(x.id))
          .map((x) => x.id);
    const ids = new Set<string>();
    while (stack.length) {
      const id = stack.pop()!;
      if (ids.has(id)) continue;
      ids.add(id);
      for (const child of children.get(id) ?? [])
        if (child.kind === "folder" || children.has(child.id))
          stack.push(child.id);
    }
    return ids;
  }
  return { settings, update, ordered, children, branches };
}
export function DirectoryTools({
  settings,
  update,
  locate,
  create,
  suggest,
  fold,
}: {
  settings: Settings;
  update: (v: Partial<Settings>) => void;
  locate?: () => void;
  create: () => void;
  suggest: () => void;
  fold: (open: boolean) => void;
}) {
  const mod = navigator.platform.includes("Mac") ? "⌘⇧" : "Ctrl+Shift+";
  return (
    <div className="directory-tools">
      {[
        { name: "定位当前笔记", letter: "L", Icon: LocateFixed, run: locate },
        {
          name: "全部收起",
          letter: "U",
          Icon: ChevronsDownUp,
          run: () => fold(false),
        },
      ].map(({ name, letter, Icon, run }) => (
        <Tooltip.Root key={name}>
          <Tooltip.Trigger
            render={<Button variant="plain" />}
            aria-label={tr(name)}
            aria-keyshortcuts={
              (mod === "⌘⇧" ? "Meta" : "Control") + "+Shift+" + letter
            }
            disabled={!run}
            onClick={run}
          >
            <Icon />
          </Tooltip.Trigger>
          <Tooltip.Portal>
            <Tooltip.Positioner side="bottom" className="z-50" sideOffset={4}>
              <Tooltip.Popup className="rounded-md border border-border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-md">
                {tr(name)} · {mod + letter}
              </Tooltip.Popup>
            </Tooltip.Positioner>
          </Tooltip.Portal>
        </Tooltip.Root>
      ))}
      <DropdownMenu>
        <DropdownMenuTrigger aria-label={tr("目录操作")} title={tr("目录操作")}>
          <Ellipsis />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-48" align="start">
          <DropdownMenuItem onClick={suggest}>
            <Sparkles />{tr("AI 推荐图标")}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={create}>
            <FolderPlus />
            {tr("新建文件夹")}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => fold(true)}>
            <ChevronsUpDown />
            {tr("全部展开")}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => fold(false)}>
            <ChevronsDownUp />
            {tr("全部收起")}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <ArrowUpDown />
              {tr("排序方式")}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-40">
              <DropdownMenuRadioGroup
                value={settings.sort}
                onValueChange={(sort) => update({ sort })}
              >
                {Object.entries(sorts).map(([v, title]) => (
                  <DropdownMenuRadioItem closeOnClick key={v} value={v}>
                    {tr(title)}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <SlidersHorizontal />
              {tr("显示设置")}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-48">
              {(Object.keys(toggles) as (keyof typeof toggles)[]).map((k) => (
                <DropdownMenuCheckboxItem
                  key={k}
                  checked={settings[k]}
                  closeOnClick={false}
                  onCheckedChange={(v) => update({ [k]: v })}
                >
                  {tr(toggles[k])}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
