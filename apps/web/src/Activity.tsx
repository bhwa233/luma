import { useState, useEffect } from "react";
import { api } from "./sync";
import { Picker } from "./TableControls";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { tr, locale } from "./i18n";
import type { Resource } from "@luma/contracts";
type Event = {
  seq: number;
  started: number;
  elapsed: number | null;
  client: string;
  method: string;
  tool: string;
  outcome: string;
  code: number | null;
  resource: string | null;
  record_id: string | null;
  field_id: string | null;
  mutation_id: string | null;
  operation_group_id: string | null;
  revision: number | null;
};
const statuses: Record<string, string> = {
  "": "全部结果",
  success: "成功",
  failed: "失败",
  denied: "已拒绝",
  pending: "结果未知",
  replay: "重复请求",
};
import type { ChangeDetail } from "@luma/contracts";
import { RefreshCw, History } from "lucide-react";
import { operationNames } from "@luma/contracts";
const names: Record<string, string> = operationNames;
function Outcome({ value }: { value: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs">
      <i
        className={
          "w-1.5 h-1.5 rounded-full " +
          (value === "success"
            ? "bg-emerald-600"
            : value === "denied"
              ? "bg-amber-500"
              : value === "failed"
                ? "bg-red-500"
                : "bg-zinc-400")
        }
      />
      {tr(statuses[value])}
    </span>
  );
}
function Inspector({
  r,
  target,
  history,
}: {
  r: Event;
  target?: Resource;
  history: (r: Resource) => void;
}) {
  const [detail, set] = useState<ChangeDetail>(),
    [error, fail] = useState(false);
  const changed =
    r.mutation_id &&
    r.revision !== null &&
    ["success", "replay"].includes(r.outcome);
  useEffect(() => {
    if (!changed) return;
    let live = true;
    api<ChangeDetail>("activity/" + r.seq)
      .then((v) => {
        if (live) set(v);
      })
      .catch(() => {
        if (live) fail(true);
      });
    return () => {
      live = false;
    };
  }, [r.seq, changed]);
  return (
    <article
      className="min-w-0 overflow-auto p-5 lg:p-8"
      aria-label={tr("操作详情")}
    >
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-xl font-semibold">
          {tr(names[r.tool] ?? (r.tool || r.method))}
        </h2>
        <Outcome value={r.outcome} />
      </div>
      <p className="text-xs text-muted-foreground mt-2">
        {new Date(r.started).toLocaleString(locale)} · {r.elapsed ?? "—"} ms ·{" "}
        {r.tool || r.method}
      </p>
      <h3 className="mt-7 text-lg font-semibold break-words">
        {detail?.title ?? target?.title ?? r.resource ?? tr("工作区")}
        {detail?.record && " / " + detail.record}
      </h3>
      {r.outcome === "replay" && (
        <p className="my-2">
          {tr("此次重试未重复写入。以下为原始请求的变更。")}
        </p>
      )}
      {detail ? (
        <>
          <div className="text-sm text-muted-foreground mt-2 mb-4">
            {detail.from !== null ? "v" + detail.from + " → " : ""}v{detail.to}{" "}
            · {tr("变更详情")} ({detail.changes.length})
          </div>
          <table
            aria-label={tr("变更详情")}
            className="w-full table-fixed text-left text-sm border-collapse"
          >
            <thead className="bg-muted text-muted-foreground">
              <tr>
                {["字段或段落", "修改前", "修改后"].map((k, i) => (
                  <th
                    key={k}
                    className={"p-3 font-medium " + (!i ? "w-1/4" : "")}
                  >
                    {tr(k)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {detail.changes.map((v, i) => (
                <tr className="align-top border-b border-border" key={i}>
                  <td className="p-3 break-all" title={v.block}>
                    {v.field
                      ? tr(
                          (
                            {
                              title: "标题",
                              fields: "字段",
                              views: "视图",
                              favorite: "收藏",
                              parent: "父目录",
                              deleted: "已删除",
                            } as Record<string, string>
                          )[v.field] ?? v.field,
                        )
                      : tr("段落") + " " + v.line}
                    {v.rules?.map((name, i) => (
                      <small className="block text-muted-foreground" key={i}>
                        {tr("自动化")} · {name}
                      </small>
                    ))}
                  </td>
                  <td className="p-3 whitespace-pre-wrap break-all">
                    {v.before === null ? (
                      "—"
                    ) : (
                      <del className="bg-red-500/10">
                        {v.before || tr("空值")}
                      </del>
                    )}
                  </td>
                  <td className="p-3 whitespace-pre-wrap break-all">
                    {v.after === null ? (
                      "—"
                    ) : (
                      <ins className="bg-green-500/15 no-underline">
                        {v.after || tr("空值")}
                      </ins>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!detail.changes.length && <p>{tr("字段值未变化")}</p>}
        </>
      ) : (
        <p className="my-5 text-muted-foreground">
          {changed
            ? tr(error ? "无法还原此版本" : "加载中…")
            : r.outcome === "pending"
              ? tr("结果未知")
              : tr("此次请求未产生新版本")}
          {!changed && r.revision !== null && " · v" + r.revision}
        </p>
      )}
      <details className="my-6 border-y border-border py-4">
        <summary className="cursor-pointer text-sm">
          {tr("请求详情")} · #{r.seq}
        </summary>
        <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 mt-4 text-xs">
          {Object.entries({
            [r.method === "api" ? "API" : "MCP"]: r.method,
            Token: r.client,
            Code: r.code,
            resourceId: r.resource,
            recordId: r.record_id,
            fieldId: r.field_id,
            mutationId: r.mutation_id,
            operationGroupId: r.operation_group_id,
          }).map(
            ([key, v]) =>
              v !== null && (
                <div key={key} className="contents">
                  <dt className="text-muted-foreground">{key}</dt>
                  <dd className="break-all font-mono select-all">{v}</dd>
                </div>
              ),
          )}
        </dl>
      </details>
      {target && ["note", "table"].includes(target.kind) && (
        <Button variant="outline" onClick={() => history(target)}>
          <History />
          {tr("查看版本历史")}
        </Button>
      )}
    </article>
  );
}
import { AIActivity } from "./AIActivity";
export function Activity(props: Parameters<typeof RemoteActivity>[0]) {
  const [tab, pick] = useState(0);
  return (
    <>
      <div className="flex gap-1 px-5 py-2 border-b border-border">
        {["MCP / API", "内置 AI", "自动化"].map((k, j) => (
          <Button
            key={k}
            variant={tab === j ? "secondary" : "ghost"}
            size="sm"
            onClick={() => pick(j)}
          >
            {tr(k)}
          </Button>
        ))}
      </div>
      {tab === 0 ? (
        <RemoteActivity {...props} />
      ) : (
        <AIActivity items={props.items} automation={tab === 2} />
      )}
    </>
  );
}
function RemoteActivity({
  initialClient,
  items,
  connected,
  settings,
  history,
}: {
  items: Resource[];
  initialClient?: string;
  connected: boolean;
  settings: () => void;
  history: (r: Resource) => void;
}) {
  const [q, search] = useState(""),
    [status, filter] = useState(""),
    [rows, set] = useState<Event[]>([]),
    [page, show] = useState<number[]>([]),
    [more, next] = useState(false),
    [message, report] = useState(""),
    [selected, select] = useState<number>(),
    [tool, choose] = useState(""),
    [days, period] = useState(""),
    [client, token] = useState(initialClient ?? ""),
    [clients, options] = useState<string[]>([]);
  useEffect(() => {
    if (!connected) return;
    let live = true;
    set([]);
    next(false);
    report(tr("加载中…"));
    const timer = setTimeout(
      () =>
        api<{ items: Event[]; more: boolean; clients: string[] }>(
          "activity?" +
            new URLSearchParams({
              q,
              tool,
              client,
              since: days ? String(Date.now() - Number(days) * 86400000) : "",
              outcome: status,
              before: String(page.at(-1) ?? ""),
            }),
        )
          .then((data) => {
            if (!live) return;
            set(data.items);
            next(data.more);
            options(data.clients);
            report(data.items.length ? "" : tr("没有匹配的记录"));
          })
          .catch(() => {
            if (live) report(tr("读取操作记录失败"));
          }),
      180,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [connected, q, status, page, tool, client, days]);
  const current = rows.find((r) => r.seq === selected) ?? rows[0];
  const filters = [
    ["操作类型", tool, choose, { "": "全部操作", ...names }],
    ["操作结果", status, filter, statuses],
    [
      "时间范围",
      days,
      period,
      { "": "所有时间", "1": "最近一天", "7": "最近七天", "30": "最近三十天" },
    ],
    [
      "Token",
      client,
      token,
      {
        "": "全部令牌",
        ...Object.fromEntries(
          [...clients, ...(client ? [client] : [])].map((c) => [c, c]),
        ),
      },
    ],
  ] as const;
  if (!connected)
    return (
      <div className="p-8 grid gap-4 justify-items-start">
        <h2>{tr("操作审计")}</h2>
        {tr("连接云同步后查看 MCP 操作记录。")}
        <Button onClick={settings}>{tr("个人设置")}</Button>
      </div>
    );
  return (
    <section className="flex flex-col h-[calc(100dvh-110px)]">
      <div className="flex flex-wrap items-center gap-2 px-5 py-3 border-b border-border">
        <div className="flex-1 min-w-48">
          <Input
            aria-label={tr("搜索工具、标识或资源 ID")}
            value={q}
            placeholder={tr("搜索工具、标识或资源 ID")}
            onChange={(e) => {
              search(e.target.value);
              show([]);
            }}
          />
        </div>
        {filters.map(([label, value, change, opts]) => (
          <div key={label}>
            <Picker
              label={tr(label)}
              options={Object.entries(opts).map(([value, label]) => ({
                value,
                label: tr(label),
              }))}
              value={value}
              change={(v) => {
                change(v);
                show([]);
              }}
            />
          </div>
        ))}
        <Button
          variant="outline"
          size="icon-sm"
          aria-label={tr("刷新")}
          onClick={() => show([])}
        >
          <RefreshCw />
        </Button>
      </div>
      <div className="grid min-h-0 flex-1 grid-rows-[1fr_40%] md:grid-cols-[1fr_290px] md:grid-rows-1">
        {current ? (
          <Inspector
            key={current.seq}
            r={current}
            target={items.find((i) => i.id === current.resource)}
            history={history}
          />
        ) : (
          <p className="p-8">{message}</p>
        )}
        <div className="flex flex-col min-h-0 bg-muted border-l border-border px-3">
          <h3 className="text-sm font-semibold p-3">{tr("操作记录")}</h3>
          <div className="overflow-y-auto flex-1" aria-label={tr("操作明细")}>
            {rows.map((r, i) => {
              const day = new Date(r.started).toLocaleDateString(locale);
              return (
                <div key={r.seq}>
                  {(!i ||
                    day !==
                      new Date(rows[i - 1].started).toLocaleDateString(
                        locale,
                      )) && (
                    <p className="px-3 my-2 text-xs text-muted-foreground">
                      {day}
                    </p>
                  )}
                  <Button
                    variant="ghost"
                    className="flex w-full h-auto flex-col gap-1 items-stretch p-3 text-left transition-none aria-pressed:bg-background aria-pressed:border-border aria-pressed:shadow-sm aria-pressed:ring-1 aria-pressed:ring-[var(--blue)]"
                    aria-pressed={r.seq === current?.seq}
                    onClick={() => select(r.seq)}
                  >
                    <span className="flex items-center justify-between">
                      <span>{tr(names[r.tool] ?? (r.tool || r.method))}</span>
                      <Outcome value={r.outcome} />
                    </span>
                    <span className="truncate text-xs text-muted-foreground">
                      {r.method === "api" ? "API" : "MCP"} ·{" "}
                      {new Date(r.started).toLocaleTimeString(locale)} ·{" "}
                      {items.find((i) => i.id === r.resource)?.title ||
                        r.resource ||
                        r.method}
                    </span>
                  </Button>
                </div>
              );
            })}
          </div>
          <div className="flex justify-between gap-1 py-2">
            <Button
              size="sm"
              variant="outline"
              disabled={!page.length}
              onClick={() => show(page.slice(0, -1))}
            >
              {tr("上一页")}
            </Button>
            {page.length + 1}
            <Button
              size="sm"
              variant="outline"
              disabled={!more}
              onClick={() => show([...page, rows.at(-1)!.seq])}
            >
              {tr("下一页")}
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
