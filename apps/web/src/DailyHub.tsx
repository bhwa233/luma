import { useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarDays,
  Check,
  ChevronRight,
  ExternalLink,
  Filter,
  NotebookPen,
  Link2,
  Pencil,
  Plus,
  SquareCheck,
  Settings2,
  SlidersHorizontal,
  Trash2,
  Zap,
} from "lucide-react";
import {
  appendDailyCapture,
  dailyConfig,
  dailyId,
  dailyReview,
  ensureDailyNote,
  filterTasks,
  initialFields,
  noteTasks,
  planQuickCapture,
  setDailyConfig,
  tableTasks,
  taskSource,
  updateNoteTask,
  updateTableTask,
  visibleDaily,
  workspaceDate,
  workspaceTime,
  renderCapture,
  dateOfDaily,
  HOME_BOARD_ID,
  type DailyConfig,
  type Field,
  type Resource,
  type QuickCapture,
  type TaskFilter,
  type TaskPatch,
  type UnifiedTask,
  type TableTaskSource,
} from "@luma/contracts";
import { Workspace } from "./workspace-context";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Dialog, DialogContent, DialogTitle, DialogFooter } from "./ui/dialog";
import { BoardSelect } from "./BoardSelect";
import { Tabs, TabsList, TabsTrigger } from "./ui/tabs";
import { tr, locale } from "./i18n";
import { taskLink } from "./share-target";
import "./daily-hub.css";

