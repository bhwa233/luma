import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
  SelectValue,
} from "./ui/select";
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
import { Copy } from "lucide-react";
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
    [level, setLevel] = useState("read"),
    [scopes, setScopes] = useState<string[]>([]),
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
        <h2>{tr("远程 MCP")}</h2>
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
            <div className="grid gap-2 border-t border-border pt-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-medium">{tr("密钥权限")}</span>
                <Select
                  disabled={busy}
                  items={{
                    read: tr("只读"),
                    edit: tr("编辑"),
                    manage: tr("管理"),
                  }}
                  value={level}
                  onValueChange={(v) => {
                    if (v && v !== level) {
                      setLevel(v);
                      setScopes([]);
                      reveal("");
                    }
                  }}
                >
                  <SelectTrigger className="w-32" aria-label={tr("密钥权限")}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {["read", "edit", "manage"].map((v, i) => (
                      <SelectItem key={v} value={v}>
                        {tr(["只读", "编辑", "管理"][i])}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <p className="settings-copy">
                {tr(
                  level === "manage"
                    ? "包含编辑权限，可管理表结构、视图、记录删除和版本恢复。"
                    : level === "edit"
                      ? "包含只读权限，可创建和编辑内容、上传附件、保存草稿。"
                      : "仅可查询和导出，包括历史版本、附件和操作记录。",
                )}
              </p>
              {level === "manage" && (
                <fieldset className="grid gap-1 border-t border-border pt-2">
                  <legend className="text-xs text-muted-foreground">
                    {tr("额外授权，默认关闭")}
                  </legend>
                  {Object.entries({
                    share: "公开分享与撤销",
                    publish: "发布、运行与管理自动化",
                    purge: "永久移出回收站",
                  }).map(([key, label]) => {
                    const checked = scopes.includes(key);
                    return (
                      <Button
                        disabled={busy}
                        role="checkbox"
                        aria-checked={checked}
                        key={key}
                        variant="ghost"
                        size="sm"
                        className="justify-start font-normal"
                        onClick={() => {
                          setScopes(
                            checked
                              ? scopes.filter((v) => v !== key)
                              : [...scopes, key],
                          );
                          reveal("");
                        }}
                      >
                        <span
                          aria-hidden
                          className={
                            "size-4 rounded border inline-grid place-items-center " +
                            (checked
                              ? "bg-foreground text-background"
                              : "border-input")
                          }
                        >
                          {checked ? "✓" : ""}
                        </span>
                        {tr(label)}
                      </Button>
                    );
                  })}
                </fieldset>
              )}
              <small className="text-muted-foreground">
                {tr("MCP 和 API 共用密钥，仅在创建时显示。")}
              </small>
            </div>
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
                data-search={tr("创建令牌")}
                size="sm"
                disabled={busy}
                onClick={() =>
                  run(async () =>
                    reveal(
                      (
                        await api<{ key: string }>("tokens", "POST", {
                          level,
                          scopes,
                        })
                      ).key,
                    ),
                  )
                }
              >
                {tr("创建令牌")}
              </Button>
              {secret && (
                <Button
                  data-search={tr("复制令牌")}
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
                data-search={tr("撤销所有令牌")}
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
