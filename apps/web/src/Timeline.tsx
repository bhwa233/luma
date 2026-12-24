import { FieldSelect } from "./BoardSelect";
import { useState, useMemo, useRef } from "react";
import {
  changeSchedule,
  dayNumber,
  defaultSchedule,
  hierarchy,
  initialFields,
  scheduleRows,
  treeRows,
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
import { ScheduleGrid, type ScheduleHandle } from "./ScheduleGrid";
import { Download, ChevronRight, ChevronLeft } from "lucide-react";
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
  const [exporting, setExporting] = useState(false);
  const [offset, pan] = useState<number>();
  const [scale, resize] = useState<Schedule["zoom"]>();
  const viewport = useRef<ScheduleHandle>(null);
  const fields = table.fields ?? initialFields;
  const settings = useMemo(
    () => view.schedule ?? defaultSchedule(fields),
    [view, fields],
  );
  const all = useMemo(
    () => (settings ? scheduleRows(table.rows, settings) : []),
    [settings, table.rows],
  );
  const { visible, title } = useMemo(() => {
    const tasks = new Map(all.map((t) => [t.id, t]));
    const { byId } = hierarchy(table.rows);
    const labels = new Map(rows.map((r) => [r.id, r]));
    const title = (id: string) =>
      labels.get(id)?.[primary.id] ||
      byId.get(id)?.cells[primary.id] ||
      tr("未命名记录");
    const visible = settings
      ? treeRows(
          table.rows,
          rows.flatMap((r) => byId.get(r.id) ?? []),
          collapsed,
        ).map((r) => {
          const t = tasks.get(r.id)!;
          return {
            ...t,
            title: title(t.id),
            color:
              t.color ??
              colorFor(
                settings.colorField
                  ? (labels.get(t.id)?.[settings.colorField] ?? "")
                  : "",
              ),
            collapsed: collapsed.has(t.id),
          };
        })
      : [];
    return { visible, title };
  }, [all, table.rows, rows, primary.id, collapsed, settings]);
  const locked = view.readOnly || view.locked || embedded;
  if (!settings) return <p>{tr("请先添加日期字段")}</p>;
  const s = settings;
  const gantt = view.layout === "gantt";
  const selected = all.find((t) => t.id === task);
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
  function commit(settings: Schedule, value?: TaskEdit) {
    const result = changeSchedule(table, view, settings, value);
    save(result.table, tr(value ? "安排任务" : "排期设置"));
    edit(undefined);
    configure(false);
    warn("");
  }
  function jump(n: number) {
    pan(n);
    viewport.current?.reset();
  }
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
            viewport.current?.reset();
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
        {gantt && !embedded && (
          <Button
            variant="outline"
            size="sm"
            disabled={!visible.length || exporting}
            onClick={async () => {
              if (!viewport.current) return;
              setExporting(true);
              warn("");
              try {
                await viewport.current.exportPng(view.title);
              } catch {
                warn(tr("导出甘特图失败，请缩小日期范围或筛选任务"));
              } finally {
                setExporting(false);
              }
            }}
          >
            <Download />
            {tr(exporting ? "导出中" : "导出 PNG")}
          </Button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      <ScheduleGrid
        ref={viewport}
        primary={primary.title}
        tasks={visible}
        settings={s}
        gantt={gantt}
        locked={!!locked}
        start={start}
        days={days}
        px={px}
        zoom={zoom}
        today={today}
        open={open}
        edit={edit}
        toggle={(id) => {
          const next = new Set(collapsed);
          if (!next.delete(id)) next.add(id);
          fold(next);
        }}
        change={(value) => {
          try {
            commit(s, value);
          } catch (err) {
            warn(tr((err as Error).message));
          }
        }}
      />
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
