import { BoardSelect } from "./BoardSelect";
import { useState, useMemo, useContext, type CSSProperties } from "react";
import {
  Check,
  Eye,
  EyeOff,
  Pencil,
  Trash2,
  X,
  SlidersHorizontal,
  ChevronDown,
  ChevronRight,
  Hash,
  Plus,
} from "lucide-react";
import type {
  NoteLibrary,
  NotePropertyField,
  NotePropertyValues,
  NoteMetadataPatch,
  NoteTag,
  Resource,
} from "@luma/contracts";
import {
  notePropertyFieldSchema,
  validateNoteProperty,
  noteMeta,
  propertyText,
  noteTagIds,
  canonicalTag,
  tagPath,
  noteLibrary,
  withNoteMetadata,
  withNoteLibrary,
  mergeNoteTag,
  matchesNoteTag,
  HOME_BOARD_ID,
  isMapId,
  normalizeNoteName,
  libraryPath,
} from "@luma/contracts";
import { Workspace } from "./workspace-context";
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
  { value: "list", label: tr("列表") },
  { value: "reference", label: tr("笔记引用") },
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
  const [defaultText, setDefaultText] = useState("");
  const [pending, setPending] = useState(false);
  const [error, fail] = useState("");
  const choice = type === "choice" || type === "multi";
  function reset() {
    edit(undefined);
    title("");
    setType("text");
    setOptions("");
    setDefaultText("");
    fail("");
  }
  function start(f: NotePropertyField) {
    edit(f);
    title(f.title);
    setType(f.type);
    setOptions(f.options?.join("，") ?? "");
    setDefaultText(propertyText(f.defaultValue));
    fail("");
  }
  async function submit() {
    if (pending || disabled) return;
    try {
      const f = notePropertyFieldSchema.parse({
        id: editing?.id ?? "np-" + crypto.randomUUID(),
        title: name,
        type,
        ...(type !== "reference" && defaultText !== ""
          ? { defaultValue: defaultText }
          : {}),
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
          {type !== "reference" && (
            <Input
              aria-label={tr("默认值")}
              placeholder={tr("默认值（可选）")}
              value={defaultText}
              onChange={(e) => setDefaultText(e.target.value)}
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
  resources = [],
}: {
  field: NotePropertyField;
  value: string;
  change: (v: string) => void;
  resources?: Resource[];
}) {
  if (field.type === "reference")
    return (
      <BoardSelect
        label={field.title}
        value={value}
        options={[
          { value: "", label: tr("未填写") },
          ...resources
            .filter(
              (r) =>
                r.kind === "note" &&
                !r.deleted &&
                !r.purged &&
                !r.detailOf &&
                !isMapId(r.id) &&
                r.id !== HOME_BOARD_ID,
            )
            .map((r) => ({
              value: r.id,
              label:
                libraryPath(r, new Map(resources.map((x) => [x.id, x]))) +
                " / " +
                r.title,
            })),
          ...(value && !resources.some((r) => r.id === value)
            ? [{ value, label: tr("不可用的笔记") }]
            : []),
        ]}
        change={change}
      />
    );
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
      placeholder={field.type === "list" ? tr("选项，用逗号分隔") : undefined}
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
  config,
  resources = [],
  saveMetadata,
}: {
  note: Resource;
  fields: NotePropertyField[];
  anchor?: CSSProperties;
  mobile: boolean;
  close: () => void;
  save: (patch: NotePropertyValues) => Promise<boolean>;
  config?: NoteLibrary;
  resources?: Resource[];
  saveMetadata?: (patch: NoteMetadataPatch) => Promise<boolean>;
}) {
  const [draft, update] = useState<NotePropertyValues>(() =>
    Object.fromEntries(
      fields.map((f) => [
        f.id,
        note.kind === "note"
          ? propertyText(noteMeta(note).properties?.[f.id])
          : "",
      ]),
    ),
  );
  const [tagIds, setTagIds] = useState(() =>
    config ? noteTagIds(note, config) : [],
  );
  const [aliasText, setAliasText] = useState(() =>
    (noteMeta(note).aliases ?? []).join("，"),
  );
  const [pending, setPending] = useState(false);
  const [error, fail] = useState("");
  const submit = async () => {
    if (pending) return;
    try {
      const patch = Object.fromEntries(
        fields
          .filter(
            (f) =>
              (draft[f.id] ?? "") !==
              propertyText(noteMeta(note).properties?.[f.id]),
          )
          .map((f) => [f.id, validateNoteProperty(f, draft[f.id] ?? "")]),
      );
      setPending(true);
      const ok = saveMetadata
        ? await saveMetadata({
            properties: patch,
            tagIds,
            aliases: [
              ...new Set(
                aliasText
                  .split(/[,，]/)
                  .map((x) => x.trim())
                  .filter(Boolean),
              ),
            ],
          })
        : await save(patch);
      if (ok) close();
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
      {saveMetadata && config && (
        <>
          <div className="grid gap-1">
            <label className="text-xs font-medium text-muted-foreground">
              {tr("别名")}
            </label>
            <Input
              aria-label={tr("别名")}
              value={aliasText}
              onChange={(e) => setAliasText(e.target.value)}
              placeholder={tr("选项，用逗号分隔")}
            />
          </div>
          <div className="grid gap-1">
            <label className="text-xs font-medium text-muted-foreground">
              {tr("标签")}
            </label>
            <TagPicker config={config} selected={tagIds} change={setTagIds} />
          </div>
        </>
      )}
      {fields.map((f) => (
        <div className="grid gap-1" key={f.id}>
          <label className="text-xs font-medium text-muted-foreground">
            {f.title}
          </label>
          <PropertyInput
            field={f}
            resources={resources}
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

function TagPicker({
  config,
  selected,
  change,
}: {
  config: NoteLibrary;
  selected: string[];
  change: (ids: string[]) => void;
}) {
  const [query, setQuery] = useState("");
  const tags = (config.tags ?? [])
    .filter((t) => !t.mergedInto)
    .sort((a, b) =>
      tagPath(config.tags ?? [], a.id).localeCompare(
        tagPath(config.tags ?? [], b.id),
      ),
    );
  return (
    <div className="flex flex-col gap-1">
      <Input
        aria-label={tr("搜索标签")}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={tr("搜索标签")}
      />
      <div className="max-h-36 overflow-auto flex flex-wrap gap-1 py-1">
        {tags
          .filter((t) =>
            normalizeNoteName(tagPath(tags, t.id)).includes(
              normalizeNoteName(query),
            ),
          )
          .map((t) => (
            <Button
              type="button"
              key={t.id}
              size="sm"
              variant={selected.includes(t.id) ? "secondary" : "outline"}
              aria-pressed={selected.includes(t.id)}
              onClick={() =>
                change(
                  selected.includes(t.id)
                    ? selected.filter((x) => x !== t.id)
                    : [...selected, t.id],
                )
              }
            >
              {selected.includes(t.id) && <Check />}
              {tagPath(tags, t.id)}
            </Button>
          ))}
        {!tags.length && (
          <span className="text-xs text-muted-foreground">
            {tr("在侧栏创建标签")}
          </span>
        )}
      </div>
    </div>
  );
}
export function NoteMetadataPanel({
  note,
  mobile,
  inlineTrigger = false,
  expanded,
  setExpanded,
}: {
  note: Resource;
  mobile: boolean;
  inlineTrigger?: boolean;
  expanded: boolean;
  setExpanded: (v: boolean) => void;
}) {
  const { all, items, save, guest, ready, open } = useContext(Workspace);
  const config = useMemo(() => noteLibrary(all), [all]);
  const meta = noteMeta(note),
    tags = noteTagIds(note, config);
  const [editing, setEditing] = useState<Resource>();
  if (
    guest ||
    note.kind !== "note" ||
    note.detailOf ||
    isMapId(note.id) ||
    note.id === HOME_BOARD_ID
  )
    return null;
  const count =
    tags.length +
    (meta.aliases?.length ?? 0) +
    Object.keys(meta.properties ?? {}).length;
  async function persist(patch: NoteMetadataPatch) {
    if (!editing || note.revision !== editing.revision || !ready) return false;
    setExpanded(true);
    try {
      return (
        (await save(withNoteMetadata(note, config, patch, items), {
          op: "command",
          label: tr("编辑笔记元数据"),
        })) === true
      );
    } catch {
      return false;
    }
  }
  const editor = editing && (
    <NotePropertyEditor
      key={editing.id + ":" + editing.revision}
      note={editing}
      fields={config.fields}
      config={config}
      resources={items}
      mobile={mobile}
      close={() => setEditing(undefined)}
      save={async (properties) => persist({ properties })}
      saveMetadata={persist}
    />
  );
  if (inlineTrigger)
    return (
      <>
        {!note.pageStyle?.locked && (
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={tr("编辑属性")}
            title={tr("编辑属性")}
            disabled={!ready}
            onClick={() => setEditing(note)}
          >
            <SlidersHorizontal />
          </Button>
        )}
        {editor}
      </>
    );
  return (
    <section
      aria-label={tr("笔记属性")}
      className="mb-5 rounded-lg border border-border bg-muted/30 px-3 py-1"
    >
      <div className="flex items-center gap-1 h-8">
        <Button
          variant="ghost"
          size="sm"
          className="justify-start flex-1"
          onClick={() => setExpanded(!expanded)}
          aria-expanded={expanded}
        >
          {expanded ? <ChevronDown /> : <ChevronRight />}
          {tr("笔记属性")}
        </Button>
        <span className="text-xs text-muted-foreground">{count}</span>
        {!note.pageStyle?.locked && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setEditing(note)}
            disabled={!ready}
          >
            {tr("编辑属性")}
          </Button>
        )}
      </div>
      {expanded && (
        <div className="grid gap-2 py-2 text-sm">
          <div className="grid grid-cols-[6rem_1fr] items-start">
            <span className="text-muted-foreground">{tr("标签")}</span>
            <div className="flex flex-wrap gap-1">
              {tags.map((id) => (
                <span key={id} className="bg-muted rounded px-2 py-0.5 text-xs">
                  #{tagPath(config.tags ?? [], id)}
                </span>
              ))}
              {!tags.length && <span className="text-muted-foreground">—</span>}
            </div>
          </div>
          <div className="grid grid-cols-[6rem_1fr]">
            <span className="text-muted-foreground">{tr("别名")}</span>
            <span className="break-words min-w-0">
              {meta.aliases?.join("，") || "—"}
            </span>
          </div>
          {config.fields.map((f) => (
            <div key={f.id} className="grid grid-cols-[6rem_1fr] items-start">
              <span className="text-muted-foreground truncate">{f.title}</span>
              {f.type === "reference" &&
              items.some((r) => r.id === meta.properties?.[f.id]) ? (
                <Button
                  variant="link"
                  size="sm"
                  className="justify-start p-0 h-auto"
                  onClick={() =>
                    open(items.find((r) => r.id === meta.properties?.[f.id])!)
                  }
                >
                  {items.find((r) => r.id === meta.properties?.[f.id])!.title}
                </Button>
              ) : (
                <span className="min-w-0 break-words">
                  {propertyText(meta.properties?.[f.id]) || "—"}
                </span>
              )}
            </div>
          ))}
        </div>
      )}
      {editor}
    </section>
  );
}
export function TagSidebar({
  active,
  onSelect,
  ensureHome,
}: {
  active?: string;
  onSelect: (id?: string) => void;
  ensureHome?: () => Promise<void>;
}) {
  const { all, items, save, ready } = useContext(Workspace);
  const config = useMemo(() => noteLibrary(all), [all]);
  const home = all.find((r) => r.id === HOME_BOARD_ID);
  const tags = (config.tags ?? [])
    .filter((t) => !t.mergedInto)
    .sort((a, b) =>
      tagPath(config.tags ?? [], a.id).localeCompare(
        tagPath(config.tags ?? [], b.id),
      ),
    );
  const counts = useMemo(() => {
    const c = new Map<string, number>();
    for (const r of items) {
      if (r.kind !== "note") continue;
      const assigned = new Set<string>();
      for (const id of noteTagIds(r, config)) {
        let p: string | undefined = id;
        while (p && !assigned.has(p)) {
          assigned.add(p);
          const parent: string | undefined = config.tags?.find(
            (t) => t.id === p,
          )?.parentId;
          p = parent ? canonicalTag(config.tags ?? [], parent) : undefined;
        }
      }
      for (const id of assigned) c.set(id, (c.get(id) ?? 0) + 1);
    }
    return c;
  }, [items, config]);
  const [expanded, expand] = useState(true);
  const [manage, setManage] = useState(false),
    [editing, setEditing] = useState<NoteTag>(),
    [name, setName] = useState(""),
    [parent, setParent] = useState(""),
    [target, setTarget] = useState(""),
    [merging, setMerging] = useState(false),
    [pending, setPending] = useState(false),
    [error, fail] = useState("");
  const [collapsed, collapse] = useState<string[]>([]);
  const start = (t?: NoteTag) => {
    setEditing(t);
    setName(t?.name ?? "");
    setParent(t?.parentId ?? "");
    setTarget("");
    setMerging(false);
    fail("");
  };
  async function commit(next: NoteLibrary) {
    if (!home || pending || !ready) return false;
    setPending(true);
    try {
      if (
        await save(withNoteLibrary(home, next), {
          op: "command",
          label: tr("设置笔记属性与视图"),
        })
      ) {
        start();
        return true;
      }
      fail(tr("保存失败，请重试"));
    } catch {
      fail(tr("标签重复、层级冲突或保存失败"));
    } finally {
      setPending(false);
    }
    return false;
  }
  const depth = (t: NoteTag) =>
    tagPath(config.tags ?? [], t.id).split("/").length - 1;
  function visible(t: NoteTag) {
    let p = t.parentId;
    const seen = new Set<string>();
    while (p && !seen.has(p)) {
      if (collapsed.includes(p)) return false;
      seen.add(p);
      p = tags.find((x) => x.id === p)?.parentId;
    }
    return true;
  }
  return (
    <section
      className="border-t border-border mt-3 px-1 pt-2"
      aria-label={tr("标签")}
    >
      <div className="flex items-center gap-1">
        <Button
          className="flex-1 justify-start"
          variant="ghost"
          size="sm"
          aria-expanded={expanded}
          onClick={() => expand(!expanded)}
        >
          {expanded ? <ChevronDown /> : <ChevronRight />}
          {tr("标签")}
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={tr("管理标签")}
          disabled={!ready}
          onClick={async () => {
            start();
            try {
              if (!home) await ensureHome?.();
              setManage(true);
            } catch {
              fail(tr("保存失败，请重试"));
            }
          }}
        >
          <Plus />
        </Button>
      </div>
      {expanded &&
        tags.filter(visible).map((t) => (
          <div
            key={t.id}
            className="flex items-center gap-0"
            style={{ paddingLeft: Math.min(depth(t), 6) * 10 }}
          >
            {tags.some((x) => x.parentId === t.id) ? (
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={tr("展开或折叠标签") + " " + t.name}
                onClick={() =>
                  collapse((old) =>
                    old.includes(t.id)
                      ? old.filter((x) => x !== t.id)
                      : [...old, t.id],
                  )
                }
              >
                {collapsed.includes(t.id) ? <ChevronRight /> : <ChevronDown />}
              </Button>
            ) : (
              <span className="w-5 shrink-0" />
            )}
            <Button
              variant={active === t.id ? "secondary" : "ghost"}
              size="sm"
              className="flex-1 justify-start min-w-0"
              onClick={() => onSelect(t.id)}
            >
              <Hash />
              <span className="truncate flex-1 text-left">{t.name}</span>
              <span className="text-xs text-muted-foreground">
                {counts.get(t.id) ?? 0}
              </span>
            </Button>
          </div>
        ))}
      {manage && (
        <Dialog
          open
          onOpenChange={(v) => {
            if (!v && !pending) setManage(false);
          }}
        >
          <DialogContent
            showCloseButton={false}
            className="max-h-[80dvh] overflow-auto max-md:!top-auto max-md:!bottom-0 max-md:!left-0 max-md:!translate-x-0 max-md:!translate-y-0 max-md:!max-w-none max-md:rounded-b-none"
          >
            <div className="flex justify-between items-center">
              <DialogTitle>{tr("管理标签")}</DialogTitle>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={tr("关闭标签管理")}
                disabled={pending}
                onClick={() => setManage(false)}
              >
                <X />
              </Button>
            </div>
            <DialogDescription>
              {tr("标签改名与合并不会复制笔记。")}
            </DialogDescription>
            <div className="max-h-48 overflow-auto flex flex-col gap-1">
              {tags.map((t) => (
                <div key={t.id} className="flex gap-1 items-center">
                  <span className="flex-1 truncate text-sm">
                    {tagPath(tags, t.id)}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={tr("编辑标签") + " " + t.name}
                    disabled={pending}
                    onClick={() => start(t)}
                  >
                    <Pencil />
                  </Button>
                </div>
              ))}
            </div>
            <div className="grid gap-2">
              <strong>{tr(editing ? "编辑标签" : "新增标签")}</strong>
              <Input
                aria-label={tr("标签名称")}
                disabled={pending}
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={80}
              />
              <Picker
                label={tr("上级标签")}
                value={parent}
                options={[
                  { value: "", label: tr("根目录") },
                  ...tags
                    .filter((t) => t.id !== editing?.id)
                    .map((t) => ({ value: t.id, label: tagPath(tags, t.id) })),
                ]}
                change={setParent}
              />
              <div className="flex gap-2">
                <Button
                  disabled={!name.trim() || pending}
                  onClick={() => {
                    const next = {
                      id: editing?.id ?? "nt-" + crypto.randomUUID(),
                      name,
                      parentId: parent || undefined,
                    };
                    void commit({
                      ...config,
                      tags: editing
                        ? (config.tags ?? []).map((t) =>
                            t.id === next.id ? next : t,
                          )
                        : [...(config.tags ?? []), next],
                    });
                  }}
                >
                  {tr(editing ? "保存" : "创建标签")}
                </Button>
                {editing && (
                  <Button variant="outline" onClick={() => start()}>
                    {tr("取消")}
                  </Button>
                )}
                {editing && (
                  <Button variant="ghost" onClick={() => setMerging(!merging)}>
                    {tr("合并标签")}
                  </Button>
                )}
              </div>
              {editing && merging && (
                <>
                  <Picker
                    label={tr("合并目标")}
                    value={target}
                    options={[
                      { value: "", label: tr("请选择") },
                      ...tags
                        .filter((t) => t.id !== editing.id)
                        .map((t) => ({
                          value: t.id,
                          label: tagPath(tags, t.id),
                        })),
                    ]}
                    change={setTarget}
                  />
                  <Button
                    disabled={!target || pending}
                    onClick={() => {
                      try {
                        void commit(mergeNoteTag(config, editing.id, target));
                      } catch {
                        fail(tr("标签重复、层级冲突或保存失败"));
                      }
                    }}
                  >
                    {tr("确认合并")}
                  </Button>
                </>
              )}
              {error && (
                <p role="alert" className="text-destructive text-xs">
                  {error}
                </p>
              )}
            </div>
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}
