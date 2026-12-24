import { useContext, useState } from "react";
import { Files, Settings2, Plus } from "lucide-react";
import {
  changeRecordTemplates,
  type SheetResource,
  type TemplateChange,
} from "@luma/contracts";
import { Workspace } from "./workspace-context";
import { Picker } from "./TableControls";
import { online } from "./spaces";
import type { RecordTemplate, RecordSchedule } from "@luma/contracts";
import { tr, locale } from "./i18n";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Popover, PopoverTrigger, PopoverContent } from "./ui/popover";

function useTemplates(table: SheetResource) {
  const { all, save } = useContext(Workspace);
  const [error, warn] = useState("");
  function change(cmd: TemplateChange) {
    const raw = all.find((r) => r.id === table.id);
    if (raw?.kind !== "table" || raw.revision !== table.revision) {
      warn(tr("表格已变化，请重新打开"));
      return false;
    }
    try {
      const next = changeRecordTemplates(raw, all, cmd, crypto.randomUUID());
      save(next, { op: "command", label: tr("记录模板") });
      warn("");
      return true;
    } catch {
      warn(tr("请检查模板名称和来源记录"));
      return false;
    }
  }
  return { error, change };
}
export function SaveRecordTemplate({
  table,
  rowId,
}: {
  table: SheetResource;
  rowId: string;
}) {
  const { error, change } = useTemplates(table);
  const [open, toggle] = useState(false);
  const [title, setTitle] = useState("");
  const [update, replace] = useState("");
  const [includeBody, include] = useState(true);
  const [dates, setDates] = useState<string[]>([]);
  return (
    <Popover open={open} onOpenChange={toggle}>
      <PopoverTrigger render={<Button size="sm" variant="ghost" />}>
        <Files />
        {tr("存为记录模板")}
      </PopoverTrigger>
      <PopoverContent className="template-options max-h-96 overflow-auto">
        {table.recordTemplates?.some((t) => !t.schedule) && (
          <Picker
            label={tr("保存方式")}
            options={[
              { value: "", label: tr("新建记录模板") },
              ...table.recordTemplates
                .filter((t) => !t.schedule)
                .map((t) => ({
                  value: t.id,
                  label: tr("更新模板") + " · " + t.title,
                })),
            ]}
            value={update}
            change={(id) => {
              replace(id);
              const t = table.recordTemplates?.find((t) => t.id === id);
              setTitle(t?.title ?? "");
              setDates(t?.dateFields ?? []);
              include(t ? !!t.doc : true);
            }}
          />
        )}
        <Input
          placeholder={tr("模板名称")}
          value={title}
          maxLength={500}
          onChange={(e) => setTitle(e.target.value)}
        />
        {table.detailMode !== "off" && (
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={includeBody}
              onChange={(e) => include(e.target.checked)}
            />
            {tr("包含详情正文")}
          </label>
        )}
        {table.fields
          ?.filter((f) => f.type === "date" && !f.system)
          .map((f) => (
            <label className="flex items-center gap-2" key={f.id}>
              <input
                type="checkbox"
                checked={dates.includes(f.id)}
                onChange={(e) =>
                  setDates(
                    e.target.checked
                      ? [...dates, f.id]
                      : dates.filter((v) => v !== f.id),
                  )
                }
              />
              {f.title} · {tr("使用新建当天")}
            </label>
          ))}
        <small className="text-muted-foreground">
          {tr("附件与关联保留原引用，正文独立复制。")}
        </small>
        {error && <small role="alert">{error}</small>}
        <Button
          disabled={!title.trim()}
          onClick={() => {
            if (
              change({
                action: "save_record_template",
                templateId: update || undefined,
                title,
                recordId: rowId,
                dateFields: dates,
                includeBody,
              })
            ) {
              toggle(false);
              replace("");
              setDates([]);
              include(true);
              setTitle("");
            }
          }}
        >
          {tr(update ? "更新模板" : "保存模板")}
        </Button>
      </PopoverContent>
    </Popover>
  );
}

