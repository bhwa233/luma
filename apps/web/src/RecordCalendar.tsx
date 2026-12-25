import type { TextColumnDefine } from "@visactor/vtable";
import {
  Calendar,
  type CalendarConstructorOptions,
  type ICustomEvent,
} from "@visactor/vtable-calendar";
import {
  addDays,
  addMonths,
  differenceInCalendarDays,
  format,
  isSameMonth,
  isToday,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from "react";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { ScrollArea } from "./ui/scroll-area";
import { Button } from "./ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { tr } from "./i18n";
import { gridTheme } from "./grid-theme";

const heading = 32,
  eventHeight = 24,
  dayHeight = 104;
const keyOf = (date: Date) => format(date, "yyyy-MM-dd");
type Row = Record<string, string> & { id: string };
type Item = { id: string; text: string };
type Day = { date: Date; key: string; items: Item[] };
const dragType = "application/x-luma-row";

// Calendar 1.26.9 assumes Sunday and rounds Saturday into the following row.
// Anchor its first cell one local day earlier and use calendar days across DST.
class MondayCalendar extends Calendar {
  override getCellDate(col: number, row: number) {
    return addDays(super.getCellDate(col, row), 1);
  }
  override getCellLocation(date: Date) {
    const i = differenceInCalendarDays(date, this.getCellDate(0, 1));
    return { row: 1 + Math.floor(i / 7), col: i % 7 };
  }
  // The toolbar selects a bounded window. Never auto-scroll past its first week.
  override jumpToCurrentMonth() {}
  // Its scrolling-month highlighter indexes whole months, including off-page rows.
  override _updateMonthCustomStyle() {}
}

function useWindowCalendar(days: Day[], month: Date, height: number) {
  const host = useRef<HTMLDivElement>(null);
  const [palette, refresh] = useState(0);
  const [cells, setCells] = useState<
    { day: Day; left: number; top: number; width: number; ids: string[] }[]
  >([]);
  useLayoutEffect(() => {
    const observer = new MutationObserver(() => refresh((n) => n + 1));
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "data-accent"],
    });
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    const el = host.current!;
    const style = getComputedStyle(el);
    const color = (key: string) => style.getPropertyValue("--" + key).trim();
    const start = addDays(days[0].date, -1);
    const cal = new MondayCalendar(el, {
      startDate: start,
      endDate: addDays(start, 48),
      currentDate: days[0].date,
      showTitle: false,
      dayTitles: Array.from(
        tr("一二三四五六日"),
      ) as CalendarConstructorOptions["dayTitles"],
      customEventOptions: {
        contentHeight: eventHeight,
        fontSize: 12,
        circleRadius: 3,
        contentPadding: 5,
      },
      tableOptions: {
        defaultHeaderRowHeight: heading,
        select: { disableSelect: true },
        overscrollBehavior: "auto",
      },
    });
    const { table } = cal;
    const weeks = days.length / 7;
    // Keep Calendar's built-in list layout. Only localize day labels and size the
    // requested one or six weeks instead of the default scrolling month range.
    table.updateColumns(
      (table.columns as TextColumnDefine[]).map((column, col) => ({
        ...column,
        fieldFormat: (r: { week: number }) =>
          cal.getCellDate(col, r.week ?? 1).getDate(),
        style: {
          textAlign: "left" as const,
          textBaseline: "top" as const,
          padding: [4, 7, 0, 7],
          fontSize: 13,
        },
      })),
    );
    table.setRecords(
      cal.records.slice(0, weeks).map((r, i) => ({ ...r, week: i + 1 })),
    );
    table.updateTheme(gridTheme(el));

    table.registerCustomCellStyle("outside", { color: color("muted") });
    table.registerCustomCellStyle("today", {
      color: color("blue"),
      fontWeight: 700,
      bgColor: color("accent-soft"),
    });
    for (let row = 1; row <= weeks; row++) table.setRowHeight(row, height);
    const events: ICustomEvent[] = [];
    const capacity = Math.floor((height - 28) / eventHeight);
    for (const day of days) {
      const pos = cal.getCellLocation(day.date);
      if (isToday(day.date)) table.arrangeCustomCellStyle(pos, "today");
      else if (!isSameMonth(day.date, month))
        table.arrangeCustomCellStyle(pos, "outside");

      for (const item of day.items.slice(
        0,
        day.items.length > capacity ? capacity - 1 : capacity,
      )) {
        events.push({
          ...item,
          date: day.date,
          type: "list",
          color: color("ink"),
        });
      }
    }
    cal.addCustomEvents(events);
    function measure() {
      setCells(
        days.map((day) => {
          const { col, row } = cal.getCellLocation(day.date);
          const { left, top, width } = table.getCellRelativeRect(col, row);
          const ids = cal
            .getCellCustomEventByLocation(col, row)
            .map((e) => e.id!);
          return { day, left, top, width, ids };
        }),
      );
    }
    measure();
    const observer = new ResizeObserver(() => {
      table.resize();
      measure();
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      cal.release();
    };
  }, [days, month, height, palette]);
  return { host, cells };
}

