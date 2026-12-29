import { VersionEntry } from "./UpdateNotice";
import { ScrollArea } from "./ui/scroll-area";
import { BrandMark } from "./Brand";
import { useRef, useState, type ReactNode } from "react";
import {
  Sparkles,
  Link2,
  Palette,
  User,
  Monitor,
  HardDrive,
  Cloud,
  Languages,
  Network,
  History,
  Search,
  X,
  ChevronRight,
  ChevronLeft,
} from "lucide-react";
import { tr, phrase } from "./i18n";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

const groups = [
  {
    title: tr("个人偏好"),
    entries: [
      { id: "account", label: tr("账号"), icon: User },
      { id: "appearance", label: tr("外观"), icon: Palette },
      { id: "language", label: tr("语言"), icon: Languages },
    ],
  },
  {
    title: "AI",
    entries: [{ id: "ai", label: tr("模型与权限"), icon: Sparkles }],
  },
  {
    title: tr("数据与连接"),
    entries: [
      { id: "storage", label: tr("存储与备份"), icon: HardDrive },
      { id: "sharing", label: "分享管理", icon: Link2 },
      { id: "cloud", label: tr("云同步"), icon: Cloud },
      { id: "devices", label: tr("登录设备"), icon: Monitor },
    ],
  },
  {
    title: tr("开发者"),
    entries: [
      { id: "mcp", label: tr("MCP 与 API 密钥"), icon: Network },
      { id: "audit", label: tr("操作审计"), icon: History },
    ],
  },
];
const entries = groups.flatMap((group) =>
  group.entries.map((entry) => ({ ...entry, group: group.title })),
);
type Hit = {
  section: string;
  label: string;
  path: string;
  target: HTMLElement;
};

// Only explicit labels and keywords are searchable. Never index input values.
function findSettings(root: HTMLElement | null, q: string): Hit[] {
  const words = q.toLowerCase().trim().split(/\s+/);
  const matches = (s: string) =>
    words.every((word) => s.toLowerCase().includes(word));
  if (!root || !q.trim()) return [];
  return entries.flatMap(({ id, label, group }) => {
    const section = root.querySelector<HTMLElement>("#setting-" + id)!;
    const path = group + " / " + label;
    const controls = Array.from(
      section.querySelectorAll<HTMLElement>("[data-search]"),
    );
    const hits = controls
      .filter((el) =>
        matches(el.dataset.search + " " + (el.dataset.keywords ?? "")),
      )
      .map((target) => ({
        section: id,
        label: target.dataset.search!,
        path,
        target,
      }));
    if (!hits.length && matches(path + " " + (section.dataset.keywords ?? "")))
      hits.push({ section: id, label, path: group, target: section });
    return hits;
  });
}

