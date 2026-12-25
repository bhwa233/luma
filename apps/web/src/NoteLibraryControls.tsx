import { useState, type CSSProperties } from "react";
import {
  Check,
  Eye,
  EyeOff,
  Pencil,
  Trash2,
  X,
  SlidersHorizontal,
} from "lucide-react";
import type {
  NoteLibrary,
  NotePropertyField,
  NotePropertyValues,
  Resource,
} from "@luma/contracts";
import { notePropertyFieldSchema, validateNoteProperty } from "@luma/contracts";
import { tr } from "./i18n";
import { Input } from "./ui/input";
import { Button } from "./ui/button";
import { Popover, PopoverTrigger, PopoverContent } from "./ui/popover";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "./ui/dialog";
import { Picker } from "./TableControls";
const propertyTypes = [
  { value: "text", label: tr("文本") },
  { value: "number", label: tr("数字") },
  { value: "date", label: tr("日期") },
  { value: "choice", label: tr("单选") },
  { value: "multi", label: tr("多选") },
  { value: "check", label: tr("复选框") },
] as const;

export function PropertyManager({
  config,
  disabled,
  hidden,
  toggle,
  change,
  remove,
}: {
  config: NoteLibrary;
  disabled: boolean;
  hidden: string[];
  toggle: (id: string) => void;
  change: (field: NotePropertyField) => Promise<boolean>;
  remove: (id: string) => Promise<boolean>;
}) {
  const [opened, open] = useState(false);
  const [editing, edit] = useState<NotePropertyField>();
  const [confirm, setConfirm] = useState<NotePropertyField>();
  const [name, title] = useState("");
  const [type, setType] = useState<NotePropertyField["type"]>("text");
  const [options, setOptions] = useState("");
  const [pending, setPending] = useState(false);
  const [error, fail] = useState("");
  const choice = type === "choice" || type === "multi";
  function reset() {
    edit(undefined);
    title("");
    setType("text");
    setOptions("");
    fail("");
  }
  function start(f: NotePropertyField) {
    edit(f);
    title(f.title);
    setType(f.type);
    setOptions(f.options?.join("，") ?? "");
    fail("");
  }
  async function submit() {
    if (pending || disabled) return;
    try {
      const f = notePropertyFieldSchema.parse({
        id: editing?.id ?? "np-" + crypto.randomUUID(),
        title: name,
        type,
        ...(choice
          ? {
              options: [
                ...new Set(
                  options
                    .split(/[,，]/)
                    .map((v) => v.trim())
                    .filter(Boolean),
                ),
              ],
            }
          : {}),
      });
      if (
        config.fields.some(
          (x) =>
            x.id !== f.id &&
            x.title.toLocaleLowerCase() === f.title.toLocaleLowerCase(),
        )
      )
        throw Error(tr("属性名称已存在"));
      if (editing?.options?.some((x) => !f.options?.includes(x)))
        throw Error(tr("已有选项不可移除，只能追加"));
      setPending(true);
      if (await change(f)) reset();
      else fail(tr("保存失败，请重试"));
    } catch (e) {
      fail(
        e instanceof Error && !("issues" in e)
          ? e.message
          : tr("请填写有效的属性名称和选项"),
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <Popover
      open={opened}
      onOpenChange={(v) => {
        open(v);
        if (!v) {
          reset();
          setConfirm(undefined);
        }
      }}
    >
      <PopoverTrigger
        render={<Button size="sm" variant="ghost" disabled={disabled} />}
      >
        <SlidersHorizontal />
        {tr("属性管理")}
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-80 max-w-[calc(100vw-24px)] max-h-[min(75vh,var(--available-height))] overflow-auto"
      >
        <div className="flex items-center justify-between border-b border-border pb-2">
          <strong>{tr("管理笔记属性")}</strong>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={tr("关闭")}
            onClick={() => open(false)}
          >
            <X />
          </Button>
        </div>
        {config.fields.length === 0 && (
          <p className="text-muted-foreground text-xs">
            {tr("为所有笔记添加自定义属性。")}
          </p>
        )}
        {config.fields.map((f) => (
          <div key={f.id} className="flex gap-1 items-center min-w-0">
            <span className="text-xs text-muted-foreground shrink-0">
              {propertyTypes.find((x) => x.value === f.type)?.label}
            </span>
            <span className="flex-1 min-w-0 truncate" title={f.title}>
              {f.title}
            </span>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={tr("显示或隐藏属性") + " " + f.title}
              onClick={() => toggle(f.id)}
            >
              {hidden.includes(f.id) ? <EyeOff /> : <Eye />}
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={tr("编辑属性") + " " + f.title}
              onClick={() => start(f)}
            >
              <Pencil />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              disabled={pending}
              aria-label={tr("删除属性") + " " + f.title}
              onClick={() => setConfirm(f)}
            >
              <Trash2 />
            </Button>
          </div>
        ))}
        {confirm && (
          <div className="p-2 border border-border rounded-md">
            <p>{tr("移除属性列不会删除笔记正文或历史数据。")}</p>
            <p className="font-medium truncate">{confirm.title}</p>
            <div className="flex gap-2 justify-end">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setConfirm(undefined)}
              >
                {tr("取消")}
              </Button>
              <Button
                variant="destructive"
                size="sm"
                disabled={pending}
                onClick={async () => {
                  setPending(true);
                  try {
                    if (await remove(confirm.id)) {
                      setConfirm(undefined);
                      reset();
                    } else fail(tr("保存失败，请重试"));
                  } catch {
                    fail(tr("保存失败，请重试"));
                  } finally {
                    setPending(false);
                  }
                }}
              >
                {tr("确认删除")}
              </Button>
            </div>
          </div>
        )}
        <div className="border-t border-border pt-3 flex flex-col gap-2">
          <strong>{tr(editing ? "编辑属性" : "新增属性")}</strong>
          <Input
            aria-label={tr("属性名称")}
            value={name}
            maxLength={80}
            onChange={(e) => title(e.target.value)}
            placeholder={tr("属性名称")}
          />
          {!editing ? (
            <Picker
              label={tr("属性类型")}
              value={type}
              options={propertyTypes.map((x) => ({ ...x }))}
              change={(v) => setType(v as NotePropertyField["type"])}
            />
          ) : (
            <p className="text-muted-foreground">
              {propertyTypes.find((x) => x.value === type)?.label}
            </p>
          )}
          {choice && (
            <Input
              aria-label={tr("属性选项")}
              placeholder={tr("选项，用逗号分隔")}
              value={options}
              onChange={(e) => setOptions(e.target.value)}
            />
          )}
          {error && (
            <p role="alert" className="text-destructive text-xs">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            {editing && (
              <Button variant="outline" onClick={reset}>
                {tr("取消")}
              </Button>
            )}
            <Button
              className="flex-1"
              disabled={disabled || pending || !name.trim()}
              onClick={() => void submit()}
            >
              {tr(editing ? "保存" : "添加属性")}
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function PropertyInput({
  field,
  value,
  change,
}: {
  field: NotePropertyField;
  value: string;
  change: (v: string) => void;
}) {
  if (field.type === "choice")
    return (
      <Picker
        label={field.title}
        value={value}
        options={[
          { value: "", label: tr("未填写") },
          ...(field.options ?? []).map((v) => ({ value: v, label: v })),
        ]}
        change={change}
      />
    );
  if (field.type === "multi")
    return (
      <div className="flex flex-wrap gap-1" aria-label={field.title}>
        {(field.options ?? []).map((o) => {
          const selected = value.split("，").includes(o);
          return (
            <Button
              type="button"
              key={o}
              size="sm"
              variant={selected ? "secondary" : "outline"}
              aria-pressed={selected}
              onClick={() =>
                change(
                  selected
                    ? value
                        .split("，")
                        .filter((x) => x !== o)
                        .join("，")
                    : [...value.split("，").filter(Boolean), o].join("，"),
                )
              }
            >
              {selected && <Check />}
              {o}
            </Button>
          );
        })}
      </div>
    );
  if (field.type === "check")
    return (
      <div className="flex gap-2 items-center">
        <Button
          type="button"
          size="sm"
          variant={value === "true" ? "secondary" : "outline"}
          aria-label={field.title}
          role="checkbox"
          aria-checked={value === "true"}
          onClick={() => change(value === "true" ? "false" : "true")}
        >
          {value === "true" && <Check />}
          {tr(value === "true" ? "已勾选" : "未勾选")}
        </Button>
        {value && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => change("")}
          >
            {tr("清空")}
          </Button>
        )}
      </div>
    );
  return (
    <Input
      aria-label={field.title}
      type={field.type === "date" ? "date" : "text"}
      inputMode={field.type === "number" ? "decimal" : undefined}
      value={value}
      maxLength={10000}
      onChange={(e) => change(e.target.value)}
    />
  );
}

export function NotePropertyEditor({
  note,
  fields,
  anchor,
  mobile,
  close,
  save,
}: {
  note: Resource;
  fields: NotePropertyField[];
  anchor?: CSSProperties;
  mobile: boolean;
  close: () => void;
  save: (patch: NotePropertyValues) => Promise<boolean>;
}) {
  const [draft, update] = useState<NotePropertyValues>(() =>
    Object.fromEntries(
      fields.map((f) => [
        f.id,
        note.kind === "note"
          ? (note.pageStyle?.noteProperties?.[f.id] ?? "")
          : "",
      ]),
    ),
  );
  const [pending, setPending] = useState(false);
  const [error, fail] = useState("");
  const submit = async () => {
    if (pending) return;
    try {
      const patch = Object.fromEntries(
        fields.map((f) => [f.id, validateNoteProperty(f, draft[f.id] ?? "")]),
      );
      setPending(true);
      if (await save(patch)) close();
      else fail(tr("笔记已更新或保存失败，请关闭后重试。"));
    } catch {
      fail(tr("属性值无效，请检查输入。"));
    } finally {
      setPending(false);
    }
  };
  const form = (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      className="flex flex-col gap-3"
    >
      {fields.map((f) => (
        <div className="grid gap-1" key={f.id}>
          <label className="text-xs font-medium text-muted-foreground">
            {f.title}
          </label>
          <PropertyInput
            field={f}
            value={draft[f.id] ?? ""}
            change={(v) => update((old) => ({ ...old, [f.id]: v }))}
          />
        </div>
      ))}
      {error && (
        <p role="alert" className="text-destructive text-xs">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={close}
          disabled={pending}
        >
          {tr("取消")}
        </Button>
        <Button size="sm" type="submit" disabled={pending}>
          {tr("保存")}
        </Button>
      </div>
    </form>
  );
  if (!mobile && anchor)
    return (
      <Popover
        open
        onOpenChange={(v, details) => {
          if (!v && details.reason !== "trigger-press" && !pending) close();
        }}
      >
        <PopoverTrigger
          style={anchor}
          className="absolute opacity-0 pointer-events-none"
          aria-label={tr("编辑笔记属性")}
        />
        <PopoverContent align="start" className="w-72">
          <strong>{fields[0]?.title}</strong>
          {form}
        </PopoverContent>
      </Popover>
    );
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !pending) close();
      }}
    >
      <DialogContent
        className={
          mobile
            ? "!top-auto !bottom-0 !left-0 !translate-x-0 !translate-y-0 !max-w-none rounded-b-none max-h-[80dvh] overflow-auto"
            : "max-h-[80dvh] overflow-auto"
        }
      >
        <DialogTitle>
          {note.title} · {tr("自定义属性")}
        </DialogTitle>
        <DialogDescription>{tr("修改将保存到原笔记。")}</DialogDescription>
        {form}
      </DialogContent>
    </Dialog>
  );
}

export function ViewNameDialog({
  initial,
  title,
  close,
  save,
}: {
  initial: string;
  title: string;
  close: () => void;
  save: (v: string) => Promise<boolean>;
}) {
  const [name, setName] = useState(initial);
  const [error, fail] = useState("");
  const [pending, setPending] = useState(false);
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !pending) close();
      }}
    >
      <DialogContent>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>
          {tr("保存当前筛选、排序和显示设置。")}
        </DialogDescription>
        <form
          className="flex flex-col gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!name.trim() || pending) return;
            setPending(true);
            try {
              if (await save(name.trim())) close();
              else fail(tr("保存失败或名称重复"));
            } catch {
              fail(tr("保存失败或名称重复"));
            } finally {
              setPending(false);
            }
          }}
        >
          <Input
            autoFocus
            aria-label={tr("视图名称")}
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
          />
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          <div className="flex gap-2 justify-end">
            <Button type="button" variant="outline" onClick={close}>
              {tr("取消")}
            </Button>
            <Button type="submit" disabled={pending || !name.trim()}>
              {tr("保存")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