export function RecordTemplates({
  table,
  viewId,
  add,
}: {
  table: SheetResource;
  viewId: string;
  add: (id: string | null) => void;
}) {
  const { error, change } = useTemplates(table);
  const [open, toggle] = useState(false);
  const [editing, edit] = useState("");
  const [title, rename] = useState("");
  const list = table.recordTemplates ?? [];
  const selected = list.find((t) => t.id === editing);
  const defaults = table.recordDefaults ?? {};
  const current = defaults["view-" + viewId] ?? defaults.table;
  function create(id: string | null) {
    toggle(false);
    add(id);
  }
  return (
    <Popover
      open={open}
      onOpenChange={(v) => {
        toggle(v);
        edit("");
      }}
    >
      <PopoverTrigger render={<Button size="sm" variant="ghost" />}>
        <Files />
        {tr("记录模板")}
      </PopoverTrigger>
      <PopoverContent
        className="template-options max-h-96 overflow-auto"
        align="end"
      >
        {selected ? (
          <>
            <Input
              aria-label={tr("模板名称")}
              value={title}
              maxLength={500}
              onChange={(e) => rename(e.target.value)}
            />
            {["table", "view-" + viewId].map((key) => (
              <label key={key} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={defaults[key] === selected.id}
                  onChange={(e) =>
                    change({
                      action: "default_record_template",
                      templateId: e.target.checked ? selected.id : null,
                      viewId: key === "table" ? undefined : viewId,
                    })
                  }
                />
                {tr(key === "table" ? "全表默认" : "当前视图默认")}
              </label>
            ))}
            <RepeatSettings
              key={selected.id}
              template={selected}
              change={change}
            />
            <div className="flex gap-1">
              <Button size="sm" variant="ghost" onClick={() => edit("")}>
                {tr("返回")}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="text-destructive"
                disabled={!!selected.schedule}
                onClick={() => {
                  if (
                    window.confirm(tr("删除模板") + " · " + selected.title) &&
                    change({
                      action: "delete_record_template",
                      templateId: editing,
                    })
                  )
                    edit("");
                }}
              >
                {tr("删除模板")}
              </Button>
              <Button
                size="sm"
                disabled={!title.trim()}
                onClick={() => {
                  if (
                    title === selected.title ||
                    change({
                      action: "rename_record_template",
                      templateId: editing,
                      title,
                    })
                  )
                    edit("");
                }}
              >
                {tr("保存")}
              </Button>
            </div>
          </>
        ) : (
          <>
            <Button
              className="justify-start"
              size="sm"
              variant="ghost"
              onClick={() => create(null)}
            >
              <Plus />
              {tr("空白记录")}
            </Button>
            {list.map((t) => (
              <div key={t.id} className="flex gap-1 items-center">
                <Button
                  className="min-w-0 flex-1 justify-start"
                  variant="ghost"
                  size="sm"
                  onClick={() => create(t.id)}
                >
                  <span className="truncate">{t.title}</span>
                  {current === t.id && (
                    <small className="text-muted-foreground">
                      {tr("默认")}
                    </small>
                  )}
                </Button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={tr("管理记录模板") + " · " + t.title}
                  onClick={() => {
                    edit(t.id);
                    rename(t.title);
                  }}
                >
                  <Settings2 />
                </Button>
              </div>
            ))}
            <small className="text-muted-foreground">
              {tr("在记录详情中选择「存为记录模板」。")}
            </small>
          </>
        )}
        {error && <small role="alert">{error}</small>}
      </PopoverContent>
    </Popover>
  );
}

function RepeatSettings({
  template,
  change,
}: {
  template: RecordTemplate;
  change: (cmd: TemplateChange) => boolean;
}) {
  const existing = template.schedule;
  const [rule, setRule] = useState<RecordSchedule>(
    () =>
      existing ?? {
        zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        hour: 9,
        minute: 0,
      },
  );
  const [expanded, expand] = useState(false);
  const [saved, mark] = useState(false);
  function patch(update: Partial<RecordSchedule>) {
    setRule({ ...rule, ...update });
    mark(false);
  }
  const pad = (n: number) => String(n).padStart(2, "0");
  const frequency =
    rule.weekday !== undefined
      ? "week"
      : rule.monthday !== undefined
        ? "month"
        : "day";
  return (
    <div className="grid gap-2 border-y border-border py-2">
      <Button
        size="sm"
        variant="ghost"
        aria-expanded={expanded}
        onClick={() => expand(!expanded)}
      >
        {tr("定时创建")}
        {existing ? " · " + tr("已启用") : ""}
      </Button>
      {expanded &&
        (!online ? (
          <small>{tr("启用云同步后可定时创建记录。")}</small>
        ) : (
          <>
            <Picker
              label={tr("重复周期")}
              options={[
                { value: "day", label: tr("每天") },
                { value: "week", label: tr("每周") },
                { value: "month", label: tr("每月") },
              ]}
              value={frequency}
              change={(v) =>
                patch({
                  weekday: v === "week" ? 1 : undefined,
                  monthday: v === "month" ? 1 : undefined,
                })
              }
            />
            {rule.weekday !== undefined && (
              <Picker
                label={tr("星期")}
                value={String(rule.weekday)}
                options={Array.from({ length: 7 }, (_, i) => ({
                  value: String(i),
                  label: new Date(2024, 0, 7 + i).toLocaleDateString(locale, {
                    weekday: "long",
                  }),
                }))}
                change={(v) => patch({ weekday: Number(v) })}
              />
            )}
            {rule.monthday !== undefined && (
              <>
                <Picker
                  label={tr("每月日期")}
                  value={String(rule.monthday)}
                  options={Array.from({ length: 31 }, (_, i) => ({
                    value: String(i + 1),
                    label: String(i + 1),
                  }))}
                  change={(v) => patch({ monthday: Number(v) })}
                />
                <small>{tr("当月没有指定日期时跳过。")}</small>
              </>
            )}
            <Input
              type="time"
              aria-label={tr("定时创建")}
              value={pad(rule.hour) + ":" + pad(rule.minute)}
              onChange={(e) => {
                if (e.target.value) {
                  const [hour, minute] = e.target.value.split(":").map(Number);
                  patch({ hour, minute });
                }
              }}
            />
            <Picker
              label={tr("时区")}
              value={rule.zone}
              options={[
                ...new Set([
                  rule.zone,
                  "UTC",
                  ...Intl.supportedValuesOf("timeZone"),
                ]),
              ].map((zone) => ({ value: zone, label: zone }))}
              change={(zone) => patch({ zone })}
            />
            <Button
              size="sm"
              onClick={() => {
                if (
                  change({
                    action: "schedule_record_template",
                    templateId: template.id,
                    schedule: rule,
                  })
                )
                  mark(true);
              }}
            >
              {tr(
                saved ? "已启用" : existing ? "更新定时创建" : "启用定时创建",
              )}
            </Button>
          </>
        ))}
      {existing && (
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            if (
              change({
                action: "schedule_record_template",
                templateId: template.id,
                schedule: null,
              })
            )
              mark(false);
          }}
        >
          {tr("停止定时创建")}
        </Button>
      )}
    </div>
  );
}