export function SettingsLayout({ children }: { children: ReactNode }) {
  const [active, select] = useState("account");
  const [detail, open] = useState(false);
  const [query, setQuery] = useState("");
  const [selected, choose] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const last = useRef<HTMLButtonElement | null>(null);
  const scrollGoal = useRef<number>();
  const hits = findSettings(root.current, query);
  const searching = !!query.trim();
  const index = Math.min(selected, hits.length - 1);
  function jump(id: string, target?: HTMLElement) {
    select(id);
    open(true);
    requestAnimationFrame(() => {
      const el = root.current;
      if (!el) return;
      const section = el.querySelector<HTMLElement>("#setting-" + id)!;
      const item = target?.isConnected ? target : section;
      const offset = (node: HTMLElement) =>
        node.getBoundingClientRect().top -
        el.getBoundingClientRect().top +
        el.scrollTop;
      const top = Math.max(
        offset(section),
        item === section
          ? 0
          : offset(item) + item.offsetHeight - el.clientHeight + 26,
      );
      el.scrollTop = top;
      scrollGoal.current = el.scrollTop;
      el.querySelector("[data-located]")?.removeAttribute("data-located");
      if (target) item.dataset.located = "";
      if (target || window.matchMedia("(max-width:639px)").matches) {
        const control =
          item === section
            ? null
            : item.matches("button,input")
              ? item
              : item.querySelector<HTMLElement>("button,input");
        const focus =
          target && control && !control.matches(":disabled")
            ? control
            : section;
        focus.focus({ preventScroll: true });
      }
    });
  }
  function track() {
    const el = root.current!;
    if (el.scrollTop === scrollGoal.current) return;
    scrollGoal.current = undefined;
    const sections = Array.from(el.querySelectorAll<HTMLElement>("section"));
    const pos =
      el.getBoundingClientRect().top + Math.min(el.clientHeight * 0.28, 96);
    const current =
      el.scrollTop + el.clientHeight >= el.scrollHeight - 1
        ? sections.at(-1)
        : sections.filter((s) => s.getBoundingClientRect().top <= pos).at(-1);
    if (current) select(current.id.slice(8));
  }
  function change(value: string) {
    choose(0);
    setQuery(value);
    root.current
      ?.querySelector("[data-located]")
      ?.removeAttribute("data-located");
  }
  function directory(search: boolean) {
    open(false);
    requestAnimationFrame(() => {
      const dest =
        search || !last.current?.isConnected ? input.current : last.current;
      dest?.focus();
      if (search) input.current?.select();
    });
  }
  return (
    <div
      className="preferences"
      data-detail={detail}
      onKeyDownCapture={(e) => {
        if (e.nativeEvent.isComposing) return;
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
          e.preventDefault();
          e.stopPropagation();
          directory(true);
        } else if (e.key === "Escape" && query) {
          e.preventDefault();
          e.stopPropagation();
          change("");
          directory(true);
        }
      }}
    >
      <nav aria-label={tr("个人设置")}>
        <h2 className="settings-title">
          <BrandMark />
          {tr("个人设置")}
        </h2>
        <div className="settings-search">
          <Search />
          <Input
            ref={input}
            aria-label={tr("搜索设置")}
            placeholder={tr("搜索设置")}
            value={query}
            onChange={(e) => change(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || index < 0) return;
              if (e.key === "Enter") {
                e.preventDefault();
                jump(hits[index].section, hits[index].target);
              }
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                const next =
                  (index + (e.key === "ArrowDown" ? 1 : -1) + hits.length) %
                  hits.length;
                choose(next);
                document
                  .getElementById("settings-hit-" + next)
                  ?.scrollIntoView({ block: "nearest" });
              }
            }}
          />
          {query ? (
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={tr("清除搜索")}
              onClick={() => {
                change("");
                input.current?.focus();
              }}
            >
              <X />
            </Button>
          ) : (
            <kbd>{navigator.platform.includes("Mac") ? "⌘ K" : "Ctrl K"}</kbd>
          )}
        </div>
        <ScrollArea rootClassName="flex-1" className="settings-links">
          {searching ? (
            <div className="settings-group">
              <h3 aria-live="polite">
                {hits.length
                  ? phrase("{name} 个结果", String(hits.length))
                  : tr("未找到匹配的设置")}
              </h3>
              {hits.map((hit, i) => (
                <Button
                  key={hit.section + hit.label}
                  id={"settings-hit-" + i}
                  variant="ghost"
                  aria-current={index === i ? "true" : undefined}
                  onClick={(e) => {
                    last.current = e.currentTarget;
                    choose(i);
                    jump(hit.section, hit.target);
                  }}
                >
                  <span>
                    {hit.label}
                    <small>{hit.path}</small>
                  </span>
                </Button>
              ))}
            </div>
          ) : (
            groups.map((group) => (
              <div className="settings-group" key={group.title}>
                <h3>{group.title}</h3>
                {group.entries.map(({ id, label, icon: Icon }) => (
                  <Button
                    key={id}
                    variant="ghost"
                    aria-current={active === id ? "location" : undefined}
                    aria-controls={"setting-" + id}
                    onClick={(e) => {
                      last.current = e.currentTarget;
                      jump(id);
                    }}
                  >
                    <Icon />
                    {label}
                    <ChevronRight className="ml-auto sm:hidden" />
                  </Button>
                ))}
              </div>
            ))
          )}
        </ScrollArea>
        <VersionEntry />
      </nav>
      <div className="settings-body">
        <div className="settings-back">
          <Button
            variant="ghost"
            aria-label={tr("返回设置目录")}
            onClick={() => directory(false)}
          >
            <ChevronLeft />
            {tr("个人设置")}
          </Button>
        </div>
        <ScrollArea
          rootClassName="flex-1"
          className="settings-scroll"
          ref={root}
          onScroll={track}
          onPointerDown={() =>
            root.current
              ?.querySelector("[data-located]")
              ?.removeAttribute("data-located")
          }
        >
          {children}
        </ScrollArea>
      </div>
    </div>
  );
}
