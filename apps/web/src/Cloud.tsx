import { ShareLinks } from "./ShareLinks";
import { LiveSettings } from "./LiveSettings";
import { DirectorySettings } from "./DirectorySettings";
import { NoteShare } from "./NoteShare";
import { publicBoard, type MapOptions } from "@luma/contracts";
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
  const [last, setLast] = useState(
    () => Number(localStorage.getItem(prefix + "last-sync-ok")) || 0,
  );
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
    // A notification during upload must survive the poll timer set by run().
    function wake(ms: number) {
      if (finished) return;
      if (busy) again = true;
      else schedule(ms);
    }
    function foreground() {
      if (document.visibilityState === "visible") wake(0);
    }
    function restored(event: PageTransitionEvent) {
      if (event.persisted) foreground();
    }
    let allowTableCopy = false;
    function resolveTable() {
      allowTableCopy = true;
      wake(0);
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
        if (finished) return;
        const now = Date.now();
        setLast(now);
        try {
          localStorage.setItem(prefix + "last-sync-ok", String(now));
        } catch {}
        if (!again) set(tr("已同步"));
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
            : e instanceof CloudError && e.status >= 400 && e.status < 500
              ? tr("同步请求失败，请检查账号和待发送内容")
              : e instanceof Error &&
                  [tr("附件不可用"), tr("附件校验失败")].includes(e.message)
                ? tr("附件异常，请检查附件管理")
                : tr("离线 · 等待重试"),
        );
        schedule(delay);
        delay = Math.min(delay * 2, 60000);
      } finally {
        busy = false;
        if (again && !finished) {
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
      socket.onopen = () => wake(0);
      socket.onmessage = () => wake(50);
      socket.onclose = (e) => {
        if (e.code === 4001) {
          wake(0);
          if (!finished) wsRetry = window.setTimeout(listen, 5000);
          return;
        }
        if (!finished) wsRetry = window.setTimeout(listen, 5000);
      };
    }
    function changed() {
      if (finished) return;
      if (!busy) set(tr("等待同步"));
      wake(350);
    }
    window.addEventListener("luma-sync", changed);
    window.addEventListener("luma-copy-table", resolveTable);
    window.addEventListener("online", run);
    document.addEventListener("visibilitychange", foreground);
    window.addEventListener("pageshow", restored);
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
      document.removeEventListener("visibilitychange", foreground);
      window.removeEventListener("pageshow", restored);
    };
  }, [db, ready]);
  return { state, last };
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
          {message && (
            <small className="break-words" aria-live="polite">
              {message}
            </small>
          )}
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
type ShareProps = { item: Resource; synced: boolean; items: Resource[] };
export function Share(props: ShareProps) {
  const { item } = props;
  if (item.kind !== "table" && (item.kind !== "note" || item.pageStyle?.board))
    return <OriginalShare {...props} />;
  return (
    <div className="min-w-0 space-y-4">
      <ShareLinks {...props} />
      <details className="border-t border-border pt-3">
        <summary className="cursor-pointer text-sm text-muted-foreground">
          {item.kind === "table"
            ? "原分享设置 · 快照、地图与 API"
            : "原分享设置 · 富文本与嵌入内容"}
        </summary>
        <div className="grid gap-3 pt-3">
          <OriginalShare {...props} />
        </div>
      </details>
    </div>
  );
}
function OriginalShare(props: ShareProps) {
  const { item, synced } = props;
  if (item.kind === "note" && !item.pageStyle?.board)
    return (
      <NoteShare
        key={item.id}
        id={item.id}
        revision={item.revision}
        synced={synced}
      />
    );
  return <ScopedShare {...props} />;
}

