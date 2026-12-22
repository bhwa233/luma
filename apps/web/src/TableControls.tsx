import { functions, inspectFormula } from "./derived";
import { samples, formulaError } from "./derived";
import { SortableOptions } from "./SortableOptions";
import { availableTitle } from "./tableNames";
import { lazy, Suspense, useRef, useLayoutEffect } from "react";
const FormulaEditor = lazy(() => import("./FormulaEditor"));
import { scalar } from "@luma/contracts";
import { tr } from "./i18n";
import { useContext } from "react";
import { Workspace } from "./References";
import { initialFields } from "./table-adapter";
import { displayFormula, encodeFormula, refName, type Sheet } from "./derived";
import { convertColumn, displayValue } from "./field-values";
import { optionColor, defaultColor, nextOptionColor } from "./optionColors";
import { OptionColor } from "./OptionColor";
import { useState, type CSSProperties } from "react";
import {
  Columns3,
  CalendarDays,
  GalleryHorizontal,
  List,
  ClipboardList,
  X,
  TriangleAlert,
  ChevronDown,
  Plus,
  Table2,
  Pencil,
  Trash2,
} from "lucide-react";
import type { Field, TableView, Row, Resource } from "@luma/contracts";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

type Option = { value: string; label: string; color?: string };
export function Picker({
  label,
  value,
  options,
  change,
  anchor,
  close,
}: {
  label: string;
  value: string;
  options: Option[];
  change: (value: string) => void;
  anchor?: CSSProperties;
  close?: () => void;
}) {
  const selected = options.find((o) => o.value === value);
  return (
    <Select
      items={options}
      value={value}
      defaultOpen={!!anchor}
      onOpenChange={(open) => {
        if (!open) close?.();
      }}
      onValueChange={(v) => {
        if (v !== null) change(v);
        close?.();
      }}
    >
      <SelectTrigger
        aria-label={label}
        style={anchor}
        className={anchor ? "absolute opacity-0" : "w-full"}
      >
        {!anchor && selected?.color && (
          <span
            aria-hidden
            className="size-2 shrink-0 rounded-full"
            style={{ backgroundColor: selected.color }}
          />
        )}
        <SelectValue />
      </SelectTrigger>
      <SelectContent
        align="start"
        alignItemWithTrigger={false}
        className="min-w-44 max-h-72 p-1"
      >
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.color && (
              <span
                aria-hidden
                className="size-2 shrink-0 self-center rounded-full"
                style={{ background: o.color }}
              />
            )}
            <span className="truncate">{o.label}</span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
export const fieldTypeLabels = {
  relation: tr("跨表关联"),
  lookup: tr("查找引用"),
  formula: tr("公式"),
  attachment: tr("附件"),
  number: tr("数字"),
  check: tr("复选框"),
  url: tr("网址"),
  multi: tr("多选"),
  text: tr("文本"),
  choice: tr("单选"),
  date: tr("日期"),
  note: tr("关联笔记"),
};
export function FieldEditor({
  compact = false,
  tableId,
  fields,
  field,
  anchor,
  close,
  save,
  rows,
  notes,
}: {
  compact?: boolean;
  tableId: string;
  fields: Field[];
  field?: Field;
  anchor?: CSSProperties;
  close: () => void;
  rows: Row[];
  notes: Resource[];
  save: (
    f: Field,
    edits: ReturnType<typeof convertColumn>,
    renames: Map<string, string>,
  ) => void;
}) {
  const [open, setOpen] = useState(!!field);
  const [name, setName] = useState(field?.title ?? "");
  const [type, setType] = useState<Field["type"]>(field?.type ?? "text");
  const tables = useContext(Workspace).items.filter(
    (i): i is Sheet => i.kind === "table",
  );
  const [config, configure] = useState<Partial<Field>>(field ?? {});
  const [expr, expression] = useState(
    displayFormula(field?.formula ?? "", fields),
  );
  const formula = encodeFormula(expr, fields);
  const [editingFormula, editFormula] = useState(false);
  const analysis = inspectFormula(formula, fields, field?.id);
  const workspace = useContext(Workspace);
  const previewTable: Sheet = {
    id: tableId,
    fields,
    rows,
    title: "",
    parent: null,
    revision: 0,
    kind: "table",
  };
  const links = fields.filter(
    (f) => f.type === "relation" && f.id !== field?.id,
  );
  const link = links.find((f) => f.id === config.relation) ?? links[0];
  const dest =
    tables.find(
      (t) =>
        t.id === (type === "lookup" ? link?.targetTable : config.targetTable),
    ) ?? (type === "relation" ? tables[0] : undefined);
  const outputs = dest ? (dest.fields ?? initialFields) : [];
  const sources = outputs.filter(
    (f) =>
      f.type === "relation" &&
      !f.inverse &&
      f.targetTable === tableId &&
      !(dest?.id === tableId && field?.id === f.id),
  );
  const output = outputs.find((f) => f.id === config.targetField) ?? outputs[0];
  const picker = (
    label: string,
    list: { id: string; title: string }[],
    id: string,
    change: (v: string) => void,
  ) => (
    <Picker
      label={label}
      value={id}
      options={list.map((v) => ({ value: v.id, label: v.title }))}
      change={change}
    />
  );
  const [items, setItems] = useState(
    () =>
      field?.options?.map((v, i) => ({
        id: field.optionIds?.[i] ?? crypto.randomUUID(),
        color: optionColor(field, i),
        original: v,
        value: v,
      })) ?? [],
  );
  const options = items.map((o) => o.value.trim()).filter(Boolean);
  const fallback = availableTitle(fieldTypeLabels[type], fields);
  const title = name.trim() || (!field ? fallback : "");
  const duplicate = fields.some((f) => f.id !== field?.id && f.title === title);
  const repeated =
    (type === "choice" || type === "multi") &&
    new Set(options).size !== options.length;
  let invalidDefault = false;
  if (
    config.defaultValue &&
    !(type === "date" && config.defaultValue === "@today")
  )
    try {
      scalar({ type, title, id: "", options }, config.defaultValue);
    } catch {
      invalidDefault = true;
    }
  const invalid =
    invalidDefault ||
    (type === "relation" && !dest) ||
    (type === "lookup" && (!link || !output)) ||
    (type === "formula" && !!analysis.error) ||
    !title ||
    duplicate ||
    repeated;
  const draft: Field = {
    description: config.description,
    ...(type === "date" ? { dateFormat: config.dateFormat } : {}),
    ...(type === "text" ? { multiline: config.multiline } : {}),
    ...(type === "number"
      ? { format: config.format, precision: config.precision }
      : {}),
    ...(type === "text" || type === "number" ? { system: config.system } : {}),
    ...(["text", "number", "date", "check", "choice"].includes(type) &&
    !config.system
      ? { defaultValue: config.defaultValue }
      : {}),
    id: field?.id ?? "",
    title,
    type,
    ...(type === "relation"
      ? {
          targetTable: dest?.id,
          single: config.single,
          inverse: config.inverse,
        }
      : type === "lookup"
        ? {
            relation: link?.id,
            targetField: output?.id,
            aggregate: config.aggregate,
          }
        : type === "formula"
          ? {
              formula,
              dependencies: analysis.refs,
            }
          : {}),
    ...(type === "choice" || type === "multi"
      ? {
          options,
          colors: items.filter((o) => o.value.trim()).map((o) => o.color),
          optionIds: items.filter((o) => o.value.trim()).map((o) => o.id),
        }
      : {}),
  };
  const renames = new Map(
    items.filter((i) => i.original).map((i) => [i.original, i.value.trim()]),
  );
  const edits = convertColumn(rows, notes, field, draft, renames);
  const lost = edits.filter((e) => !e.after).length;
  function newOption(value = "", index = 0) {
    return {
      id: crypto.randomUUID(),
      color: nextOptionColor(
        items.map((i) => i.color),
        field?.id,
        index,
      ),
      original: "",
      value,
    };
  }
  function changeType(next: Field["type"]) {
    configure({ description: config.description });
    setType(next);
    if ((next === "choice" || next === "multi") && !items.length) {
      const unique = field
        ? [
            ...new Set(
              rows
                .map((r) => displayValue(field, r.cells[field.id] ?? "", notes))
                .filter(Boolean),
            ),
          ]
        : [];
      setItems(unique.length ? unique.map(newOption) : [newOption()]);
    }
  }
  function dismiss() {
    setOpen(false);
    setName("");
    setType("text");
    setItems([]);
    configure({});
    expression("");
    close();
  }
  function move(from: number, to: number) {
    if (from < 0 || to < 0 || to >= items.length) return;
    const list = [...items];
    list.splice(to, 0, ...list.splice(from, 1));
    setItems(list);
  }
  return (
    <Popover
      triggerId={field?.id}
      open={open}
      onOpenChange={(next) => (next ? setOpen(true) : dismiss())}
    >
      <PopoverTrigger
        id={field?.id}
        render={<Button variant="ghost" size="sm" />}
        title={field ? undefined : tr("新增字段")}
        style={anchor}
        className={anchor ? "absolute opacity-0" : ""}
        aria-label={field ? tr("编辑字段") : tr("新增字段")}
      >
        {!field && (
          <>
            <Plus />
            {!compact && tr("字段")}
          </>
        )}
      </PopoverTrigger>
      <PopoverContent
        align={field ? "start" : "end"}
        aria-label={tr("字段设置")}
        className="w-80 max-h-[var(--available-height)] overflow-auto p-3"
      >
        <form
          className="table-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (invalid) return;
            save(
              { ...draft, id: field?.id ?? crypto.randomUUID() },
              edits,
              renames,
            );
            dismiss();
          }}
        >
          <label className="grid gap-1.5">
            <small>{tr("字段名称")}</small>
            <Input
              autoFocus
              aria-label={tr("字段名称")}
              placeholder={field ? tr("字段名称") : fallback}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          {duplicate && <small role="alert">{tr("字段名称已存在")}</small>}
          <div className="grid gap-1.5">
            <small>{tr("字段类型")}</small>
            <Picker
              label={tr("字段类型")}
              value={type}
              options={Object.entries(fieldTypeLabels).map(
                ([value, label]) => ({
                  value,
                  label,
                }),
              )}
              change={(v) => changeType(v as Field["type"])}
            />
          </div>
          {["text", "number"].includes(type) && (
            <Picker
              label={tr("字段用途")}
              value={config.system ?? (config.multiline ? "long" : "normal")}
              options={[
                { value: "normal", label: tr("普通字段") },
                ...(type === "number"
                  ? [{ value: "serial", label: tr("自动编号") }]
                  : [
                      { value: "long", label: tr("长文本") },
                      { value: "created", label: tr("创建时间") },
                      { value: "modified", label: tr("最后修改时间") },
                    ]),
              ]}
              change={(v) =>
                configure({
                  ...config,
                  system: ["serial", "created", "modified"].includes(v)
                    ? (v as Field["system"])
                    : undefined,
                  multiline: v === "long",
                  defaultValue: undefined,
                })
              }
            />
          )}
          {type === "date" && (
            <Picker
              label={tr("日期格式")}
              value={config.dateFormat ?? "iso"}
              change={(v) =>
                configure({
                  ...config,
                  dateFormat:
                    v === "iso" ? undefined : (v as Field["dateFormat"]),
                })
              }
              options={[
                { value: "iso", label: "2026-01-02" },
                { value: "short", label: "01-02" },
                { value: "slash", label: "2026/01/02" },
                { value: "local", label: tr("本地日期") },
              ]}
            />
          )}
          {type === "number" && !config.system && (
            <div className="grid grid-cols-2 gap-2">
              <Picker
                label={tr("数字格式")}
                value={config.format ?? "raw"}
                options={["raw", "decimal", "percent", "currency"].map(
                  (value, i) => ({
                    value,
                    label: tr(["原始数字", "千分位", "百分比", "人民币"][i]),
                  }),
                )}
                change={(v) =>
                  configure({
                    ...config,
                    format: v === "raw" ? undefined : (v as Field["format"]),
                  })
                }
              />
              <Picker
                label={tr("小数位")}
                value={String(config.precision ?? 2)}
                options={[0, 1, 2, 3, 4, 5, 6].map((n) => ({
                  value: String(n),
                  label: n + " " + tr("小数位"),
                }))}
                change={(v) => configure({ ...config, precision: Number(v) })}
              />
            </div>
          )}
          {["text", "number", "date", "check", "choice"].includes(type) &&
            !config.system && (
              <Input
                aria-label={tr("默认值")}
                placeholder={tr(
                  type === "date" ? "默认日期或 @today" : "默认值",
                )}
                value={config.defaultValue ?? ""}
                onChange={(e) =>
                  configure({ ...config, defaultValue: e.target.value })
                }
              />
            )}
          {invalidDefault && <small role="alert">{tr("默认值格式有误")}</small>}
          <Input
            placeholder={tr("字段说明")}
            value={config.description ?? ""}
            onChange={(e) =>
              configure({ ...config, description: e.target.value })
            }
          />
          {type === "relation" && dest && (
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!!config.inverse}
                aria-pressed={!!config.single}
                onClick={() => configure({ ...config, single: !config.single })}
              >
                {config.single ? "✓ " : ""}
                {tr("仅限一条关联")}
              </Button>
              {(sources.length > 0 || config.inverse) && (
                <Picker
                  label={tr("关联方向")}
                  options={[
                    { value: "", label: tr("手动关联") },
                    ...sources.map((f) => ({
                      value: f.id,
                      label: tr("反向关联") + " · " + f.title,
                    })),
                  ]}
                  value={config.inverse ?? ""}
                  change={(v) =>
                    configure({
                      ...config,
                      inverse: v || undefined,
                      single: false,
                    })
                  }
                />
              )}
              <small>{tr("目标表")}</small>
              {picker(tr("目标表"), tables, dest.id, (targetTable) =>
                configure({ ...config, targetTable, inverse: undefined }),
              )}
            </>
          )}
          {type === "lookup" &&
            (link && output ? (
              <>
                <small>{tr("关联字段")}</small>
                {picker(tr("关联字段"), links, link.id, (relation) =>
                  configure({ relation }),
                )}
                <Picker
                  label={tr("汇总方式")}
                  value={config.aggregate ?? "values"}
                  options={[
                    "values",
                    "unique",
                    "count",
                    "sum",
                    "avg",
                    "min",
                    "max",
                  ].map((value, i) => ({
                    value,
                    label: tr(
                      [
                        "原值",
                        "去重",
                        "计数",
                        "求和",
                        "平均值",
                        "最小值",
                        "最大值",
                      ][i],
                    ),
                  }))}
                  change={(aggregate) => configure({ ...config, aggregate })}
                />
                <small>{tr("目标列")}</small>
                {picker(tr("目标列"), outputs, output.id, (targetField) =>
                  configure({ ...config, targetField }),
                )}
              </>
            ) : (
              <small role="alert">{tr("请先创建跨表关联")}</small>
            ))}
          {type === "formula" && (
            <>
              <Input
                list="function-names"
                aria-label={tr("公式表达式")}
                placeholder={tr("DATE_DIFF({截止日期}, TODAY())")}
                value={expr}
                onChange={(e) => expression(e.target.value)}
              />
              <datalist id="function-names">
                {Object.entries(functions).map(([name, help]) => (
                  <option key={name} value={name + "(" + (help ? "" : ")")}>
                    {name}({help})
                  </option>
                ))}
              </datalist>
              <Picker
                label={tr("插入函数")}
                value=""
                options={[
                  { value: "", label: tr("插入函数") },
                  ...Object.entries(functions).map(([name, help]) => ({
                    value: name,
                    label: name + "(" + help + ")",
                  })),
                ]}
                change={(name) => {
                  if (name)
                    expression(
                      expr + name + "(" + (functions[name] ? "" : ")"),
                    );
                }}
              />
              <small className="break-all">
                {tr("首行预览")} ·{" "}
                {!analysis.error
                  ? samples(
                      previewTable,
                      workspace.items,
                      formula,
                      field?.id,
                    )[0]
                  : "—"}
              </small>
              <div className="flex gap-1 flex-wrap">
                {fields
                  .filter((f) => f.id !== field?.id)
                  .map((f) => (
                    <Button
                      key={f.id}
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => expression(expr + refName(f))}
                    >
                      {f.title}
                    </Button>
                  ))}
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() => editFormula(true)}
              >
                {tr("编辑公式")}
              </Button>
              {editingFormula && (
                <Suspense fallback={null}>
                  <FormulaEditor
                    initial={expr}
                    table={previewTable}
                    items={workspace.items}
                    self={field?.id}
                    close={() => editFormula(false)}
                    save={(v) => {
                      expression(v);
                      editFormula(false);
                    }}
                  />
                </Suspense>
              )}
              {expr && !!analysis.error && (
                <small role="alert">{formulaError(analysis.error)}</small>
              )}
            </>
          )}
          {(type === "choice" || type === "multi") && (
            <div>
              <small>{tr("选项")}</small>
              <SortableOptions items={items} move={move}>
                {(i) => {
                  const item = items[i];
                  return (
                    <>
                      <OptionColor
                        index={i}
                        value={item.color}
                        reset={defaultColor(i, field?.id, item.id)}
                        onChange={(color) =>
                          setItems(
                            items.map((o) =>
                              o === item ? { ...o, color } : o,
                            ),
                          )
                        }
                      />
                      <Input
                        className="min-w-0 flex-1! border-transparent shadow-none"
                        aria-label={
                          fieldTypeLabels[type] +
                          tr("选项") +
                          (i ? " " + (i + 1) : "")
                        }
                        value={item.value}
                        placeholder={tr("选项名称")}
                        onChange={(e) => {
                          const [value, ...rest] =
                            e.target.value.split(/[,，]/);
                          setItems([
                            ...items.slice(0, i),
                            { ...item, value },
                            ...rest.map(newOption),
                            ...items.slice(i + 1),
                          ]);
                        }}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label={tr("删除选项 ") + (i + 1)}
                        onClick={() =>
                          setItems(items.filter((x) => x !== item))
                        }
                      >
                        <X />
                      </Button>
                    </>
                  );
                }}
              </SortableOptions>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setItems([...items, newOption()])}
              >
                <Plus />
                {tr("添加选项")}
              </Button>
              {repeated && <small role="alert">{tr("选项名称不能重复")}</small>}
            </div>
          )}
          {lost > 0 && (
            <div
              role="alert"
              className="flex gap-2 rounded-md bg-muted p-2 text-xs"
            >
              <TriangleAlert className="size-4 shrink-0 text-amber-500" />
              {tr("保存后，")}
              {lost} {tr("条无法转换的值将被清空。")}
            </div>
          )}
          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <Button type="button" variant="outline" size="sm" onClick={dismiss}>
              {tr("取消")}
            </Button>
            <Button type="submit" size="sm" disabled={invalid}>
              {field ? (lost ? tr("确认保存") : tr("保存")) : tr("创建字段")}
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}
const layouts = {
  grid: { title: tr("表格"), icon: Table2 },
  board: { title: tr("看板"), icon: Columns3 },
  calendar: { title: tr("月历"), icon: CalendarDays },
  gallery: { title: tr("画册"), icon: GalleryHorizontal },
  list: { title: tr("列表"), icon: List },
  form: { title: tr("表单"), icon: ClipboardList },
};
export function Views({
  reorder,
  fields,
  views,
  view,
  select,
  save,
}: {
  fields: Field[];
  reorder: (v: TableView[]) => void;
  views: TableView[];
  view: TableView;
  select: (id: string) => void;
  save: (v: TableView | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"list" | "new" | "edit">("list");
  const [name, setName] = useState("");
  const [layout, layoutChange] =
    useState<NonNullable<TableView["layout"]>>("grid");
  const [key, setKey] = useState<string>();
  const fallback = availableTitle(layouts[layout].title, views);
  const title = name.trim() || (mode === "new" ? fallback : "");
  const strip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = strip.current;
    const current = el?.querySelector<HTMLButtonElement>(
      '[aria-pressed="true"]',
    );
    if (!el || !current) return;
    const diff =
      current.getBoundingClientRect().left - el.getBoundingClientRect().left;
    if (diff < 0) el.scrollLeft += diff;
    else if (diff + current.offsetWidth > el.clientWidth)
      el.scrollLeft += diff + current.offsetWidth - el.clientWidth;
  }, [view.id, views]);
  const choices = fields.filter((f) =>
    layout === "board"
      ? f.type === "choice"
      : layout === "calendar"
        ? f.type === "date"
        : false,
  );
  const layoutField = (choices.find((f) => f.id === key) ?? choices[0])?.id;
  const invalid = ["calendar", "board"].includes(layout) && !layoutField;
  const duplicate = views.some(
    (v) => v.title === title && (mode === "new" || v.id !== view.id),
  );
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setMode("list");
      }}
    >
      <div className="view-tabs">
        <div
          className="view-strip"
          role="group"
          ref={strip}
          aria-label={tr("表格视图")}
        >
          {views.map((v) => {
            const Icon = layouts[v.layout ?? "grid"].icon;
            const content = (
              <>
                <Icon />
                <span className="truncate">{v.title}</span>
              </>
            );
            return v.id === view.id ? (
              <PopoverTrigger
                key={v.id}
                render={<Button variant="ghost" size="sm" />}
                title={v.title}
                aria-pressed={true}
                className="view-selector"
                onClick={() => setMode("list")}
              >
                {content}
                <ChevronDown className="size-3" />
              </PopoverTrigger>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                key={v.id}
                className="view-selector"
                title={v.title}
                aria-pressed={false}
                onClick={() => {
                  select(v.id);
                  setOpen(false);
                }}
              >
                {content}
              </Button>
            );
          })}
        </div>
        <PopoverTrigger
          render={<Button variant="ghost" size="sm" />}
          className="new-view"
          aria-label={tr("新建视图")}
          title={tr("新建视图")}
          onClick={() => {
            setName("");
            layoutChange("grid");
            setKey(undefined);
            setMode("new");
          }}
        >
          <Plus />
        </PopoverTrigger>
      </div>
      <PopoverContent
        align="start"
        aria-label={tr("表格视图")}
        className="w-60 gap-1"
      >
        {mode === "list" ? (
          <>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                let title = view.title + tr("（副本）");
                while (views.some((v) => v.title === title)) title += "+";
                save({
                  ...structuredClone(view),
                  id: crypto.randomUUID(),
                  title,
                });
                setOpen(false);
              }}
            >
              {tr("复制当前视图")}
            </Button>
            <div className="flex gap-1">
              {[-1, 1].map((d) => (
                <Button
                  key={d}
                  size="xs"
                  variant="ghost"
                  disabled={!views[views.indexOf(view) + d]}
                  onClick={() => {
                    const list = [...views],
                      i = list.indexOf(view);
                    list.splice(i + d, 0, ...list.splice(i, 1));
                    reorder(list);
                  }}
                >
                  {tr(d < 0 ? "上移视图" : "下移视图")}
                </Button>
              ))}
            </div>
            <Button
              variant="ghost"
              className="justify-start"
              onClick={() => {
                setName(view.title);
                layoutChange(view.layout ?? "grid");
                setKey(view.layoutField);
                setMode("edit");
              }}
            >
              <Pencil />
              {tr("编辑当前视图")}
            </Button>
          </>
        ) : (
          <form
            className="table-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (!title || duplicate || invalid) return;
              save(
                mode === "new"
                  ? {
                      id: crypto.randomUUID(),
                      title,
                      layout,
                      layoutField,
                      filter: "",
                      sort: false,
                    }
                  : { ...view, title, layout, layoutField },
              );
              setOpen(false);
            }}
          >
            <Input
              aria-label={tr("视图名称")}
              placeholder={mode === "new" ? fallback : tr("视图名称")}
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <Picker
              label={tr("视图布局")}
              value={layout}
              change={(v) => {
                layoutChange(v as typeof layout);
                setKey(undefined);
              }}
              options={Object.entries(layouts).map(([value, { title }]) => ({
                value,
                label: title,
              }))}
            />
            {layoutField && (
              <Picker
                label={tr("布局字段")}
                value={layoutField}
                change={setKey}
                options={choices.map((f) => ({ value: f.id, label: f.title }))}
              />
            )}
            {invalid && (
              <small role="alert">
                {layout === "board"
                  ? tr("请先添加单选字段")
                  : tr("请先添加日期字段")}
              </small>
            )}
            {duplicate && <small role="alert">{tr("视图名称已存在")}</small>}
            <Button type="submit" disabled={!title || duplicate || invalid}>
              {mode === "new" ? tr("创建视图") : tr("保存")}
            </Button>
            {mode === "edit" && view.id !== "default" && (
              <Button
                variant="ghost"
                type="button"
                onClick={() => {
                  save(null);
                  setOpen(false);
                }}
              >
                <Trash2 />
                {tr("删除视图，保留记录")}
              </Button>
            )}
          </form>
        )}
      </PopoverContent>
    </Popover>
  );
}
