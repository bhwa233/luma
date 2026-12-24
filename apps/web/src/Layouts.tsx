import { OptionValue } from "./OptionValue";
import { formDefinition, formValues } from "@luma/contracts";
import { DetailValue } from "./DetailValue";
import { Workspace } from "./workspace-context";
import { useContext, useEffect } from "react";
import { ids, type Sheet } from "./derived";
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
import { optionColor } from "./optionColors";
type Card = Record<string, string> & { id: string };
function Cover({ id, label }: { id?: string; label: string }) {
  const { db } = useContext(Workspace),
    [src, set] = useState("");
  useEffect(() => {
    let live = true;
    set("");
    if (id)
      db.asset(id).then((a) => {
        if (live && a && /^image\/(png|jpeg|gif|webp|avif)$/.test(a.type))
          set(
            "data:" + a.type + ";base64," + a.data.replace(/^data:[^,]+,/, ""),
          );
      });
    return () => {
      live = false;
    };
  }, [db, id]);
  return src ? (
    <img
      className="h-28 w-full object-cover rounded-md"
      alt={label}
      src={src}
    />
  ) : (
    <span className="grid h-24 w-full place-items-center bg-muted text-3xl text-muted-foreground">
      {Array.from(label)[0]}
    </span>
  );
}
function Form({
  columns,
  config,
  add,
}: {
  columns: Field[];
  config?: ReturnType<typeof formDefinition>;
  add: (cells: Record<string, string>, fields: Map<string, Field>) => unknown;
}) {
  const [sending, send] = useState(false);
  const [error, showError] = useState(false);
  const [drafts, setDrafts] = useState(new Map<string, Field>());
  const [values, set] = useState<Record<string, string>>({}),
    [count, reset] = useState(0);
  return (
    <div className="max-w-lg mx-auto p-4 grid gap-4" key={count}>
      {config && (
        <>
          <h2>{config.title}</h2>
          <p>{config.description}</p>
        </>
      )}
      {columns
        .filter(
          (f) =>
            !f.inverse &&
            !f.system &&
            !["formula", "lookup", "button"].includes(f.type),
        )
        .map((f) => (
          <div key={f.id} className="grid gap-2">
            <strong>
              {f.title}
              {config?.fields.find((x) => x.id === f.id)?.required ? " *" : ""}
            </strong>
            {config?.fields.find((x) => x.id === f.id)?.hint ?? f.description}
            <DetailValue
              field={drafts.get(f.id) ?? f}
              value={
                values[f.id] ??
                config?.fields.find((x) => x.id === f.id)?.value ??
                ""
              }
              update={(v, updated) => {
                if (updated)
                  setDrafts((prev) => new Map(prev).set(f.id, updated));
                set((prev) => ({ ...prev, [f.id]: v }));
              }}
            />
          </div>
        ))}
      <Button
        disabled={sending}
        onClick={async () => {
          send(true);
          try {
            const latest = config && {
              ...config,
              fields: config.fields.map((f) => ({
                ...f,
                options: drafts.get(f.id)?.options ?? f.options,
              })),
            };
            const saved = await add(
              latest ? { ...values, ...formValues(latest, values) } : values,
              drafts,
            );
            if (saved !== true) return;
            showError(false);
          } catch {
            showError(true);
            return;
          } finally {
            send(false);
          }
          setDrafts(new Map());
          set({});
          reset(count + 1);
        }}
      >
        {config?.submit || tr("提交记录")}
      </Button>
      {error && <p role="alert">{tr("请填写必填项")}</p>}
      {!error && count > 0 && (
        <small>
          {config?.success || tr("已提交")} · {count}
        </small>
      )}
    </div>
  );
}
export function Layouts({
  primary,
  table,
  view,
  rows,
  fields,
  columns,
  write,
  add,
  notes,
  open,
}: {
  table: Sheet;
  primary: Field;
  view: TableView;
  rows: Card[];
  fields: Field[];
  columns: Field[];
  write: (id: string, key: string, value: string) => void;
  add: (cells?: Record<string, string>, fields?: Map<string, Field>) => unknown;
  notes: Resource[];
  open: (id: string) => void;
}) {
  const [month, setMonth] = useState(() => new Date());
  const [week, weekly] = useState(false),
    [fold, collapse] = useState<string[]>([]);
  const calendar = view.layout === "calendar",
    gallery = view.layout === "gallery";
  const field = fields.find(
    (f) =>
      f.id === view.layoutField && f.type === (calendar ? "date" : "choice"),
  );
  const start = startOfWeek(week ? month : startOfMonth(month), {
    weekStartsOn: 1,
  });
  const title = columns.find((f) => f.id === primary.id) ?? columns[0];
  function card(r: Card) {
    const value = (f: Field) => displayValue(f, r[f.id] ?? "", notes);
    const label = value(title) || tr("未命名记录");
    return (
      <Button
        key={r.id}
        variant="outline"
        draggable={!gallery && !view.readOnly}
        onDragStart={(e) =>
          e.dataTransfer.setData("application/x-luma-row", r.id)
        }
        onClick={() => open(r.id)}
        className="min-w-0 w-full h-auto flex-col items-start p-2 overflow-hidden text-xs"
      >
        {gallery && (
          <Cover
            label={label}
            id={
              ids(
                table.rows.find((v) => v.id === r.id)?.cells[
                  columns.find((f) => f.type === "attachment")?.id ?? ""
                ] ?? "",
              )[0]
            }
          />
        )}
        <span className="w-full truncate text-left">{label}</span>
        {!calendar && (
          <span className="w-full truncate text-left font-normal text-muted-foreground">
            {columns
              .filter((f) => f.id !== title.id)
              .filter((f) => gallery || f !== field)
              .filter((f) => value(f))
              .map((f, i) => (
                <span key={f.id}>
                  {i > 0 && " · "}
                  <OptionValue value={value(f)} field={f} />
                </span>
              ))}
          </span>
        )}
      </Button>
    );
  }
  if (view.readOnly && view.layout === "form") return <p>{tr("只读视图")}</p>;
  if (view.layout === "form") {
    if (!view.form) return <Form columns={columns} add={add} />;
    try {
      const config = formDefinition(table, view);
      return (
        <Form
          key={JSON.stringify(config)}
          columns={config.fields
            .filter((f) => !f.hidden)
            .map((f) => fields.find((x) => x.id === f.id)!)}
          config={config}
          add={add}
        />
      );
    } catch {
      return <p>{tr("表单字段已变更")}</p>;
    }
  }
  if (view.layout === "list")
    return (
      <div className="grid p-2 gap-1">
        {rows.map(card)}
        <Button variant="ghost" disabled={view.readOnly} onClick={() => add()}>
          {tr("新增行")}
        </Button>
      </div>
    );
  if (gallery)
    return (
      <div
        className="gallery-view grid gap-3 p-3"
        style={{
          gridTemplateColumns: "repeat(auto-fill,minmax(min(100%,220px),1fr))",
        }}
      >
        {rows.map(card)}
        <Button
          variant="outline"
          disabled={view.readOnly}
          onClick={() => add()}
        >
          <Plus />
          {tr("新增行")}
        </Button>
      </div>
    );
  if (!field) return <p role="alert">{tr("布局字段不可用，请编辑当前视图")}</p>;
  function lane(key: string, day?: Date, index = 0) {
    const list = rows.filter((r) => (r[field!.id] || "") === key);
    if (!calendar && view.hideEmptyGroups && !list.length) return null;
    return (
      <section
        key={key}
        data-today={
          day?.toDateString() === new Date().toDateString() || undefined
        }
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
          if (
            !view.readOnly &&
            rows.some((r) => r.id === id && (r[field!.id] ?? "") !== key)
          )
            write(id, field!.id, key);
        }}
      >
        <div className="flex items-center gap-2 text-xs">
          {day ? (
            <time
              dateTime={key}
              className={
                isToday(day)
                  ? "text-[var(--blue)] font-bold"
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
                style={{
                  background: key ? optionColor(field!, index) : "gray",
                }}
              />
              <Button
                variant="ghost"
                size="sm"
                aria-expanded={!fold.includes(key)}
                onClick={() =>
                  collapse(
                    fold.includes(key)
                      ? fold.filter((k) => k !== key)
                      : [...fold, key],
                  )
                }
              >
                {key || tr("未填写")} · {list.length}
              </Button>
            </>
          )}
          <Button
            variant="ghost"
            size="icon-xs"
            className="ml-auto"
            disabled={view.readOnly}
            aria-label={tr("新增记录 ") + key}
            onClick={() => add({ [field!.id]: key })}
          >
            <Plus />
          </Button>
        </div>
        {(calendar || !fold.includes(key)) && list.map(card)}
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
    <div className="month-view min-w-[720px] p-2">
      <div className="flex gap-2 items-center mb-2 text-sm">
        {format(month, tr("yyyy 年 M 月"))}
        <Button size="sm" variant="outline" onClick={() => weekly(!week)}>
          {tr(week ? "月历" : "周历")}
        </Button>
        <Button
          className="ml-auto"
          size="icon-xs"
          variant="outline"
          aria-label={tr(week ? "上一周" : "上个月")}
          onClick={() =>
            setMonth(week ? addDays(month, -7) : addMonths(month, -1))
          }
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
          aria-label={tr(week ? "下一周" : "下个月")}
          variant="outline"
          onClick={() =>
            setMonth(week ? addDays(month, 7) : addMonths(month, 1))
          }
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
        {Array.from({ length: week ? 7 : 42 }, (_, i) => {
          const day = addDays(start, i);
          return lane(format(day, "yyyy-MM-dd"), day);
        })}
      </div>
      {lane("")}
    </div>
  );
}
