import type { DirectoryItem } from "@luma/repository";

declare const BOOT_ICONS: Record<string, string>;

export function paintDirectory(
  rail: HTMLElement,
  items: DirectoryItem[],
  id: string,
  prefix: string,
) {
  const en = localStorage.getItem("luma-language") === "en";
  const expanded = new Set<string>(
    JSON.parse(localStorage.getItem(prefix + "expanded") || '["work","luma"]'),
  );
  const groups = new Map<string | null, DirectoryItem[]>();
  for (const item of items.sort((a, b) => (a.order ?? 0) - (b.order ?? 0))) {
    const group = groups.get(item.parent) ?? [];
    group.push(item);
    groups.set(item.parent, group);
  }
  const menu = document.createElement("div");
  menu.className = "boot-menu";
  const tree = document.createElement("div");
  tree.className = "boot-tree";
  function action(icon: string, zh: string, english: string) {
    const row = document.createElement("div");
    row.innerHTML = BOOT_ICONS[icon];
    row.append(en ? english : zh);
    menu.appendChild(row);
    return row;
  }
  action("Plus", "新建", "New").insertAdjacentHTML(
    "beforeend",
    BOOT_ICONS.ChevronDown,
  );
  const key = document.createElement("kbd");
  key.textContent = navigator.platform.includes("Mac") ? "⌘K" : "Ctrl K";
  action("Search", "搜索", "Search").appendChild(key);
  action("note", "全部笔记", "All notes");
  action("Star", "收藏", "Favorites");
  action("History", "AI 操作记录", "AI activity");
  action("Zap", "工作区自动化", "Workspace automations");
  menu.appendChild(tree);
  action("Trash2", "回收站", "Trash");
  const account = document.createElement("footer");
  account.className = "boot-account";
  const profile = JSON.parse(localStorage.getItem("luma-profile") || "null");
  const avatar = document.createElement("span");
  if (profile)
    avatar.textContent = (profile.name || profile.email)
      .slice(0, 1)
      .toUpperCase();
  else avatar.innerHTML = BOOT_ICONS.Monitor;
  const text = document.createElement("div"),
    secondary = document.createElement("small");
  text.textContent =
    profile?.name || profile?.email || (en ? "Local workspace" : "本地工作区");
  secondary.textContent = profile?.email || (en ? "On this device" : "仅本机");
  text.appendChild(secondary);
  account.appendChild(avatar);
  account.appendChild(text);
  account.insertAdjacentHTML("beforeend", BOOT_ICONS.ChevronsUpDown);
  menu.appendChild(account);
  const names = en
    ? { note: "Note", table: "Table", folder: "Folder", shortcut: "Shortcut" }
    : { note: "笔记", table: "表格", folder: "文件夹", shortcut: "快捷方式" };
  function visit(parent: string | null, depth: number, visible: boolean) {
    let count = 0;
    for (const item of groups.get(parent) ?? []) {
      const folder = item.kind === "folder";
      const open = expanded.has(item.id);
      let row: HTMLDivElement | undefined;
      if (visible) {
        row = document.createElement("div");
        row.style.marginLeft = depth * 16 + "px";
        if (item.id === id) row.className = "selected";
        row.innerHTML =
          (folder ? BOOT_ICONS[open ? "ChevronDown" : "ChevronRight"] : "") +
          BOOT_ICONS[item.kind];
        const title = document.createElement("span");
        title.textContent =
          item.title || (en ? "Untitled" : "未命名") + names[item.kind];
        row.appendChild(title);
        tree.appendChild(row);
      }
      if (folder) {
        const total = visit(item.id, depth + 1, visible && open);
        count += total;
        if (row) {
          const badge = document.createElement("small");
          badge.textContent = String(total);
          row.appendChild(badge);
        }
      } else if (item.kind !== "shortcut") count++;
    }
    return count;
  }
  visit(null, 0, true);
  rail.appendChild(menu);
  tree.scrollTop = Number(sessionStorage.getItem(prefix + "tree-scroll"));
  return tree;
}