function ScopedShare({ item, synced, items }: ShareProps) {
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
  const live = !!table && view.layout === "map";
  const displays: { id: string; title: string; info?: string }[] = [];
  function describe(key: string, t: Resource, vId: string) {
    if (t.kind !== "table" || t.deleted) return;
    const v = t.views?.find((v) => v.id === vId && v.layout === "map");
    if (!v) return;
    const columns = [
      v.layoutField,
      v.map?.name,
      v.map?.category,
      ...(v.map?.details ?? []),
    ];
    displays.push({
      id: key,
      title: t.title + " · " + v.title,
      info: t.fields
        ?.filter((f) => columns.includes(f.id) && !v.hidden?.includes(f.id))
        .map((f) => f.title)
        .join(" · "),
    });
  }
  if (live) describe(view.id, item, view.id);
  const scopePath =
    "shares/" +
    item.id +
    (live ? "?mapViewId=" + encodeURIComponent(view.id) : "");
  const [options, configure] = useState<Record<string, MapOptions>>({});
  const [reading, loading] = useState(!!displays.length);
  const [loadError, reject] = useState(false);
  useEffect(() => {
    if (!displays.length) return;
    let active = true;
    api<{ maps?: Record<string, MapOptions> }>(scopePath)
      .then((x) => {
        if (active) configure(x.maps ?? {});
      })
      .catch(() => {
        if (active) reject(true);
      })
      .finally(() => {
        if (active) loading(false);
      });
    return () => {
      active = false;
    };
  }, [item.id]);
  const maps = Object.fromEntries(
    displays.map((d) => [d.id, options[d.id] ?? {}]),
  );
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
        await api(scopePath, "DELETE");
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
          live
            ? { revision: item.revision, mapViewId: view.id, maps }
            : table
              ? {
                  revision: item.revision,
                  rows: rows.map((r) => r.id),
                  fields: visible.map((f) => f.id),
                }
              : { revision: item.revision, maps },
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
      {table && (
        <>
          <LiveSettings key={"live" + table.id} table={table} synced={synced} />
          <DirectorySettings
            key={table.id}
            table={table}
            synced={synced}
            library={(id) => items.find((t) => t.id === id)?.title ?? "关联库"}
          />
        </>
      )}
      {item.kind === "note" && item.pageStyle?.board && (
        <div className="text-sm max-h-52 overflow-auto">
          <b>{tr("公开工作台")}</b>
          <p>
            {tr(
              "已勾选的映射字段将随记录发送给访客。公开地图包含坐标。请先在编辑布局中检查公开范围和访客预览。布局或映射变化后需重新保存分享。",
            )}
          </p>
          {publicBoard(item.pageStyle.board).sources.map((s) => {
            const t = items.find((i) => i.id === s.table);
            return (
              t?.kind === "table" && (
                <p key={t.id}>
                  {t.title} ·{" "}
                  {(t.fields ?? initialFields)
                    .filter((f) =>
                      [
                        s.title,
                        s.group,
                        s.category,
                        s.status,
                        s.place,
                        s.date,
                        s.value,
                      ].includes(f.id),
                    )
                    .map((f) => f.title)
                    .join("、")}
                </p>
              )
            );
          })}
        </div>
      )}
      {!!displays.length && (
        <div className="grid gap-3 text-sm overflow-auto max-h-[42dvh]">
          <p className="text-muted-foreground">
            {tr(
              "地图随源数据实时更新。公开坐标和分类，关闭下载仍可查看公开数据。",
            )}
          </p>
          {loadError && (
            <p role="alert">{tr("无法读取地图分享设置，请重新打开")}</p>
          )}
          {displays.map((d) => (
            <fieldset
              disabled={busy || reading || loadError}
              className="border border-border rounded-lg p-3"
              key={d.id}
            >
              <legend className="px-1">{d.title}</legend>
              {d.info && <p className="mb-2">{d.info}</p>}
              <div className="flex gap-3 flex-wrap">
                {(
                  [
                    ["show", "公开地图"],
                    ["name", "地点名称"],
                    ["address", "地址"],
                    ["note", "地点备注"],
                    ["navigation", "导航"],
                    ["download", "允许下载"],
                  ] as const
                ).map(([key, label]) =>
                  live && key === "show" ? null : (
                    <label key={key} className="flex gap-1 items-center">
                      <input
                        type="checkbox"
                        disabled={key !== "show" && maps[d.id].show === false}
                        checked={maps[d.id][key] ?? key !== "download"}
                        onChange={(e) => {
                          configure({
                            ...options,
                            [d.id]: { ...maps[d.id], [key]: e.target.checked },
                          });
                          set("");
                        }}
                      />
                      {tr(label)}
                    </label>
                  ),
                )}
              </div>
            </fieldset>
          ))}
        </div>
      )}
      {live ? (
        <p className="text-xs text-muted-foreground">
          {tr(
            "分享当前地图视图，按保存的筛选与卡片设置展示，不同地图视图的链接相互独立。",
          )}
        </p>
      ) : table ? (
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
          {tr("公开工作台中已配置的组件和数据，请先检查访客预览。")}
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
                busy ||
                reading ||
                loadError ||
                (!link && (!synced || (!!table && !live && !visible.length)))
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
