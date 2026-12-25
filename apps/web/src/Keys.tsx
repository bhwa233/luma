import { useState, useEffect, useRef } from "react";
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  MoreHorizontal,
  Plus,
} from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuItem,
} from "./ui/dropdown-menu";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "./ui/select";
import { api, CloudError } from "./sync";
import { tr, locale } from "./i18n";

const levels = {
  read: "只读",
  edit: "编辑",
  manage: "管理",
  clipper: "网页剪藏",
};
type Level = keyof typeof levels;
type Key = {
  id: string;
  name: string | null;
  client: string;
  level: Level;
  scopes: string[];
  created: number;
  lastUsed: number | null;
  expires: number | null;
  revoked: number | null;
  stored: boolean;
  suffix: string | null;
  revision: number;
};
const actions = {
  create: "创建密钥",
  rename: "重命名",
  permissions: "修改权限",
  rotate: "重新生成",
  reveal: "查看密钥",
  copy: "复制密钥",
  revoke: "撤销密钥",
  delete: "删除密钥",
  all: "撤销全部密钥",
};
type Action = keyof typeof actions;
const ttl: Record<string, string> = {
  "7": "7 天",
  "30": "30 天",
  "90": "90 天",
  "365": "1 年",
  never: "永不过期",
  custom: "自定义日期",
};
const date = (n: number) => new Date(n).toLocaleDateString(locale);
const nameOf = (r: Key) =>
  r.name || tr("历史密钥") + " · " + r.client.slice(-6);
