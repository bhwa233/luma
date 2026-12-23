import { FieldSelect } from "./BoardSelect";
import { useState, useId, useMemo, useRef } from "react";
import {
  calendar,
  changeSchedule,
  dayNumber,
  defaultSchedule,
  hierarchy,
  initialFields,
  isoDay,
  scheduleRows,
  treeRows,
  type Scheduled,
  type Schedule,
  type SheetResource,
  type TableView,
  type Field,
  type TaskEdit,
} from "@luma/contracts";
import { Settings, TaskDialog } from "./ScheduleSettings";
import { Button } from "./ui/button";
import { tr } from "./i18n";
import { localDay } from "./field-values";
import { ChevronDown, ChevronRight, ChevronLeft } from "lucide-react";
const zooms = { day: 42, week: 19, month: 7, quarter: 3 };
const colors = [
  "#3669b9",
  "#1b827a",
  "#a35528",
  "#8556ad",
  "#b04567",
  "#507c30",
];
function colorFor(text: string) {
  let n = 0;
  for (const c of text) n = (31 * n + c.charCodeAt(0)) >>> 0;
  return colors[n % colors.length];
}
type Drag = {
  id: string;
  start: string;
  end: string;
  x: number;
  mode: "move" | "start" | "end";
  delta: number;
};
export default function Timeline({
  table,
  view,
  primary,
  rows,
  open,
  save,
  saveView,
  embedded,
}: {
  table: SheetResource;
  view: TableView;
  primary: Field;
  rows: Record<string, string>[];
  open: (id: string) => void;
  save: (t: SheetResource, label: string) => void;
  saveView: (v: TableView) => void;
  embedded: boolean;
}) {
  const [config, configure] = useState(false),
    [task, edit] = useState<string>(),
    [error, warn] = useState("");
  const [collapsed, fold] = useState(new Set<string>());
  const [drag, move] = useState<Drag>();
  const [offset, pan] = useState<number>();
  const [scale, resize] = useState<Schedule["zoom"]>();
  const viewport = useRef<HTMLDivElement>(null);
  const marker = useId().replace(/:/g, "");
  const fields = table.fields ?? initialFields;
  const settings = useMemo(
    () => view.schedule ?? defaultSchedule(fields),
    [view, fields],
  );
  const all = useMemo(
    () => (settings ? scheduleRows(table.rows, settings) : []),
    [settings, table.rows],
  );
  const locked = view.readOnly || view.locked || embedded;
  if (!settings) return <p>{tr("请先添加日期字段")}</p>;
  const s = settings;
  const gantt = view.layout === "gantt";
  const selected = all.find((t) => t.id === task);
  const tasks = new Map(all.map((t) => [t.id, t]));
  const { byId } = hierarchy(table.rows);
  const labels = new Map(rows.map((r) => [r.id, r]));
  const title = (id: string) =>
    labels.get(id)?.[primary.id] ||
    byId.get(id)?.cells[primary.id] ||
    tr("未命名记录");
  const visible = treeRows(
    table.rows,
    rows.flatMap((r) => byId.get(r.id) ?? []),
    collapsed,
  ).map((r) => tasks.get(r.id)!);
  const today = dayNumber(localDay(new Date()));
  const dates = visible
    .flatMap((t) =>
      t.start && t.end ? [dayNumber(t.start), dayNumber(t.end)] : [],
    )
    .filter(Number.isFinite);
  const first = dates.length ? dates.reduce((a, b) => Math.min(a, b)) : today;
  const last = dates.length ? dates.reduce((a, b) => Math.max(a, b)) : today;
  const zoom = scale ?? s.zoom ?? "day",
    px = zooms[zoom];
  const start = offset ?? first - 2;
  const days = Math.min(1500, Math.max(Math.ceil(1000 / px), last - start + 6));
  const width = days * px,
    height = 46;
  const cal = calendar(s);
  const boxes = new Map<
    string,
    { x: number; w: number; y: number; start: string; end: string }
  >();
  visible.forEach((t, i) => {
    if (!t.start || !t.end) return;
    const a = drag?.id === t.id ? drag.start : t.start,
      b = drag?.id === t.id ? drag.end : t.end;
    const x = (dayNumber(a) - start) * px,
      w = (dayNumber(b) - dayNumber(a) + 1) * px;
    if (x + w > 0 && x < width)
      boxes.set(t.id, { x, w, y: i * height + height / 2, start: a, end: b });
  });
  function commit(settings: Schedule, value?: TaskEdit) {
    const result = changeSchedule(table, view, settings, value);
    save(result.table, tr(value ? "安排任务" : "排期设置"));
    edit(undefined);
    configure(false);
    warn("");
  }
  function jump(n: number) {
    pan(n);
    if (viewport.current) viewport.current.scrollLeft = 0;
  }
  const ticks = Array.from({ length: days }, (_, i) => start + i);
  const edges = visible.flatMap((t) => {
    const to = boxes.get(t.id);
    if (!to) return [];
    return t.predecessors.flatMap((id) => {
      const from = boxes.get(id);
      if (!from) return [];
      const x = from.x + from.w,
        y = from.y,
        ex = to.x,
        ey = to.y;
      const mid = ey > y ? y + height / 2 : y - height / 2;
      return [
        <path
          key={id + "-" + t.id}
          d={`M${x} ${y} H${x + 7} V${mid} H${ex - 9} V${ey} H${ex - 1}`}
          stroke={from.end >= to.start ? "#c55345" : "currentColor"}
          strokeWidth={1.5}
          fill="none"
          markerEnd={"url(#" + marker + ")"}
        />,
      ];
    });
  });
  return (
    <section className="schedule-board min-w-0 w-full text-sm">
      <div className="flex flex-wrap gap-1 py-2 items-center">
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={tr("上一时段")}
          onClick={() => jump(start - Math.ceil(650 / px))}
        >
          <ChevronLeft />
        </Button>
        <Button size="sm" variant="outline" onClick={() => jump(today - 2)}>
          {tr("今天")}
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={tr("下一时段")}
          onClick={() => jump(start + Math.ceil(650 / px))}
        >
          <ChevronRight />
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            pan(undefined);
            if (viewport.current) viewport.current.scrollLeft = 0;
          }}
        >
          {tr("项目起点")}
        </Button>
        <FieldSelect
          aria-label={tr("时间缩放")}
          value={zoom}
          className="border rounded-lg p-1"
          change={(nextValue) => {
            const v = nextValue as keyof typeof zooms;
            resize(v);
            if (!locked) saveView({ ...view, schedule: { ...s, zoom: v } });
          }}
        >
          {Object.keys(zooms).map((v, i) => (
            <option value={v} key={v}>
              {tr(["日", "周", "月", "季度"][i])}
            </option>
          ))}
        </FieldSelect>
        {!locked && (
          <>
            <Button variant="outline" size="sm" onClick={() => configure(true)}>
              {tr("排期设置")}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={s.cascade === false}
              onClick={() => {
                try {
                  commit(s);
                } catch (err) {
                  warn(tr((err as Error).message));
                }
              }}
            >
              {tr("按依赖顺延")}
            </Button>
          </>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      <div
        ref={viewport}
        className="overflow-auto max-h-[68vh] border rounded-lg relative isolate"
      >
        <div style={{ width: width + 222 }}>
          <div className="sticky top-0 z-30 flex h-11 bg-background border-b">
            <strong
              className="sticky left-0 z-10 bg-background p-3 border-r"
              style={{ width: 222 }}
            >
              {primary.title} · {visible.length}
            </strong>
            <div className="relative overflow-hidden flex-1">
              {ticks.map((n, i) => {
                const d = isoDay(n),
                  week = (n + 4) % 7 === 1;
                if (
                  i !== 0 &&
                  (zoom === "week"
                    ? !week
                    : zoom === "month"
                      ? !d.endsWith("-01")
                      : zoom === "quarter"
                        ? !(
                            d.endsWith("-01") && Number(d.slice(5, 7)) % 3 === 1
                          )
                        : false)
                )
                  return null;
                return (
                  <span
                    key={n}
                    className="absolute border-l text-xs pl-1 h-full pt-1 whitespace-nowrap"
                    style={{ left: i * px }}
                  >
                    {zoom === "day" ? (
                      <>
                        {d.slice(5, 7)}
                        <br />
                        <b>{d.slice(-2)}</b>
                      </>
                    ) : zoom === "week" ? (
                      d
                    ) : (
                      d.slice(0, 7)
                    )}
                  </span>
                );
              })}
            </div>
          </div>
          <div className="relative" style={{ height: visible.length * height }}>
            <div
              className="absolute inset-y-0 overflow-hidden"
              style={{ left: 222, width }}
            >
              {ticks.map((n, i) =>
                n === today || !cal.work(n) || zoom === "day" ? (
                  <span
                    key={n}
                    className={
                      "absolute h-full border-r " +
                      (n === today
                        ? "bg-blue-500/15 border-blue-500"
                        : !cal.work(n)
                          ? "bg-muted/70"
                          : "border-border/50")
                    }
                    style={{ left: i * px, width: px }}
                  />
                ) : null,
              )}
              {gantt && (
                <svg
                  data-dependencies=""
                  style={{ width, height: height * visible.length }}
                  width={width}
                  height={height * visible.length}
                  className="absolute pointer-events-none text-muted-foreground"
                >
                  <defs>
                    <marker
                      id={marker}
                      markerWidth="5"
                      markerHeight="5"
                      refX="5"
                      refY="2.5"
                      orient="auto"
                    >
                      <path d="M0 0 L5 2.5 L0 5Z" fill="currentColor" />
                    </marker>
                  </defs>
                  {edges}
                </svg>
              )}
            </div>
            {visible.map((t) => {
              const box = boxes.get(t.id),
                group = s.colorField
                  ? (labels.get(t.id)?.[s.colorField] ?? "")
                  : "";
              const color = t.color ?? colorFor(group);
              return (
                <div
                  className="flex relative border-b items-center"
                  key={t.id}
                  style={{ height }}
                >
                  <div
                    className="sticky left-0 z-20 bg-background flex gap-1 items-center h-full border-r px-2"
                    style={{
                      width: 222,
                      paddingLeft: 8 + Math.min(5, t.depth) * 12,
                    }}
                  >
                    {t.parent && (
                      <Button
                        size="icon-xs"
                        variant="ghost"
                        aria-label={tr("折叠子任务") + " " + title(t.id)}
                        aria-expanded={!collapsed.has(t.id)}
                        onClick={() => {
                          const list = new Set(collapsed);
                          if (!list.delete(t.id)) list.add(t.id);
                          fold(list);
                        }}
                      >
                        {collapsed.has(t.id) ? (
                          <ChevronRight />
                        ) : (
                          <ChevronDown />
                        )}
                      </Button>
                    )}
                    <button
                      type="button"
                      className="truncate text-left flex-1 min-w-0 hover:underline"
                      onClick={() => open(t.id)}
                      title={title(t.id)}
                    >
                      {title(t.id)}
                    </button>
                    <button
                      type="button"
                      className="text-xs tabular-nums text-muted-foreground hover:underline"
                      disabled={!!locked || t.parent}
                      aria-label={tr("安排任务") + " " + title(t.id)}
                      onClick={() => edit(t.id)}
                    >
                      {t.end ? Math.round(t.progress) + "%" : tr("未排期")}
                    </button>
                  </div>
                  <div className="relative flex-1 h-full overflow-hidden">
                    {box && (
                      <button
                        type="button"
                        aria-label={
                          title(t.id) + " " + box.start + " " + box.end
                        }
                        data-task={t.id}
                        title={
                          title(t.id) +
                          " · " +
                          box.start +
                          " — " +
                          box.end +
                          " · " +
                          Math.round(t.progress) +
                          "%"
                        }
                        className="absolute top-1/2 -translate-y-1/2 rounded-md touch-none select-none text-white text-xs"
                        style={{
                          left: t.milestone ? box.x + px / 2 - 8 : box.x,
                          width: t.milestone ? 16 : Math.max(8, box.w),
                          height: t.parent ? 10 : t.milestone ? 16 : 26,
                          background: color,
                          transform: t.milestone ? "rotate(45deg)" : undefined,
                          cursor: locked || t.parent ? "pointer" : "grab",
                        }}
                        onClick={(e) => {
                          if (e.detail === 0) {
                            if (locked || t.parent) open(t.id);
                            else edit(t.id);
                          }
                        }}
                        onPointerDown={(e) => {
                          if (e.button !== 0) return;
                          e.currentTarget.setPointerCapture(e.pointerId);
                          const target = (e.target as HTMLElement).dataset.edge;
                          move({
                            id: t.id,
                            start: box.start,
                            end: box.end,
                            x: e.clientX,
                            mode:
                              target === "start"
                                ? "start"
                                : target === "end"
                                  ? "end"
                                  : "move",
                            delta: 0,
                          });
                        }}
                        onPointerMove={(e) => {
                          if (
                            locked ||
                            t.parent ||
                            !drag ||
                            drag.id !== t.id ||
                            !t.start ||
                            !t.end ||
                            !e.currentTarget.hasPointerCapture(e.pointerId)
                          )
                            return;
                          const delta = Math.round((e.clientX - drag.x) / px);
                          const a = dayNumber(t.start),
                            b = dayNumber(t.end);
                          const from =
                            drag.mode === "end"
                              ? a
                              : Math.min(
                                  a + delta,
                                  drag.mode === "move" ? Infinity : b,
                                );
                          const to =
                            drag.mode === "start"
                              ? b
                              : Math.max(
                                  b + delta,
                                  drag.mode === "move" ? -Infinity : a,
                                );
                          move({
                            ...drag,
                            delta,
                            start: isoDay(from),
                            end: isoDay(to),
                          });
                        }}
                        onPointerCancel={() => move(undefined)}
                        onPointerUp={(e) => {
                          if (!drag || t.id !== drag.id) return;
                          move(undefined);
                          if (locked || t.parent) return open(t.id);
                          if (!drag.delta) return edit(t.id);
                          try {
                            commit(s, {
                              id: t.id,
                              start: drag.start,
                              end: drag.end,
                            });
                          } catch (err) {
                            warn(tr((err as Error).message));
                          }
                        }}
                      >
                        {!t.milestone && (
                          <>
                            <span
                              className="absolute inset-y-0 left-0 rounded-md bg-black/25"
                              style={{ width: t.progress + "%" }}
                            />
                            {box.w > 70 && !t.parent && (
                              <span className="absolute inset-x-2 top-1 truncate">
                                {title(t.id)}
                              </span>
                            )}
                            {!locked && !t.parent && box.w >= 24 && (
                              <>
                                <span
                                  data-edge="start"
                                  className="absolute left-0 top-0 w-2 h-full cursor-ew-resize"
                                />
                                <span
                                  data-edge="end"
                                  className="absolute right-0 top-0 w-2 h-full cursor-ew-resize"
                                />
                              </>
                            )}
                          </>
                        )}
                      </button>
                    )}
                    {drag?.id === t.id && box && (
                      <span
                        className="pointer-events-none absolute top-0 text-xs bg-background shadow rounded px-2"
                        style={{ left: Math.max(0, box.x + box.w + 5) }}
                      >
                        {drag.start} — {drag.end}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      {config && (
        <Settings
          settings={s}
          fields={fields}
          close={() => configure(false)}
          save={(next) => commit(next)}
        />
      )}
      {selected && (
        <TaskDialog
          task={selected}
          title={title}
          all={all}
          close={() => edit(undefined)}
          save={(value) => commit(s, value)}
        />
      )}
    </section>
  );
}
