import { useEffect, useState } from "react";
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
import { api, connect, type Choice, type Summary } from "./sync";
import {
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
function Password({
  label,
  name,
  current = false,
}: {
  label: string;
  name: string;
  current?: boolean;
}) {
  const [show, toggle] = useState(false);
  return (
    <div>
      <label htmlFor={name}>{tr(label)}</label>
      <div className="workspace-key">
        <Input
          required
          id={name}
          name={name}
          minLength={current ? 1 : 8}
          maxLength={128}
          autoComplete={current ? "current-password" : "new-password"}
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
}: {
  startAuth: boolean;
  db: LocalRepository;
  disabled: boolean;
  connected: boolean;
}) {
  const [mode, setMode] = useState<Mode>("login");
  const [panel, open] = useState<
    "" | "auth" | "password" | "signout" | "choose"
  >("");
  const [busy, lock] = useState(false),
    [message, report] = useState("");
  const [summary, setSummary] = useState<Summary>(),
    [user, identify] = useState<Profile>();
  const [clear, erase] = useState(false),
    [pending, count] = useState(0);
  const [choice, choose] = useState<Choice>("separate");
  const [switchLocal, setSwitch] = useState(false);
  const register = mode === "register";
  const action = register
    ? "创建管理员账号"
    : mode === "migration"
      ? "管理员绑定说明"
      : "登录同步";
  function refresh() {
    void api<{ mode: Mode }>("auth/status")
      .then((r) => setMode(r.mode))
      .catch(() => {});
  }
  useEffect(() => {
    if (!connected) refresh();
  }, [connected]);
  async function confirmExit(local: boolean) {
    setSwitch(local);
    erase(!connected);
    const q = await db.queue();
    count(q.keys.length + Number(!!q.dirty));
    open("signout");
  }
  useEffect(() => {
    if (startAuth) {
      if (connected)
        void run(() =>
          confirmExit(!!localStorage.getItem(prefix + "separate")),
        );
      else open("auth");
    }
  }, []);
  function cancel() {
    if (busy) return;
    if (panel === "choose")
      void run(async () => {
        await api("logout", "POST");
        open("");
      });
    else open("");
  }
  useEffect(() => {
    function start() {
      report("");
      open("auth");
    }
    window.addEventListener("luma-auth", start);
    return () => window.removeEventListener("luma-auth", start);
  }, []);
  async function run(fn: () => Promise<void>) {
    if (disabled || busy) return;
    lock(true);
    report("");
    try {
      await fn();
    } catch (e) {
      report(tr((e as Error).message));
      refresh();
    } finally {
      lock(false);
    }
  }
  async function attach(account: Profile, plan?: Choice) {
    const result = await connect(db, account, plan);
    if (result) {
      setSummary(result);
      identify(account);
      open("choose");
    }
  }
  async function submit(data: FormData) {
    const password = String(data.get("password"));
    if ((panel === "password" || register) && password !== data.get("confirm"))
      throw Error("两次输入的密码不一致");
    if (panel === "password") {
      await api("account/password", "POST", {
        currentPassword: data.get("currentPassword"),
        newPassword: password,
      });
      location.reload();
      return;
    }
    const login = await api<{mfa?:boolean}>(register ? "register" : "login", "POST", {
      email: data.get("email"),
      name: data.get("name"),
      password,
      rememberMe: data.has("remember"),
    });
    if(login.mfa){
      location.assign("/account?from=workspace")
      return
    }
    setMode("login");
    try {
      await attach(await api<Account>("account"));
    } catch (e) {
      await api("logout", "POST").catch(() => {});
      throw e;
    }
  }
  async function signout() {
    const q = await db.queue();
    if (clear && (q.keys.length > pending || (q.dirty && pending === 0))) {
      count(q.keys.length + Number(!!q.dirty));
      throw Error("仍有未同步的修改，清除前请先导出备份。");
    }
    if (connected) await api("logout", "POST");
    if (clear && profile) {
      window.dispatchEvent(new Event("ai-clear"));
      await db.close();
      await clearAccountDatabases(profile.userId);
      for (const storage of [localStorage, sessionStorage])
        for (const k of Object.keys(storage))
          if (k.startsWith(prefix)) storage.removeItem(k);
      localStorage.removeItem("luma-last");
    }
    switchSpace(clear || switchLocal ? null : profile);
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
              {profile?.email ?? tr("无需登录即可在本机使用")}
            </div>
          </div>
        </div>
        <div className="flex gap-2 flex-wrap">
          <Button size="sm" variant="outline" onClick={()=>window.open("/account.html","_blank","noopener")}>Luma Account</Button>
          {connected ? (
            <Button
              size="sm"
              variant="outline"
              data-search={tr("修改密码")}
              onClick={() => {
                report("");
                open("password");
              }}
            >
              {tr("修改密码")}
            </Button>
          ) : (
            <Button
              size="sm"
              data-search={tr(action)}
              data-keywords={tr("邮箱 密码 登录 注册")}
              onClick={() => {
                report("");
                open("auth");
              }}
            >
              {tr(action)}
            </Button>
          )}
          {profile && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy || disabled}
              data-search={tr(connected ? "退出登录" : "清除本机数据")}
              onClick={() => run(() => confirmExit(false))}
            >
              {tr(connected ? "退出登录" : "清除本机数据")}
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
                  ? connected
                    ? "退出登录"
                    : "清除本机数据"
                  : panel === "password"
                    ? "修改密码"
                    : mode === "login"
                      ? "登录 Luma"
                      : action,
            )}
          </DialogTitle>
          <DialogDescription>
            {tr(
              panel === "choose"
                ? "本地和云端都有内容。原始本地工作区将独立保留。"
                : panel === "signout"
                  ? "保留的数据可离线访问，共用此浏览器的人也能读取。"
                  : panel === "password"
                    ? "修改密码后，其他设备将退出登录。"
                    : mode === "migration"
                      ? "旧实例需由部署者先绑定管理员账号。"
                      : register
                        ? "首个账号将成为管理员，创建后关闭注册。"
                        : "登录后可在不同设备间同步笔记和表格。",
            )}
          </DialogDescription>
          {panel === "signout" ? (
            <>
              {connected && (
                <label>
                  <input
                    type="radio"
                    checked={!clear}
                    onChange={() => erase(false)}
                  />
                  {tr("保留本机数据")}
                </label>
              )}
              <label>
                <input
                  type="radio"
                  checked={clear}
                  onChange={() => erase(true)}
                />
                {tr("清除本机账号数据，保留云端内容")}
              </label>
              {!!pending && (
                <p role="alert">
                  {tr("仍有未同步的修改，清除前请先导出备份。")}
                </p>
              )}
              <Button variant="outline" disabled={busy} onClick={backup}>
                {tr("导出本地备份")}
              </Button>
              <Button disabled={busy || disabled} onClick={() => run(signout)}>
                {tr(
                  clear
                    ? "确认清除本机数据"
                    : switchLocal
                      ? "退出并切换到本地工作区"
                      : "确认退出",
                )}
              </Button>
            </>
          ) : panel === "choose" && summary && user ? (
            <>
              <p>
                {tr("本地资源")} · {summary.local}　{tr("云端资源")} ·{" "}
                {summary.remote}
              </p>
              {(["merge", "cloud", "separate"] as const).map((v) => (
                <label key={v}>
                  <input
                    type="radio"
                    name="choice"
                    checked={choice === v}
                    onChange={() => choose(v)}
                  />
                  {tr(
                    v === "merge"
                      ? "合并，冲突时保留副本"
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
                onClick={() => run(() => attach(user, choice))}
              >
                {tr(
                  choice === "cloud"
                    ? "确认使用云端工作区"
                    : choice === "merge"
                      ? "确认合并"
                      : "打开云端，保留本地",
                )}
              </Button>
            </>
          ) : (
            mode !== "migration" && (
              <form
                key={panel + mode}
                className="grid gap-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  const data = new FormData(e.currentTarget);
                  void run(() => submit(data));
                }}
              >
                {panel === "auth" && !register && (
                  <Button type="button" variant="outline" disabled={busy} onClick={()=>run(async()=>attach(await api<Account>("account")))}>
                    使用已登录的 Luma Account
                  </Button>
                )}
                {panel === "password" ? (
                  <Password label="当前密码" name="currentPassword" current />
                ) : (
                  <>
                    {register && (
                      <label>
                        {tr("昵称")}
                        <Input
                          name="name"
                          required
                          maxLength={80}
                          autoComplete="nickname"
                        />
                      </label>
                    )}
                    <label>
                      {tr("邮箱")}
                      <Input
                        name="email"
                        type="email"
                        required
                        maxLength={254}
                        defaultValue={profile?.email}
                        autoComplete="username"
                      />
                    </label>
                  </>
                )}
                <Password
                  label={panel === "password" ? "新密码" : "密码"}
                  name="password"
                  current={!register && panel === "auth"}
                />
                {(register || panel === "password") && (
                  <>
                    <Password label="确认密码" name="confirm" />
                    <small>{tr("密码长度应为 8 至 128 位")}</small>
                  </>
                )}
                {panel === "auth" && (
                  <>
                    <label>
                      <input type="checkbox" defaultChecked name="remember" />
                      {tr("记住登录状态")}
                    </label>
                    <small>
                      {tr(
                        "首次连接空工作区时，会上传本地笔记、表格、附件和版本历史。",
                      )}
                    </small>
                  </>
                )}
                <Button type="submit" disabled={busy || disabled}>
                  {tr(
                    busy
                      ? "正在连接…"
                      : panel === "password"
                        ? "确认修改"
                        : register
                          ? "创建账号并同步"
                          : "登录并连接",
                  )}
                </Button>
              </form>
            )
          )}
          {message && <p role="alert">{message}</p>}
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
          <p className="settings-copy">{tr("查看登录设备需要重新验证身份。")}</p>
          <Button size="sm" onClick={() => window.dispatchEvent(new Event("luma-auth"))}>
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
