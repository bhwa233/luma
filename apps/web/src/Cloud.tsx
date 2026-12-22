import { archiveBackup } from "./sync";
import { readBackup } from "@luma/repository";
import { useEffect, useRef, useState } from "react";
import { Cloud, Copy } from "lucide-react";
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
  const [state, set] = useState(localStorage.cloud ? "等待同步" : "");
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
      set("同步中…");
      try {
        const permit = allowTableCopy;
        allowTableCopy = false;
        const changes = await sync(db, permit);
        if (!finished && changes.length) update.current(changes);
        set("已同步");
        delay = 1200;
        schedule(45000);
      } catch (e) {
        if (e instanceof CloudError && e.status === 401) {
          set("请重新登录");
          return;
        }
        set(
          e instanceof CloudError && e.status === 409
            ? "同步冲突，请检查本地修改"
            : "离线 · 等待重试",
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
      socket.onclose = () => {
        if (!finished) wsRetry = window.setTimeout(listen, 5000);
      };
    }
    function changed() {
      set("等待同步");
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
  const [archives, list] = useState<{ date: string; key: string }[]>([]);
  const [message, report] = useState(""),
    [key, set] = useState(""),
    [confirm, ask] = useState(false),
    [busy, lock] = useState(false),
    [secret, reveal] = useState(""),
    [count, total] = useState(0);
  useEffect(() => {
    db.queue()
      .then((q) => total(q.keys.length))
      .catch(() => report("请检查本地队列"));
  }, [state, db]);
  async function run(fn: () => Promise<void>) {
    lock(true);
    report("");
    try {
      await fn();
    } catch (e) {
      report((e as Error).message);
    } finally {
      lock(false);
    }
  }
  async function login() {
    if (!confirm) await api("login", "POST", { key });
    set("");
    if (!confirm && (await db.queue()).since > 0) {
      localStorage.cloud = "1";
      location.reload();
      return;
    }
    if (await connect(db, items, confirm)) location.reload();
    else ask(true);
  }
  return (
    <div className="grid gap-3">
      <strong className="flex gap-2 items-center">
        <Cloud />
        云同步与账号
      </strong>
      {!state || state === "请重新登录" ? (
        <>
          {confirm ? (
            <p>
              云端已有工作区。连接将用云端内容替换此浏览器中的工作区和历史。请先在「存储与备份」导出本地备份。
            </p>
          ) : (
            <>
              <p>
                使用此 Luma
                服务的工作区密钥登录。首次连接空工作区会上传本地笔记、表格、附件及历史。
              </p>
              <Input
                aria-label="工作区密钥"
                type="password"
                autoComplete="current-password"
                value={key}
                onChange={(e) => set(e.target.value)}
              />
            </>
          )}
          <Button
            disabled={disabled || busy || (!confirm && !key)}
            onClick={() => run(login)}
          >
            {confirm ? "确认使用云端工作区" : "登录并连接"}
          </Button>
        </>
      ) : (
        <>
          <p>
            {state} · {count} 项待发送
          </p>
          <div className="flex gap-2">
            <Button size="sm" onClick={requestSync}>
              立即同步
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                run(async () => {
                  await api("archive", "POST");
                  report("已请求云端归档");
                })
              }
            >
              云端归档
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
              退出登录
            </Button>
          </div>
          {state.includes("冲突") && (
            <>
              <p>保留云端原表，将本地表格另存为副本。行详情正文仍属于原表。</p>
              <Button
                disabled={busy || disabled}
                onClick={() =>
                  window.dispatchEvent(new Event("luma-copy-table"))
                }
              >
                保留两份并继续同步
              </Button>
            </>
          )}
          <small>退出后，此浏览器会保留本地数据。</small>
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
                    ? "下载后可在「存储与备份」中预览和恢复。"
                    : "暂无归档",
                );
              })
            }
          >
            查看云端归档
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
                下载归档 · {new Date(a.date).toLocaleString()}
              </Button>
            ))}
          </div>
          <strong className="mt-2">远程 MCP</strong>
          <Input
            readOnly
            aria-label="MCP 地址"
            value={location.origin + "/mcp"}
          />
          <p>令牌可以读取个人工作区和创建笔记，仅展示一次。</p>
          {secret && (
            <Input
              type="password"
              readOnly
              aria-label="MCP 令牌"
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
                  reveal((await api<{ key: string }>("tokens", "POST")).key),
                )
              }
            >
              创建令牌
            </Button>
            {secret && (
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  run(async () => {
                    await navigator.clipboard.writeText(secret);
                    report("已复制");
                  })
                }
              >
                <Copy />
                复制令牌
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                run(async () => {
                  await api("tokens", "DELETE");
                  reveal("");
                  report("令牌已全部撤销");
                })
              }
            >
              撤销所有令牌
            </Button>
          </div>
        </>
      )}
      {message && <small>{message}</small>}
    </div>
  );
}
export function Share({ item, synced }: { item: Resource; synced: boolean }) {
  const [link, set] = useState(""),
    [message, report] = useState("");
  return (
    <div className="grid gap-3">
      <p>
        只读分享会公开此页正文或整张表的记录，包括筛选隐藏的记录。附件和关联资源不会公开。
      </p>
      {link && <Input aria-label="只读链接" readOnly value={link} />}
      <Button
        disabled={!synced}
        onClick={async () => {
          try {
            if (link) {
              await navigator.clipboard.writeText(link);
              report("已复制");
              return;
            }
            const { slug } = await api<{ slug: string }>(
              "shares/" + item.id,
              "POST",
            );
            set(location.origin + "/s/" + slug);
            report("");
          } catch {
            report("创建或复制链接失败");
          }
        }}
      >
        {link ? "复制只读链接" : "创建只读链接"}
      </Button>
      <Button
        variant="outline"
        onClick={async () => {
          try {
            await api("shares/" + item.id, "DELETE");
            set("");
            report("分享已撤销");
          } catch {
            report("撤销失败");
          }
        }}
      >
        撤销分享
      </Button>
      {message && <small>{message}</small>}
    </div>
  );
}
