import { tr } from "./i18n";
import { useState } from "react";
import {
  format,
  addMonths,
  addDays,
  startOfWeek,
  startOfMonth,
  isToday,
  isSameMonth,
} from "date-fns";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import type { TableView, Field, Resource } from "@luma/contracts";
import { Button } from "./ui/button";
import { displayValue } from "./field-values";
import { statusColors } from "./table-adapter";
type Card = Record<string, string> & { id: string };
export function Layouts({
  view,
  rows,
  fields,
  columns,
  write,
  add,
  notes,
  open,
}: {
  view: TableView;
  rows: Card[];
  fields: Field[];
  columns: Field[];
  write: (id: string, key: string, value: string) => void;
  add: (cells?: Record<string, string>) => void;
  notes: Resource[];
  open: (id: string) => void;
}) {
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const calendar = view.layout === "calendar",
    gallery = view.layout === "gallery";
  const field = fields.find(
    (f) =>
      f.id === view.layoutField && f.type === (calendar ? "date" : "choice"),
  );
  const start = startOfWeek(month, { weekStartsOn: 1 });
  const title = columns[0];
  function card(r: Card) {
    const value = (f: Field) => displayValue(f, r[f.id] ?? "", notes);
    const label = value(title) || tr("未命名记录");
    return (
      <Button
        key={r.id}
        variant="outline"
        draggable={!gallery}
        onDragStart={(e) =>
          e.dataTransfer.setData("application/x-luma-row", r.id)
        }
        onClick={() => open(r.id)}
        className="min-w-0 w-full h-auto flex-col items-start p-2 overflow-hidden text-xs"
      >
        {gallery && (
          <span className="grid h-24 w-full place-items-center bg-muted text-3xl text-muted-foreground">
            {Array.from(label)[0]}
          </span>
        )}
        <span className="w-full truncate text-left">{label}</span>
        {!calendar && (
          <span className="w-full truncate text-left font-normal text-muted-foreground">
            {columns
              .slice(1)
              .filter((f) => gallery || f !== field)
              .map(value)
              .filter(Boolean)
              .join(" · ")}
          </span>
        )}
      </Button>
    );
  }
  if (gallery)
    return (
      <div
        className="grid gap-3 p-3"
        style={{ gridTemplateColumns: "repeat(auto-fill,minmax(210px,1fr))" }}
      >
        {rows.map(card)}
        <Button variant="outline" onClick={() => add()}>
          <Plus />
          {tr("新增行")}
        </Button>
      </div>
    );
  if (!field) return <p role="alert">{tr("布局字段不可用，请编辑当前视图")}</p>;
  function lane(key: string, day?: Date, index = 0) {
    const list = rows.filter((r) => (r[field!.id] || "") === key);
    return (
      <section
        key={key}
        data-lane={key}
        className={
          "flex flex-col gap-1 border-border p-2 " +
          (day
            ? "border-r border-b min-h-28"
            : "min-w-60 flex-1 bg-muted/40 rounded-lg")
        }
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const id = e.dataTransfer.getData("application/x-luma-row");
          if (rows.some((r) => r.id === id)) write(id, field!.id, key);
        }}
      >
        <div className="flex items-center gap-2 text-xs">
          {day ? (
            <time
              dateTime={key}
              className={
                isToday(day)
                  ? "text-blue-500 font-bold"
                  : isSameMonth(month, day)
                    ? ""
                    : "text-muted-foreground"
              }
            >
              {day.getDate()}
            </time>
          ) : (
            <>
              <span
                className="size-2 rounded-full"
                style={{ background: statusColors[index] ?? "gray" }}
              />
              {key || tr("未填写")} · {list.length}
            </>
          )}
          <Button
            variant="ghost"
            size="icon-xs"
            className="ml-auto"
            aria-label={tr("新增记录 ") + key}
            onClick={() => add({ [field!.id]: key })}
          >
            <Plus />
          </Button>
        </div>
        {list.map(card)}
      </section>
    );
  }
  if (!calendar)
    return (
      <div className="flex gap-2 p-3">
        {[
          ...new Set([
            ...(field.options ?? []),
            "",
            ...rows.map((r) => r[field.id] || ""),
          ]),
        ].map((key, i) => lane(key, undefined, i))}
      </div>
    );
  return (
    <div className="min-w-[720px] p-2">
      <div className="flex gap-2 items-center mb-2 text-sm">
        {format(month, tr("yyyy 年 M 月"))}
        <Button
          className="ml-auto"
          size="icon-xs"
          variant="outline"
          aria-label={tr("上个月")}
          onClick={() => setMonth(addMonths(month, -1))}
        >
          <ChevronLeft />
        </Button>
        <Button
          size="xs"
          variant="outline"
          onClick={() => setMonth(startOfMonth(new Date()))}
        >
          {tr("今天")}
        </Button>
        <Button
          size="icon-xs"
          aria-label={tr("下个月")}
          variant="outline"
          onClick={() => setMonth(addMonths(month, 1))}
        >
          <ChevronRight />
        </Button>
      </div>
      <div className="grid grid-cols-7 border-t border-l border-border">
        {Array.from(tr("一二三四五六日")).map((d, i) => (
          <span
            className="text-center text-xs py-2 border-r border-b border-border"
            key={i}
          >
            {d}
          </span>
        ))}
        {Array.from({ length: 42 }, (_, i) => {
          const day = addDays(start, i);
          return lane(format(day, "yyyy-MM-dd"), day);
        })}
      </div>
      {lane("")}
    </div>
  );
}
