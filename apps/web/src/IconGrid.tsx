import { useEffect, useMemo, useState } from "react";
import { Shuffle, Star } from "lucide-react";
import { iconColors } from "@luma/contracts";
import { PageIcon } from "./PageIcon";
import { tr } from "./i18n";
import { Button } from "./ui/button";
import { Tabs, TabsList, TabsTrigger } from "./ui/tabs";
import { Select, SelectContent, SelectTrigger, SelectItem } from "./ui/select";
import {
  categories,
  choice,
  loadArt,
  loadIndex,
  matcher,
  materialize,
  type Choice,
  type Entry,
  type Style,
  type Color,
} from "./iconLibrary";
import { prefix } from "./spaces";

const palette = Object.keys(iconColors) as Color[];
const labels = [
  "灰色",
  "棕色",
  "橙色",
  "黄色",
  "绿色",
  "蓝色",
  "紫色",
  "粉色",
  "红色",
];
const recentKey = prefix + "page-icons";
const favoritesKey = recentKey + "-favorites";
export function history(favorite = false): Choice[] {
  try {
    const rows = JSON.parse(
      localStorage.getItem(favorite ? favoritesKey : recentKey) ?? "[]",
    );
    return rows
      .map((r: Choice | string) =>
        typeof r === "string"
          ? { value: r, label: r }
          : { value: r.value, label: r.label, key: r.key },
      )
      .filter(
        (r: Choice) =>
          typeof r.label === "string" && typeof r.value === "string",
      );
  } catch {
    return [];
  }
}
export function remember(item: Choice) {
  try {
    localStorage.setItem(
      recentKey,
      JSON.stringify(
        [item, ...history().filter((x) => x.value !== item.value)].slice(0, 8),
      ),
    );
  } catch {}
}
export function preview(item: Choice) {
  if (item.src) return <img width={21} height={21} alt="" src={item.src} />;
  return <PageIcon value={item.value} size={19} />;
}
export function Candidates({
  items,
  value,
  select,
}: {
  items: Choice[];
  value?: Choice;
  select: (v: Choice) => void;
}) {
  return (
    <div className="grid grid-cols-6 gap-1">
      {items.map((item) => (
        <Button
          key={item.value}
          variant="outline"
          size="icon-sm"
          className="w-full aria-pressed:bg-violet-500/10"
          title={item.label}
          aria-label={item.label}
          aria-pressed={value === item}
          onClick={() => select(item)}
        >
          {preview(item)}
        </Button>
      ))}
    </div>
  );
}
export function IconGrid({
  tab,
  query,
  initial,
  choose,
  remove,
  disabled,
}: {
  tab: string;
  query: string;
  initial?: string;
  choose: (v: Choice) => void;
  remove: () => void;
  disabled: boolean;
}) {
  const [category, setCategory] = useState("");
  const [style, change] = useState<Style>("line");
  const [color, tint] = useState<Color>(
    palette.find((c) => initial?.startsWith("lucide:" + c + ":")) ?? "blue",
  );
  const [favMode, edit] = useState(false);
  const [favorites, update] = useState(() => history(true));
  const [recent] = useState(() => history());
  const [showRecent, toggle] = useState(false);
  const [rows, set] = useState<Entry[]>([]);
  const [offset, scroll] = useState(0);
  const [art, paint] = useState<Record<string, Record<string, string>>>({});
  const [failed, fail] = useState(false);
  const needle = query.trim().toLowerCase();
  const mine = tab === "我的";
  const glyph = tab === "图标";
  const kind = glyph
    ? style === "line"
      ? "line"
      : "ph"
    : tab === "品牌"
      ? "brand"
      : "emoji";
  const results = useMemo(() => {
    const matches = matcher(needle, category);
    if (!needle) return rows.filter((row) => row[0] === kind && matches(row));
    const list = rows.filter(matches);
    const score = (r: Entry) =>
      Number(r[0] === kind) * 4 +
      Number(r[2].toLowerCase() === needle || r[1].toLowerCase() === needle) *
        6 +
      Number(r[3].toLowerCase().includes(needle)) +
      Number(r[3].length > 2 && r[3].endsWith(needle));
    return list.sort((a, b) => score(b) - score(a));
  }, [rows, needle, category, kind]);
  useEffect(() => {
    loadIndex()
      .then(set)
      .catch(() => fail(true));
  }, []);
  const key = needle + category + style + tab + showRecent + favorites.length;
  useEffect(() => scroll(0), [key]);
  const mineRows = (showRecent ? recent : favorites).filter((r) =>
    r.label.toLowerCase().includes(needle),
  );
  const local = mine || showRecent;
  const n = local ? mineRows.length : results.length;
  const ready = local || rows.length > 0;
  const [cols, resize] = useState(innerWidth <= 440 ? 6 : 8);
  useEffect(() => {
    const handle = () => resize(innerWidth <= 440 ? 6 : 8);
    window.addEventListener("resize", handle);
    return () => window.removeEventListener("resize", handle);
  }, []);
  const start = Math.max(0, Math.floor(offset / 38) - 1) * cols;

  // A search can include several libraries. Fetch only packs visible in the window.
  const page = local ? [] : results.slice(start, start + cols * 9);
  function packFor(row: Entry) {
    return row[0] === "emoji"
      ? null
      : row[0] === "ph"
        ? style === "solid"
          ? "solid"
          : "duo"
        : row[0] === "line"
          ? "line"
          : "brands";
  }
  const needed = [...new Set(page.map(packFor).filter(Boolean))].join(",");
  useEffect(() => {
    if (!needed) return;
    const timer = setTimeout(
      () => {
        for (const key of needed.split(",") as (Style | "brands")[]) {
          if (art[key]) continue;
          loadArt(key)
            .then((pack) => paint((current) => ({ ...current, [key]: pack })))
            .catch(() => fail(true));
        }
      },
      needle ? 100 : 0,
    );
    return () => clearTimeout(timer);
  }, [needed, needle]);
  function entry(row: Entry, data: Record<string, string>) {
    const v = choice(row, color, style === "solid" ? "solid" : "duo", data);
    if (row[0] !== kind)
      v.label +=
        " · " +
        tr({ line: "线条", ph: "双色", emoji: "Emoji", brand: "品牌" }[row[0]]);
    return v;
  }
  async function random() {
    const i = Math.floor(Math.random() * n);
    if (local) return choose(mineRows[i]);
    const row = results[i],
      pack = packFor(row);
    try {
      choose(entry(row, pack ? await loadArt(pack) : {}));
    } catch {
      fail(true);
    }
  }
  const [message, notify] = useState("");
  const isFavorite = (v: Choice) =>
    favorites.some((x) => x.value === v.value || x.key === v.value);
  async function pick(v: Choice) {
    if (disabled) return;
    if (!favMode) return choose(v);
    try {
      const value = await materialize(v);
      const next = isFavorite(v)
        ? favorites.filter((x) => x.value !== v.value && x.key !== v.value)
        : [{ value, label: v.label, key: v.value }, ...favorites];
      localStorage.setItem(favoritesKey, JSON.stringify(next));
      update(next);
    } catch {
      notify(tr("无法保存收藏"));
    }
  }
  function tile(item: Choice) {
    const marked = isFavorite(item);
    return (
      <Button
        key={item.value}
        variant="ghost"
        className="relative h-9 w-full min-w-0 p-0"
        aria-label={item.label}
        title={item.label}
        disabled={disabled}
        onClick={() => pick(item)}
      >
        {preview(item)}
        {marked && (
          <Star className="absolute right-0 top-0 size-2.5 fill-yellow-500 text-yellow-500" />
        )}
      </Button>
    );
  }
  const exactEmoji =
    /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}{2})(?:\uFE0F|\p{Emoji_Modifier}|\u200D\p{Extended_Pictographic})*$/u.test(
      needle,
    ) && needle.length <= 16;
  return (
    <>
      {glyph && (
        <div className="flex flex-wrap items-center justify-between gap-1">
          <Tabs value={style} onValueChange={(v) => change(v as Style)}>
            <TabsList>
              {["line", "solid", "duo"].map((s, i) => (
                <TabsTrigger className="px-1.5 text-xs" key={s} value={s}>
                  {tr(["线条", "实心", "双色"][i])}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          <div className="flex">
            {palette.map((c, i) => (
              <Button
                key={c}
                aria-pressed={color === c}
                title={tr(labels[i])}
                aria-label={tr(labels[i])}
                size="icon-xs"
                variant="ghost"
                className="w-5"
                onClick={() => tint(c)}
              >
                <span
                  style={{ background: iconColors[c] }}
                  className="size-3.5 rounded-full"
                />
              </Button>
            ))}
          </div>
        </div>
      )}
      <div className="flex gap-1 items-center">
        {!mine && tab !== "品牌" && (
          <Select
            value={category || "all"}
            onValueChange={(v) => {
              setCategory(v === "all" ? "" : (v ?? ""));
              toggle(false);
            }}
          >
            <SelectTrigger size="sm" className="min-w-0 flex-1">
              {tr(categories.find((c) => c[1] === category)?.[0] ?? "全部分类")}
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{tr("全部分类")}</SelectItem>
              {categories.map(([label, v]) => (
                <SelectItem key={v} value={v}>
                  {tr(label)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {recent.length > 0 && (
          <Button
            size="sm"
            variant="ghost"
            aria-pressed={showRecent}
            onClick={() => toggle(!showRecent)}
          >
            {tr(showRecent ? "返回" : "最近使用")}
          </Button>
        )}
        <Button
          className="ml-auto"
          variant="outline"
          size="sm"
          aria-pressed={favMode}
          onClick={() => edit(!favMode)}
        >
          <Star />
          {tr(favMode ? "完成" : "收藏")}
        </Button>
      </div>
      {favMode && <small>{tr("点选图标收藏或取消收藏，收藏保存在本机")}</small>}
      {message && <small role="alert">{message}</small>}
      {exactEmoji && !n && tile({ value: needle, label: needle })}
      <div
        key={key}
        className="h-[min(31dvh,212px)] overflow-y-auto"
        onScroll={(e) => scroll(e.currentTarget.scrollTop)}
      >
        {failed &&
        (!ready ||
          page.some((r) => {
            const k = packFor(r);
            return k && !art[k];
          })) ? (
          <small role="alert">{tr("图标库加载失败，请联网重试")}</small>
        ) : !ready ? (
          <small>{tr("加载中…")}</small>
        ) : !n ? (
          <small>{tr(mine ? "收藏的图标会显示在这里" : "无结果")}</small>
        ) : (
          <div style={{ height: Math.ceil(n / cols) * 38 }}>
            <div
              className="grid"
              style={{
                gridTemplateColumns: "repeat(" + cols + ",minmax(0,1fr))",
                gridAutoRows: 38,
                transform: "translateY(" + (start / cols) * 38 + "px)",
              }}
            >
              {Array.from(
                { length: Math.min(cols * 9, Math.max(0, n - start)) },
                (_, i) => {
                  if (local) return tile(mineRows[start + i]);
                  const row = page[i],
                    pack = packFor(row);
                  if (pack && !art[pack])
                    return <span key={i} className="m-2 rounded bg-muted" />;
                  return tile(entry(row, pack ? art[pack] : {}));
                },
              )}
            </div>
          </div>
        )}
      </div>
      <div className="flex justify-between border-t border-border pt-1">
        <Button
          variant="ghost"
          size="sm"
          disabled={!n || !ready || disabled}
          onClick={random}
        >
          <Shuffle />
          {tr("随机")}
        </Button>
        <Button
          className="text-destructive"
          variant="ghost"
          size="sm"
          disabled={!initial || disabled}
          onClick={remove}
        >
          {tr("移除图标")}
        </Button>
      </div>
    </>
  );
}
