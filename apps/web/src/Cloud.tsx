import { project } from "./projection";
import { readSheet, initialFields } from "@luma/contracts";
import { calculate } from "./derived";
import { tr, locale } from "./i18n";
import { archiveBackup } from "./sync";
import { readBackup } from "@luma/repository";
import { useEffect, useRef, useState } from "react";
import {
  Cloud,
  Copy,
  Laptop,
  Eye,
  EyeOff,
  KeyRound,
  Info,
  ArrowRight,
} from "lucide-react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import type { Resource } from "@luma/contracts";
import type { LocalRepository } from "@luma/repository";
import { api, sync, connect, CloudError } from "./sync";
export function requestSync() {
  window.dispatchEvent(new Event("luma-sync"));
}
export function useCloud(
  db: LocalRepository,
  receive: (items: Resource[]) => void,
) {
  const [state, set] = useState(localStorage.cloud ? tr("等待同步") : "");
  const update = useRef(receive);
  update.current = receive;
  useEffect(() => {
    if (!localStorage.cloud) return;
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
          return;
        }
        if (!finished) wsRetry = window.setTimeout(listen, 5000);
      };
    }
    function changed() {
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
  }, [db]);
  return state;
}
export function CloudSettings({
  db,
  items,
  state,
  disabled,
}: {
  db: LocalRepository;
  items: Resource[];
  state: string;
  disabled: boolean;
}) {
  const [visible, toggle] = useState(false);
  const [archives, list] = useState<{ date: string; key: string }[]>([]);
  const [message, report] = useState(""),
    [key, set] = useState(""),
    [confirm, ask] = useState(false),
    [busy, lock] = useState(false),
    [edit, allowEdit] = useState(false),
    [secret, reveal] = useState(""),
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
  async function login() {
    if (!confirm) await api("login", "POST", { key });
    set("");
    toggle(false);
    if (!confirm && (await db.queue()).since > 0) {
      localStorage.cloud = "1";
      location.reload();
      return;
    }
    if (await connect(db, items, confirm)) location.reload();
    else ask(true);
  }
  return (
    <div className="grid gap-3 min-w-0">
      {!state || state === tr("请重新登录") ? (
        <form
          className="connect-workspace"
          onSubmit={(e) => {
            e.preventDefault();
            if (!disabled && !busy && (confirm || key.trim())) void run(login);
          }}
        >
          <div className="sync-art" aria-hidden="true">
            <span>
              <Laptop />
            </span>
            <i />
            <span>
              <Cloud />
            </span>
          </div>
          <h3>{confirm ? tr("云同步与账号") : state || tr("连接工作区")}</h3>
          {confirm ? (
            <p className="settings-copy">
              {tr(
                "云端已有工作区。连接将用云端内容替换此浏览器中的工作区和历史。请先在「存储与备份」导出本地备份。",
              )}
            </p>
          ) : (
            <>
              <p className="settings-copy">
                {tr("使用工作区密钥，在不同设备间同步笔记和表格。")}
              </p>
              <label htmlFor="workspace-key">{tr("工作区密钥")}</label>
              <div className="workspace-key">
                <KeyRound aria-hidden="true" />
                <Input
                  id="workspace-key"
                  placeholder={tr("输入工作区密钥")}
                  type={visible ? "text" : "password"}
                  autoComplete="current-password"
                  value={key}
                  onChange={(e) => set(e.target.value)}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={tr(visible ? "隐藏密钥" : "显示密钥")}
                  onClick={() => toggle(!visible)}
                >
                  {visible ? <EyeOff /> : <Eye />}
                </Button>
              </div>
            </>
          )}
          <div className="sync-actions">
            {!confirm && (
              <small>
                <Info />
                {tr(
                  "首次连接空工作区时，会上传本地笔记、表格、附件和版本历史。",
                )}
              </small>
            )}
            <Button
              type="submit"
              size="lg"
              disabled={disabled || busy || (!confirm && !key.trim())}
            >
              {busy
                ? tr("正在连接…")
                : confirm
                  ? tr("确认使用云端工作区")
                  : tr("登录并连接")}
              <ArrowRight />
            </Button>
          </div>
        </form>
      ) : (
        <>
          <p>
            {state} · {count} {tr("项待发送")}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={requestSync}>
              {tr("立即同步")}
            </Button>
            <Button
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
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                run(async () => {
                  await api("logout", "POST");
                  localStorage.removeItem("cloud");
                  location.reload();
                })
              }
            >
              {tr("退出登录")}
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
                disabled={busy || disabled}
                onClick={() =>
                  window.dispatchEvent(new Event("luma-copy-table"))
                }
              >
                {tr("保留两份并继续同步")}
              </Button>
            </>
          )}
          <small>{tr("退出后，此浏览器会保留本地数据。")}</small>
          <Button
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
                      (cursor ? "?cursor=" + encodeURIComponent(cursor) : ""),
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
          <strong className="mt-2 border-t border-border pt-5">
            {tr("远程 MCP")}
          </strong>
          <Input
            readOnly
            aria-label={tr("MCP 地址")}
            value={location.origin + "/mcp"}
          />
          <p>{tr("令牌可以读取个人工作区和创建笔记，仅展示一次。")}</p>
          <Button
            className="whitespace-normal h-auto min-h-9"
            variant={edit ? "secondary" : "outline"}
            aria-pressed={edit}
            onClick={() => allowEdit(!edit)}
          >
            {edit ? "✓ " : ""}
            {tr("允许新令牌追加笔记和增改记录")}
          </Button>
          {secret && (
            <Input
              type="password"
              readOnly
              aria-label={tr("MCP 令牌")}
              value={secret}
              onFocus={(e) => e.target.select()}
            />
          )}
          <div className="flex gap-2 flex-wrap">
            <Button
              size="sm"
              disabled={busy}
              onClick={() =>
                run(async () =>
                  reveal(
                    (await api<{ key: string }>("tokens", "POST", { edit }))
                      .key,
                  ),
                )
              }
            >
              {tr("创建令牌")}
            </Button>
            {secret && (
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  run(async () => {
                    await navigator.clipboard.writeText(secret);
                    report(tr("已复制"));
                  })
                }
              >
                <Copy />
                {tr("复制令牌")}
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                run(async () => {
                  await api("tokens", "DELETE");
                  reveal("");
                  report(tr("令牌已全部撤销"));
                })
              }
            >
              {tr("撤销所有令牌")}
            </Button>
          </div>
        </>
      )}
      {message && (
        <small aria-live="polite" className="break-words">
          {message}
        </small>
      )}
    </div>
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
    (v) => v.id === localStorage.getItem("table-view:" + item.id),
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
        !["note", "relation", "attachment", "formula", "lookup"].includes(
          f.type,
        ),
    ),
  );
  const rows = table
    ? all
      ? table.rows
      : project(calculate(table, items), fields, view, items, "")
    : [];
  const [link, set] = useState(""),
    [message, report] = useState("");
  return (
    <div className="grid gap-3">
      {table ? (
        <>
          <p>
            {tr(
              "分享固定快照，不含引用、附件和计算字段。忽略临时搜索。重新分享会替换上次链接。",
            )}
          </p>
          <div className="flex gap-1">
            {[false, true].map((flag) => (
              <Button
                key={String(flag)}
                variant={flag === all ? "secondary" : "outline"}
                aria-pressed={flag === all}
                onClick={() => {
                  toggle(flag);
                  set("");
                }}
              >
                {flag ? tr("整张表") : view.title}
              </Button>
            ))}
          </div>
          <small>
            {rows.length} {tr("条记录")} ·{" "}
            {visible.map((f) => f.title).join(" / ")}
          </small>
          <div className="overflow-auto max-h-52">
            <table>
              <thead>
                <tr>
                  {visible.map((f) => (
                    <th className="p-2" key={f.id}>
                      {f.title}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    {visible.map((f) => (
                      <td className="p-2 border border-border" key={f.id}>
                        {table.rows.find((x) => x.id === r.id)?.cells[f.id]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <p>{tr("公开笔记正文，折叠内容可展开。附件和嵌入资源保持私有。")}</p>
      )}
      {link && <Input aria-label={tr("只读链接")} readOnly value={link} />}
      <Button
        disabled={!synced || (!!table && !visible.length)}
        onClick={async () => {
          try {
            if (link) {
              await navigator.clipboard.writeText(link);
              report(tr("已复制"));
              return;
            }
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
            report("");
          } catch {
            report(tr("创建或复制链接失败"));
          }
        }}
      >
        {link ? tr("复制只读链接") : tr("创建只读链接")}
      </Button>
      <Button
        variant="outline"
        onClick={async () => {
          try {
            await api("shares/" + item.id, "DELETE");
            set("");
            report(tr("分享已撤销"));
          } catch {
            report(tr("撤销失败"));
          }
        }}
      >
        {tr("撤销分享")}
      </Button>
      {message && <small>{message}</small>}
    </div>
  );
}
