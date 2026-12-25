import { useContext, useEffect, useState, type ReactNode } from "react";
import {
  FileText,
  Table2,
  Search,
  ArrowUpRight,
  Clock3,
  Play,
  Copy,
  Trash2,
  Zap,
  Pause,
  PenLine,
} from "lucide-react";
import {
  type Resource,
  type Flow,
  type Rule,
  type FlowRun,
  type Definition,
  initialFields,
} from "@luma/contracts";
import { validateFlow } from "@luma/automation";
import { api } from "./sync";
import { Workspace } from "./References";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { tr, locale } from "./i18n";
import { actions, triggers } from "./flowText";

const stamp = (v: string | number, timeZone?: string) =>
  new Date(v).toLocaleString(locale, {
    dateStyle: "short",
    timeStyle: "short",
    timeZone,
  });
export function schedule(d: Definition) {
  if (d.trigger !== "daily") return tr(triggers[d.trigger]);
  if (d.interval) return tr("每隔") + " " + d.interval + " " + tr("分钟");
  const repeat = d.weekdaysOnly
    ? tr("周一至周五")
    : d.weekday !== undefined
      ? new Date(2024, 0, 7 + d.weekday).toLocaleDateString(locale, {
          weekday: "long",
        })
      : d.monthday
        ? tr("每月") + " " + d.monthday
        : tr("每天");
  return (
    repeat +
    " " +
    [d.hour ?? 9, d.minute ?? 0]
      .map((v) => String(v).padStart(2, "0"))
      .join(":") +
    " · " +
    (d.zone ?? "UTC")
  );
}
type Entry = {
  r: Resource;
  f?: Flow;
  rule?: Rule;
  name: string;
  key: string;
  enabled: boolean;
  error: boolean;
  draft: boolean;
};
type Schedule = {
  id: string;
  revision: number;
  workflows: { id: string; nextAt: number | null }[];
};
export function AutomationManager({
  picked,
  pages,
  source,
  connected,
  close,
  onEdit,
  summary,
}: {
  picked: string;
  pages: Resource[];
  source: string;
  connected: boolean;
  close?: () => void;
  onEdit: (r: Resource, f: Flow) => void;
  summary: (r: FlowRun) => ReactNode;
}) {
  const { open, save } = useContext(Workspace);
  const [query, search] = useState(""),
    [filter, setFilter] = useState("全部"),
    [focus, select] = useState(picked),
    [remove, confirm] = useState(""),
    [inspect, show] = useState(""),
    [times, setTimes] = useState<Schedule[]>([]);
  const data: Entry[] = pages.flatMap((r) => [
    ...(r.workflows ?? []).map((f) => ({
      r,
      f,
      name: (f.draft ?? f.live)!.name,
      key: r.id + "/flow/" + f.id,
      enabled: f.enabled,
      draft: !!f.draft,
      error: !!r.workflowRuns?.find((v) => v.flow === f.id)?.error,
    })),
    ...(r.kind === "table" ? (r.rules ?? []) : []).map((rule) => ({
      r,
      rule,
      name: rule.name,
      key: r.id + "/rule/" + rule.id,
      enabled: rule.enabled,
      draft: false,
      error:
        r.kind === "table" &&
        r.runs?.find((v) => v.id === rule.id)?.result === "invalid",
    })),
  ]);
  const filters: Record<string, (e: Entry) => boolean> = {
    全部: () => true,
    启用中: (e) => e.enabled,
    已停用: (e) => !e.enabled && !!(e.rule || e.f?.live),
    草稿: (e) => e.draft,
    失败: (e) => e.error,
  };
  const matches = data.filter(
    (e) =>
      filters[filter](e) &&
      [e.name, e.r.title, e.f?.live?.name]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const active =
    matches.find((e) => e.key === focus) ??
    matches.find((e) => e.r.id === source) ??
    matches[0];
  const r = active?.r,
    f = active?.f,
    rule = active?.rule,
    def = f?.live ?? f?.draft;
  const runs = r?.workflowRuns?.filter((v) => v.flow === f?.id) ?? [];
  const logs =
    r?.kind === "table" ? (r.runs?.filter((v) => v.id === rule?.id) ?? []) : [];
  const last = runs[0] ?? logs[0];
  const due = times
    .find((t) => t.id === r?.id && t.revision === r.revision)
    ?.workflows.find((w) => w.id === f?.id)?.nextAt;
  useEffect(() => {
    if (!connected) return;
    let active = true;
    const refresh = () =>
      api<Schedule[]>("automations")
        .then((v) => {
          if (active) setTimes(v);
        })
        .catch(() => {
          if (active) setTimes([]);
        });
    void refresh();
    const timer = setInterval(refresh, 60000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [connected, pages]);
  function toggle() {
    if (f)
      save(
        {
          ...r,
          workflows: r.workflows?.map((x) =>
            x.id === f.id ? { ...x, enabled: !x.enabled } : x,
          ),
        },
        { op: "command", label: tr("工作流") },
      );
    if (rule && r.kind === "table")
      save(
        {
          ...r,
          rules: r.rules?.map((x) =>
            x.id === rule.id ? { ...x, enabled: !x.enabled } : x,
          ),
        },
        { op: "command", label: tr("快捷规则") },
      );
  }
  const field = (id: string) =>
    r.kind === "table"
      ? ((r.fields ?? initialFields).find((c) => c.id === id)?.title ?? id)
      : id;
  return (
    <div className="automation-hub min-w-0">
      <div className="flex items-center gap-1 flex-wrap border-t border-border py-3">
        <div className="relative flex-1 min-w-40 mr-2">
          <Search className="absolute left-2 top-2 size-4 text-muted-foreground" />
          <Input
            aria-label={tr("搜索自动化或来源")}
            placeholder={tr("搜索自动化或来源")}
            className="pl-8"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </div>
        {Object.entries(filters).map(([k, match]) => (
          <Button
            key={k}
            size="sm"
            variant={filter === k ? "secondary" : "ghost"}
            aria-pressed={filter === k}
            onClick={() => setFilter(k)}
          >
            {tr(k)}{" "}
            <span className="text-muted-foreground text-xs tabular-nums">
              {data.filter(match).length}
            </span>
          </Button>
        ))}
      </div>
      {!active ? (
        <div className="grid justify-items-center gap-2 text-muted-foreground py-16 border rounded-xl border-border">
          <Zap className="size-6 automation-bolt" />
          {tr(data.length ? "没有匹配的自动化" : "暂无工作流")}
        </div>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] md:grid-cols-[minmax(0,36%)_minmax(0,1fr)] border border-border rounded-xl overflow-hidden md:h-[min(58dvh,560px)]">
          <div className="p-2 overflow-auto max-h-52 md:max-h-none bg-muted/20 border-b md:border-b-0 md:border-r border-border">
            {matches.map((e) => (
              <Button
                key={e.key}
                variant="ghost"
                aria-pressed={active.key === e.key}
                onClick={() => {
                  select(e.key);
                  confirm("");
                  show("");
                }}
                className="w-full grid grid-cols-[auto_minmax(0,1fr)_auto] text-left justify-start gap-x-2.5 h-auto py-3 aria-pressed:bg-muted"
              >
                {e.r.kind === "table" ? (
                  <Table2 className="text-muted-foreground" />
                ) : (
                  <FileText className="text-muted-foreground" />
                )}
                <span className="min-w-0 grid gap-1">
                  <span className="truncate">{e.name}</span>
                  <span className="text-xs truncate font-normal text-muted-foreground">
                    {e.r.title} ·{" "}
                    {tr(
                      e.rule
                        ? "快捷规则"
                        : e.draft
                          ? "草稿"
                          : triggers[e.f!.live!.trigger],
                    )}
                  </span>
                </span>
                <span
                  className={
                    e.error
                      ? "text-destructive text-xs"
                      : "text-xs text-muted-foreground"
                  }
                >
                  <span
                    className={
                      "inline-block rounded-full size-1.5 mr-1 " +
                      (e.error
                        ? "bg-destructive"
                        : e.enabled
                          ? "bg-emerald-500"
                          : "bg-muted-foreground/50")
                    }
                  />
                  {tr(
                    e.error
                      ? "失败"
                      : e.enabled
                        ? "启用中"
                        : e.f && !e.f.live
                          ? "草稿"
                          : "已停用",
                  )}
                </span>
              </Button>
            ))}
          </div>
          <div
            key={active.key}
            className="min-w-0 overflow-auto p-4 sm:p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="link"
                size="xs"
                className="max-w-full px-0"
                onClick={() => {
                  close?.();
                  open(r);
                }}
              >
                <span className="truncate">{r.title}</span>
                <ArrowUpRight />
              </Button>
              {f && (
                <span className="text-xs text-muted-foreground">
                  v{f.version}
                  {f.draft ? " · " + tr("草稿") : ""}
                </span>
              )}
              <div className="flex-1" />
              {(rule || f?.live) && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={
                    !!(f?.live && !f.enabled && validateFlow(f.live, r, pages))
                  }
                  onClick={toggle}
                >
                  {active.enabled ? <Pause /> : <Play />}
                  {tr(active.enabled ? "停用" : "启用")}
                </Button>
              )}
              {f && (
                <Button
                  size="sm"
                  onClick={() => onEdit(r, { ...f, draft: f.draft ?? f.live })}
                >
                  <PenLine />
                  {tr("编辑工作流")}
                </Button>
              )}
            </div>
            <h3 className="text-lg font-semibold break-words">
              <Zap className="inline mr-2 size-5 automation-bolt" />
              {f?.live?.name ?? active.name}
            </h3>
            <div className="grid gap-2.5 text-sm break-words">
              {def && (
                <div className="flex gap-2 items-center">
                  <Clock3 className="size-4 shrink-0 text-muted-foreground" />
                  {schedule(def)}
                </div>
              )}
              {def?.actions.map((a, i) => (
                <div key={i} className="flex gap-2 items-start">
                  <span className="rounded bg-muted text-xs px-1.5 py-0.5">
                    {i + 1}
                  </span>
                  <span>
                    {tr(actions[a.kind])} {a.external?.connection}{" "}
                    {a.external?.outputs.map((o) => field(o.field)).join(" · ")}{" "}
                    {a.external?.summary &&
                      "→ " + field(a.external.summary.field)}{" "}
                    {a.snapshot &&
                      " · " +
                        tr("每日快照") +
                        " → " +
                        pages.find((p) => p.id === a.snapshot?.table)?.title}
                  </span>
                </div>
              ))}
              {rule && (
                <>
                  <span>
                    {tr(triggers[rule.trigger])} ·{" "}
                    {rule.journal
                      ? rule.journal.fields === "all"
                        ? tr("任意字段变化")
                        : rule.journal.fields.map((id) => field(id)).join("、")
                      : field(rule.watch)}{" "}
                    {rule.equals && "= " + rule.equals}
                  </span>
                  <span>
                    {field(rule.target)} →{" "}
                    {rule.journal
                      ? tr(rule.journal.position === "start" ? "开头" : "末尾")
                      : rule.value}
                  </span>
                </>
              )}
            </div>
            <div className="grid sm:grid-cols-2 gap-3 border-y border-border py-3 text-sm">
              <div>
                <div className="text-xs text-muted-foreground mb-1">
                  {tr("最近执行")}
                </div>
                {last ? stamp(last.at, def?.zone) : "—"}
              </div>
              <div>
                <div className="text-xs text-muted-foreground mb-1">
                  {tr("下次执行")}
                </div>
                {f?.enabled && f.live?.trigger === "daily"
                  ? connected
                    ? due
                      ? stamp(due, def?.zone)
                      : tr("等待云端确认")
                    : tr("需连接云同步")
                  : "—"}
              </div>
            </div>
            {f && (
              <div className="flex gap-1 flex-wrap">
                {f.enabled && f.live?.trigger === "manual" && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      save(r, {
                        op: "command",
                        label: tr("手动运行"),
                        runFlow: f.id,
                      })
                    }
                  >
                    <Play />
                    {tr("手动运行")}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    onEdit(r, {
                      id: crypto.randomUUID(),
                      version: 0,
                      enabled: false,
                      draft: {
                        ...(f.draft ?? f.live!),
                        name: active.name + tr("（副本）"),
                      },
                    })
                  }
                >
                  <Copy />
                  {tr("复用")}
                </Button>
                {remove === active.key ? (
                  <>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => confirm("")}
                    >
                      {tr("取消")}
                    </Button>
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => {
                        save(
                          {
                            ...r,
                            workflows: r.workflows?.filter(
                              (x) => x.id !== f.id,
                            ),
                          },
                          { op: "command", label: tr("工作流") },
                        );
                        confirm("");
                      }}
                    >
                      {tr("确认删除工作流？")}
                    </Button>
                  </>
                ) : (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => confirm(active.key)}
                  >
                    <Trash2 />
                    {tr("删除工作流")}
                  </Button>
                )}
              </div>
            )}
            <div className="space-y-1">
              <strong className="text-sm">{tr("运行记录")}</strong>
              {!last && (
                <p className="text-sm text-muted-foreground py-3">
                  {tr("暂无运行记录")}
                </p>
              )}
              {runs.map((run) => (
                <div key={run.id}>
                  <Button
                    variant="ghost"
                    className="w-full justify-between text-xs gap-2"
                    onClick={() => show(inspect === run.id ? "" : run.id)}
                  >
                    <span
                      className={
                        "truncate " + (run.error ? "text-destructive" : "")
                      }
                    >
                      {run.name} ·{" "}
                      {tr(
                        run.error
                          ? "失败"
                          : run.changes.some((c) => c.target === "external")
                            ? "等待执行"
                            : "成功",
                      )}
                    </span>
                    <span>{stamp(run.at, def?.zone)}</span>
                  </Button>
                  {(inspect === run.id ||
                    (!inspect && run === runs[0] && run.error)) &&
                    summary(run)}
                </div>
              ))}
              {logs.map((v, i) => (
                <div key={i} className="flex justify-between text-xs py-2">
                  <span>
                    {tr(v.result === "ok" ? "成功" : "失败")} · {v.rows}{" "}
                    {tr("条记录")}
                  </span>
                  {stamp(v.at)}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
