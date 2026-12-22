import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Braces,
  History,
  RefreshCw,
  Search,
  Sparkles,
  Zap,
} from "lucide-react";
import type { ChangeDetail, Resource } from "@luma/contracts";
import { api } from "./sync";
import { rounds, type Round } from "./ai-client";
import { locale, tr } from "./i18n";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Picker } from "./TableControls";
import { TextDiff } from "./TextDiff";
import {
  timeline,
  type Part,
  type RemoteChange,
  type Task,
} from "./change-feed";
import "./change-feed.css";
type Props = {
  items: Resource[];
  connected: boolean;
  open: (r: Resource) => void;
  history: (r: Resource) => void;
};
type Page = { items: RemoteChange[]; before: number | null };
const day = (at: number) => new Date(at).toLocaleDateString(locale);
const time = (at: number) =>
  new Date(at).toLocaleTimeString(locale, {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
const count = (t: Task) => t.parts.reduce((n, p) => n + p.count, 0);
const sources = ["全部", "MCP / API", "内置 AI", "自动化"];
const icon = (t: Task) =>
  t.source === "自动化" ? Zap : t.source === "内置 AI" ? Sparkles : Braces;

function Diff({ row }: { row: ChangeDetail["changes"][number] }) {
  const { before, after, field, line } = row;
  const labels: Record<string, string> = {
    title: "标题",
    fields: "字段配置",
    views: "视图配置",
    workflows: "工作流",
    rules: "自动化",
    formulaDrafts: "公式草稿",
    favorite: "收藏",
    deleted: "删除",
    parent: "父目录",
    order: "排序",
    reminders: "提醒",
    primary: "主字段",
    detailMode: "详情模式",
    favoriteOrder: "收藏顺序",
    purged: "永久删除",
  };
  const name = field
    ? field.endsWith(" · comments")
      ? field.slice(0, -8) + tr("记录备注")
      : tr(Object.hasOwn(labels, field) ? labels[field] : field)
    : tr("段落") + " " + line;
  const long =
    (before?.length ?? 0) + (after?.length ?? 0) > 30 ||
    [before, after].some((v) => v?.includes("\n"));
  return (
    <div className="change-row">
      <div className="font-medium">
        {name}
        {row.rules?.map((rule) => (
          <small key={rule} className="block text-muted-foreground">
            {tr("自动化")} · {rule}
          </small>
        ))}
      </div>
      {line && before === after ? (
        <span className="text-muted-foreground">{tr("笔记格式变更")}</span>
      ) : line && before !== null && after !== null ? (
        <div className="change-text">
          <TextDiff before={before} after={after} signs />
        </div>
      ) : (
        <div className={long ? "change-values long" : "change-values"}>
          {before !== null && (
            <del aria-label={tr("修改前")} title={tr("修改前")}>
              {long ? "− " : ""}
              {before || tr("空值")}
            </del>
          )}
          {!long && before !== null && after !== null && (
            <ArrowRight size={14} className="text-muted-foreground" />
          )}
          {after !== null && (
            <ins aria-label={tr("修改后")} title={tr("修改后")}>
              {long ? "+ " : ""}
              {after || tr("空值")}
            </ins>
          )}
        </div>
      )}
    </div>
  );
}

function ChangePart({ part, items, open, history }: Props & { part: Part }) {
  const [detail, set] = useState<ChangeDetail>(),
    [error, fail] = useState(false);
  const seq = part.remote?.seq;
  useEffect(() => {
    if (!seq) return;
    let live = true;
    api<ChangeDetail>("activity/" + seq)
      .then((v) => {
        if (live) set(v);
      })
      .catch(() => {
        if (live) fail(true);
      });
    return () => {
      live = false;
    };
  }, [seq]);
  const target = items.find((r) => r.id === part.resource);
  const rows = part.rows ?? detail?.changes;
  return (
    <div className="grid gap-4 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>
          {detail?.title || part.title}
          {detail?.record && " / " + detail.record}
        </strong>
        {detail && (
          <small className="text-muted-foreground">
            {detail.from !== null ? "v" + detail.from + " → " : ""}v{detail.to}
          </small>
        )}
      </div>
      {rows ? (
        <div className="change-rows">
          {rows.map((row, i) => (
            <Diff key={i} row={row} />
          ))}
        </div>
      ) : (
        <span>{tr(error ? "无法还原此版本" : "加载中…")}</span>
      )}
      {target &&
        !target.deleted &&
        (target.kind === "note" || target.kind === "table") && (
          <div className="flex gap-2 flex-wrap">
            <Button size="sm" variant="outline" onClick={() => open(target)}>
              <ArrowUpRight />
              {tr("查看原文")}
            </Button>
            <Button size="sm" variant="outline" onClick={() => history(target)}>
              <History />
              {tr("查看版本历史")}
            </Button>
          </div>
        )}
    </div>
  );
}

function Details({
  task,
  back,
  ...props
}: Props & { task: Task; back: () => void }) {
  const Icon = icon(task);
  return (
    <article aria-label={tr("变更详情")} className="change-detail">
      <Button className="change-back" size="sm" variant="ghost" onClick={back}>
        <ArrowLeft />
        {tr("返回时间线")}
      </Button>
      <div className="flex items-start gap-3">
        <span className="change-icon">
          <Icon size={18} />
        </span>
        <div>
          <h2 className="text-lg font-semibold">{task.name}</h2>
          <div className="text-xs text-muted-foreground mt-1">
            {count(task)} {tr("项变更")} · {tr(task.source)} · {day(task.at)}{" "}
            {time(task.at)} {task.partial && tr("执行部分成功")}
          </div>
        </div>
      </div>
      {task.parts.map((part, i) =>
        task.parts.length === 1 ? (
          <ChangePart
            key={part.remote?.seq ?? part.resource}
            part={part}
            {...props}
          />
        ) : (
          <GroupPart
            key={part.remote?.seq ?? part.resource}
            initial={i === 0}
            part={part}
            {...props}
          />
        ),
      )}
      <details className="text-xs text-muted-foreground border-t border-border py-4">
        <summary>{tr("技术详情")}</summary>
        <div className="mt-3 font-mono">{task.info}</div>
        {task.parts.map(
          ({ remote: r }) =>
            r && (
              <p key={r.seq} className="mt-2">
                #{r.seq} · {r.tool} · {r.client} · {r.mutation_id}
              </p>
            ),
        )}
      </details>
    </article>
  );
}
function GroupPart({
  initial,
  ...props
}: Props & { part: Part; initial: boolean }) {
  const [expanded, toggle] = useState(initial);
  const { part } = props;
  return (
    <details
      className="change-group"
      open={expanded}
      onToggle={(e) => toggle(e.currentTarget.open)}
    >
      <summary>
        {part.action} · {part.title} ({part.count})
      </summary>
      {expanded && <ChangePart {...props} />}
    </details>
  );
}

export function ChangeFeed(props: Props) {
  const [narrow, resize] = useState(
    () => matchMedia("(max-width:900px)").matches,
  );
  useEffect(() => {
    const m = matchMedia("(max-width:900px)");
    const changed = () => resize(m.matches);
    m.addEventListener("change", changed);
    return () => m.removeEventListener("change", changed);
  }, []);
  const [source, pick] = useState("全部"),
    [q, search] = useState(""),
    [days, period] = useState(""),
    [selected, select] = useState(""),
    [local, save] = useState<Round[]>([]),
    [remote, set] = useState<Page>({ items: [], before: null }),
    [cursor, more] = useState<number>(),
    [refresh, reload] = useState(0),
    [busy, wait] = useState(false),
    [error, fail] = useState(false);
  const since = useMemo(
    () => (days ? Date.now() - Number(days) * 86400000 : 0),
    [days, refresh],
  );
  useEffect(() => {
    let live = true;
    const read = () =>
      void rounds().then((v) => {
        if (live) save(v);
      });
    read();
    window.addEventListener("ai-history", read);
    return () => {
      live = false;
      window.removeEventListener("ai-history", read);
    };
  }, [refresh]);
  useEffect(() => {
    if (!props.connected) {
      more(undefined);
      set({ items: [], before: null });
      wait(false);
      fail(false);
      return;
    }
    let live = true;
    wait(true);
    fail(false);
    const params = new URLSearchParams({
      changesOnly: "1",
      since: String(since),
      before: String(cursor ?? ""),
    });
    api<Page>("activity?" + params)
      .then((page) => {
        if (live)
          set((prev) =>
            cursor
              ? { items: [...prev.items, ...page.items], before: page.before }
              : page,
          );
      })
      .catch(() => {
        if (live) fail(true);
      })
      .finally(() => {
        if (live) wait(false);
      });
    return () => {
      live = false;
    };
  }, [props.connected, cursor, refresh, since]);
  const tasks = useMemo(
    () => timeline(props.items, local, props.connected ? remote.items : []),
    [props.items, local, props.connected, remote],
  );
  const filtered = tasks.filter(
    (t) =>
      t.at >= since &&
      (source === "全部" ||
        source === t.source ||
        (source === "MCP / API" && ["API", "MCP"].includes(t.source))) &&
      [t.name, tr(t.source), ...t.parts.map((p) => p.title + " " + p.action)]
        .join(" ")
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  );
  const current =
    filtered.find((t) => t.key === selected) ??
    (narrow && selected ? undefined : filtered[0]);
  const reset = () => {
    select("");
    more(undefined);
    reload((n) => n + 1);
  };
  return (
    <section
      className="change-feed"
      data-detail={!!selected && current ? "yes" : "no"}
    >
      <div className="change-tools">
        <div className="relative flex items-center flex-1 min-w-0">
          <Search size={15} className="absolute left-2 text-muted-foreground" />
          <Input
            className="pl-8"
            aria-label={tr("搜索变更或资源")}
            placeholder={tr(
              remote.before ? "仅搜索已加载的变更" : "搜索变更或资源",
            )}
            value={q}
            onChange={(e) => {
              search(e.target.value);
              select("");
            }}
          />
        </div>
        <div className="change-sources">
          {sources.map((s) => (
            <Button
              key={s}
              variant={s === source ? "secondary" : "ghost"}
              size="sm"
              aria-pressed={s === source}
              onClick={() => {
                pick(s);
                select("");
              }}
            >
              {tr(s)}
            </Button>
          ))}
        </div>
        <div className="w-28">
          <Picker
            label={tr("按日期筛选")}
            value={days}
            options={["所有时间", "最近一天", "最近七天", "最近三十天"].map(
              (l, i) => ({ value: ["", "1", "7", "30"][i], label: tr(l) }),
            )}
            change={(v) => {
              period(v);
              reset();
            }}
          />
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={tr("刷新")}
          onClick={reset}
        >
          <RefreshCw className={busy ? "animate-spin" : ""} />
        </Button>
      </div>
      <div className="change-panes">
        {current && (!narrow || selected) ? (
          <Details
            key={current.key}
            {...props}
            task={current}
            back={() => select("")}
          />
        ) : (
          <div className="change-empty">
            {tr(busy ? "加载中…" : error ? "读取操作记录失败" : "没有实际变更")}
          </div>
        )}
        <div className="change-rail" aria-label={tr("变更时间线")}>
          {!props.connected && <p>{tr("仅显示本机记录")}</p>}
          {error && <p role="alert">{tr("读取操作记录失败")}</p>}
          {!current && !error && <p>{tr(busy ? "加载中…" : "没有实际变更")}</p>}
          {filtered.map((t, i) => {
            const Icon = icon(t);
            return (
              <div key={t.key}>
                {(!i || day(filtered[i - 1].at) !== day(t.at)) && (
                  <p>{day(t.at)}</p>
                )}
                <Button
                  variant="ghost"
                  className="change-card"
                  aria-pressed={!narrow ? current === t : undefined}
                  onClick={() => select(t.key)}
                >
                  <Icon className="text-[var(--blue)]" />
                  <span className="grid gap-1 min-w-0 text-left">
                    <span className="truncate font-medium">{t.name}</span>
                    <span className="truncate text-muted-foreground text-xs">
                      {tr(t.source)} · {count(t)} {tr("项变更")}
                      {!t.name.includes(t.parts[0].title) &&
                        " · " + t.parts[0].title}
                    </span>
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {time(t.at)}
                  </span>
                </Button>
              </div>
            );
          })}
          {remote.before !== null && sources.slice(0, 2).includes(source) && (
            <Button
              className="w-full mt-4"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => {
                if (error) reload((n) => n + 1);
                more(remote.before!);
              }}
            >
              {tr("加载更早的变更")}
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}
