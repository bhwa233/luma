import { ShareLinks } from "./ShareLinks";
import { publicBoard, initialFields } from "@luma/contracts";
import { Copy, Link2, FileText, Eye, Globe2 } from "lucide-react";
import { Keys } from "./Keys";
import { online } from "./spaces";
import { Devices } from "./Account";
import { prefix } from "./spaces";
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
  const [attempt, reconnect] = useState(0);
  useEffect(() => {
    const resume = () => reconnect(n => n + 1);
    window.addEventListener("luma-reconnect", resume);
    return () => window.removeEventListener("luma-reconnect", resume);
  }, []);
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
  }, [db, ready, attempt]);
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
  if (item.kind === "note" && item.pageStyle?.board)
    return <BoardShare {...props} />;
  return <ShareLinks {...props} />;
}

function BoardShare({ item, synced, items }: ShareProps) {
  const scopePath = "shares/" + item.id;
  const [link, set] = useState(""),
    [message, report] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirming, confirmRevoke] = useState(false);
  const title = item.title || tr("未命名");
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
        const { slug } = await api<{ slug: string }>(scopePath, "POST", {
          revision: item.revision,
          maps: {},
        });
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
            <FileText className="size-4" />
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
      <p className="text-sm leading-relaxed text-muted-foreground">
        {tr("公开工作台中已配置的组件和数据，请先检查访客预览。")}
      </p>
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
              disabled={busy || (!link && !synced)}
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