type Secret = {
  value: string;
  until: number;
  name: string;
  id: string;
  revision: number;
};
export function Keys() {
  const [items, set] = useState<Key[]>(),
    [removed, expand] = useState(false),
    [error, warn] = useState(""),
    [message, report] = useState("");
  const [action, choose] = useState<Action>(),
    [row, pick] = useState<Key>(),
    [name, rename] = useState(""),
    [level, setLevel] = useState<Level>("read"),
    [scopes, setScopes] = useState<string[]>([]);
  const [duration, period] = useState("90"),
    [custom, until] = useState(""),
    [secret, reveal] = useState<Secret>(),
    [password, enter] = useState(""),
    [verify, ask] = useState(false),
    [busy, lock] = useState(false),
    [now, tick] = useState(Date.now());
  const generation = useRef(0),
    creation = useRef("");
  async function refresh() {
    try {
      set((await api<{ items: Key[] }>("tokens")).items);
    } catch (e) {
      warn(tr((e as Error).message));
    }
  }
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => {
      tick(Date.now());
      if (!document.hidden) void refresh();
    }, 60000);
    function hide() {
      if (document.hidden) close();
      else void refresh();
    }
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", close);
    window.addEventListener("hashchange", close);
    return () => {
      generation.current++;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", close);
      window.removeEventListener("hashchange", close);
    };
  }, []);
  useEffect(() => {
    if (!secret) return;
    const timer = setInterval(() => {
      const time = Date.now();
      tick(time);
      if (time >= secret.until) close();
    }, 250);
    return () => clearInterval(timer);
  }, [secret]);
  function close() {
    generation.current++;
    choose(undefined);
    pick(undefined);
    ask(false);
    enter("");
    reveal(undefined);
    warn("");
    lock(false);
  }
  function open(a: Action, r?: Key) {
    close();
    report("");
    tick(Date.now());
    choose(a);
    pick(r);
    rename(r ? nameOf(r) : "");
    setLevel(r?.level ?? "read");
    setScopes(r?.scopes ?? []);
    period(r?.level === "clipper" ? "7" : "90");
    until("");
    creation.current = crypto.randomUUID();
    if (r && (a === "copy" || a === "reveal")) void run(a, r);
  }
  function showKey(value: string, label: string, id: string, revision: number) {
    if (document.hidden) return close();
    const time = Date.now();
    tick(time);
    reveal({ value, name: label, until: time + 15000, id, revision });
    ask(false);
    enter("");
  }
  async function run(a: Action, r?: Key, confirm = false) {
    const stamp = generation.current;
    lock(true);
    warn("");
    try {
      if (confirm) {
        await api("tokens/verify", "POST", { password });
        if (stamp !== generation.current) return;
        ask(false);
        enter("");
      }
      const expires =
        level === "clipper"
          ? Date.now() + 7 * 86400000 - 60000
          : duration === "never"
            ? null
            : duration === "custom"
              ? new Date(custom + "T23:59:59").getTime()
              : Date.now() + Number(duration) * 86400000;
      if (
        (a === "rotate" || a === "create") &&
        expires !== null &&
        (!Number.isFinite(expires) || expires <= Date.now())
      )
        throw Error("有效期必须晚于当前时间");
      let result: { key?: string; id?: string; revision?: number } = {};
      const access = { level, scopes: level === "manage" ? scopes : [] };
      if (a === "all") await api("tokens", "DELETE");
      else if (a === "create")
        result = await api("tokens", "POST", {
          id: creation.current,
          name: name.trim(),
          ...access,
          expires,
        });
      else if (r)
        result = await api("tokens/" + r.id, "POST", {
          action: a,
          revision: r.revision,
          ...(a === "rename"
            ? { name: name.trim() }
            : a === "permissions"
              ? access
              : a === "rotate"
                ? { expires }
                : {}),
        });
      if (stamp !== generation.current) {
        if (a !== "copy" && a !== "reveal") void refresh();
        return;
      }
      if (result.key) {
        if (a === "copy") {
          try {
            await navigator.clipboard.writeText(result.key);
            if (stamp !== generation.current) return;
            close();
            report(tr("已复制"));
          } catch {
            if (stamp === generation.current && r)
              showKey(result.key, nameOf(r), r.id, r.revision);
          }
        } else
          showKey(
            result.key,
            r ? nameOf(r) : name.trim(),
            result.id ?? r!.id,
            result.revision ?? r!.revision,
          );
      } else close();
      if (a !== "copy" && a !== "reveal") await refresh();
    } catch (e) {
      if (stamp !== generation.current) return;
      if (e instanceof CloudError && e.status === 428) {
        ask(true);
        return;
      }
      if (e instanceof CloudError && e.status === 409) void refresh();
      warn(tr((e as Error).message));
    } finally {
      if (stamp === generation.current) lock(false);
    }
  }
  const visible = items?.filter((r) => !r.revoked) ?? [],
    revoked = items?.filter((r) => r.revoked) ?? [];
  function menu(r: Key) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={tr("密钥操作") + " · " + nameOf(r)}
            />
          }
        >
          <MoreHorizontal />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          {!r.revoked && (
            <>
              <DropdownMenuItem onClick={() => open("rename", r)}>
                {tr("重命名")}
              </DropdownMenuItem>
              {r.level !== "clipper" && (
                <DropdownMenuItem onClick={() => open("permissions", r)}>
                  {tr("修改权限")}
                </DropdownMenuItem>
              )}
            </>
          )}
          <DropdownMenuItem
            onClick={() =>
              window.dispatchEvent(
                new CustomEvent("luma-key-activity", { detail: r.client }),
              )
            }
          >
            {tr("查看操作记录")}
          </DropdownMenuItem>
          {!r.revoked && (
            <DropdownMenuItem onClick={() => open("rotate", r)}>
              {tr("重新生成")}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            variant="destructive"
            onClick={() => open(r.revoked ? "delete" : "revoke", r)}
          >
            {tr(r.revoked ? "删除密钥" : "撤销密钥")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }
  function entry(r: Key) {
    const expired = !!r.expires && r.expires <= now,
      can = r.stored && !expired && !r.revoked;
    return (
      <div className="key-line" key={r.id}>
        <div className="min-w-0">
          <div className="truncate text-sm font-medium" title={nameOf(r)}>
            {nameOf(r)}
          </div>
          <small>
            {r.suffix ? "luma_••••" + r.suffix : tr("需重新生成才能查看")}
          </small>
          <small>
            {tr("创建于")} {date(r.created)}
          </small>
        </div>
        <span
          className={
            "w-fit rounded-md px-1.5 py-0.5 bg-muted " +
            (r.level === "manage" ? "text-[var(--blue)]" : "")
          }
        >
          {tr(levels[r.level])}
        </span>
        <span
          title={
            r.lastUsed ? new Date(r.lastUsed).toLocaleString(locale) : undefined
          }
        >
          <b>{tr("最近使用")} </b>
          {r.lastUsed ? date(r.lastUsed) : tr("从未使用")}
        </span>
        <span>
          <b>{tr("有效期")} </b>
          {r.revoked
            ? tr("已撤销")
            : expired
              ? tr("已过期")
              : r.expires
                ? date(r.expires)
                : tr("永不过期")}
        </span>
        <div className="flex justify-end">
          {!r.revoked && (
            <>
              {(["reveal", "copy"] as const).map((a, i) => (
                <Button
                  key={a}
                  size="icon-xs"
                  variant="ghost"
                  aria-label={tr(actions[a]) + " · " + nameOf(r)}
                  disabled={!can}
                  title={tr(actions[a])}
                  onClick={() => open(a, r)}
                >
                  {i ? <Copy /> : <Eye />}
                </Button>
              ))}
            </>
          )}
          {menu(r)}
        </div>
      </div>
    );
  }
  const creating = action === "create",
    danger = action === "all" || action === "revoke" || action === "delete";
  return (
    <div className="key-panel mt-3 grid gap-3">
      <div className="flex flex-wrap gap-2 items-center">
        <span className="flex-1 text-xs text-muted-foreground">
          {tr("MCP 和 API 共用密钥。")}
        </span>
        <Button
          size="sm"
          data-search={tr("创建密钥")}
          onClick={() => open("create")}
        >
          <Plus />
          {tr("创建密钥")}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={tr("更多密钥操作")}
              />
            }
          >
            <MoreHorizontal />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuItem
              disabled={!visible.length}
              variant="destructive"
              onClick={() => open("all")}
            >
              {tr("撤销全部密钥")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="rounded-lg border border-border overflow-hidden">
        <div className="key-line key-head">
          {["名称与密钥", "权限", "最近使用", "有效期", "操作"].map((s) => (
            <span key={s}>{tr(s)}</span>
          ))}
        </div>
        {visible.map(entry)}
        {!visible.length && (
          <p className="p-4 text-sm text-center text-muted-foreground">
            {tr(items ? "暂无可用密钥" : "加载中…")}
          </p>
        )}
      </div>
      {!!revoked.length && (
        <>
          <Button
            variant="ghost"
            size="sm"
            className="justify-start"
            aria-expanded={removed}
            onClick={() => expand(!removed)}
          >
            {removed ? <ChevronDown /> : <ChevronRight />}
            {tr("已撤销的密钥")} ({revoked.length})
          </Button>
          {removed && (
            <div className="rounded-lg border border-border">
              {revoked.map(entry)}
            </div>
          )}
        </>
      )}
      {!action && (error || message) && (
        <small aria-live="polite">{error || message}</small>
      )}
      <Dialog
        open={!!action}
        onOpenChange={(o) => {
          if (!o) close();
        }}
      >
        {action && (
          <DialogContent className="sm:max-w-md max-h-[90dvh] overflow-y-auto p-6">
            <DialogTitle>
              {tr(
                secret
                  ? "查看密钥"
                  : verify
                    ? "请验证账号密码"
                    : actions[action],
              )}
            </DialogTitle>
            {secret ? (
              <>
                <div className="truncate">{secret.name}</div>
                <Input
                  readOnly
                  autoComplete="off"
                  aria-label={tr("MCP 令牌")}
                  value={secret.value}
                  onFocus={(e) => e.target.select()}
                  className="font-mono"
                />
                <div className="grid gap-1">
                  <div className="h-1 bg-muted overflow-hidden rounded">
                    <div
                      className="h-full bg-[var(--blue)]"
                      style={{
                        width: Math.max(0, (secret.until - now) / 150) + "%",
                      }}
                    />
                  </div>
                  <small>
                    {Math.ceil((secret.until - now) / 1000)}{" "}
                    {tr("秒后自动隐藏")}
                  </small>
                </div>
                <div className="flex gap-2 justify-end">
                  <Button variant="ghost" onClick={close}>
                    {tr("立即隐藏")}
                  </Button>
                  <Button
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(secret.value);
                        void api("tokens/" + secret.id, "POST", {
                          action: "copied",
                          revision: secret.revision,
                        }).catch(() => {});
                        report(tr("已复制"));
                        close();
                      } catch {
                        warn(tr("复制失败，请手动复制"));
                      }
                    }}
                  >
                    <Copy />
                    {tr("复制密钥")}
                  </Button>
                </div>
              </>
            ) : (
              <form
                className="grid gap-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!busy) void run(action, row, verify);
                }}
              >
                {row && <small className="truncate">{nameOf(row)}</small>}
                {verify ? (
                  <Input
                    type="password"
                    required
                    autoFocus
                    maxLength={128}
                    autoComplete="current-password"
                    placeholder={tr("账号密码")}
                    aria-label={tr("账号密码")}
                    value={password}
                    onChange={(e) => enter(e.target.value)}
                  />
                ) : (
                  <>
                    {(creating || action === "rename") && (
                      <label className="grid gap-1">
                        {tr("密钥名称")}
                        <Input
                          autoFocus
                          required
                          maxLength={80}
                          placeholder="Claude Code"
                          value={name}
                          onChange={(e) => rename(e.target.value)}
                        />
                      </label>
                    )}
                    {(creating || action === "permissions") && (
                      <div className="grid gap-2">
                        <span>{tr("密钥权限")}</span>
                        <div
                          role="group"
                          aria-label={tr("密钥权限")}
                          className="rounded-lg flex gap-1 bg-muted p-1"
                        >
                          {(Object.keys(levels) as Level[])
                            .filter((k) => creating || k !== "clipper")
                            .map((k) => (
                              <Button
                                type="button"
                                size="sm"
                                className="flex-1 aria-pressed:bg-background aria-pressed:text-[var(--blue)]"
                                key={k}
                                aria-pressed={level === k}
                                variant="ghost"
                                onClick={() => {
                                  setLevel(k);
                                  if (k !== "manage") setScopes([]);
                                  if (k === "clipper") period("7");
                                }}
                              >
                                {tr(levels[k])}
                              </Button>
                            ))}
                        </div>
                        <small className="text-muted-foreground">
                          {tr(
                            level === "clipper"
                              ? "仅查询剪藏目标标题、标签并保存网页；七天有效，不能读取正文或修改其他资源。"
                              : level === "manage"
                                ? "包含编辑权限，可管理表结构、视图、记录删除和版本恢复。"
                                : level === "edit"
                                  ? "包含只读权限，可创建和编辑内容、上传附件、保存草稿。"
                                  : "仅可查询和导出，包括历史版本、附件和操作记录。",
                          )}
                        </small>
                        {level === "manage" && (
                          <fieldset className="grid gap-1">
                            <legend>{tr("额外授权，默认关闭")}</legend>
                            {Object.entries({
                              share: "公开分享与撤销",
                              publish: "发布、运行与管理自动化",
                              purge: "永久移出回收站",
                            }).map(([k, text]) => (
                              <label
                                className="flex gap-2 items-center py-1"
                                key={k}
                              >
                                <input
                                  type="checkbox"
                                  checked={scopes.includes(k)}
                                  onChange={(e) =>
                                    setScopes(
                                      e.target.checked
                                        ? [...scopes, k]
                                        : scopes.filter((v) => v !== k),
                                    )
                                  }
                                />
                                {tr(text)}
                              </label>
                            ))}
                          </fieldset>
                        )}
                      </div>
                    )}
                    {action === "rotate" && (
                      <p>{tr("原密钥将立即失效，请同步更新使用它的应用。")}</p>
                    )}
                    {(creating || action === "rotate") && (
                      <div className="grid gap-2">
                        {tr("有效期")}
                        {level === "clipper" ? (
                          <p className="text-sm">{tr("7 天")}</p>
                        ) : (
                          <Select
                            items={Object.fromEntries(
                              Object.entries(ttl).map(([k, v]) => [k, tr(v)]),
                            )}
                            value={duration}
                            onValueChange={(v) => v && period(v)}
                          >
                            <SelectTrigger
                              aria-label={tr("有效期")}
                              className="w-full"
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {Object.entries(ttl).map(([k, v]) => (
                                <SelectItem key={k} value={k}>
                                  {tr(v)}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        )}
                        {level !== "clipper" && duration === "custom" && (
                          <Input
                            aria-label={tr("自定义日期")}
                            type="date"
                            required
                            value={custom}
                            onChange={(e) => until(e.target.value)}
                          />
                        )}
                      </div>
                    )}
                    {danger && (
                      <p>
                        {tr(
                          action === "delete"
                            ? "从列表中删除此密钥，保留操作记录。"
                            : action === "all"
                              ? "所有应用将失去访问权限。此操作无法撤销。"
                              : "使用此密钥的应用将立即失去访问权限。",
                        )}
                      </p>
                    )}
                  </>
                )}
                <div className="flex gap-2 justify-end">
                  <Button type="button" variant="ghost" onClick={close}>
                    {tr("取消")}
                  </Button>
                  <Button
                    type="submit"
                    disabled={
                      busy ||
                      ((creating || action === "rename") && !name.trim())
                    }
                    variant={danger ? "destructive" : "default"}
                  >
                    {tr(verify ? "验证" : actions[action])}
                  </Button>
                </div>
              </form>
            )}
            {error && (
              <small className="text-red-500" role="alert">
                {error}
              </small>
            )}
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
