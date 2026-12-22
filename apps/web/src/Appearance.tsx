import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, Plus } from "lucide-react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { BrandMark } from "./Brand";
import { tr } from "./i18n";
import { api, CloudError } from "./sync";
import { online, prefix } from "./spaces";
import { contributions } from "./contributions";

const palette = [
  ["#8B5CF6", "灵感紫"],
  ["#3B82F6", "深海蓝"],
  ["#06B6D4", "湖泊青"],
  ["#10B981", "森林绿"],
  ["#F97316", "活力橙"],
  ["#EF4444", "珊瑚红"],
  ["#EC4899", "玫瑰粉"],
  ["mono", "极简黑白"],
];
const valid = (color: string) => /^#[0-9a-f]{6}$/i.test(color);
const storage = prefix + "appearance";
type Style = {
  mode: string;
  accent: string;
  revision: number;
  pending?: boolean;
};
function saved(): Style {
  let v: Partial<Style> = {};
  try {
    v = JSON.parse(localStorage.getItem(storage) || "null") || {};
  } catch {}
  if (prefix && !v.mode) {
    try {
      const fallback = JSON.parse(localStorage.getItem("appearance") || "null");
      v = { accent: fallback?.accent, mode: fallback?.mode };
    } catch {}
  }
  const mode = v.mode || localStorage.theme || "system";
  return {
    mode: ["dark", "light"].includes(mode) ? mode : "system",
    accent:
      v.accent && (valid(v.accent) || v.accent === "mono")
        ? v.accent
        : palette[0][0],
    revision: v.revision ?? 0,
    pending: v.pending,
  };
}
function paint(s: Style) {
  const root = document.documentElement;
  const dark =
    s.mode === "dark" ||
    (s.mode === "system" && matchMedia("(prefers-color-scheme:dark)").matches);
  root.dataset.theme = dark ? "dark" : "light";
  for (const [key, value] of Object.entries(
    contributions.theme(dark ? "dark" : "light"),
  ))
    root.style.setProperty("--" + key, value);
  const raw = s.accent === "mono" ? (dark ? "#F5F5F5" : "#171717") : s.accent;
  const rgb = [1, 3, 5].map((i) => parseInt(raw.slice(i, i + 2), 16));
  const luma = ([r, g, b]: number[]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const mix = (amount: number) =>
    rgb.map((c) => Math.round(c * (1 - amount) + (dark ? 255 : 0) * amount));
  const hex = (values: number[]) =>
    "#" + values.map((c) => c.toString(16).padStart(2, "0")).join("");
  let ink = rgb;
  for (let i = 1; i <= 10 && (dark ? luma(ink) < 142 : luma(ink) > 115); i++)
    ink = mix(i / 10);
  const accent = hex(ink);
  root.style.setProperty("--brand", raw);
  root.style.setProperty("--on-brand", luma(rgb) > 145 ? "#111111" : "#ffffff");
  root.style.setProperty("--blue", accent);
  root.style.setProperty("--accent-focus", accent);
  root.dataset.accent = accent;
}
export function useAppearance() {
  const [style, set] = useState(saved),
    [issue, report] = useState(false);
  useLayoutEffect(() => {
    const media = matchMedia("(prefers-color-scheme:dark)");
    function apply() {
      paint(style);
    }
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [style]);
  function change(delta: Partial<Style>) {
    const next = { ...saved(), ...delta, pending: online };
    localStorage.setItem(storage, JSON.stringify(next));
    if (!prefix) localStorage.theme = next.mode;
    set(next);
  }
  useEffect(() => {
    function refresh(e: StorageEvent) {
      if (e.key === storage) set(saved());
    }
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, []);
  useEffect(() => {
    if (!online) return;
    let stop = false,
      busy = false;
    async function sync() {
      if (stop || busy || document.hidden) return;
      busy = true;
      try {
        const local = saved();
        const remote = await api<Style>("appearance");
        if (stop) return;
        let next: Style;
        if (local.pending || !remote.revision) {
          const result = await api<{ revision: number }>("appearance", "PUT", {
            accent: local.accent,
            mode: local.mode,
            revision: remote.revision,
          });
          next = { ...local, revision: result.revision, pending: false };
        } else next = remote;
        if (stop) return;
        report(false);
        if (JSON.stringify(saved()) !== JSON.stringify(local)) return;
        if (
          local.pending ||
          local.revision !== next.revision ||
          local.accent !== next.accent ||
          local.mode !== next.mode
        ) {
          localStorage.setItem(storage, JSON.stringify(next));
          set(next);
        }
      } catch (e) {
        if (!stop && !(e instanceof CloudError && e.status === 409))
          report(true);
      } finally {
        busy = false;
      }
    }
    const timer = setTimeout(sync, style.pending ? 350 : 50);
    const retry = setInterval(sync, 60000);
    window.addEventListener("online", sync);
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      stop = true;
      clearTimeout(timer);
      clearInterval(retry);
      window.removeEventListener("online", sync);
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [style]);
  return { style, change, issue };
}
export function AccentPicker({
  style: { accent },
  change,
  issue,
}: ReturnType<typeof useAppearance>) {
  const [draft, edit] = useState(accent);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => edit(accent), [accent]);
  function select(color: string) {
    change({ accent: color });
  }
  const custom = !palette.some(([c]) => c === accent);
  return (
    <div className="mt-5 grid gap-3 border-t border-border pt-4">
      <div className="flex items-center justify-between">
        <strong>{tr("主题色")}</strong>
        <Button variant="ghost" size="xs" onClick={() => select(palette[0][0])}>
          {tr("恢复默认色")}
        </Button>
      </div>
      <div className="flex gap-3 flex-wrap items-center px-1">
        {palette.map(([value, label]) => (
          <Button
            variant="plain"
            size="icon-sm"
            className="accent-dot"
            key={value}
            aria-pressed={accent === value}
            title={tr(label)}
            aria-label={tr(label)}
            style={{ background: value === "mono" ? "var(--ink)" : value }}
            onClick={() => select(value)}
          >
            {value === accent && <Check />}
          </Button>
        ))}
        <Button
          variant="outline"
          size="icon-sm"
          className="accent-dot"
          aria-label={tr("自定义主题色")}
          aria-pressed={custom}
          style={{ background: custom ? accent : undefined }}
          onClick={() => input.current?.click()}
        >
          {custom ? <Check /> : <Plus />}
        </Button>
        <input
          ref={input}
          type="color"
          className="sr-only"
          tabIndex={-1}
          aria-label={tr("选择颜色")}
          value={valid(accent) ? accent : "#8B5CF6"}
          onChange={(e) => select(e.target.value.toUpperCase())}
        />
      </div>
      <div className="flex gap-2 items-center">
        <Input
          aria-label={tr("主题色 HEX")}
          data-search={tr("主题色")}
          data-keywords="HEX"
          maxLength={7}
          aria-invalid={draft !== "mono" && !valid(draft)}
          className="w-28 font-mono"
          value={draft === "mono" ? "" : draft}
          placeholder={tr("自动")}
          onChange={(e) => {
            const s = e.target.value.toUpperCase();
            edit(s);
            if (valid(s)) select(s);
          }}
          onBlur={() => edit(accent)}
        />
        <small className="text-muted-foreground">
          {tr(palette.find(([v]) => v === accent)?.[1] ?? "自定义主题色")}
        </small>
      </div>
      <div
        aria-hidden
        className="grid gap-3 bg-background border border-border rounded-lg p-3"
      >
        <div className="flex gap-2 items-center">
          <BrandMark />
          Luma
          <span className="ml-auto flex justify-end p-1 rounded-full w-8 bg-[var(--blue)]">
            <span className="size-2.5 rounded-full bg-background" />
          </span>
        </div>
        <div className="h-1 rounded-full bg-muted">
          <div className="w-3/4 h-full rounded-full bg-[var(--blue)]" />
        </div>
      </div>
      {issue && <small>{tr("主题已保存在本机，稍后重试同步")}</small>}
    </div>
  );
}
