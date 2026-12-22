import { tr } from "./i18n";
import { useContext } from "react";
import { Workspace } from "./References";
import { initialFields } from "./table-adapter";
import {
  displayFormula,
  encodeFormula,
  validFormula,
  refName,
  type Sheet,
} from "./derived";
import { convertColumn, displayValue } from "./field-values";
import { statusColors } from "./table-adapter";
import { useState, type CSSProperties } from "react";
import {
  Check,
  X,
  GripVertical,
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
const labels = {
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
  fields,
  field,
  anchor,
  close,
  save,
  rows,
  notes,
}: {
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
        original: v,
        value: v,
      })) ?? [],
  );
  const options = items.map((o) => o.value.trim()).filter(Boolean);
  const title = name.trim();
  const duplicate = fields.some((f) => f.id !== field?.id && f.title === title);
  const repeated =
    (type === "choice" || type === "multi") &&
    new Set(options).size !== options.length;
  const invalid =
    (type === "relation" && !dest) ||
    (type === "lookup" && (!link || !output)) ||
    (type === "formula" && !validFormula(formula)) ||
    !title ||
    duplicate ||
    repeated ||
    ((type === "choice" || type === "multi") && !options.length);
  const draft: Field = {
    id: field?.id ?? "",
    title,
    type,
    ...(type === "relation"
      ? { targetTable: dest?.id }
      : type === "lookup"
        ? { relation: link?.id, targetField: output?.id }
        : type === "formula"
          ? {
              formula,
              dependencies: [
                ...new Set(
                  Array.from(formula.matchAll(/\{([\w-]+)\}/g), (m) => m[1]),
                ),
              ],
            }
          : {}),
    ...(type === "choice" || type === "multi"
      ? {
          options,
          optionIds: items.filter((o) => o.value.trim()).map((o) => o.id),
        }
      : {}),
  };
  const renames = new Map(
    items.filter((i) => i.original).map((i) => [i.original, i.value.trim()]),
  );
  const edits = convertColumn(rows, notes, field, draft, renames);
  const lost = edits.filter((e) => !e.after).length;
  function newOption(value = "") {
    return { id: crypto.randomUUID(), original: "", value };
  }
  function changeType(next: Field["type"]) {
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
        style={anchor}
        className={anchor ? "absolute opacity-0" : ""}
        aria-label={field ? tr("编辑字段") : tr("新增字段")}
      >
        {!field && (
          <>
            <Plus />
            {tr("字段")}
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
              placeholder={tr("字段名称")}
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
              options={Object.entries(labels).map(([value, label]) => ({
                value,
                label,
              }))}
              change={(v) => changeType(v as Field["type"])}
            />
          </div>
          {type === "relation" && dest && (
            <>
              <small>{tr("目标表")}</small>
              {picker(tr("目标表"), tables, dest.id, (targetTable) =>
                configure({ targetTable }),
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
                aria-label={tr("公式表达式")}
                placeholder={tr("DATE_DIFF({截止日期}, TODAY())")}
                value={expr}
                onChange={(e) => expression(e.target.value)}
              />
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
              <small>SUM · IF · CONCAT · TODAY · DATE_DIFF</small>
              {expr && !validFormula(formula) && (
                <small role="alert">{tr("公式或字段引用无效")}</small>
              )}
            </>
          )}
          {(type === "choice" || type === "multi") && (
            <div>
              <small>{tr("选项")}</small>
              <div className="max-h-48 overflow-auto">
                {items.map((item, i) => (
                  <div
                    key={item.id}
                    className="flex items-center gap-1"
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      move(
                        items.findIndex(
                          (x) =>
                            x.id ===
                            e.dataTransfer.getData("application/x-luma-option"),
                        ),
                        i,
                      );
                    }}
                  >
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      draggable
                      aria-label={tr("移动选项 ") + (i + 1)}
                      onDragStart={(e) =>
                        e.dataTransfer.setData(
                          "application/x-luma-option",
                          item.id,
                        )
                      }
                      onKeyDown={(e) => {
                        if (["ArrowUp", "ArrowDown"].includes(e.key)) {
                          e.preventDefault();
                          move(i, i + (e.key === "ArrowUp" ? -1 : 1));
                        }
                      }}
                    >
                      <GripVertical />
                    </Button>
                    <span
                      className="size-2 shrink-0 rounded-full"
                      style={{
                        background: statusColors[i % statusColors.length],
                      }}
                    />
                    <Input
                      className="min-w-0 flex-1! border-transparent shadow-none"
                      aria-label={
                        labels[type] + tr("选项") + (i ? " " + (i + 1) : "")
                      }
                      value={item.value}
                      placeholder={tr("选项名称")}
                      onChange={(e) => {
                        const [value, ...rest] = e.target.value.split(/[,，]/);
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
                      onClick={() => setItems(items.filter((x) => x !== item))}
                    >
                      <X />
                    </Button>
                  </div>
                ))}
              </div>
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
export function Views({
  fields,
  views,
  view,
  select,
  save,
}: {
  fields: Field[];
  views: TableView[];
  view: TableView;
  select: (id: string) => void;
  save: (v: TableView | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"list" | "new" | "edit">("list");
  const [name, setName] = useState("");
  const title = name.trim();
  const [layout, layoutChange] =
    useState<NonNullable<TableView["layout"]>>("grid");
  const [key, setKey] = useState<string>();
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
        setMode("list");
      }}
    >
      <PopoverTrigger render={<Button variant="ghost" size="sm" />}>
        <Table2 />
        {view.title}
        <ChevronDown />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        aria-label={tr("表格视图")}
        className="w-60 gap-1"
      >
        {mode === "list" ? (
          <>
            {views.map((v) => (
              <Button
                key={v.id}
                variant="ghost"
                className="justify-start"
                onClick={() => {
                  select(v.id);
                  setOpen(false);
                }}
              >
                <Table2 />
                {v.title}
                {view.id === v.id && <Check className="ml-auto" />}
              </Button>
            ))}
            <hr className="border-border" />
            <Button
              variant="ghost"
              className="justify-start"
              onClick={() => {
                setName("");
                layoutChange("grid");
                setKey(undefined);
                setMode("new");
              }}
            >
              <Plus />
              {tr("新建视图")}
            </Button>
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
              placeholder={tr("视图名称")}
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
              options={Object.entries({
                grid: tr("表格"),
                board: tr("看板"),
                calendar: tr("月历"),
                gallery: tr("画册"),
              }).map(([value, label]) => ({ value, label }))}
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
