import { useEffect, useRef, useState } from "react";
import { Eye, EyeOff, Monitor } from "lucide-react";
import { LocalRepository } from "@luma/repository";
import { tr, locale } from "./i18n";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "./ui/dialog";
import { Wordmark } from "./Brand";
import { startLogin, workspaceUser } from "./workspaceLogin";
import { api, CloudError, connect, type Choice, type Summary } from "./sync";
import {
  online,
  profile,
  prefix,
  clearAccountDatabases,
  switchSpace,
  type Profile,
} from "./spaces";
import { download } from "./download";

type Account = Profile & {
  devices: { current: boolean; agent: string; at: string }[];
};
type Mode = "login" | "register" | "migration";
function Password({ label, name }: { label: string; name: string }) {
  const [show, toggle] = useState(false);
  return (
    <div>
      <label htmlFor={name}>{tr(label)}</label>
      <div className="workspace-key">
        <Input
          required
          id={name}
          name={name}
          minLength={8}
          maxLength={128}
          autoComplete="new-password"
          type={show ? "text" : "password"}
        />
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={tr(show ? "隐藏密码" : "显示密码")}
          onClick={() => toggle(!show)}
        >
          {show ? <EyeOff /> : <Eye />}
        </Button>
      </div>
    </div>
  );
}
export function AccountSettings({
  db,
  disabled,
  connected,
  startAuth,
  status,
}: {
  status: string;
  startAuth: "" | "login" | "logout" | "return";
  db: LocalRepository;
  disabled: boolean;
  connected: boolean;
}) {
  const [mode, setMode] = useState<Mode>("login");
  const [panel, open] = useState<"" | "auth" | "signout" | "choose" | "error">(
    "",
  );
  const [busy, lock] = useState(false),
    [message, report] = useState("");
  const [summary, setSummary] = useState<Summary>(),
    [user, identify] = useState<Profile>();
  const [clear, erase] = useState(false),
    [pending, count] = useState(0);
  const [choice, choose] = useState<Choice>("separate");
  const register = mode === "register";
  const controller = useRef<AbortController>();
  const action = register
    ? "创建管理员账号"
    : mode === "migration"
      ? "管理员绑定说明"
      : profile
        ? "重新登录"
        : "登录同步";
  function refresh() {
    void api<{ mode: Mode }>("auth/status")
      .then((r) => setMode(r.mode))
      .catch(() => {});
  }
  useEffect(() => {
    if (!connected) refresh();
  }, [connected]);
  async function confirmExit(remove: boolean) {
    erase(remove);
    const q = await db.queue();
    count(q.keys.length + Number(!!q.dirty));
    open("signout");
  }
  function login() {
    if (mode !== "login") {
      report("");
      open("auth");
      return;
    }
    open("");
    void run(async () => {
      const abort = new AbortController();
      controller.current = abort;
      if (await startLogin(abort.signal)) await attach(await workspaceUser());
    });
  }
  useEffect(() => {
    const clearLocal = () => void run(() => confirmExit(true));
    window.addEventListener("luma-auth", login);
    window.addEventListener("luma-clear-local", clearLocal);
    return () => {
      window.removeEventListener("luma-auth", login);
      window.removeEventListener("luma-clear-local", clearLocal);
    };
  });
  useEffect(() => {
    if (startAuth === "return")
      void run(async () => attach(await workspaceUser()));
    if (startAuth === "logout") void run(() => confirmExit(false));
    if (startAuth === "login") login();
    return () => controller.current?.abort();
  }, []);
  function cancel() {
    if (busy) return;
    report("");
    open("");
  }
  async function run(fn: () => Promise<void>) {
    if (disabled || busy) return;
    lock(true);
    report("");
    try {
      await fn();
    } catch (e) {
      report(
        e instanceof TypeError ? tr("云端连接失败") : tr((e as Error).message),
      );
      if (!panel || panel === "error") open("error");
      refresh();
    } finally {
      lock(false);
    }
  }
  async function attach(account: Profile, plan?: Choice) {
    if (
      online &&
      profile?.userId === account.userId &&
      (await db.queue()).since
    ) {
      window.dispatchEvent(new Event("luma-reconnect"));
      window.dispatchEvent(new Event("luma-connected"));
      return;
    }
    const result = await connect(db, account, plan);
    if (result) {
      choose("separate");
      setSummary(result);
      identify(account);
      open("choose");
    }
  }
  async function submit(data: FormData) {
    const password = String(data.get("password"));
    if (!register || password !== data.get("confirm"))
      throw Error("两次输入的密码不一致");
    await api("register", "POST", {
      email: data.get("email"),
      name: data.get("name"),
      password,
      rememberMe: data.has("remember"),
    });
    setMode("login");
    await attach(await workspaceUser());
  }
  async function signout() {
    const q = await db.queue();
    if (clear && (q.keys.length || q.dirty)) {
      count(q.keys.length + Number(!!q.dirty));
      throw Error("仍有未同步的修改，清除前请先导出备份。");
    }
    try {
      await api("logout", "POST");
    } catch (e) {
      if (!(e instanceof CloudError && e.status === 401)) throw e;
      // An expired cookie needs no logout. Do not clear a different active account.
      const identity = await api<{ user?: { id: string }; mfa?: boolean }>(
        "identity/status",
        "POST",
        {},
      );
      if (identity.user || identity.mfa)
        throw Error(tr("请先在账号中心退出其他账号"));
    }
    if (clear && profile) {
      window.dispatchEvent(new Event("ai-clear"));
      await db.close();
      await clearAccountDatabases(profile.userId);
      for (const storage of [localStorage, sessionStorage])
        for (const k of Object.keys(storage))
          if (k.startsWith(prefix)) storage.removeItem(k);
    }
    localStorage.removeItem("luma-last");
    switchSpace(null);
  }
  const backup = () =>
    run(async () => download("Luma-local.luma", await db.backup()));
  return (
    <section id="setting-account" tabIndex={-1}>
      <h2>{tr("账号")}</h2>
      <div className="settings-row mt-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="rounded-full bg-muted size-9 grid place-items-center shrink-0 font-medium">
            {profile?.name.slice(0, 1) || "L"}
          </div>
          <div className="min-w-0 break-all">
            <b>{profile?.name ?? tr("本地工作区")}</b>
            <div className="text-xs text-muted-foreground">
              {profile?.email ?? tr("当前仅保存在本机")}
            </div>
            {profile && (
              <div
                className={
                  connected
                    ? "text-xs text-muted-foreground"
                    : "text-xs text-amber-700 dark:text-amber-400"
                }
              >
                {connected
                  ? status
                  : online
                    ? tr("登录已过期，云端同步已暂停")
                    : tr("离线副本")}
              </div>
            )}
          </div>
        </div>
        <div className="flex gap-2 flex-wrap">
          {connected ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => window.open("/account", "_blank", "noopener")}
            >
              {tr("管理账号")}
            </Button>
          ) : (
            <Button
              size="sm"
              disabled={busy || disabled}
              data-search={tr(action)}
              data-keywords={tr("邮箱 密码 登录 注册")}
              onClick={login}
            >
              {busy && !panel ? tr("正在连接…") : tr(action)}
            </Button>
          )}
          {profile && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy || disabled}
              data-search={tr("退出登录")}
              onClick={() => run(() => confirmExit(false))}
            >
              {tr("退出登录")}
            </Button>
          )}
        </div>
      </div>
      {!panel && message && <p role="alert">{message}</p>}
      <Dialog
        open={!!panel}
        onOpenChange={(v) => {
          if (!v) cancel();
        }}
      >
        <DialogContent className="account-dialog" showCloseButton={!busy}>
          <Wordmark />
          <DialogTitle>
            {tr(
              panel === "choose"
                ? "选择同步方式"
                : panel === "signout"
                  ? clear
                    ? "清除本机数据"
                    : "退出登录"
                  : panel === "error"
                    ? "登录未完成"
                    : action,
            )}
          </DialogTitle>
          <DialogDescription>
            {tr(
              panel === "choose"
                ? summary?.remote
                  ? "本地和云端都有内容。原始本地工作区将独立保留。"
                  : "云端暂无内容。选择是否上传本地笔记、表格、附件和版本历史。"
                : panel === "signout"
                  ? clear
                    ? "清除本机账号数据，保留云端内容"
                    : "退出后返回本地工作区，账号数据保留在此设备，重新登录后可继续同步。"
                  : panel === "error"
                    ? "本地数据已保留。"
                    : mode === "migration"
                      ? "旧实例需由部署者先绑定管理员账号。"
                      : "首个账号将成为管理员，创建后关闭注册。",
            )}
          </DialogDescription>
          {panel === "signout" ? (
            <>
              {!!pending && (
                <p role="alert">
                  {tr(
                    clear
                      ? "仍有未同步的修改，清除前请先导出备份。"
                      : "仍有未同步的修改，将保留在本机。",
                  )}
                </p>
              )}
              <Button variant="outline" disabled={busy} onClick={backup}>
                {tr("导出本地备份")}
              </Button>
              <Button
                disabled={busy || disabled || (clear && !!pending)}
                onClick={() => run(signout)}
              >
                {tr(
                  clear
                    ? "确认清除本机数据"
                    : localStorage.getItem(prefix + "separate")
                      ? "退出并切换到本地工作区"
                      : "确认退出",
                )}
              </Button>
            </>
          ) : panel === "choose" && summary && user ? (
            <>
              <p>
                {user.email}
                <br />
                {tr("本地资源")} · {summary.local}　{tr("云端资源")} ·{" "}
                {summary.remote}
              </p>
              {(summary.remote
                ? (["merge", "cloud", "separate"] as const)
                : (["merge", "separate"] as const)
              ).map((v) => (
                <label key={v}>
                  <input
                    type="radio"
                    name="choice"
                    checked={choice === v}
                    onChange={() => choose(v)}
                  />
                  {tr(
                    v === "merge"
                      ? summary.remote
                        ? "合并，冲突时保留副本"
                        : "上传本地内容"
                      : v === "cloud"
                        ? "使用云端工作区"
                        : "保留独立本地工作区",
                  )}
                </label>
              ))}
              {choice === "separate" && (
                <small>{tr("另保留本地入口，可随时退出并切换。")}</small>
              )}
              <Button variant="outline" disabled={busy} onClick={backup}>
                {tr("导出本地备份")}
              </Button>
              <Button
                disabled={busy || disabled}
                onClick={() =>
                  run(async () => {
                    const current = await workspaceUser();
                    if (current.userId !== user.userId)
                      throw Error(tr("登录信息已变化，请重新连接"));
                    await attach(current, choice);
                  })
                }
              >
                {tr(
                  choice === "cloud"
                    ? "确认使用云端工作区"
                    : choice === "merge"
                      ? summary.remote
                        ? "确认合并"
                        : "确认上传"
                      : "打开云端，保留本地",
                )}
              </Button>
            </>
          ) : (
            panel === "auth" &&
            register && (
              <form
                key={panel + mode}
                className="grid gap-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  const data = new FormData(e.currentTarget);
                  void run(() => submit(data));
                }}
              >
                <label>
                  {tr("昵称")}
                  <Input
                    name="name"
                    required
                    maxLength={80}
                    autoComplete="nickname"
                  />
                </label>
                <label>
                  {tr("邮箱")}
                  <Input
                    name="email"
                    type="email"
                    required
                    maxLength={254}
                    autoComplete="username"
                  />
                </label>
                <Password label="密码" name="password" />
                <Password label="确认密码" name="confirm" />
                <small>{tr("密码长度应为 8 至 128 位")}</small>
                <label>
                  <input type="checkbox" defaultChecked name="remember" />
                  {tr("记住登录状态")}
                </label>
                <Button type="submit" disabled={busy || disabled}>
                  {tr(busy ? "正在连接…" : "创建账号并同步")}
                </Button>
              </form>
            )
          )}
          {message && <p role="alert">{message}</p>}
          {panel === "error" && (
            <Button onClick={login} disabled={busy}>
              {tr("重新登录")}
            </Button>
          )}
          <Button disabled={busy} variant="ghost" onClick={cancel}>
            {tr(panel === "auth" ? "继续使用本地工作区" : "取消")}
          </Button>
        </DialogContent>
      </Dialog>
    </section>
  );
}
export function Devices({ connected }: { connected: boolean }) {
  const [devices, list] = useState<Account["devices"]>([]),
    [error, report] = useState("");
  async function refresh(revoke = false) {
    try {
      report("");
      if (revoke) await api("account/revoke", "POST");
      list((await api<Account>("account")).devices);
    } catch (e) {
      report(tr((e as Error).message));
    }
  }
  useEffect(() => {
    if (connected) void refresh();
  }, [connected]);
  return (
    <section id="setting-devices" tabIndex={-1}>
      <h2>{tr("登录设备")}</h2>
      {!connected ? (
        <p className="settings-copy">{tr("登录后可管理设备。")}</p>
      ) : error === tr("请重新登录") ? (
        <>
          <p className="settings-copy">
            {tr("查看登录设备需要重新验证身份。")}
          </p>
          <Button
            size="sm"
            onClick={() => window.dispatchEvent(new Event("luma-auth"))}
          >
            {tr("重新登录")}
          </Button>
        </>
      ) : (
        <>
          {devices.map((d, i) => (
            <div key={i} className="flex items-center gap-3 my-3">
              <Monitor className="shrink-0 size-4" />
              <div className="truncate text-xs" title={d.agent}>
                <b>
                  {d.current ? tr("当前设备") : tr("其他设备")} ·{" "}
                  {new Date(d.at).toLocaleString(locale)}
                </b>
                <p className="truncate text-muted-foreground">{d.agent}</p>
              </div>
            </div>
          ))}
          <Button
            size="sm"
            variant="outline"
            data-search={tr("退出其他设备")}
            disabled={devices.length < 2}
            onClick={() => refresh(true)}
          >
            {tr("退出其他设备")}
          </Button>
          {error && <p role="alert">{error}</p>}
        </>
      )}
    </section>
  );
}
