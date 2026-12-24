import {
  forwardRef,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  Gantt,
  TYPES,
  type GanttConstructorOptions,
} from "@visactor/vtable-gantt";
import { ExportGanttPlugin } from "@visactor/vtable-plugins";
import {
  calendar,
  isoDay,
  dayNumber,
  type Scheduled,
  type Schedule,
  type TaskEdit,
} from "@luma/contracts";
import { tr } from "./i18n";
import { localDay } from "./field-values";
import { gridTheme } from "./grid-theme";

type Task = Scheduled & { title: string; color: string; collapsed: boolean };
type Props = {
  tasks: Task[];
  primary: string;
  settings: Schedule;
  gantt: boolean;
  locked: boolean;
  start: number;
  days: number;
  px: number;
  today: number;
  zoom: NonNullable<Schedule["zoom"]>;
  open: (id: string) => void;
  edit: (id: string) => void;
  toggle: (id: string) => void;
  change: (v: TaskEdit) => void;
};
export type ScheduleHandle = {
  reset: () => void;
  exportPng: (title: string) => Promise<void>;
};

// Parse calendar days in local time. ISO date-only strings parse as UTC in JS.
function localDate(value: string) {
  return value.replaceAll("-", "/");
}

function options(
  el: HTMLElement,
  p: Props,
  compact: boolean,
  plugin: ExportGanttPlugin,
): GanttConstructorOptions {
  const { start, days, px, today, zoom, locked, tasks, primary } = p;
  const style = getComputedStyle(el);
  const color = (key: string) => style.getPropertyValue("--" + key).trim();
  const paper = color("paper"),
    ink = color("ink"),
    bar = color("bar"),
    accent = color("blue");
  const line = { lineColor: color("line"), lineWidth: 1 };
  const work = calendar(p.settings);
  const tree = tasks.some((t) => t.parent);
  const width = compact ? 150 : 222;
  const taskMap = new Map(tasks.map((t) => [t.id, t]));
  const links: TYPES.ITaskLink[] = p.gantt
    ? tasks.flatMap((t) =>
        t.predecessors.flatMap((id) => {
          const from = taskMap.get(id);
          if (!from?.end || !t.start) return [];
          return [
            {
              type: TYPES.DependencyType.FinishToStart,
              linkedFromTaskKey: id,
              linkedToTaskKey: t.id,
              linkLineStyle: {
                lineColor: from.end >= t.start ? "#c55345" : accent,
                lineWidth: 1.5,
              },
            },
          ];
        }),
      )
    : [];
  const progressWidth = compact ? 48 : 62;
  const scale: TYPES.ITimelineScale = {
    unit: zoom,
    step: 1,
    startOfWeek: "monday",
    rowHeight: 44,
    format: ({ startDate }) => {
      const d = localDay(startDate);
      return zoom === "day"
        ? String(+d.slice(5, 7)) + "/" + String(+d.slice(8))
        : zoom === "week"
          ? d.slice(5)
          : zoom === "month"
            ? d.slice(0, 7)
            : d.slice(0, 4) + " Q" + (1 + Math.floor(startDate.getMonth() / 3));
    },
    style: { fontSize: 12, color: ink, textAlign: "center" },
  };
  return {
    plugins: [plugin],
    // Gantt edits its records in place. Never pass shared rows to the renderer.
    records: tasks.map((t) => ({
      id: t.id,
      name: t.title,
      start: t.start && localDate(t.start),
      barLabel:
        t.start &&
        t.end &&
        (dayNumber(t.end) - dayNumber(t.start) + 1) * px >= 70 &&
        !t.parent
          ? t.title
          : "",
      end: t.end && localDate(t.end),
      progress: t.progress,
      summary: t.parent,
      type: t.milestone ? "milestone" : "task",
      color: t.color,
      tree: t.parent ? (t.collapsed ? "▸" : "▾") : "",
      level: t.depth,
      status: t.end ? Math.round(t.progress) + "%" : tr("未排期"),
    })),
    taskKeyField: "id",
    dateFormat: "yyyy/mm/dd",
    minDate: localDate(isoDay(start)),
    maxDate: localDate(isoDay(start + days - 1)),
    pixelRatio: window.devicePixelRatio,
    rowHeight: 46,
    headerRowHeight: 44,
    overscrollBehavior: "auto",
    underlayBackgroundColor: paper,
    taskListTable: {
      tableWidth: width,
      theme: gridTheme(el),
      resize: { columnResizeMode: "none" },
      select: { disableSelect: true },
      columns: [
        ...(tree
          ? [
              {
                field: "tree",
                title: "",
                width: 24,
                style: { padding: 4, cursor: "pointer" },
              },
            ]
          : []),
        {
          field: "name",
          title: primary + " · " + tasks.length,
          width: width - progressWidth - (tree ? 24 : 0),
          style: ({ row }) => ({
            fontSize: 13,
            padding: [
              0,
              5,
              0,
              7 + Math.min(5, tasks[row - 1]?.depth ?? 0) * 10,
            ],
            cursor: "pointer",
          }),
        },
        {
          field: "status",
          title: tr("进度"),
          width: progressWidth,
          headerStyle: { padding: 3, textAlign: "center" },
          style: {
            fontSize: 12,
            padding: [0, 3, 0, 3],
            textAlign: "center",
            cursor: locked ? "default" : "pointer",
          },
        },
      ],
    },
    timelineHeader: {
      backgroundColor: bar,
      colWidth: px,
      verticalLine: line,
      horizontalLine: line,
      scales:
        zoom === "day"
          ? [scale]
          : [scale, { unit: "day", step: 1, visible: false }],
    },
    taskBar: {
      startDateField: "start",
      endDateField: "end",
      progressField: "progress",
      labelText: "{barLabel}",
      labelTextStyle: {
        color: "#fff",
        fontSize: 12,
        textOverflow: "ellipsis",
        padding: [0, 6],
      },
      barStyle: ({ taskRecord: r }) => ({
        barColor: r.color + "a8",
        completedBarColor: r.color,
        width: r.summary ? 10 : 26,
        cornerRadius: 4,
      }),
      milestoneStyle: { fillColor: accent, width: 15 },
      moveable: ({ taskRecord: r }) => !locked && !r.summary,
      resizable: ({ taskRecord: r }) =>
        !locked && !r.summary && r.type !== "milestone",
      dragOrder: false,
      moveToExtendDateRange: false,
      progressAdjustable: false,
      scheduleCreatable: false,
      selectable: false,
    },
    dependency: {
      links,
      linkCreatable: false,
      linkSelectable: false,
      linkDeletable: false,
      linkLineStyle: { lineColor: accent, lineWidth: 1.5 },
    },
    markLine:
      today >= start && today < start + days
        ? {
            date: localDate(isoDay(today)),
            scrollToMarkLine: false,
            style: { lineColor: accent, lineWidth: 1.5 },
          }
        : false,
    grid: {
      backgroundColor: paper,
      verticalBackgroundColor: ({ index }) =>
        work.work(start + index) ? paper : bar,
      verticalLine:
        zoom === "day" ? line : { lineWidth: 0, lineColor: "transparent" },
      horizontalLine: line,
    },
    frame: {
      outerFrameStyle: { borderLineWidth: 0 },
      verticalSplitLine: line,
      horizontalSplitLine: line,
      verticalSplitLineMoveable: false,
    },
    scrollStyle: {
      visible: "scrolling",
      width: 7,
      scrollSliderColor: color("scroll-thumb"),
      scrollRailColor: "transparent",
    },
  };
}
export const ScheduleGrid = forwardRef<ScheduleHandle, Props>(
  function ScheduleGrid(props, ref) {
    const host = useRef<HTMLDivElement>(null);
    const instance = useRef<Gantt | null>(null);
    const exporter = useRef<ExportGanttPlugin | null>(null);
    const [compact, narrow] = useState(false);
    const [version, refresh] = useState(0);
    const latest = useRef(props);
    latest.current = props;
    const {
      tasks,
      primary,
      settings,
      start,
      days,
      px,
      today,
      zoom,
      locked,
      gantt,
    } = props;
    const action = (t: Task) =>
      locked || t.parent
        ? latest.current.open(t.id)
        : latest.current.edit(t.id);
    useImperativeHandle(
      ref,
      () => ({
        reset() {
          if (instance.current) instance.current.scrollLeft = 0;
        },
        async exportPng(title) {
          const g = instance.current,
            plugin = exporter.current;
          if (!g || !plugin || !g.taskListTableInstance)
            throw Error("unavailable");
          const w =
              g.getAllDateColsWidth() +
              g.taskListTableInstance.getAllColsWidth(),
            h = g.getAllRowsHeight();
          if (w > 16384 || h > 16384 || w * h > 16000000)
            throw Error("canvas size");
          const url = await plugin.exportToImage({
            fileName: title,
            type: "png",
            scale: 1,
            backgroundColor: getComputedStyle(host.current!)
              .getPropertyValue("--paper")
              .trim(),
          });
          if (!url?.startsWith("data:image/png")) throw Error("empty");
        },
      }),
      [],
    );
    useLayoutEffect(() => {
      const el = host.current!;
      const size = new ResizeObserver(() => narrow(el.clientWidth < 540));
      size.observe(el);
      const theme = new MutationObserver(() => refresh((n) => n + 1));
      theme.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-theme", "data-accent"],
      });
      return () => {
        size.disconnect();
        theme.disconnect();
      };
    }, []);
    const scroll = useRef({ x: 0, y: 0, start, zoom });
    useLayoutEffect(() => {
      const el = host.current!;
      const plugin = new ExportGanttPlugin();
      const g = new Gantt(el, options(el, latest.current, compact, plugin));
      instance.current = g;
      exporter.current = plugin;
      if (scroll.current.start === start && scroll.current.zoom === zoom)
        g.scrollLeft = scroll.current.x;
      g.scrollTop = scroll.current.y;
      g.taskListTableInstance?.on("click_cell", ({ row, col }) => {
        const t = tasks[row - 1];
        if (!t) return;
        const field = g.taskListTableInstance?.getHeaderField(col, 0);
        if (field === "tree") {
          if (t.parent) latest.current.toggle(t.id);
        } else if (field === "status") action(t);
        else latest.current.open(t.id);
      });
      g.on("click_task_bar", ({ index }) => {
        if (tasks[index]) action(tasks[index]);
      });
      // 1.26.9 counts the exclusive right boundary as the following day.
      // Capture the actual displacement including native horizontal scrolling.
      let origin: number | undefined, delta: number | undefined;
      const down = (e: PointerEvent) => {
        origin = e.clientX + g.scrollLeft;
        delta = undefined;
      };
      const up = (e: PointerEvent) => {
        if (origin !== undefined)
          delta = Math.round((e.clientX + g.scrollLeft - origin) / px);
        origin = undefined;
      };
      el.addEventListener("pointerdown", down, true);
      window.addEventListener("pointerup", up, true);
      g.on("change_date_range", ({ record }) => {
        const task = tasks.find((t) => t.id === record.id);
        if (!locked && task && !task.parent) {
          const date = (v: Date | string) =>
            typeof v === "string" ? v.replaceAll("/", "-") : localDay(v);
          const start = date(record.start);
          let end = date(record.end);
          if (task.start && task.end) {
            if (
              task.start === start &&
              delta !== undefined &&
              end !== task.end
            ) {
              end = isoDay(
                Math.max(dayNumber(start), dayNumber(task.end) + delta),
              );
            } else if (task.start !== start && task.end !== end) {
              // Preserve the calendar duration across daylight saving boundaries.
              end = isoDay(
                dayNumber(start) + dayNumber(task.end) - dayNumber(task.start),
              );
            }
          }
          latest.current.change({ id: task.id, start, end });
        }
        refresh((n) => n + 1);
      });
      return () => {
        el.removeEventListener("pointerdown", down, true);
        window.removeEventListener("pointerup", up, true);
        scroll.current = { x: g.scrollLeft, y: g.scrollTop, start, zoom };
        instance.current = null;
        exporter.current = null;
        g.release();
      };
    }, [
      tasks,
      primary,
      settings,
      start,
      days,
      px,
      today,
      zoom,
      locked,
      gantt,
      compact,
      version,
    ]);
    const titles = new Map(tasks.map((t) => [t.id, t.title]));
    return (
      <>
        <div
          ref={host}
          className="relative overflow-hidden border rounded-lg w-full"
          style={{
            height: Math.max(130, 46 * tasks.length + 56),
            maxHeight: "68vh",
          }}
        />
        <div className="sr-only">
          {tasks.map((t) => (
            <div key={t.id}>
              {t.parent && (
                <button
                  aria-expanded={!t.collapsed}
                  onClick={() => props.toggle(t.id)}
                >
                  {tr("折叠子任务")} {t.title}
                </button>
              )}
              <button onClick={() => props.open(t.id)}>{t.title}</button>
              <button
                aria-label={tr("安排任务") + " " + t.title}
                disabled={locked || t.parent}
                onClick={() => props.edit(t.id)}
              >
                {t.end ? Math.round(t.progress) + "%" : tr("未排期")}
              </button>
              {t.start && t.end && (
                <button
                  data-task={t.id}
                  aria-label={[t.title, t.start, t.end].join(" ")}
                  onClick={() => action(t)}
                >
                  {t.predecessors
                    .map((id) => titles.get(id))
                    .filter(Boolean)
                    .join(" ")}
                </button>
              )}
            </div>
          ))}
        </div>
      </>
    );
  },
);