type Option = { value: string; label: string };
const opt = (value: string, label: string = value): Option => ({
  value,
  label: tr(label),
});
const empty = () => opt("", "无");
const dateShift = (value: string, n: number) => {
  const d = new Date(value + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const priorityOptions = [empty(), opt("P0"), opt("P1"), opt("P2")];
const repeatOptions = [
  opt("", "不重复"),
  opt("daily", "每天"),
  opt("weekly", "每周"),
  opt("monthly", "每月"),
];
const repeatName = (v: string | undefined) =>
  repeatOptions.find((o) => o.value === v)?.label ?? v ?? tr("不重复");
const fieldNames = [
  ["priorityField", "优先级字段", "choice,text"],
  ["dueField", "截止日期字段", "date"],
  ["startField", "开始日期字段", "date"],
  ["repeatField", "重复规则字段", "choice,text"],
  ["completedField", "完成日期字段", "date"],
] as const;
const textArea =
  "w-full min-h-24 rounded-md border border-input bg-background p-3 text-sm focus-visible:outline-ring resize-y";
function FieldBox({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <label className="daily-field">
      <span>{tr(title)}</span>
      {children}
    </label>
  );
}
function Pick({
  title,
  value,
  options,
  change,
}: {
  title: string;
  value: string;
  options: Option[];
  change: (v: string) => void;
}) {
  return (
    <FieldBox title={title}>
      <BoardSelect
        className="wb-picker w-full"
        label={tr(title)}
        value={value}
        options={options}
        change={change}
      />
    </FieldBox>
  );
}
function Settings({
  config,
  resources,
  save,
  close,
  busy,
  error,
}: {
  config: DailyConfig;
  resources: Resource[];
  save: (v: DailyConfig) => void;
  close: () => void;
  busy: boolean;
  error: string;
}) {
  const [value, set] = useState(config);
  const byId = new Map(resources.map((r) => [r.id, r]));
  const visible = resources.filter((r) => visibleDaily(r, byId));
  const tables = visible.filter((r) => r.kind === "table");
  const options = (rows: Resource[]) =>
    rows.map((r) => opt(r.id, r.title || tr("未命名")));
  const [mapping, setMapping] = useState("");
  function addMapping(id: string) {
    setMapping(id);
    if (!id || value.tableTasks.some((t) => t.tableId === id)) return;
    const t = tables.find((t) => t.id === id);
    if (t?.kind !== "table") return;
    const fields = t.fields ?? initialFields;
    const status = fields.find(
      (f) => f.type === "check" || f.type === "choice",
    );
    const title = fields.find((f) => f.type === "text");
    if (!status || !title) return;
    const inferred = taskSource(t, value);
    set((v) => ({
      ...v,
      tableTasks: [
        ...v.tableTasks,
        inferred ?? {
          tableId: id,
          titleField: title.id,
          statusField: status.id,
          doneValue:
            status.type === "check" ? "1" : (status.options?.at(-1) ?? ""),
          pendingValue:
            status.type === "check" ? "0" : (status.options?.[0] ?? ""),
        },
      ],
    }));
  }
  const tz = useMemo(() => {
    const list =
      typeof Intl.supportedValuesOf === "function"
        ? Intl.supportedValuesOf("timeZone")
        : [];
    return [
      ...new Set([
        "UTC",
        "Asia/Shanghai",
        "Asia/Tokyo",
        "America/New_York",
        value.timezone,
        ...list,
      ]),
    ].map((z) => opt(z));
  }, [value.timezone]);
  return (
    <Dialog open onOpenChange={(v) => !v && !busy && close()}>
      <DialogContent className="mobile-sheet daily-settings max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogTitle>{tr("日记与任务设置")}</DialogTitle>
        <h3 className="font-semibold">{tr("每日笔记与速记设置")}</h3>
        <div className="daily-form-grid">
          <Pick
            title="每日时区"
            value={value.timezone}
            options={tz}
            change={(v) => set((s) => ({ ...s, timezone: v }))}
          />
          <Pick
            title="父级文件夹"
            value={value.parent ?? ""}
            options={[
              opt("", "根目录"),
              ...options(visible.filter((r) => r.kind === "folder")),
            ]}
            change={(v) => set((s) => ({ ...s, parent: v || null }))}
          />
          <Pick
            title="模板来源"
            value={value.templateNote ?? ""}
            options={[
              empty(),
              ...options(
                visible.filter(
                  (r) =>
                    r.kind === "note" &&
                    !r.detailOf &&
                    !r.pageStyle?.board &&
                    !r.pageStyle?.noteMap &&
                    !dateOfDaily(r),
                ),
              ),
            ]}
            change={(v) => set((s) => ({ ...s, templateNote: v || undefined }))}
          />
          <FieldBox title="速记写入标题">
            <Input
              aria-label={tr("速记写入标题")}
              value={value.captureHeading}
              maxLength={200}
              onChange={(e) =>
                set((s) => ({ ...s, captureHeading: e.target.value }))
              }
            />
          </FieldBox>
        </div>
        <FieldBox title="速记内容模板">
          <textarea
            aria-label={tr("速记内容模板")}
            className={textArea}
            value={value.capturePattern}
            onChange={(e) =>
              set((s) => ({ ...s, capturePattern: e.target.value }))
            }
          />
        </FieldBox>
        <div className="flex flex-wrap gap-1 text-xs">
          {["input", "date", "time", "selection", "clipboard"].map((v) => (
            <Button
              key={v}
              variant="outline"
              size="sm"
              onClick={() =>
                set((s) => ({
                  ...s,
                  capturePattern: s.capturePattern + " {{" + v + "}}",
                }))
              }
            >
              {"{{" + v + "}}"}
            </Button>
          ))}
        </div>
        <h3 className="font-semibold border-t pt-3">{tr("任务表字段映射")}</h3>
        <Pick
          title="添加任务表"
          value={mapping}
          options={[empty(), ...options(tables)]}
          change={addMapping}
        />
        <p className="text-xs text-muted-foreground">
          {tr(
            "任务管理模板自动识别；其他表可指定字段。表格复发由已有计划模板负责，不复制原记录。",
          )}
        </p>
        {value.tableTasks.map((m) => {
          const t = tables.find((t) => t.id === m.tableId);
          const fields =
            t?.kind === "table"
              ? (t.fields ?? initialFields).filter((f) => !f.system)
              : [];
          const opts = (types: string) =>
            fields
              .filter((f) => types.split(",").includes(f.type))
              .map((f) => opt(f.id, f.title));
          const status = fields.find((f) => f.id === m.statusField);
          const statuses =
            status?.type === "check"
              ? [opt("0", "未完成"), opt("1", "已完成")]
              : (status?.options ?? []).map((v, i) =>
                  opt(status?.optionIds?.[i] ?? v, v),
                );
          const patch = (p: Partial<TableTaskSource>) =>
            set((s) => ({
              ...s,
              tableTasks: s.tableTasks.map((x) =>
                x.tableId === m.tableId ? { ...x, ...p } : x,
              ),
            }));
          return (
            <div key={m.tableId} className="daily-card">
              <div className="flex items-center justify-between gap-2">
                <strong className="truncate">{t?.title ?? m.tableId}</strong>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={tr("移除映射")}
                  onClick={() =>
                    set((s) => ({
                      ...s,
                      tableTasks: s.tableTasks.filter(
                        (x) => x.tableId !== m.tableId,
                      ),
                    }))
                  }
                >
                  <Trash2 />
                </Button>
              </div>
              <div className="daily-form-grid">
                <Pick
                  title="任务标题字段"
                  value={m.titleField}
                  options={opts("text")}
                  change={(v) => patch({ titleField: v })}
                />
                <Pick
                  title="状态字段"
                  value={m.statusField}
                  options={opts("choice,check")}
                  change={(v) => {
                    const f = fields.find((f) => f.id === v);
                    patch({
                      statusField: v,
                      doneValue:
                        f?.type === "check"
                          ? "1"
                          : (f?.optionIds?.at(-1) ?? f?.options?.at(-1) ?? ""),
                      pendingValue:
                        f?.type === "check"
                          ? "0"
                          : (f?.optionIds?.[0] ?? f?.options?.[0] ?? ""),
                    });
                  }}
                />
                <Pick
                  title="已完成状态值"
                  value={m.doneValue}
                  options={statuses}
                  change={(v) => patch({ doneValue: v })}
                />
                <Pick
                  title="待处理状态值"
                  value={m.pendingValue}
                  options={statuses}
                  change={(v) => patch({ pendingValue: v })}
                />
                {fieldNames.map(([k, label, types]) => (
                  <Pick
                    key={k}
                    title={label}
                    value={m[k] ?? ""}
                    options={[empty(), ...opts(types)]}
                    change={(v) => patch({ [k]: v || undefined })}
                  />
                ))}
              </div>
            </div>
          );
        })}
        {error && (
          <p className="text-destructive" role="alert">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={close} disabled={busy}>
            {tr("取消")}
          </Button>
          <Button disabled={busy} onClick={() => save(value)}>
            {tr("保存")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TaskEdit({
  task,
  source,
  config,
  save,
  close,
  busy,
  error,
}: {
  task: UnifiedTask;
  source: Resource;
  config: DailyConfig;
  save: (t: TaskPatch) => void;
  close: () => void;
  busy: boolean;
  error: string;
}) {
  const [patch, set] = useState<TaskPatch>({});
  const mapping =
    source.kind === "table" ? taskSource(source, config) : undefined;
  const supports = (
    key: "priorityField" | "dueField" | "startField" | "repeatField",
  ) => source.kind === "note" || !!mapping?.[key];
  const current = (name: "priority" | "due" | "start" | "repeat") =>
    patch[name] === null ? "" : (patch[name] ?? task[name] ?? "");
  return (
    <Dialog open onOpenChange={(v) => !v && !busy && close()}>
      <DialogContent className="mobile-sheet sm:max-w-md">
        <DialogTitle>{tr("编辑任务属性")}</DialogTitle>
        <p className="truncate text-muted-foreground">{task.title}</p>
        {supports("priorityField") && (
          <Pick
            title="优先级"
            value={current("priority")}
            options={priorityOptions}
            change={(v) =>
              set((p) => ({
                ...p,
                priority: (v || null) as TaskPatch["priority"],
              }))
            }
          />
        )}
        <div className="daily-form-grid">
          {supports("startField") && (
            <FieldBox title="开始日期">
              <Input
                type="date"
                aria-label={tr("开始日期")}
                value={current("start")}
                onChange={(e) =>
                  set((p) => ({ ...p, start: e.target.value || null }))
                }
              />
            </FieldBox>
          )}
          {supports("dueField") && (
            <FieldBox title="截止日期">
              <Input
                type="date"
                aria-label={tr("截止日期")}
                value={current("due")}
                onChange={(e) =>
                  set((p) => ({ ...p, due: e.target.value || null }))
                }
              />
            </FieldBox>
          )}
        </div>
        {supports("repeatField") && (
          <Pick
            title="重复规则"
            value={current("repeat")}
            options={repeatOptions}
            change={(v) =>
              set((p) => ({ ...p, repeat: (v || null) as TaskPatch["repeat"] }))
            }
          />
        )}
        {task.completedAt && (
          <p className="text-muted-foreground">
            {tr("完成日期")} {task.completedAt.slice(0, 10)}
          </p>
        )}
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={close}>
            {tr("取消")}
          </Button>
          <Button
            disabled={busy || !Object.keys(patch).length}
            onClick={() => save(patch)}
          >
            {tr("保存")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TaskFilters({
  filter,
  set,
  resources,
  close,
}: {
  filter: TaskFilter;
  set: (v: TaskFilter) => void;
  resources: Resource[];
  close: () => void;
}) {
  const [draft, change] = useState(filter);
  const put = (v: Partial<TaskFilter>) => change((s) => ({ ...s, ...v }));
  return (
    <Dialog open onOpenChange={(v) => !v && close()}>
      <DialogContent className="mobile-sheet max-h-[85vh] overflow-y-auto sm:max-w-md">
        <DialogTitle>{tr("统一任务筛选")}</DialogTitle>
        <Pick
          title="任务状态"
          value={draft.completed === undefined ? "" : String(draft.completed)}
          options={[
            opt("", "全部"),
            opt("false", "待处理"),
            opt("true", "已完成"),
          ]}
          change={(v) =>
            put({ completed: v === "" ? undefined : v === "true" })
          }
        />
        <Pick
          title="任务来源"
          value={draft.sourceKind ?? ""}
          options={[
            opt("", "全部"),
            opt("note", "笔记"),
            opt("table", "多维表"),
          ]}
          change={(v) =>
            put({
              sourceKind: (v || undefined) as TaskFilter["sourceKind"],
              sourceId: undefined,
            })
          }
        />
        <Pick
          title="来源资源"
          value={draft.sourceId ?? ""}
          options={[
            opt("", "全部"),
            ...resources
              .filter(
                (r) =>
                  (r.kind === "note" || r.kind === "table") &&
                  (!draft.sourceKind || r.kind === draft.sourceKind),
              )
              .map((r) => opt(r.id, r.title)),
          ]}
          change={(v) => put({ sourceId: v || undefined })}
        />
        <Pick
          title="优先级"
          value={draft.priority ?? ""}
          options={[opt("", "全部"), ...priorityOptions.slice(1)]}
          change={(v) => put({ priority: v || undefined })}
        />
        <Pick
          title="重复规则"
          value={draft.repeated === undefined ? "" : String(draft.repeated)}
          options={[
            opt("", "全部"),
            opt("true", "重复任务"),
            opt("false", "不重复"),
          ]}
          change={(v) => put({ repeated: v === "" ? undefined : v === "true" })}
        />
        {(["due", "start", "completed"] as const).map((k, i) => (
          <div className="daily-form-grid" key={k}>
            {(["From", "To"] as const).map((s, j) => {
              const key = (k + s) as keyof TaskFilter;
              const label =
                tr(["截止日期", "开始日期", "完成日期"][i]) +
                " " +
                (j ? tr("至") : tr("从"));
              return (
                <FieldBox title={label} key={s}>
                  <Input
                    type="date"
                    aria-label={label}
                    value={(draft[key] as string | undefined) ?? ""}
                    onChange={(e) =>
                      put({ [key]: e.target.value || undefined })
                    }
                  />
                </FieldBox>
              );
            })}
          </div>
        ))}
        <DialogFooter>
          <Button variant="outline" onClick={() => change({})}>
            {tr("重置")}
          </Button>
          <Button
            onClick={() => {
              set(draft);
              close();
            }}
          >
            {tr("应用筛选")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CaptureSheet({
  config,
  resources,
  save,
  close,
  busy,
  error,
  initialSelection,
  draft,
  date,
}: {
  config: DailyConfig;
  resources: Resource[];
  save: (
    t: QuickCapture,
    variables: { input: string; selection: string; clipboard: string },
  ) => void;
  close: () => void;
  busy: boolean;
  error: string;
  initialSelection: string;
  draft?: string;
  date: string;
}) {
  const [mode, setMode] = useState<"daily" | "note" | "record">("daily");
  const originalLink = taskLink(draft ?? "");
  const [address, setAddress] = useState(originalLink?.url ?? "");
  const [editingAddress, editAddress] = useState(false);
  const url = address.trim();
  const invalid =
    !!url && (!/^https?:\/\/\S+$/i.test(url) || !URL.canParse(url));
  const [input, setInput] = useState(
      originalLink ? originalLink.title : (draft ?? ""),
    ),
    [title, setTitle] = useState(""),
    [parent, setParent] = useState(config.parent ?? ""),
    [table, setTable] = useState(""),
    [field, setField] = useState(""),
    [selection, setSelection] = useState(initialSelection),
    [clipboard, setClipboard] = useState(""),
    [permission, setPermission] = useState("");
  const tables = resources.filter((r) => r.kind === "table");
  const selected = tables.find((t) => t.id === table);
  const fields =
    selected?.kind === "table"
      ? (selected.fields ?? initialFields).filter(
          (f) => !f.system && ["text", "url"].includes(f.type),
        )
      : [];
  const daily = resources.find((r) => r.id === dailyId(date));
  const target: QuickCapture =
    mode === "daily"
      ? { mode, date, expectedRevision: daily?.revision }
      : mode === "note"
        ? { mode, title, parent: parent || null }
        : {
            mode,
            id: table,
            expectedRevision: selected?.revision ?? 0,
            fieldId: field,
          };
  const shared = !!draft && mode === "daily";
  const variables = {
    input: originalLink ? [input.trim(), url].filter(Boolean).join(" ") : input,
    selection,
    clipboard,
  };
  const preview = () => {
    if (shared) return variables.input;
    try {
      return renderCapture(
        config.capturePattern,
        variables,
        date,
        new Date(),
        config.timezone,
      );
    } catch {
      return "";
    }
  };
  function insert(s: string) {
    setInput((v) => v + (v ? " " : "") + s);
  }
  return (
    <Dialog open onOpenChange={(v) => !v && !busy && close()}>
      <DialogContent
        className={
          draft
            ? "mobile-sheet share-sheet sm:max-w-md"
            : "mobile-sheet sm:max-w-md"
        }
        initialFocus={draft ? false : undefined}
      >
        <DialogTitle>
          {draft && (
            <span className="share-symbol">
              {shared ? <SquareCheck /> : <NotebookPen />}
            </span>
          )}
          {shared ? tr("添加任务") : tr("快速记录")}
        </DialogTitle>
        <Tabs value={mode} onValueChange={(v) => setMode(v as typeof mode)}>
          <TabsList className="w-full">
            <TabsTrigger value="daily">{tr("今日笔记")}</TabsTrigger>
            <TabsTrigger value="note">{tr("新建笔记")}</TabsTrigger>
            <TabsTrigger value="record">{tr("表格记录")}</TabsTrigger>
          </TabsList>
        </Tabs>
        {mode === "note" && (
          <>
            <FieldBox title="笔记标题">
              <Input
                aria-label={tr("笔记标题")}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </FieldBox>
            <Pick
              title="父级文件夹"
              value={parent}
              options={[
                opt("", "根目录"),
                ...resources
                  .filter((r) => r.kind === "folder")
                  .map((r) => opt(r.id, r.title)),
              ]}
              change={setParent}
            />
          </>
        )}
        {mode === "record" && (
          <>
            <Pick
              title="目标多维表"
              value={table}
              options={[empty(), ...tables.map((t) => opt(t.id, t.title))]}
              change={(v) => {
                setTable(v);
                const t = tables.find((t) => t.id === v);
                setField(
                  t?.kind === "table"
                    ? ((t.fields ?? initialFields).find(
                        (f) => !f.system && f.type === "text",
                      )?.id ?? "")
                    : "",
                );
              }}
            />
            <Pick
              title="写入字段"
              value={field}
              options={[empty(), ...fields.map((f) => opt(f.id, f.title))]}
              change={setField}
            />
          </>
        )}
        <textarea
          aria-label={tr("记录内容")}
          className={textArea}
          placeholder={
            shared ? tr("输入任务内容") : tr("记录灵感、待办或摘录…")
          }
          value={input}
          onChange={(e) => setInput(e.target.value)}
        />
        {originalLink &&
          (editingAddress || invalid || !url ? (
            <div>
              <Input
                type="url"
                aria-label={tr("分享链接")}
                placeholder="https://"
                value={address}
                autoFocus
                aria-invalid={invalid}
                onChange={(e) => setAddress(e.target.value)}
                onBlur={() => editAddress(false)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing)
                    e.currentTarget.blur();
                }}
              />
              {invalid && (
                <p className="mt-1 text-xs text-destructive" role="alert">
                  {tr("请输入有效的 HTTP 或 HTTPS 链接")}
                </p>
              )}
            </div>
          ) : (
            <Button
              variant="ghost"
              className="share-address"
              aria-label={tr("编辑链接")}
              title={url}
              onClick={() => editAddress(true)}
            >
              <Link2 />
              <span dir="ltr">
                {new URL(url).host}
                <small>{url.replace(/^https?:\/\/[^/?#]+/i, "")}</small>
              </span>
              <Pencil />
            </Button>
          ))}
        {!draft && (
          <div className="flex flex-wrap gap-1">
            <Button variant="outline" size="sm" onClick={() => insert(date)}>
              {tr("日期")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => insert(workspaceTime(new Date(), config.timezone))}
            >
              {tr("时间")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!selection}
              onClick={() => {
                setSelection(selection);
                if (!config.capturePattern.includes("{{selection}}"))
                  insert(selection);
              }}
            >
              {tr("选中文本")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={async () => {
                try {
                  const text = await navigator.clipboard.readText();
                  setClipboard(text);
                  if (!config.capturePattern.includes("{{clipboard}}"))
                    insert(text);
                  setPermission("");
                } catch {
                  setPermission(tr("无法读取剪贴板，请直接粘贴"));
                }
              }}
            >
              {tr("剪贴板")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                document
                  .querySelector<HTMLTextAreaElement>(
                    'textarea[aria-label="' + tr("记录内容") + '"]',
                  )
                  ?.focus()
              }
            >
              {tr("自定义")}
            </Button>
          </div>
        )}
        {!shared && config.capturePattern !== "{{input}}" && (
          <p className="text-xs break-all text-muted-foreground">
            {tr("写入预览")}：{preview().slice(0, 1000)}
          </p>
        )}
        {(error || permission) && (
          <p className="text-destructive" role="alert">
            {error || permission}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={close}>
            {tr("取消")}
          </Button>
          <Button
            disabled={
              busy ||
              invalid ||
              !preview().trim() ||
              (mode === "note" && !title.trim()) ||
              (mode === "record" && (!table || !field))
            }
            onClick={() => save(target, variables)}
          >
            {draft && <Plus />}
            {shared ? tr("添加到今日笔记") : tr("保存")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function DailyHub({
  captureRequest,
  onCaptureOpened,
}: {
  captureRequest?: { selection: string; key: number; draft?: string };
  onCaptureOpened: () => void;
}) {
  const { all, save, open, ready } = useContext(Workspace);
  const config = useMemo(() => dailyConfig(all), [all]);
  const today = workspaceDate(new Date(), config.timezone);
  const [tab, setTab] = useState("daily"),
    [period, setPeriod] = useState<"week" | "month">("week"),
    [modal, setModal] = useState<"" | "capture" | "settings" | "filter">(""),
    [task, setTask] = useState<UnifiedTask>(),
    [filter, setFilter] = useState<TaskFilter>({}),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [captureMessage, setCaptureMessage] = useState(""),
    [quick, setQuick] = useState(""),
    [selection, setSelection] = useState("");
  const [draft, setDraft] = useState<string>();
  useEffect(() => {
    if (!captureRequest) return;
    setSelection(captureRequest.selection);
    setDraft(captureRequest.draft);
    if (captureRequest.draft) setTab("tasks");
    setModal("capture");
    onCaptureOpened();
  }, [captureRequest, onCaptureOpened]);
  const byId = useMemo(() => new Map(all.map((r) => [r.id, r])), [all]);
  const resources = useMemo(
    () =>
      all.filter(
        (r) =>
          visibleDaily(r, byId) &&
          r.id !== HOME_BOARD_ID &&
          !r.detailOf &&
          !(r.kind === "note" && (r.pageStyle?.noteMap || r.pageStyle?.board)),
      ),
    [all, byId],
  );
  const reviews = useMemo(() => dailyReview(all), [all]);
  const cache = useRef(
    new Map<
      string,
      { resource: Resource; config?: DailyConfig; tasks: UnifiedTask[] }
    >(),
  );
  const tasks = useMemo(() => {
    const next = new Map<
      string,
      { resource: Resource; config?: DailyConfig; tasks: UnifiedTask[] }
    >();
    for (const r of resources) {
      if (r.kind !== "note" && r.kind !== "table") continue;
      const old = cache.current.get(r.id);
      next.set(
        r.id,
        old?.resource === r && (r.kind === "note" || old.config === config)
          ? old
          : {
              resource: r,
              config,
              tasks: r.kind === "note" ? noteTasks(r) : tableTasks(r, config),
            },
      );
    }
    cache.current = next;
    return Array.from(next.values()).flatMap((x) => x.tasks);
  }, [resources, config]);
  const filtered = useMemo(() => filterTasks(tasks, filter), [tasks, filter]);
  const [limit, setLimit] = useState(100);
  const home = all.find((r) => r.id === HOME_BOARD_ID);
  const start =
    period === "month"
      ? today.slice(0, 7) + "-01"
      : dateShift(
          today,
          -((new Date(today + "T00:00:00Z").getUTCDay() + 6) % 7),
        );
  const periodRows = reviews.filter((r) => r.date >= start && r.date <= today);
  async function run(change: () => Promise<unknown>) {
    if (busy || !ready) return;
    setBusy(true);
    setError("");
    setCaptureMessage("");
    try {
      await change();
    } catch (e) {
      setError(tr((e as Error).message));
    } finally {
      setBusy(false);
    }
  }
  function saved(v: unknown) {
    if (v !== true) throw Error("保存失败，请重试");
  }
  function openDaily(date = today) {
    void run(async () => {
      const r = ensureDailyNote(all, date);
      if (!byId.has(r.id)) saved(await save(r, { op: "create", initial: r }));
      open(r);
    });
  }
  function capture(
    target: QuickCapture,
    variables: { input: string; selection?: string; clipboard?: string },
    sheet = false,
  ) {
    void run(async () => {
      const now = new Date();
      const seed = crypto.randomUUID();
      // A custom quick-capture template can omit the input or turn it into
      // prose. Share drafts always produce one unchecked item.
      function planShare(date: string) {
        const text = variables.input.replace(/\s+/gu, " ").trim();
        if (!text || text.length > 100000) throw Error("请检查记录内容");
        const original = ensureDailyNote(all, date, now);
        return {
          item: appendDailyCapture(
            original,
            config.captureHeading,
            "- [ ] " + text,
            seed,
            now,
          ),
          previous: byId.get(original.id),
        };
      }
      const shared = sheet && draft && target.mode === "daily";
      const plan = shared
        ? planShare(today)
        : planQuickCapture(all, target, variables, seed, now);
      saved(
        await save(
          plan.item,
          plan.previous
            ? { op: "command", label: tr("快速记录") }
            : { op: "create", initial: plan.item },
        ),
      );
      setCaptureMessage(tr("已记录"));
      setQuick("");
      if (sheet) {
        setModal("");
        setDraft(undefined);
      }
    });
  }
  function applyTask(t: UnifiedTask, patch: TaskPatch) {
    void run(async () => {
      const r = byId.get(t.sourceId);
      if (!r || r.revision !== t.sourceRevision)
        throw Error("任务已更新，请重新打开");
      const next =
        r.kind === "note"
          ? updateNoteTask(r, t.taskId, patch, new Date())
          : r.kind === "table"
            ? updateTableTask(r, config, t.taskId, patch, new Date())
            : null;
      if (!next) throw Error("任务不可编辑");
      if (JSON.stringify(next) === JSON.stringify(r)) {
        setTask(undefined);
        return;
      }
      saved(await save(next, { op: "command", label: tr("编辑任务来源") }));
      setTask(undefined);
    });
  }
  function jump(t: UnifiedTask) {
    const r = byId.get(t.sourceId);
    if (!r) return;
    open(r);
    if (t.sourceKind === "note")
      setTimeout(() => (location.hash = r.id + "/block/" + t.taskId), 0);
  }
  function captureModal() {
    setDraft(undefined);
    setError("");
    setModal("capture");
  }
  const source = task && byId.get(task.sourceId);
  const noteForToday = byId.get(dailyId(today));
  return (
    <section className="daily-hub" aria-label={tr("日记与任务")}>
      <header className="daily-header">
        <div>
          <h1>{tr("日记与任务")}</h1>
          <span className="text-muted-foreground text-sm">
            {today} · {config.timezone}
          </span>
        </div>
        <div className="daily-actions">
          <Button
            variant="outline"
            size="sm"
            onClick={() => openDaily()}
            disabled={busy || !ready}
          >
            <ExternalLink />
            {tr("打开今日笔记")}
          </Button>
          <Button
            size="sm"
            onMouseDown={() =>
              setSelection(window.getSelection()?.toString() ?? "")
            }
            onClick={captureModal}
            aria-keyshortcuts="Control+Shift+Enter Meta+Shift+Enter"
            title="Ctrl/⌘+Shift+Enter"
            disabled={!ready}
          >
            <NotebookPen />
            {tr("快速记录")}
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={tr("日记与任务设置")}
            onClick={() => {
              setError("");
              setModal("settings");
            }}
            disabled={!home || !ready}
          >
            <Settings2 />
          </Button>
        </div>
      </header>
      <Tabs value={tab} onValueChange={(v) => setTab(String(v))}>
        <TabsList variant="line">
          <TabsTrigger value="daily">{tr("每日笔记")}</TabsTrigger>
          <TabsTrigger value="tasks">
            {tr("统一任务")}{" "}
            <span className="rounded-full bg-muted px-1.5 text-xs">
              {tasks.length}
            </span>
          </TabsTrigger>
        </TabsList>
      </Tabs>
      <div
        className={
          "daily-columns " +
          (tab === "tasks" ? "daily-focus-tasks" : "daily-focus-notes")
        }
      >
        <div className="daily-left">
          <div className="daily-card">
            <div className="flex flex-wrap justify-between items-center gap-2">
              <strong className="flex items-center gap-2">
                <Zap className="size-4 text-[var(--blue)]" />
                {tr("今日速记")}
              </strong>
              <span className="text-xs text-muted-foreground">
                # {config.captureHeading}
              </span>
            </div>
            <textarea
              aria-label={tr("今日速记")}
              placeholder={tr("记录灵感、待办或摘录…")}
              className={textArea}
              value={quick}
              onChange={(e) => setQuick(e.target.value)}
            />
            <div className="flex flex-wrap justify-between items-center gap-2">
              <span className="text-xs text-muted-foreground">
                {captureMessage || tr("写入原始每日笔记（支持 - [ ] 待办）")}
              </span>
              <Button
                size="sm"
                disabled={busy || !ready || !quick.trim()}
                onClick={() =>
                  capture(
                    {
                      mode: "daily",
                      date: today,
                      expectedRevision: noteForToday?.revision,
                    },
                    { input: quick },
                  )
                }
              >
                {tr("添加到今日笔记")}
              </Button>
            </div>
          </div>
          <div className="daily-card">
            <h2>{tr("近期每日笔记")}</h2>
            {reviews.slice(0, 12).map((r) => (
              <Button
                key={r.id}
                variant="ghost"
                className="h-auto p-2 w-full justify-between"
                onClick={() => open(byId.get(r.id)!)}
              >
                <span className="text-left truncate">
                  {r.date} {r.title !== r.date ? r.title : ""}
                  {r.date === today && (
                    <small className="ml-2 text-[var(--blue)]">
                      {tr("今日")}
                    </small>
                  )}
                </span>
                <ChevronRight />
              </Button>
            ))}
            {!reviews.length && (
              <p className="text-sm text-muted-foreground">
                {tr("暂无每日笔记")}
              </p>
            )}
            {reviews.length > 12 && (
              <p className="text-xs text-muted-foreground">
                {tr("最近")} 12 / {reviews.length}
              </p>
            )}
          </div>
          <div className="daily-card">
            <div className="flex justify-between items-center">
              <h2>{tr("周 / 月回顾")}</h2>
              <Tabs
                value={period}
                onValueChange={(v) => setPeriod(v as typeof period)}
              >
                <TabsList>
                  <TabsTrigger value="week">{tr("周")}</TabsTrigger>
                  <TabsTrigger value="month">{tr("月")}</TabsTrigger>
                </TabsList>
              </Tabs>
            </div>
            <div className="rounded-md bg-muted/50 px-3 py-2 text-sm">
              {start} – {today}
              <div className="font-semibold text-lg">
                {periodRows.length} {tr("天记录")}
              </div>
            </div>
            <div className="flex flex-wrap gap-1">
              {periodRows.map((r) => (
                <Button
                  key={r.id}
                  size="sm"
                  variant="outline"
                  onClick={() => open(byId.get(r.id)!)}
                >
                  {r.date.slice(5)}
                </Button>
              ))}
            </div>
          </div>
        </div>
        <div className="daily-card daily-right">
          <div className="flex flex-wrap items-center gap-2">
            <h2>{tr("统一任务")}</h2>
            <span className="text-xs text-muted-foreground">
              {tr("直接映射原笔记与多维表，无重复副本")}
            </span>
          </div>
          <div className="daily-filter">
            <Input
              aria-label={tr("搜索任务")}
              placeholder={tr("搜索任务")}
              value={filter.query ?? ""}
              onChange={(e) =>
                setFilter((s) => ({ ...s, query: e.target.value || undefined }))
              }
            />
            <Button variant="outline" onClick={() => setModal("filter")}>
              <Filter />
              {tr("筛选任务")}
            </Button>
          </div>
          <div className="daily-filter-chips">
            {(
              [
                ["全部", undefined],
                ["待处理", false],
                ["已完成", true],
              ] as const
            ).map(([s, value]) => (
              <Button
                key={s}
                size="sm"
                variant={filter.completed === value ? "default" : "outline"}
                onClick={() => setFilter((f) => ({ ...f, completed: value }))}
              >
                {tr(s)}
              </Button>
            ))}
            <span className="text-xs text-muted-foreground">
              {filtered.length} {tr("项任务")}
            </span>
          </div>
          <div className="daily-task-list">
            {filtered.slice(0, limit).map((t) => {
              const link = taskLink(t.title);
              return (
                <article
                  key={t.sourceId + ":" + t.taskId}
                  className="daily-task"
                  data-task-id={t.taskId}
                >
                  <Button
                    variant="outline"
                    size="icon-sm"
                    role="checkbox"
                    aria-checked={t.completed}
                    aria-label={tr("完成任务") + " " + t.title}
                    disabled={busy || !t.editable}
                    onClick={() => applyTask(t, { completed: !t.completed })}
                  >
                    {t.completed && <Check />}
                  </Button>
                  <div className="daily-task-main">
                    <Button
                      variant="ghost"
                      className={
                        "justify-start h-auto whitespace-normal text-left p-0 " +
                        (t.completed
                          ? "line-through text-muted-foreground"
                          : "")
                      }
                      onClick={() => jump(t)}
                    >
                      {link?.title ?? t.title}
                    </Button>
                    {link && (
                      <a
                        className="daily-link"
                        title={link.url}
                        href={link.url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <Link2 />{" "}
                        <span dir="ltr">
                          {link.url.replace(/^https?:\/\//i, "")}
                        </span>
                      </a>
                    )}
                    <div className="daily-task-meta">
                      <span>
                        {tr(t.sourceKind === "note" ? "笔记" : "多维表")} ·{" "}
                        {t.sourceTitle}
                      </span>
                      {t.priority && (
                        <span data-priority={t.priority}>{t.priority}</span>
                      )}
                      {t.due && (
                        <span>
                          <CalendarDays />
                          {t.due}
                        </span>
                      )}
                      {t.start && (
                        <span>
                          {tr("开始")} {t.start}
                        </span>
                      )}
                      {t.repeat && <span>{repeatName(t.repeat)}</span>}
                      {t.completedAt && (
                        <span>
                          {tr("完成")} {t.completedAt.slice(0, 10)}
                        </span>
                      )}
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={tr("编辑任务属性") + " " + t.title}
                    disabled={busy || !t.editable}
                    onClick={() => {
                      setError("");
                      setTask(t);
                    }}
                  >
                    <SlidersHorizontal />
                  </Button>
                </article>
              );
            })}
            {!filtered.length && (
              <p className="text-sm text-muted-foreground p-3">
                {tr("暂无匹配任务")}
              </p>
            )}
            {filtered.length > limit && (
              <Button
                variant="outline"
                onClick={() => setLimit((n) => n + 100)}
              >
                {tr("加载更多")}
              </Button>
            )}
          </div>
        </div>
      </div>
      {error && !modal && !task && (
        <p role="alert" className="text-destructive mt-3">
          {error}
        </p>
      )}
      {modal === "capture" && (
        <CaptureSheet
          key={today}
          config={config}
          resources={resources}
          busy={busy}
          error={error}
          close={() => setModal("")}
          initialSelection={selection}
          draft={draft}
          date={today}
          save={(t, v) => capture(t, v, true)}
        />
      )}
      {modal === "settings" && home && (
        <Settings
          key={home.revision}
          resources={resources}
          config={config}
          busy={busy}
          error={error}
          close={() => setModal("")}
          save={(v) =>
            void run(async () => {
              saved(
                await save(setDailyConfig(home, v, all), {
                  op: "command",
                  label: tr("设置日记与任务"),
                }),
              );
              setModal("");
            })
          }
        />
      )}
      {modal === "filter" && (
        <TaskFilters
          filter={filter}
          set={setFilter}
          resources={resources}
          close={() => setModal("")}
        />
      )}
      {task && source && (
        <TaskEdit
          task={task}
          source={source}
          config={config}
          busy={busy}
          error={error}
          close={() => setTask(undefined)}
          save={(p) => applyTask(task, p)}
        />
      )}
    </section>
  );
}