export default function RecordCalendar({
  rows,
  dateField,
  label,
  readOnly,
  open,
  add,
  move,
}: {
  rows: Row[];
  dateField: string;
  label: (row: Row) => string;
  readOnly: boolean;
  open: (id: string) => void;
  add: (date: string) => void;
  move: (id: string, date: string) => void;
}) {
  const [month, setMonth] = useState(() => new Date());
  const [week, weekly] = useState(false);
  const [target, highlight] = useState<string>();
  const [detail, show] = useState<string>();
  const byDay = useMemo(() => {
    const byDay = new Map<string, Item[]>();
    for (const row of rows) {
      const key = row[dateField] || "";
      if (!byDay.has(key)) byDay.set(key, []);
      byDay.get(key)!.push({ id: row.id, text: label(row) });
    }
    return byDay;
  }, [rows, dateField, label]);
  const unassigned = byDay.get("") ?? [];
  const days = useMemo(() => {
    const start = startOfWeek(week ? month : startOfMonth(month), {
      weekStartsOn: 1,
    });
    const days = Array.from({ length: week ? 7 : 42 }, (_, i) => {
      const date = addDays(start, i),
        key = keyOf(date);
      return { date, key, items: byDay.get(key) ?? [] };
    });
    return days;
  }, [month, week, byDay]);
  const monthBox = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState(0);
  useLayoutEffect(() => {
    const box = monthBox.current;
    const panel = box?.closest<HTMLElement>('[data-panel="calendar"]');
    if (!panel || !box) return;
    const toolbar = box.firstElementChild!;
    const observer = new ResizeObserver(() =>
      setAvailable(panel.clientHeight - toolbar.clientHeight - heading - 4),
    );
    observer.observe(panel);
    observer.observe(toolbar);
    return () => observer.disconnect();
  }, []);
  const height =
    available > 0
      ? Math.max(28 + 3 * eventHeight, Math.floor(available / (week ? 1 : 6)))
      : week
        ? dayHeight * 3
        : dayHeight;
  const { host, cells } = useWindowCalendar(days, month, height);
  function dropZone(key: string) {
    return {
      "data-lane": key,
      onDragOver: (e: DragEvent) => {
        if (!readOnly && e.dataTransfer.types.includes(dragType)) {
          e.preventDefault();
          highlight(key);
        }
      },
      onDragLeave: (e: DragEvent) => {
        if (!(
          e.relatedTarget instanceof Node &&
          e.currentTarget.contains(e.relatedTarget)
        ))
          highlight(undefined);
      },
      onDrop: (e: DragEvent) => {
        e.preventDefault();
        highlight(undefined);
        const id = e.dataTransfer.getData(dragType);
        if (
          !readOnly &&
          rows.some((r) => r.id === id && (r[dateField] ?? "") !== key)
        ) {
          show(undefined);
          move(id, key);
        }
      },
    };
  }
  // Chrome can scroll the table between pointer down and dragstart. Do not
  // move a different record that passes under the pointer during that scroll.
  const pressed = useRef<string>();
  function action(id: string) {
    return {
      draggable: !readOnly,
      onPointerDown: () => {
        pressed.current = id;
      },
      onDragStart: (e: DragEvent) => {
        if (pressed.current !== id || readOnly) {
          e.preventDefault();
          return;
        }
        e.dataTransfer.setData(dragType, id);
        pressed.current = undefined;
      },
      onDragEnd: () => highlight(undefined),
      onClick: () => {
        show(undefined);
        open(id);
      },
    };
  }
  function card(item: Item) {
    return (
      <Button
        key={item.id}
        variant="outline"
        size="sm"
        className="w-full justify-start"
        {...action(item.id)}
      >
        <span className="truncate">{item.text}</span>
      </Button>
    );
  }
  function plus(key: string) {
    return (
      !readOnly && (
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={tr("新增记录 ") + key}
          onClick={() => add(key)}
        >
          <Plus />
        </Button>
      )
    );
  }
  function navigate(delta: number) {
    show(undefined);
    setMonth(week ? addDays(month, 7 * delta) : addMonths(month, delta));
  }
  return (
    <div ref={monthBox} className="month-view min-w-0 px-2 @container">
      <div className="flex items-center text-sm flex-wrap">
        {format(month, tr("yyyy 年 M 月"))}
        <Button
          size="icon-xs"
          variant="outline"
          aria-label={tr(week ? "上一周" : "上个月")}
          onClick={() => navigate(-1)}
        >
          <ChevronLeft />
        </Button>
        <Button
          size="xs"
          variant="outline"
          onClick={() => setMonth(new Date())}
        >
          {tr("今天")}
        </Button>
        <Button
          size="icon-xs"
          variant="outline"
          aria-label={tr(week ? "下一周" : "下个月")}
          onClick={() => navigate(1)}
        >
          <ChevronRight />
        </Button>
        <Button
          className="ml-auto"
          size="sm"
          variant="outline"
          onClick={() => {
            show(undefined);
            weekly(!week);
          }}
        >
          {tr(week ? "月历" : "周历")}
        </Button>
      </div>
      <div className="flex flex-col gap-2 @[960px]:flex-row">
        <div className="min-w-0 flex-auto overflow-x-auto">
          <div
            className="relative min-w-[630px] @[720px]:min-w-[720px]"
            style={{ height: heading + (height * days.length) / 7 }}
          >
            <div ref={host} className="absolute inset-0" />
            {/* Native calendar paints labels. Match its hit areas for keyboard and HTML drag/drop. */}
            {cells.map(({ day, left, top, width, ids }) => (
              <section
                {...dropZone(day.key)}
                key={day.key}
                aria-label={day.key}
                style={{ left, top, width, height }}
                className={
                  "absolute group " +
                  (target === day.key
                    ? "ring-2 ring-inset ring-primary bg-primary/10"
                    : "")
                }
              >
                <div className="h-6 flex justify-end pr-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100">
                  {plus(day.key)}
                </div>
                {ids.map((id, i) => (
                  <Button
                    key={id}
                    variant="ghost"
                    title={day.items[i].text}
                    {...action(id)}
                    className="block w-full h-6 hover:bg-primary/10 focus-visible:ring-inset"
                  >
                    <span className="sr-only">{day.items[i].text}</span>
                  </Button>
                ))}
                {ids.length < day.items.length && (
                  <Popover
                    open={detail === day.key}
                    onOpenChange={(v) => show(v ? day.key : undefined)}
                  >
                    <PopoverTrigger
                      render={
                        <Button
                          size="xs"
                          variant="ghost"
                          className="text-primary"
                        />
                      }
                    >
                      +{day.items.length - ids.length} {tr("更多")}
                    </PopoverTrigger>
                    <PopoverContent className="max-h-[60dvh] overflow-auto">
                      <strong>
                        {day.key} · {day.items.length}
                      </strong>
                      {day.items.map(card)}
                    </PopoverContent>
                  </Popover>
                )}
              </section>
            ))}
          </div>
        </div>
        <section
          {...dropZone("")}
          className={
            "p-2 flex flex-col gap-1 min-h-24 w-full rounded-lg border @[960px]:w-56 @[960px]:self-start shrink-0 " +
            (target === "" ? "border-primary bg-primary/10" : "border-border")
          }
        >
          <div className="flex items-center justify-between text-sm">
            {tr("未排期")} · {unassigned.length}
            {plus("")}
          </div>
          {unassigned.length > 0 && (
            <ScrollArea className="max-h-96">
              <div className="grid gap-1">{unassigned.map(card)}</div>
            </ScrollArea>
          )}
        </section>
      </div>
    </div>
  );
}
