import { routing } from "@luma/contracts";
import { OptionValue } from "./OptionValue";
import { BoardSelect } from "./BoardSelect";
import { ScrollArea } from "./ui/scroll-area";
import { tr } from "./i18n";
import { Maximize2, Minimize2, GripVertical } from "lucide-react";
import {
  useMemo,
  useRef,
  useState,
  useEffect,
  type ReactNode,
  type CSSProperties,
} from "react";
import type { Board, Tile, BoardRow as Row } from "@luma/contracts";
import { SharedMap } from "./share-map";
import "./board.css";
const dateKey = (d: Date) =>
  [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
const palette = [
  "var(--blue)",
  "#309c90",
  "#df9850",
  "#6992cd",
  "#a97899",
  "#969aa5",
];
const dims = {
  group: tr("分组"),
  category: tr("分类"),
  status: tr("状态"),
  date: tr("日期"),
  origin: tr("来源"),
};
type Dim = keyof typeof dims;
function tintFor(row: Row, key: Dim) {
  return key === "date" || key === "origin" ? undefined : row.tints?.[key]?.[0];
}
function metric(
  method: Tile["method"],
  rows: Row[],
  today: string,
  count: number,
) {
  const done = rows.filter((r) => r.done).length;
  switch (method) {
    case "notes":
      return count;
    case "groups":
    case "categories":
      return new Set(
        rows
          .map((r) => (method === "groups" ? r.group : r.category))
          .filter(Boolean),
      ).size;
    case "today":
      return rows.filter((r) => !r.done && r.date === today).length;
    case "late":
      return rows.filter((r) => !r.done && r.date && r.date < today).length;
    case "month":
      return rows.filter((r) => r.date.startsWith(today.slice(0, 7))).length;
    case "done":
      return done;
    case "rate":
      return (rows.length ? Math.round((done * 100) / rows.length) : 0) + "%";
    case "avg":
    case "sum": {
      const values = rows
        .map((r) => r.value)
        .filter((x) => x && Number.isFinite(+x));
      return +(
        values.reduce((s, x) => s + Number(x), 0) /
        (method === "avg" ? values.length || 1 : 1)
      ).toFixed(2);
    }
    default:
      return rows.length;
  }
}
function Calendar({
  today,
  rows,
  choose,
  day,
}: {
  today: string;
  rows: Row[];
  choose: (d: string) => void;
  day?: string;
}) {
  const [delta, move] = useState(0),
    d = new Date(today + "T12:00:00");
  d.setDate(1);
  d.setMonth(d.getMonth() + delta);
  const offset = (d.getDay() + 6) % 7;
  return (
    <>
      <div className="wb-line">
        <button onClick={() => move(delta - 1)}>‹</button>
        <button onClick={() => move(0)}>
          {d.toLocaleDateString(document.documentElement.lang, {
            year: "numeric",
            month: "long",
          })}
        </button>
        <button onClick={() => move(delta + 1)}>›</button>
      </div>
      <div className="wb-days">
        {Array.from(tr("一二三四五六日")).map((n, i) => (
          <small key={i}>{n}</small>
        ))}
        {Array.from({ length: 42 }, (_, i) => {
          const x = new Date(d);
          x.setDate(i + 1 - offset);
          const key = dateKey(x),
            matches = rows.filter((r) => r.date === key);
          return x.getMonth() === d.getMonth() ? (
            <button
              key={i}
              aria-pressed={key === (day || today)}
              title={matches.map((r) => r.title).join("、")}
              onClick={() => choose(key)}
            >
              {x.getDate()}
              {matches.length > 0 && <sup>•</sup>}
            </button>
          ) : (
            <span key={i} />
          );
        })}
      </div>
    </>
  );
}
type Props = {
  board: Board;
  rows: Row[];
  notes?: number;
  open?: (r: Row) => void;
  toggle?: (r: Row) => void;
  extra?: (t: Tile) => ReactNode;
  edit?: (t: Tile) => ReactNode;
  move?: (id: string, target: string) => void;
  resize?: (t: Tile, w: number, h: number) => void;
};
export default function BoardCanvas({
  board,
  rows,
  notes = 0,
  open,
  toggle,
  extra,
  edit,
  move,
  resize,
}: Props) {
  const [filters, set] = useState<Partial<Record<Dim, string>>>({}),
    [query, search] = useState(""),
    [focus, pick] = useState(""),
    [full, expand] = useState(""),
    [period, tab] = useState(tr("全部")),
    [limit, more] = useState(40),
    [now, clock] = useState(() => new Date());
  useEffect(() => {
    const tick = setInterval(() => clock(new Date()), 60000);
    const esc = (e: KeyboardEvent) => {
      if (
        e.key === "Escape" &&
        !e.defaultPrevented &&
        !document.querySelector(".wb-options[data-open]")
      )
        expand("");
    };
    window.addEventListener("keydown", esc);
    return () => {
      clearInterval(tick);
      window.removeEventListener("keydown", esc);
    };
  }, []);
  const today = dateKey(now),
    end = new Date(now);
  end.setDate(end.getDate() + 6 - ((end.getDay() + 6) % 7));
  const [owners, origin] = useState<Record<string, string>>({});
  const [measure, measureBy] = useState<Tile>();
  const rules = useMemo(
    () =>
      routing(
        board.linkage,
        board.tiles.map((t) => ({ id: t.id, table: "board", kind: t.type })),
      ),
    [board],
  );
  const keyOf = (r: Row) => r.point?.id ?? r.table + ":" + r.id;
  const selected = rows.find((r) => keyOf(r) === focus);
  const root = useRef<HTMLDivElement>(null);
  function signal(source: string, dim: string) {
    origin((prev) => ({ ...prev, [dim]: source }));
    const rule = rules.find(
      (r) =>
        r.source === source &&
        (r.action === "navigate" ||
          (board.linkage?.mode === "custom" && r.scroll)),
    );
    if (rule)
      requestAnimationFrame(() =>
        root.current
          ?.querySelector('[data-tile="' + CSS.escape(rule.target) + '"]')
          ?.scrollIntoView({ block: "nearest" }),
      );
  }
  function draw(t: Tile) {
    function route(source?: string) {
      return rules.find((r) => r.source === source && r.target === t.id);
    }
    const accepts = (source?: string) =>
      source === t.id ||
      (!!route(source) && route(source)?.action !== "navigate");
    const choose = (k: Dim, v: string) => {
      signal(t.id, k);
      set({ ...filters, [k]: filters[k] === v ? "" : v });
      pick("");
    };
    const focusRule = route(owners.focus);
    const active = accepts(owners.focus) ? selected : undefined;
    const visible = rows.filter(
      (r) =>
        (!active || focusRule?.action !== "filter" || r === active) &&
        (!measure ||
          measure.id === t.id ||
          !accepts(measure.id) ||
          metric(measure.method, [r], today, notes) === 1) &&
        Object.entries(filters).every(
          ([k, v]) => !v || !accepts(owners[k]) || r[k as Dim] === v,
        ) &&
        (!query ||
          !accepts(owners.query) ||
          [r.title, r.group, r.category, r.point?.address]
            .join(" ")
            .toLowerCase()
            .includes(query.toLowerCase())),
    );
    const places = visible
      .flatMap((r) => (r.point ? [r.point] : []))
      .slice(0, 1000);
    const by = t.by ?? "group";
    switch (t.type) {
      case "metric":
        return (
          <button
            type="button"
            disabled={
              !["late", "today", "month", "done"].includes(t.method ?? "") ||
              !rules.some((r) => r.source === t.id)
            }
            aria-pressed={measure?.id === t.id}
            onClick={() => {
              signal(t.id, "metric");
              measureBy(measure?.id === t.id ? undefined : t);
            }}
            className="wb-num"
            style={{ color: t.method === "late" ? "#cc5545" : undefined }}
          >
            {metric(t.method, visible, today, notes).toLocaleString()}
          </button>
        );
      case "text":
        return <div style={{ whiteSpace: "pre-wrap" }}>{t.body}</div>;
      case "filter":
        return (
          <div className="wb-tools">
            <input
              placeholder={tr("搜索记录")}
              value={query}
              onChange={(e) => {
                signal(t.id, "query");
                search(e.target.value);
              }}
            />
            {(Object.keys(dims) as Dim[]).map((k) => {
              const opts = new Map(
                rows.filter((r) => r[k]).map((r) => [r[k], tintFor(r, k)]),
              );
              return !opts.size ||
                (k === "origin" && opts.size === 1) ? null : (
                <BoardSelect
                  key={k}
                  label={dims[k]}
                  value={filters[k] || ""}
                  change={(v) => choose(k, v)}
                  options={[
                    { value: "", label: dims[k] + " " + tr("· 全部") },
                    ...[...opts.keys()]
                      .sort()
                      .map((x) => ({ value: x, label: x, tint: opts.get(x) })),
                  ]}
                />
              );
            })}
          </div>
        );
      case "calendar":
        return (
          <Calendar
            today={today}
            rows={visible}
            day={filters.date}
            choose={(d) => choose("date", d)}
          />
        );
      case "map":
        return (
          <div className="published-map">
            {visible.filter((r) => r.point).length > 1000 &&
              tr("仅展示前 1000 个地点")}
            <SharedMap
              categoryPicker={(categories, value, change) => (
                <BoardSelect
                  label={tr("分类")}
                  value={value}
                  change={change}
                  options={[
                    { value: "", label: tr("全部分类") },
                    ...categories.map((c) => ({ value: c, label: c })),
                  ]}
                />
              )}
              focus={active?.point?.id}
              onPick={(p) => {
                signal(t.id, "focus");
                pick(p.id);
              }}
              onClear={() => pick("")}
              data={{
                places,
                title: t.title,
                options: {
                  navigation: board.navigation,
                  download: board.download,
                },
                style: { cluster: true },
              }}
            />
          </div>
        );
      case "tasks":
      case "timeline":
      case "list": {
        const list = visible.filter(
          (r) =>
            t.type !== "tasks" ||
            period === tr("全部") ||
            (!r.done &&
              (period === tr("今天")
                ? r.date === today
                : r.date >= today && r.date <= dateKey(end))),
        );
        if (t.type === "timeline")
          list.sort((a, b) => a.date.localeCompare(b.date));
        return (
          <>
            {t.type === "tasks" && (
              <div className="wb-tools">
                {[tr("今天"), tr("本周"), tr("全部")].map((k) => (
                  <button
                    key={k}
                    aria-pressed={period === k}
                    onClick={() => tab(k)}
                  >
                    {k}
                  </button>
                ))}
              </div>
            )}
            {list.slice(0, limit).map((r) => (
              <div
                key={r.table + ":" + r.id}
                className={"wb-line " + (r === active ? "wb-active" : "")}
              >
                {t.type === "tasks" && toggle && r.canToggle && (
                  <input
                    type="checkbox"
                    aria-label={r.title}
                    checked={r.done}
                    onChange={() => toggle(r)}
                  />
                )}
                {t.type === "timeline" && <small>{r.date}</small>}
                <button
                  className="wb-link"
                  onClick={() => {
                    if (
                      r.point ||
                      (board.linkage?.mode === "custom" &&
                        rules.some((r) => r.source === t.id))
                    ) {
                      signal(t.id, "focus");
                      pick(keyOf(r));
                    } else open?.(r);
                  }}
                >
                  {r.title || tr("未命名")}
                </button>
                <small>
                  {(
                    [
                      t.type === "tasks" ? "origin" : "group",
                      "category",
                      "value",
                      "status",
                      "date",
                    ] as const
                  )
                    .filter(
                      (k) => r[k] && !(k === "date" && t.type === "timeline"),
                    )
                    .map((k, i) => (
                      <span key={k}>
                        {i > 0 && " · "}
                        <OptionValue
                          value={r[k]}
                          status={r.statusKeys?.includes(k)}
                          colors={
                            k === "status" || k === "group" || k === "category"
                              ? r.tints?.[k]
                              : undefined
                          }
                        />
                      </span>
                    ))}
                </small>
                {open && r.point && (
                  <button onClick={() => open(r)}>{tr("详情")}</button>
                )}
              </div>
            ))}
            {!list.length && <small>{tr("暂无匹配记录")}</small>}
            {list.length > limit && (
              <button onClick={() => more(limit + 40)}>{tr("显示更多")}</button>
            )}
          </>
        );
      }
      case "rank":
      case "bar":
      case "pie":
      case "line":
      case "pivot": {
        const groups = new Map<string, Row[]>();
        for (const r of visible) {
          const k = r[by];
          if (!k) continue;
          if (!groups.has(k)) groups.set(k, []);
          groups.get(k)!.push(r);
        }
        const values = Array.from(groups, ([key, rs]) => ({
          key,
          n: Number.parseFloat(String(metric(t.method, rs, today, notes))) || 0,
          rs,
        })).sort((a, b) =>
          t.type === "line" ? a.key.localeCompare(b.key) : b.n - a.n,
        );
        if (!values.length) return <small>{tr("暂无分组数据")}</small>;
        const max = Math.max(1, ...values.map((v) => Math.abs(v.n))),
          total = values.reduce((s, v) => s + Math.abs(v.n), 0);
        let pos = 0;
        const groupColor = (i: number) => tintFor(values[i].rs[0], by);
        const stops = values.map(({ n }, i) => {
          const from = pos;
          pos += (100 * Math.abs(n)) / (total || 1);
          return (
            (groupColor(i) ?? palette[i % 6]) + " " + from + "% " + pos + "%"
          );
        });
        const other = by === "category" ? "group" : "category",
          cols = [...new Set(visible.map((r) => r[other]))];
        if (t.type === "pivot")
          return (
            <table>
              <thead>
                <tr>
                  <th>{dims[by]}</th>
                  {cols.map((c) => (
                    <th key={c}>{c || tr("未填")}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {values.map((v) => (
                  <tr key={v.key}>
                    <td>
                      <button onClick={() => choose(by, v.key)}>{v.key}</button>
                    </td>
                    {cols.map((c) => (
                      <td key={c}>
                        {metric(
                          t.method,
                          v.rs.filter((r) => r[other] === c),
                          today,
                          notes,
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          );
        return (
          <>
            {t.type === "pie" && (
              <div
                className="wb-donut"
                style={{
                  background: "conic-gradient(" + stops.join(",") + ")",
                }}
              />
            )}
            {t.type === "line" && (
              <svg viewBox="0 0 300 85" height="90" width="100%">
                {values.length === 1 && (
                  <circle
                    cx={150}
                    cy={42 - (40 * values[0].n) / max}
                    r={3}
                    fill="var(--blue)"
                  />
                )}
                <polyline
                  fill="none"
                  stroke="var(--blue)"
                  strokeWidth="2"
                  points={values
                    .map((v, i) =>
                      [
                        (i * 295) / Math.max(values.length - 1, 1) + 2,
                        42 - (40 * v.n) / max,
                      ].join(","),
                    )
                    .join(" ")}
                />
              </svg>
            )}
            {values.map(({ key, n }, i) => (
              <button
                className="wb-line"
                key={key}
                onClick={() => choose(by, key)}
              >
                {key}
                <span style={{ flex: 1 }}>
                  <i
                    style={{
                      display: "block",
                      borderRadius: 4,
                      height: 7,
                      background:
                        groupColor(i) ??
                        (t.type === "pie" ? palette[i % 6] : "var(--blue)"),
                      width: (100 * Math.abs(n)) / max + "%",
                    }}
                  />
                </span>
                {n}
              </button>
            ))}
          </>
        );
      }
      default:
        return extra?.(t);
    }
  }
  return (
    <>
      {(query || measure || Object.values(filters).some(Boolean)) && (
        <div className="wb-tools">
          <button
            onClick={() => {
              measureBy(undefined);
              set({});
              search("");
            }}
          >
            {tr("清除筛选 ·") + " "}
            {measure?.title}{" "}
            {Object.values(filters).filter(Boolean).join(" / ")} {query} ×
          </button>
        </div>
      )}
      {selected && board.details !== false && (
        <div className="wb-tools">
          <b>{selected.title}</b>
          {selected.point?.address} {selected.point?.note}
          {open && (
            <button onClick={() => open(selected)}>{tr("打开记录")}</button>
          )}
          <button onClick={() => pick("")}>×</button>
        </div>
      )}
      <div ref={root} className={"wb-grid" + (edit ? " editing" : "")}>
        {board.tiles.map((t, i) =>
          t.hidden && !edit ? null : (
            <article
              data-tile={t.id}
              key={t.id}
              className={
                "wb-tile " +
                (full === t.id ? "wb-full" : "") +
                (t.hidden ? " wb-hidden" : "")
              }
              style={
                {
                  gridColumn: "span " + t.w,
                  gridRow: "span " + t.h,
                  "--order": t.mobile ?? i,
                } as CSSProperties
              }
              onDragOver={(e) => {
                if (move) e.preventDefault();
              }}
              onDrop={(e) => {
                e.preventDefault();
                move?.(e.dataTransfer.getData("application/luma-tile"), t.id);
              }}
            >
              <div
                className="wb-head"
                draggable={!!move}
                onDragStart={(e) =>
                  e.dataTransfer.setData("application/luma-tile", t.id)
                }
              >
                <b>
                  {edit ? (
                    <GripVertical size={15} style={{ display: "inline" }} />
                  ) : null}
                  {t.title}
                </b>
                {edit ? (
                  edit(t)
                ) : (
                  <button
                    aria-label={tr("全屏") + " " + t.title}
                    onClick={() => expand(full === t.id ? "" : t.id)}
                  >
                    {full === t.id ? (
                      <Minimize2 size={15} />
                    ) : (
                      <Maximize2 size={15} />
                    )}
                  </button>
                )}
              </div>
              <ScrollArea
                rootClassName="wb-scroll"
                horizontal
                className="wb-body"
              >
                {draw(t)}
              </ScrollArea>
              {resize && (
                <button
                  className="wb-grip"
                  aria-label={tr("调整组件尺寸")}
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    const grip = e.currentTarget,
                      el = grip.parentElement!,
                      x = e.clientX,
                      y = e.clientY,
                      unit = (el.parentElement!.clientWidth + 14) / 12;
                    let w = t.w,
                      h = t.h;
                    e.currentTarget.onpointermove = (p) => {
                      w = Math.min(
                        12,
                        Math.max(2, t.w + Math.round((p.clientX - x) / unit)),
                      );
                      h = Math.min(
                        24,
                        Math.max(2, t.h + Math.round((p.clientY - y) / 60)),
                      );
                      el.style.gridColumn = "span " + w;
                      el.style.gridRow = "span " + h;
                    };
                    e.currentTarget.onlostpointercapture = () => {
                      grip.onpointermove = null;
                      grip.onlostpointercapture = null;
                      if (w !== t.w || h !== t.h) resize(t, w, h);
                    };
                  }}
                >
                  ◢
                </button>
              )}
            </article>
          ),
        )}
      </div>
    </>
  );
}
