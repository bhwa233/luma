import {
  Copy,
  Link2,
  Table2,
  FileText,
  Eye,
  Expand,
  Globe2,
} from "lucide-react";
import { Dialog, DialogTitle, DialogContent, DialogTrigger } from "./ui/dialog";
import { displayValue } from "./field-values";
import { Keys } from "./Keys";
import { online } from "./spaces";
import { Devices } from "./Account";
import { prefix } from "./spaces";
import { project } from "./projection";
import { readSheet, initialFields } from "@luma/contracts";
import { calculate } from "./derived";
import { tr, locale } from "./i18n";
import { archiveBackup } from "./sync";
import { readBackup } from "@luma/repository";
import { useEffect, useRef, useState } from "react";

import { Button } from "./ui/button";
import { Input } from "./ui/input";
import type { Resource } from "@luma/contracts";
import type { LocalRepository } from "@luma/repository";
import { api, sync, CloudError } from "./sync";
export function requestSync() {
  window.dispatchEvent(new Event("luma-sync"));
}
export function useCloud(
  db: LocalRepository,
  receive: (items: Resource[]) => void,
  ready: boolean,
) {
  const [state, set] = useState(online ? tr("等待同步") : "");
  const update = useRef(receive);
  update.current = receive;
  useEffect(() => {
    if (!online || !ready) return;
    let finished = false,
      busy = false,
      again = false,
      delay = 1200;
    let socket: WebSocket | undefined,
      retry = 0,
      wsRetry = 0;
    function schedule(ms: number) {
      clearTimeout(retry);
      retry = window.setTimeout(run, ms);
    }
    let allowTableCopy = false;
    function resolveTable() {
      allowTableCopy = true;
      schedule(0);
    }
    async function run() {
      if (finished) return;
      if (busy) {
        again = true;
        return;
      }
      busy = true;
      set(tr("同步中…"));
      try {
        const permit = allowTableCopy;
        allowTableCopy = false;
        const changes = await sync(db, permit);
        if (!finished && changes.length) update.current(changes);
        set(tr("已同步"));
        delay = 1200;
        schedule(45000);
      } catch (e) {
        if (e instanceof CloudError && e.status === 401) {
          finished = true;
          clearTimeout(wsRetry);
          socket?.close();
          set(tr("请重新登录"));
          return;
        }
        set(
          e instanceof CloudError && e.status === 409
            ? tr("同步冲突，请检查本地修改")
            : tr("离线 · 等待重试"),
        );
        schedule(delay);
        delay = Math.min(delay * 2, 60000);
      } finally {
        busy = false;
        if (again) {
          again = false;
          schedule(200);
        }
      }
    }
    function listen() {
      if (finished) return;
      socket = new WebSocket(
        (location.protocol === "https:" ? "wss://" : "ws://") +
          location.host +
          "/api/socket",
      );
      socket.onopen = () => schedule(0);
      socket.onmessage = () => schedule(50);
      socket.onclose = (e) => {
        if (e.code === 4001) {
          schedule(0);
          if (!finished) wsRetry = window.setTimeout(listen, 5000);
          return;
        }
        if (!finished) wsRetry = window.setTimeout(listen, 5000);
      };
    }
    function changed() {
      if (finished) return;
      set(tr("等待同步"));
      schedule(350);
    }
    window.addEventListener("luma-sync", changed);
    window.addEventListener("luma-copy-table", resolveTable);
    window.addEventListener("online", run);
    listen();
    void run();
    return () => {
      finished = true;
      clearTimeout(retry);
      clearTimeout(wsRetry);
      socket?.close();
      window.removeEventListener("luma-sync", changed);
      window.removeEventListener("luma-copy-table", resolveTable);
      window.removeEventListener("online", run);
    };
  }, [db, ready]);
  return state;
}
export function CloudSettings({
  db,
  state,
  disabled,
}: {
  db: LocalRepository;
  state: string;
  disabled: boolean;
}) {
  const [archives, list] = useState<{ date: string; key: string }[]>([]);
  const [message, report] = useState(""),
    [busy, lock] = useState(false),
    [count, total] = useState(0);
  useEffect(() => {
    db.queue()
      .then((q) => total(q.keys.length))
      .catch(() => report(tr("请检查本地队列")));
  }, [state, db]);
  async function run(fn: () => Promise<void>) {
    lock(true);
    report("");
    try {
      await fn();
    } catch (e) {
      report(tr((e as Error).message));
    } finally {
      lock(false);
    }
  }
  const connected = !!state && state !== tr("请重新登录");
  return (
    <>
      <section id="setting-cloud" tabIndex={-1}>
        <h2>{tr("云同步")}</h2>
        <div className="grid gap-3 min-w-0">
          {!connected ? (
            <div className="settings-row">
              <p className="settings-copy">{state || tr("当前仅保存在本机")}</p>
              <Button
                size="sm"
                variant="outline"
                onClick={() => window.dispatchEvent(new Event("luma-auth"))}
              >
                {tr("连接账号")}
              </Button>
            </div>
          ) : (
            <>
              <p>
                {state} · {count} {tr("项待发送")}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  data-search={tr("立即同步")}
                  size="sm"
                  onClick={requestSync}
                >
                  {tr("立即同步")}
                </Button>
                <Button
                  data-search={tr("云端归档")}
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    run(async () => {
                      await api("archive", "POST");
                      report(tr("已请求云端归档"));
                    })
                  }
                >
                  {tr("云端归档")}
                </Button>
              </div>
              {state.includes(tr("冲突")) && (
                <>
                  <p>
                    {tr(
                      "保留云端原表，将本地表格另存为副本。行详情正文仍属于原表。",
                    )}
                  </p>
                  <Button
                    data-search={tr("保留两份并继续同步")}
                    disabled={busy || disabled}
                    onClick={() =>
                      window.dispatchEvent(new Event("luma-copy-table"))
                    }
                  >
                    {tr("保留两份并继续同步")}
                  </Button>
                </>
              )}

              <Button
                data-search={tr("查看云端归档")}
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    let cursor: string | null = null;
                    const items: typeof archives = [];
                    do {
                      const page: {
                        items: typeof archives;
                        cursor: string | null;
                      } = await api(
                        "archives" +
                          (cursor
                            ? "?cursor=" + encodeURIComponent(cursor)
                            : ""),
                      );
                      items.push(...page.items);
                      cursor = page.cursor;
                    } while (cursor);
                    list(items.sort((a, b) => b.date.localeCompare(a.date)));
                    report(
                      items.length
                        ? tr("下载后可在「存储与备份」中预览和恢复。")
                        : tr("暂无归档"),
                    );
                  })
                }
              >
                {tr("查看云端归档")}
              </Button>
              <div className="grid max-h-32 overflow-auto">
                {archives.map((a) => (
                  <Button
                    disabled={busy}
                    key={a.key}
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      run(async () => {
                        const raw = JSON.stringify(await archiveBackup(a.key));
                        readBackup(raw);
                        const link = document.createElement("a");
                        link.href = URL.createObjectURL(
                          new Blob([raw], { type: "application/json" }),
                        );
                        link.download = "Luma-" + a.key.split("-")[0] + ".luma";
                        link.click();
                        setTimeout(() => URL.revokeObjectURL(link.href), 5000);
                      })
                    }
                  >
                    {tr("下载归档 ·")}
                    {new Date(a.date).toLocaleString(locale)}
                  </Button>
                ))}
              </div>
            </>
          )}
          {!connected && message && <small aria-live="polite">{message}</small>}
        </div>
      </section>
      <Devices connected={connected} />
      <section id="setting-mcp" tabIndex={-1} data-keywords={tr("MCP 令牌")}>
        <h2>{tr("MCP 与 API 密钥")}</h2>
        {!connected ? (
          <p className="settings-copy">{tr("连接云同步后可管理 MCP 令牌。")}</p>
        ) : (
          <div className="grid gap-3 mt-3">
            <Input
              readOnly
              aria-label={tr("MCP 地址")}
              data-search={tr("MCP 地址")}
              value={location.origin + "/mcp"}
            />
            <Input
              readOnly
              aria-label={tr("API 地址")}
              value={location.origin + "/api/v1"}
            />
            <Keys />
          </div>
        )}
        {connected && message && (
          <small aria-live="polite" className="break-words">
            {message}
          </small>
        )}
      </section>

      <section id="setting-audit" tabIndex={-1}>
        <h2>{tr("操作审计")}</h2>
        <p className="settings-copy">
          {tr(
            "查看读取、写入、失败和重复请求，以及内置 AI 和自动化的执行记录。",
          )}
        </p>
        <Button
          className="mt-3"
          variant="outline"
          onClick={() =>
            window.dispatchEvent(
              new CustomEvent("luma-key-activity", { detail: "" }),
            )
          }
        >
          {tr("打开操作审计")}
        </Button>
      </section>
    </>
  );
}
export function Share({
  item,
  synced,
  items,
}: {
  item: Resource;
  synced: boolean;
  items: Resource[];
}) {
  const [all, toggle] = useState(false);
  const table = item.kind === "table" ? readSheet(item) : undefined;
  const view = table?.views?.find(
    (v) => v.id === localStorage.getItem(prefix + "table-view:" + item.id),
  ) ??
    table?.views?.[0] ?? {
      id: "default",
      title: tr("默认视图"),
      filter: "",
      sort: false,
    };
  const fields = table?.fields ?? initialFields;
  const keys = [
    ...new Set([
      ...(all ? [] : (view.order ?? [])),
      ...fields.map((f) => f.id),
    ]),
  ];
  const visible = keys.flatMap((id) =>
    fields.filter(
      (f) =>
        f.id === id &&
        (all || !view.hidden?.includes(id)) &&
        f.system !== "creator" &&
        f.system !== "modifier" &&
        (all ||
          !view.columnGroups?.some(
            (g) => g.collapsed && g.fields.includes(id),
          )) &&
        ![
          "button",
          "location",
          "note",
          "relation",
          "attachment",
          "formula",
          "lookup",
        ].includes(f.type),
    ),
  );
  const rows = table
    ? all
      ? table.rows
      : project(calculate(table, items), fields, view, items, "")
    : [];
  const [link, set] = useState(""),
    [message, report] = useState("");
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [confirming, confirmRevoke] = useState(false);
  const byId = new Map(table?.rows.map((r) => [r.id, r]));
  const title = item.title || tr("未命名");
  const Icon = table ? Table2 : FileText;
  function preview(full: boolean) {
    const columns = full ? visible : visible.slice(0, 6);
    const sample = full ? rows : rows.slice(0, 3);
    if (!columns.length)
      return (
        <p className="p-4 text-muted-foreground">{tr("没有可公开的字段")}</p>
      );
    return (
      <table
        className={
          full
            ? "w-full text-left text-sm"
            : "w-full table-fixed text-left text-xs"
        }
      >
        <thead className="sticky top-0 bg-[var(--bar)] text-muted-foreground">
          <tr>
            {columns.map((f) => (
              <th
                scope="col"
                className="px-3 py-2 font-medium truncate"
                key={f.id}
                title={f.title}
              >
                {f.title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sample.map((r) => (
            <tr key={r.id} className="border-t border-border">
              {columns.map((f) => {
                const value = displayValue(
                  f,
                  byId.get(r.id)?.cells[f.id] ?? "",
                  items,
                );
                return (
                  <td
                    key={f.id}
                    className={
                      full
                        ? "min-w-36 max-w-96 px-3 py-2 align-top whitespace-pre-wrap break-words"
                        : "truncate px-3 py-2"
                    }
                    title={value}
                  >
                    {value || "—"}
                  </td>
                );
              })}
            </tr>
          ))}
          {!sample.length && (
            <tr>
              <td
                colSpan={columns.length}
                className="p-4 text-center text-muted-foreground"
              >
                {tr("暂无记录")}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    );
  }
  async function submit(revoke = false) {
    if (busy) return;
    setBusy(true);
    report("");
    try {
      if (revoke) {
        await api("shares/" + item.id, "DELETE");
        set("");
        report(tr("分享已撤销"));
        confirmRevoke(false);
      } else if (link) {
        await navigator.clipboard.writeText(link);
        report(tr("已复制"));
      } else {
        const { slug } = await api<{ slug: string }>(
          "shares/" + item.id,
          "POST",
          table
            ? {
                revision: item.revision,
                rows: rows.map((r) => r.id),
                fields: visible.map((f) => f.id),
              }
            : undefined,
        );
        set(location.origin + "/s/" + slug);
      }
    } catch {
      report(tr(revoke ? "撤销失败" : "创建或复制链接失败"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 font-medium">
          <span className="rounded-md bg-muted p-1.5">
            <Icon className="size-4" />
          </span>
          <span className="truncate" title={title}>
            {title}
          </span>
        </div>
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Globe2 className="size-3.5 text-[var(--blue)]" />
          {tr("持有链接的任何人均可查看")}
          <Eye className="size-3.5" />
        </span>
      </div>
      {table ? (
        <>
          <div className="flex items-center justify-between gap-3">
            <span className="shrink-0 font-medium">{tr("分享范围")}</span>
            <div
              role="group"
              aria-label={tr("分享范围")}
              className="flex min-w-0 rounded-lg bg-muted p-1"
            >
              {[false, true].map((flag) => (
                <Button
                  key={String(flag)}
                  variant="ghost"
                  size="sm"
                  className="min-w-0 shrink aria-pressed:bg-secondary aria-pressed:shadow-sm last:shrink-0"
                  aria-pressed={flag === all}
                  disabled={busy}
                  onClick={() => {
                    if (flag === all) return;
                    toggle(flag);
                    set("");
                    report("");
                    confirmRevoke(false);
                  }}
                >
                  <span
                    className="truncate"
                    title={flag ? undefined : view.title}
                  >
                    {flag ? tr("整张表") : view.title}
                  </span>
                </Button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
            <div className="flex items-center justify-between gap-1">
              <span className="font-medium">{tr("快照预览")}</span>
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                {rows.length} {tr("条记录")} · {visible.length} {tr("个字段")}
                <Dialog open={expanded} onOpenChange={setExpanded}>
                  <DialogTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={tr("展开完整预览")}
                        title={tr("展开完整预览")}
                      />
                    }
                  >
                    <Expand />
                  </DialogTrigger>
                  <DialogContent className="sm:max-w-6xl grid-cols-[minmax(0,1fr)]">
                    <DialogTitle className="truncate pr-7">
                      {tr("快照预览")} · {title}
                    </DialogTitle>
                    <div
                      className="max-h-[70dvh] overflow-auto rounded-lg border border-border"
                      tabIndex={0}
                    >
                      {expanded && preview(true)}
                    </div>
                  </DialogContent>
                </Dialog>
              </span>
            </div>
            <div className="share-sample overflow-hidden rounded-lg border border-border">
              {preview(false)}
            </div>
            <div className="grid gap-1 text-xs leading-relaxed text-muted-foreground">
              {all && (
                <p className="font-medium text-foreground">
                  {tr("整张表包含隐藏列和被筛选掉的记录。")}
                </p>
              )}
              <p>
                {tr(
                  "分享固定快照，不含引用、附件和计算字段。忽略临时搜索。重新分享会替换上次链接。",
                )}
              </p>
            </div>
          </div>
        </>
      ) : (
        <p className="text-sm leading-relaxed text-muted-foreground">
          {tr("公开笔记正文，折叠内容可展开。附件和嵌入资源保持私有。")}
        </p>
      )}
      {link && (
        <Input
          aria-label={tr("只读链接")}
          readOnly
          value={link}
          onFocus={(e) => e.target.select()}
        />
      )}
      {message && <small role="status">{message}</small>}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
        {confirming ? (
          <>
            <p className="w-full text-sm">{tr("撤销后，原链接将立即失效。")}</p>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => confirmRevoke(false)}
            >
              {tr("取消")}
            </Button>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() => submit(true)}
            >
              {tr("确认撤销")}
            </Button>
          </>
        ) : (
          <>
            <Button
              disabled={
                busy || (!link && (!synced || (!!table && !visible.length)))
              }
              onClick={() => submit()}
            >
              {link ? <Copy /> : <Link2 />}
              {link
                ? tr("复制只读链接")
                : !synced
                  ? tr("等待同步")
                  : tr("创建只读链接")}
            </Button>
            <Button
              variant="ghost"
              className="order-first text-destructive hover:text-destructive"
              disabled={busy}
              onClick={() => {
                confirmRevoke(true);
                report("");
              }}
            >
              {tr("撤销分享")}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
