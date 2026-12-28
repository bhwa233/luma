import { recentIds } from "./recentCache";
import type { DirectoryItem } from "@luma/repository";

declare const BOOT_ICONS: Record<string, string>;

export function paintDirectory(
  rail: HTMLElement,
  items: DirectoryItem[],
  id: string,
  prefix: string,
) {
  const en = localStorage.getItem("luma-language") === "en";
  const prefs = JSON.parse(
    localStorage.getItem(prefix + "directory-settings") || "{}",
  );
  const expanded = new Set<string>(
    JSON.parse(localStorage.getItem(prefix + "expanded") || '["work","luma"]'),
  );
  const groups = new Map<string | null, DirectoryItem[]>();
  for (const item of items.sort((a, b) => {
    if (prefs.folders && (a.kind === "folder") !== (b.kind === "folder"))
      return a.kind === "folder" ? -1 : 1;
    if (prefs.sort === "name") {
      const n = a.title.localeCompare(b.title, en ? "en" : "zh-CN", {
        numeric: true,
        sensitivity: "base",
      });
      if (n) return n;
    }
    return (a.order ?? 0) - (b.order ?? 0);
  })) {
    const group = groups.get(item.parent) ?? [];
    group.push(item);
    groups.set(item.parent, group);
  }
  const menu = document.createElement("div");
  menu.className = "boot-menu";
  const scroll = document.createElement("div");
  scroll.className = "boot-scroll";
  menu.appendChild(scroll);
  const tree = document.createElement("div");
  tree.className = "boot-tree";
  function action(
    icon: string,
    zh: string,
    english: string,
    parent: HTMLElement = scroll,
  ) {
    const row = document.createElement("div");
    row.innerHTML = BOOT_ICONS[icon];
    const caption = document.createElement("span");
    caption.textContent = en ? english : zh;
    row.appendChild(caption);
    parent.appendChild(row);
    return row;
  }
  const actions = document.createElement("section");
  actions.className = "rail-actions";
  scroll.appendChild(actions);
  const key = document.createElement("kbd");
  key.textContent = navigator.platform.includes("Mac") ? "⌘K" : "Ctrl K";
  action("Search", "搜索", "Search", actions).appendChild(key);
  action("Plus", "", "", actions).insertAdjacentHTML(
    "beforeend",
    BOOT_ICONS.ChevronDown,
  );
  const shortcuts = document.createElement("section");
  shortcuts.className = "rail-shortcuts";
  scroll.appendChild(shortcuts);
  action("LayoutDashboard", "工作台", "Desk", shortcuts);
  action("Workflow", "笔记地图", "Map", shortcuts);
  action("Bell", "收件箱", "Inbox", shortcuts);
  action("Star", "收藏", "Stars", shortcuts);
  action("CalendarDays", "日记与任务", "Daily notes & tasks", shortcuts).className = "daily-shortcut";
  scroll.appendChild(tree);
  const profile = JSON.parse(localStorage.getItem("luma-profile") || "null");
  const text = document.createElement("span"),
    secondary = document.createElement("small");
  text.textContent = profile
    ? en
      ? "Personal workspace"
      : "个人工作区"
    : en
      ? "Local workspace"
      : "本地工作区";
  secondary.textContent = profile
    ? en
      ? "Checking status…"
      : "正在确认状态…"
    : en
      ? "On this device"
      : "仅本机";
  text.appendChild(secondary);
  const brand = rail.querySelector("b");
  if (brand) {
    text.className = "boot-account";
    brand.querySelector("span")?.replaceWith(text);
    brand.insertAdjacentHTML("beforeend", BOOT_ICONS.PanelLeft);
  }
  const names = en
    ? { note: "Note", table: "Table", folder: "Folder", shortcut: "Shortcut" }
    : { note: "笔记", table: "表格", folder: "文件夹", shortcut: "快捷方式" };
  function customIcon(row: HTMLElement, item: DirectoryItem) {
    const value=item.icon;
    if (!value || value.startsWith("lucide:")) return;
    const element=document.createElement(value.startsWith("data:image/")?"img":"span");
    if(element instanceof HTMLImageElement)element.src=value;
    else element.textContent=value;
    element.style.cssText="flex:none;width:16px;height:16px;line-height:16px";
    row.lastElementChild?.replaceWith(element);
  }
  function visit(parent: string | null, depth: number, visible: boolean) {
    let count = 0;
    for (const item of groups.get(parent) ?? []) {
      const folder = item.kind === "folder";
      const open = expanded.has(item.id);
      let row: HTMLDivElement | undefined;
      if (visible) {
        row = document.createElement("div");
        row.style.marginLeft = depth * 14 + "px";
        if (item.id === id) row.className = "selected";
        row.innerHTML =
          (folder ? BOOT_ICONS[open ? "ChevronDown" : "ChevronRight"] : "") +
          BOOT_ICONS[item.kind];
        customIcon(row,item);
        const title = document.createElement("span");
        title.textContent =
          item.title || (en ? "Untitled" : "未命名") + names[item.kind];
        row.appendChild(title);
        tree.appendChild(row);
      }
      if (folder || groups.has(item.id)) {
        const total = visit(item.id, depth + 1, visible && open);
        count += total + (folder ? 0 : 1);
        if (row && folder && prefs.counts !== false) {
          const badge = document.createElement("small");
          badge.textContent = String(total);
          row.appendChild(badge);
        }
      } else if (item.kind !== "shortcut") count++;
    }
    return count;
  }
  const recent = document.createElement("section");
  recent.className = "recent-notes";
  const collapsed = localStorage.getItem(prefix + "recent-collapsed") === "1";
  const heading = document.createElement("div");
  heading.className = "recent-heading";
  heading.textContent = en ? "Recently edited" : "最近编辑";
  heading.insertAdjacentHTML(
    "beforeend",
    BOOT_ICONS[collapsed ? "ChevronRight" : "ChevronDown"],
  );
  const header = document.createElement("div");
  header.className = "recent-header";
  header.appendChild(heading);
  recent.appendChild(header);
  if (!collapsed) {
    const byId = new Map(items.map((i) => [i.id, i]));
    for (const key of recentIds(prefix)) {
      const note = byId.get(key);
      if (note?.kind !== "note") continue;
      let ancestor = note;
      while (ancestor.parent && byId.has(ancestor.parent))
        ancestor = byId.get(ancestor.parent)!;
      if (ancestor.parent) continue;
      const link = document.createElement("div");
      link.className = "recent-link";
      if (key === id) link.setAttribute("aria-current", "page");
      link.innerHTML = BOOT_ICONS.note;
      customIcon(link,note);
      const label = document.createElement("span");
      label.textContent = note.title || (en ? "Untitled Note" : "未命名笔记");
      link.appendChild(label);
      recent.appendChild(link);
    }
    if (recent.childElementCount === 1) {
      const empty = document.createElement("small");
      empty.textContent = en ? "No recent edits" : "暂无编辑记录";
      recent.appendChild(empty);
    }
  }
  if (!collapsed && recent.childElementCount > 4) {
    const more = localStorage.getItem(prefix + "recent-more") === "1";
    if (!more)
      while (recent.childElementCount > 4) recent.lastElementChild?.remove();
    const toggle = document.createElement("div");
    toggle.className = "recent-more";
    toggle.textContent = more
      ? en
        ? "Less"
        : "收起"
      : en
        ? "Show more"
        : "查看更多";
    header.appendChild(toggle);
  }
  if (localStorage.getItem(prefix + "hide-recent") !== "1")
    tree.appendChild(recent);
  const directory = document.createElement("section");
  directory.className = "rail-directory-head";
  directory.append(en ? "Navigation" : "目录");
  action("note", "全部笔记", "All notes", directory);
  tree.appendChild(directory);
  visit(null, 0, true);
  const footer = document.createElement("section");
  footer.className = "rail-footer";
  action("History", "AI 记录", "AI log", footer);
  action("Zap", "", "", footer);
  action("Trash2", "", "", footer);
  action("Settings", "", "", footer);
  menu.appendChild(footer);
  rail.appendChild(menu);
  scroll.scrollTop = Number(sessionStorage.getItem(prefix + "sidebar-scroll"));
  return tree;
}
