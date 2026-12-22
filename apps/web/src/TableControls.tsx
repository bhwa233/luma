import { useState, type CSSProperties } from "react";
import { Check, ChevronDown, Plus, Table2, Pencil, Trash2 } from "lucide-react";
import type { Field, TableView } from "@luma/contracts";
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
const labels = { text: "文本", choice: "单选", date: "日期", note: "关联笔记" };
export function FieldEditor({
  fields,
  field,
  anchor,
  close,
  save,
}: {
  fields: Field[];
  field?: Field;
  anchor?: CSSProperties;
  close: () => void;
  save: (f: Field) => void;
}) {
  const [open, setOpen] = useState(!!field);
  const [name, setName] = useState(field?.title ?? "");
  const [type, setType] = useState<Field["type"]>(field?.type ?? "text");
  const [values, setValues] = useState(field?.options?.join("，") ?? "");
  const options = Array.from(
    new Set(
      values
        .split(/[,，]/)
        .map((v) => v.trim())
        .filter(Boolean),
    ),
  );
  const title = name.trim();
  const duplicate = fields.some((f) => f.id !== field?.id && f.title === title);
  const invalid = !title || duplicate || (type === "choice" && !options.length);
  function dismiss() {
    setOpen(false);
    setName("");
    setType("text");
    setValues("");
    close();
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
        aria-label={field ? "编辑字段" : "新增字段"}
      >
        {!field && (
          <>
            <Plus />
            字段
          </>
        )}
      </PopoverTrigger>
      <PopoverContent align={field ? "start" : "end"} aria-label="字段设置">
        <form
          className="table-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (invalid) return;
            save({
              id: field?.id ?? crypto.randomUUID(),
              title,
              type,
              ...(type === "choice" ? { options } : {}),
            });
            dismiss();
          }}
        >
          <strong>{field ? "编辑字段" : "新增字段"}</strong>
          <Input
            autoFocus
            aria-label="字段名称"
            placeholder="字段名称"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          {duplicate && <small role="alert">字段名称已存在</small>}
          {field ? (
            <small>字段类型 · {labels[type]}</small>
          ) : (
            <Picker
              label="字段类型"
              value={type}
              options={Object.entries(labels).map(([value, label]) => ({
                value,
                label,
              }))}
              change={(v) => setType(v as Field["type"])}
            />
          )}
          {type === "choice" &&
            (field ? (
              <small>选项 · {values}</small>
            ) : (
              <Input
                aria-label="单选选项"
                placeholder="选项，用逗号分隔"
                value={values}
                onChange={(e) => setValues(e.target.value)}
              />
            ))}
          <Button type="submit" disabled={invalid}>
            {field ? "保存" : "创建字段"}
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}
export function Views({
  views,
  view,
  select,
  save,
}: {
  views: TableView[];
  view: TableView;
  select: (id: string) => void;
  save: (v: TableView | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"list" | "new" | "edit">("list");
  const [name, setName] = useState("");
  const title = name.trim();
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
        aria-label="表格视图"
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
                setMode("new");
              }}
            >
              <Plus />
              新建视图
            </Button>
            <Button
              variant="ghost"
              className="justify-start"
              onClick={() => {
                setName(view.title);
                setMode("edit");
              }}
            >
              <Pencil />
              编辑当前视图
            </Button>
          </>
        ) : (
          <form
            className="table-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (!title || duplicate) return;
              save(
                mode === "new"
                  ? { id: crypto.randomUUID(), title, filter: "", sort: false }
                  : { ...view, title },
              );
              setOpen(false);
            }}
          >
            <Input
              aria-label="视图名称"
              placeholder="视图名称"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            {duplicate && <small role="alert">视图名称已存在</small>}
            <Button type="submit" disabled={!title || duplicate}>
              {mode === "new" ? "创建视图" : "保存"}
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
                删除视图，保留记录
              </Button>
            )}
          </form>
        )}
      </PopoverContent>
    </Popover>
  );
}
