import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import {
  useAddPasskey,
  useListPasskeys,
  useDeletePasskey,
  useSignInPasskey,
} from "@better-auth-ui/react/plugins/passkey";
import {
  useSignInEmailOtp,
  useSendVerificationOtp,
} from "@better-auth-ui/react/plugins/email-otp";
import { QRCodeSVG } from "qrcode.react";
import { client, cache } from "./client";
import { useAppearance } from "./appearance";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "../../web/src/ui/dropdown-menu";
import { Moon, Sun, Menu, Users, KeyRound, Smartphone } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogFooter,
} from "../../web/src/ui/dialog";
import { createRoot } from "react-dom/client";
import { useState, useEffect, useRef } from "react";
import {
  ShieldCheck,
  Monitor,
  LayoutGrid,
  History,
  User,
  Bookmark,
  Images,
  Inbox,
  Star,
  Lock,
  ArrowLeftRight,
} from "lucide-react";
import { Button } from "../../web/src/ui/button";
import { Input } from "../../web/src/ui/input";
import "./identity.css";

type State = {
  freshUntil?: number;
  fresh: boolean;
  enrolled: boolean;
  mfa?: boolean;
  user?: {
    id: string;
    image?: string;
    email: string;
    name: string;
    emailVerified: boolean;
  };
  admin: boolean;
  google?: string;
  linked: boolean;
  nonce: string;
  sid: string;
  devices: { id: string; used: number }[];
  sessions: { id: string; userAgent: string }[];
  events: { label: string; created: number }[];
};
const accountOrigin = "https://account.bhwa233.com";
const lumaOrigin = "https://luma.bhwa233.com";
const bridgeNonce =
  location.origin === lumaOrigin &&
  location.hash.match(/^#google=([a-f0-9-]{72})$/)?.[1];
const params = new URLSearchParams(location.search);
const workspace = params.get("from") === "workspace";
function finishWorkspace(ok: boolean) {
  const popup = params.get("popup");
  if (popup && window.opener) {
    window.opener.postMessage({ workspace: popup, ok }, location.origin);
    return;
  }
  const key = "luma-workspace-return";
  const back = new URL(sessionStorage.getItem(key) || "/", location.origin);
  sessionStorage.removeItem(key);
  if (ok) sessionStorage.setItem(key, "connected");
  location.replace(
    back.origin === location.origin && back.pathname === "/" ? back.href : "/",
  );
}
function workspaceProfile() {
  if (!workspace) return;
  try {
    return JSON.parse(localStorage.getItem("luma-profile") || "null");
  } catch {
    return;
  }
}
const challenge = params.get("code_challenge"),
  state = params.get("state");
const pocket =
  params.get("client_id") === "pocket" &&
  params.get("code_challenge_method") === "S256" &&
  challenge?.match(/^[-\w]{43}$/) &&
  state?.match(/^[-\w]{32,128}$/);
const oauth = pocket && params.has("sig");
async function api<T = unknown>(path: string, body: unknown = {}) {
  const r = await fetch("/api/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Luma": "1" },
    body: JSON.stringify(body),
  });
  const data = await r.json();
  if (!r.ok) throw Error((data as { error: string }).error || "请求失败");
  return data as T;
}
const call = <T = unknown,>(action: string, b: unknown = {}) =>
  api<T>("identity/" + action, b);
const date = (n: number) =>
  new Date(n).toLocaleString("zh-CN", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
const panels = [
  "概览",
  "个人资料",
  "登录与安全",
  "登录设备",
  "已授权应用",
  "安全活动",
  "用户管理",
];
const icons = [
  LayoutGrid,
  User,
  ShieldCheck,
  Monitor,
  LayoutGrid,
  History,
  Users,
];
function Google({
  info,
  submit,
}: {
  info: State;
  submit: (token: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const cb = useRef(submit);
  cb.current = submit;
  const child = useRef<Window | null>(null);
  const remote = location.origin === accountOrigin;
  useEffect(() => {
    if (!remote) return;
    function receive(e: MessageEvent) {
      if (
        e.origin === lumaOrigin &&
        e.source === child.current &&
        child.current &&
        e.data?.nonce === info.nonce &&
        typeof e.data.token === "string"
      ) {
        child.current.close();
        child.current = null;
        cb.current(e.data.token);
      }
    }
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [info.nonce]);
  useEffect(() => {
    if (remote) return;
    if (!info.google) return;
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client?hl=zh_CN";
    script.onerror = () => {
      if (ref.current)
        ref.current.textContent = "Google 服务暂不可用，请使用邮箱";
    };
    script.onload = () => {
      const g = (window as any).google?.accounts?.id;
      if (!g || !ref.current) return;
      g.initialize({
        client_id: info.google,
        nonce: info.nonce,
        callback: ({ credential }: { credential: string }) =>
          cb.current(credential),
      });
      ref.current.textContent = "";
      g.renderButton(ref.current, {
        width: Math.min(ref.current.offsetWidth, 360),
        locale: "zh_CN",
        shape: "pill",
      });
    };
    document.head.appendChild(script);
    return () => {
      script.remove();
    };
  }, [info.nonce]);
  if (remote)
    return (
      <Button
        variant="outline"
        type="button"
        onClick={() => {
          child.current = window.open(
            lumaOrigin + "/account#google=" + info.nonce,
            "_blank",
            "popup,width=480,height=620",
          );
        }}
      >
        使用 Google 账号继续
      </Button>
    );
  return (
    <div ref={ref} className="google">
      {info.google ? "正在加载 Google 登录…" : "Google 登录尚未配置"}
    </div>
  );
}
function App() {
  const { mode: appearance, dark, select } = useAppearance();
  const [info, set] = useState<State>(),
    [mode, change] = useState("mail"),
    [email, mail] = useState(""),
    [invite, code] = useState(""),
    [otp, pin] = useState(""),
    [pass, password] = useState(""),
    [pending, busy] = useState(false),
    [error, warn] = useState(""),
    [notice, note] = useState(""),
    [page, go] = useState(0),
    [name, rename] = useState(""),
    [recipient, to] = useState(""),
    [next, redirect] = useState("");
  const user = info?.user;
  const [rememberMe, remember] = useState(true);
  const [expanded, expand] = useState(false);
  const popup = useRef<Window | null>(null);
  useEffect(() => {
    function receive(e: MessageEvent) {
      if (
        e.origin !== accountOrigin ||
        !popup.current ||
        e.source !== popup.current ||
        typeof e.data?.ticket !== "string"
      )
        return;
      popup.current.close();
      popup.current = null;
      run(async () => {
        await call("redeem", { token: e.data.ticket });
        await reload();
      });
    }
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, []);
  const sendOtp = useSendVerificationOtp(client),
    signInOtp = useSignInEmailOtp(client);
  useEffect(() => {
    if (!info?.freshUntil || !info.fresh) return;
    const timer = setTimeout(
      () => {
        set((current) => current && { ...current, fresh: false });
        setToken("");
        setUri("");
        setFactor("");
      },
      Math.max(0, info.freshUntil - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [info?.freshUntil, info?.fresh]);
  const signInKey = useSignInPasskey(client);
  const [proof, setProof] = useState(""),
    [newEmail, setEmail] = useState(""),
    [image, setImage] = useState<string>(),
    [factor, setFactor] = useState(""),
    [uri, setUri] = useState(""),
    [codes, setCodes] = useState<string[]>([]),
    [token, setToken] = useState("");
  const [confirm, ask] = useState<{
    title: string;
    description: string;
    action: () => Promise<void>;
  }>();
  const users = useQuery({
    queryKey: ["members", user?.id],
    enabled: !!info?.admin && page === 6,
    queryFn: () =>
      call<{ id: string; name: string; email: string; disabled: number }[]>(
        "users",
      ),
  });
  const consent = async (accept: boolean) => {
    const data = await api<{ url: string }>("auth/oauth2/consent", {
      accept,
      oauth_query: location.search.slice(1),
    });
    if (!data.url?.startsWith("dev.bhwa.pocket:/callback?"))
      throw Error("授权请求失效，请返回 Pocket 重试");
    redirect(data.url);
    location.href = data.url;
  };
  async function run(fn: () => Promise<void>) {
    if (pending) return;
    busy(true);
    warn("");
    note("");
    try {
      await fn();
    } catch (e) {
      warn(
        (e as { error?: { message?: string } })?.error?.message ||
          (e as Error)?.message ||
          "操作未完成，请重试",
      );
    } finally {
      busy(false);
    }
  }
  async function reload() {
    const data = await call<State>("status");
    if (
      workspace &&
      data.user &&
      !data.mfa &&
      data.admin &&
      (!workspaceProfile() || workspaceProfile().userId === data.user.id)
    ) {
      finishWorkspace(true);
      return;
    }
    if (data.user && params.get("resume")?.startsWith("?")) {
      location.replace("/api/auth/oauth2/authorize" + params.get("resume"));
      return;
    }
    set(data);
    setProof("");
    setToken("");
    setFactor("");
    await cache.invalidateQueries();
    rename(data.user?.name ?? "");
    mail(data.user?.email ?? workspaceProfile()?.email ?? "");
    pin("");
    password("");
    code("");
    change("mail");
  }
  useEffect(() => {
    void run(reload);
  }, []);
  const google = info && (
    <Google
      info={info}
      submit={(token) =>
        run(async () => {
          if (user) {
            setToken(token);
            return;
          }
          try {
            await call("google", { token, intent: "login" });
          } finally {
            await reload();
          }
        })
      }
    />
  );
  const msg = (
    <>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
    </>
  );
  const brand = (
    <header>
      {user && !pocket && (
        <Button
          className="menu"
          variant="ghost"
          aria-label="切换导航"
          aria-expanded={expanded}
          onClick={() => expand(!expanded)}
        >
          <Menu />
        </Button>
      )}
      <i />
      Luma Account
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label="切换主题"
          className="appearance-toggle"
        >
          {dark ? <Moon size={20} /> : <Sun size={20} />}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuRadioGroup value={appearance} onValueChange={select}>
            <DropdownMenuRadioItem closeOnClick value="system">
              跟随系统
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem closeOnClick value="light">
              浅色
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem closeOnClick value="dark">
              深色
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  );
  const logout = () =>
    run(async () => {
      await call("logout");
      location.reload();
    });
  if (!info)
    return (
      <main>
        {brand}
        {error || "正在加载…"}
      </main>
    );
  const login = (
    <form
      className="grid"
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          if (mode === "password")
            await api("login", { email, password: pass, rememberMe });
          else if (mode === "otp")
            await signInOtp.mutateAsync({
              email,
              otp,
              fetchOptions: { headers: { "X-Invite": invite } },
            });
          else {
            await sendOtp.mutateAsync({
              email,
              type: "sign-in",
              fetchOptions: { headers: { "X-Invite": invite } },
            });
            change("otp");
            note("验证码已发送，5 分钟内有效");
            return;
          }
          await reload();
        });
      }}
    >
      {!user && mode === "mail" && (
        <>
          {location.origin === lumaOrigin && (
            <Button
              type="button"
              onClick={() => {
                popup.current = window.open(
                  accountOrigin + "/account?app=luma",
                  "_blank",
                  "popup,width=520,height=740",
                );
                if (!popup.current) warn("请允许弹出账号中心窗口");
              }}
            >
              使用账号中心登录
            </Button>
          )}
          {google}
          {window.PublicKeyCredential && (
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() =>
                run(async () => {
                  await signInKey.mutateAsync();
                  await reload();
                })
              }
            >
              <KeyRound />
              使用通行密钥
            </Button>
          )}
          <small>或使用邮箱</small>
        </>
      )}
      <label>
        邮箱地址
        <Input
          required
          type="email"
          autoComplete="email"
          disabled={!!user || mode === "otp"}
          value={email}
          onChange={(e) => mail(e.target.value)}
        />
      </label>
      {mode === "invite" && (
        <label>
          邀请码
          <Input
            required
            value={invite}
            onChange={(e) => code(e.target.value.trim())}
          />
        </label>
      )}
      {mode === "otp" && (
        <label>
          验证码
          <Input
            autoComplete="one-time-code"
            inputMode="numeric"
            required
            pattern="[0-9]{6}"
            value={otp}
            onChange={(e) => pin(e.target.value)}
          />
        </label>
      )}
      {mode === "password" && (
        <label>
          原 Luma 密码
          <Input
            type="password"
            autoComplete="current-password"
            required
            value={pass}
            onChange={(e) => password(e.target.value)}
          />
        </label>
      )}
      {mode === "password" && (
        <label className="remember-session">
          <input
            type="checkbox"
            checked={rememberMe}
            onChange={(e) => remember(e.target.checked)}
          />
          记住登录状态
        </label>
      )}
      <Button disabled={pending} type="submit">
        {mode === "password"
          ? "登录"
          : mode === "otp"
            ? "验证并继续"
            : "获取验证码"}
      </Button>
      {mode !== "mail" ? (
        <Button variant="link" onClick={() => change("mail")}>
          {mode === "password" ? "忘记密码？使用邮箱验证码登录" : "返回"}
        </Button>
      ) : (
        !user && (
          <>
            <Button variant="link" onClick={() => change("invite")}>
              使用邀请码注册
            </Button>
            <Button variant="link" onClick={() => change("password")}>
              已有 Luma 密码？使用密码登录
            </Button>
          </>
        )
      )}
    </form>
  );
  if (bridgeNonce && window.opener)
    return (
      <>
        {brand}
        <main className="la-card">
          <h1>选择 Google 账号</h1>
          <Google
            info={{ ...info, nonce: bridgeNonce }}
            submit={(token) =>
              window.opener.postMessage(
                { token, nonce: bridgeNonce },
                accountOrigin,
              )
            }
          />
        </main>
      </>
    );
  const factorField = (
    <Input
      aria-label="身份验证器验证码或恢复码"
      autoComplete="one-time-code"
      placeholder="6 位验证码或恢复码"
      value={factor}
      onChange={(e) => setFactor(e.target.value.trim())}
    />
  );
  if (info.mfa)
    return (
      <>
        {brand}
        <main className="la-card">
          <h1>两步验证</h1>
          <p>请输入身份验证器中的动态验证码或一次性恢复码。</p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                await call("factor", { code: factor });
                await reload();
              });
            }}
          >
            {factorField}
            <Button type="submit" disabled={pending}>
              验证并登录
            </Button>
          </form>
          {msg}
          <Button variant="link" onClick={logout}>
            取消登录
          </Button>
        </main>
      </>
    );
  if (!user)
    return (
      <>
        {brand}
        <main className="la-card">
          <h1>登录 Luma Account</h1>
          <p>
            {pocket
              ? "继续前往 Pocket"
              : workspace
                ? "登录后继续同步工作区"
                : "管理你的 Luma 账号"}
          </p>
          {login}
          {workspace && (
            <Button variant="link" onClick={() => finishWorkspace(false)}>
              返回工作区
            </Button>
          )}
          {msg}
        </main>
      </>
    );
  if (workspace)
    return (
      <main className="la-card">
        <h1>
          {info.admin ? "当前工作区属于其他账号" : "此账号没有工作区权限"}
        </h1>
        <p>{user.email}</p>
        <Button onClick={logout}>退出此账号</Button>
        <Button variant="link" onClick={() => finishWorkspace(false)}>
          返回工作区
        </Button>
        {msg}
      </main>
    );
  if (
    location.origin === accountOrigin &&
    window.opener &&
    params.get("app") === "luma"
  )
    return (
      <>
        {brand}
        <main className="la-card">
          <h1>继续登录 Luma</h1>
          <p>{user.email}</p>
          {info.admin ? (
            <Button
              disabled={pending}
              onClick={() =>
                run(async () => {
                  const { token } = await call<{ token: string }>("handoff");
                  window.opener.postMessage({ ticket: token }, lumaOrigin);
                })
              }
            >
              确认登录工作区
            </Button>
          ) : (
            <p>该账号仅有收集箱权限</p>
          )}
          <Button variant="link" onClick={logout}>
            切换账号
          </Button>
          {msg}
        </main>
      </>
    );
  if (pocket)
    return (
      <>
        {brand}
        <main className="consent">
          <div className="apps">
            <Bookmark />
            <ArrowLeftRight />
            <i />
          </div>
          <h1>允许 Pocket 访问收集箱？</h1>
          <p>
            {user.name} · {user.email}
          </p>
          <section>
            <div>
              <Inbox />
              查看和保存收集内容
            </div>
            <div>
              <Images />
              上传和查看收集图片
            </div>
            <div>
              <Star />
              管理星标、归档和回收站
            </div>
            <div>
              <Lock />
              无法访问其他笔记和表格
            </div>
          </section>
          <p>首次使用将开通独立收集空间。可随时在 Luma Account 中撤销授权。</p>
          {msg}
          {next ? (
            <a href={next}>返回 Pocket 完成连接</a>
          ) : (
            <div className="actions">
              <Button
                variant="outline"
                onClick={() =>
                  oauth
                    ? run(() => consent(false))
                    : location.replace("/account.html")
                }
              >
                取消
              </Button>
              <Button
                disabled={pending}
                onClick={() =>
                  run(async () => {
                    if (oauth) return consent(true);
                    const { code } = await call<{ code: string }>("authorize", {
                      challenge,
                      client_id: "pocket",
                    });
                    const url =
                      "dev.bhwa.pocket:/callback?" +
                      new URLSearchParams({ code, state: state! });
                    redirect(url);
                    location.href = url;
                  })
                }
              >
                允许并连接
              </Button>
            </div>
          )}
          <Button variant="link" onClick={logout}>
            切换账号
          </Button>
        </main>
      </>
    );
  const verify = info.fresh ? (
    <p>主邮箱已确认，5 分钟内可修改安全设置。</p>
  ) : (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          await call("proof", { otp: proof });
          await reload();
          note("主邮箱已验证");
        });
      }}
    >
      <label>
        先验证主邮箱 · {user.email}
        <Input
          placeholder="6 位邮箱验证码"
          autoComplete="one-time-code"
          inputMode="numeric"
          required
          pattern="[0-9]{6}"
          value={proof}
          onChange={(e) => setProof(e.target.value)}
        />
      </label>
      <Button
        type="button"
        variant="outline"
        disabled={pending}
        onClick={() =>
          run(async () => {
            await call("proof-send");
            note("验证码已发送至主邮箱");
          })
        }
      >
        获取验证码
      </Button>
      <Button type="submit" disabled={pending}>
        确认验证
      </Button>
    </form>
  );
  const panel = (i: number) => {
    const Icon = icons[i];
    return (
      <section key={i}>
        <button className="heading" onClick={() => go(i)}>
          <Icon />
          {i === 2 && page === 2 ? "绑定 Google 账号" : panels[i]}
        </button>
        {i === 1 && (
          <>
            <label>
              更换头像
              <Input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  run(async () => {
                    const bitmap = await createImageBitmap(file);
                    const canvas = document.createElement("canvas");
                    canvas.width = canvas.height = 160;
                    const size = Math.min(bitmap.width, bitmap.height);
                    canvas
                      .getContext("2d")!
                      .drawImage(
                        bitmap,
                        (bitmap.width - size) / 2,
                        (bitmap.height - size) / 2,
                        size,
                        size,
                        0,
                        0,
                        160,
                        160,
                      );
                    bitmap.close();
                    setImage(canvas.toDataURL("image/jpeg", 0.82));
                  });
                }}
              />
            </label>
            <label>
              昵称
              <Input
                value={name}
                maxLength={60}
                onChange={(e) => rename(e.target.value)}
              />
            </label>
            <Button
              disabled={pending}
              onClick={() =>
                run(async () => {
                  await call("profile", { name, image });
                  setImage(undefined);
                  await reload();
                  note("已保存");
                })
              }
            >
              保存
            </Button>
            <h3>更换主邮箱</h3>
            {verify}
            {info.fresh && (
              <>
                <label>
                  新邮箱
                  <Input
                    type="email"
                    value={newEmail}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </label>
                <Button
                  variant="outline"
                  disabled={pending}
                  onClick={() =>
                    run(async () => {
                      await call("email-send", { email: newEmail });
                      note("请前往新邮箱查看验证码");
                    })
                  }
                >
                  发送验证码
                </Button>
                <label>
                  新邮箱验证码
                  <Input
                    value={otp}
                    inputMode="numeric"
                    onChange={(e) => pin(e.target.value)}
                  />
                </label>
                <Button
                  disabled={pending}
                  onClick={() =>
                    run(async () => {
                      await call("email-change", { email: newEmail, otp });
                      await reload();
                      note("主邮箱已更新");
                    })
                  }
                >
                  确认更换
                </Button>
              </>
            )}
          </>
        )}
        {i === 6 && info.admin && (
          <>
            {verify}
            {users.isError && <p role="alert">加载账号列表失败</p>}
            {users.data?.map((u) => (
              <div key={u.id}>
                <span>
                  {u.name}
                  <br />
                  <small>{u.email}</small>
                </span>
                {u.id === user.id ? (
                  <small>管理员</small>
                ) : (
                  <Button
                    variant="outline"
                    disabled={!info.fresh || pending}
                    onClick={() =>
                      ask({
                        title: u.disabled ? "恢复账号？" : "确认禁用用户？",
                        description:
                          u.email +
                          (u.disabled
                            ? " 将可重新登录"
                            : " 将退出所有设备，Pocket 授权也会撤销。"),
                        action: async () => {
                          await call("suspend", {
                            id: u.id,
                            disabled: !u.disabled,
                          });
                          await users.refetch();
                        },
                      })
                    }
                  >
                    {u.disabled ? "恢复" : "禁用"}
                  </Button>
                )}
              </div>
            ))}
            {info.admin && (
              <>
                <label>
                  邀请新用户
                  <Input
                    type="email"
                    value={recipient}
                    onChange={(e) => to(e.target.value)}
                    placeholder="受邀邮箱"
                  />
                </label>
                <Button
                  variant="outline"
                  disabled={pending}
                  onClick={() =>
                    run(async () =>
                      note(
                        "专属邀请码，7 天内有效 · " +
                          (
                            await call<{ code: string }>("invite", {
                              email: recipient,
                            })
                          ).code,
                      ),
                    )
                  }
                >
                  生成邀请码
                </Button>
              </>
            )}
          </>
        )}
        {i === 2 && (
          <>
            <div>
              Google<small>{info.linked ? "已绑定" : "未绑定"}</small>
            </div>
            <div>
              邮箱验证码
              <small>{user.emailVerified ? "已启用" : "待验证"}</small>
            </div>
            {page === 2 && (
              <>
                {verify}
                {info.admin && location.origin !== accountOrigin && (
                  <form
                    className="grid"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const form = e.currentTarget;
                      const data = new FormData(form);
                      run(async () => {
                        const newPassword = data.get("newPassword");
                        if (newPassword !== data.get("confirm"))
                          throw Error("两次输入的密码不一致");
                        await api("account/password", {
                          currentPassword: data.get("currentPassword"),
                          newPassword,
                        });
                        form.reset();
                        note("密码已修改，其他设备已退出登录");
                      });
                    }}
                  >
                    <details>
                      <summary>修改密码</summary>
                      <label>
                        当前密码
                        <Input
                          name="currentPassword"
                          type="password"
                          autoComplete="current-password"
                          required
                        />
                      </label>
                      <label>
                        新密码
                        <Input
                          name="newPassword"
                          type="password"
                          autoComplete="new-password"
                          minLength={8}
                          maxLength={128}
                          required
                        />
                      </label>
                      <label>
                        确认密码
                        <Input
                          name="confirm"
                          type="password"
                          autoComplete="new-password"
                          required
                        />
                      </label>
                      <Button type="submit" disabled={pending}>
                        确认修改
                      </Button>
                    </details>
                  </form>
                )}
                {info.fresh &&
                  (info.linked ? (
                    <Button
                      variant="outline"
                      onClick={() =>
                        ask({
                          title: "解绑 Google？",
                          description: "之后仍可使用主邮箱登录。",
                          action: async () => {
                            await call("unlink");
                            await reload();
                          },
                        })
                      }
                    >
                      解绑 Google
                    </Button>
                  ) : (
                    <>
                      <p>可以绑定不同邮箱的 Google 账号，主邮箱保持不变。</p>
                      {token ? (
                        <Button
                          disabled={pending}
                          onClick={() =>
                            run(async () => {
                              try {
                                await call("google", { token, intent: "link" });
                                note("Google 已绑定");
                              } finally {
                                await reload();
                              }
                            })
                          }
                        >
                          确认绑定 Google
                        </Button>
                      ) : (
                        google
                      )}
                    </>
                  ))}
              </>
            )}
          </>
        )}
        {i === 3 && page === 3 && info.sessions.length > 1 && (
          <Button
            variant="outline"
            onClick={() =>
              ask({
                title: "退出其他设备？",
                description: "其他浏览器需要重新登录。Pocket 授权不受影响。",
                action: async () => {
                  await call("end-others");
                  await reload();
                },
              })
            }
          >
            退出其他设备
          </Button>
        )}
        {i === 3 &&
          info.sessions.map((s) => (
            <div key={s.id}>
              {s.userAgent?.includes("Android") ? "Android 浏览器" : "浏览器"}
              {s.id === info.sid ? (
                <small>当前设备</small>
              ) : (
                <Button
                  variant="outline"
                  onClick={() =>
                    run(async () => {
                      await call("end", { id: s.id });
                      await reload();
                    })
                  }
                >
                  退出
                </Button>
              )}
            </div>
          ))}
        {i === 4 &&
          (info.devices.length ? (
            info.devices.map((d) => (
              <div key={d.id}>
                Pocket · 收集箱 · {d.id === "oauth:pocket" ? "全部设备 · " : ""}
                {date(d.used)}
                <Button
                  variant="outline"
                  onClick={() =>
                    run(async () => {
                      await call("revoke", { id: d.id });
                      await reload();
                    })
                  }
                >
                  撤销
                </Button>
              </div>
            ))
          ) : (
            <p>尚未授权其他应用</p>
          ))}
        {i === 5 &&
          (info.events.length ? (
            info.events.slice(0, page ? 8 : 2).map((e, j) => (
              <div key={j}>
                {e.label}
                <small>{date(e.created)}</small>
              </div>
            ))
          ) : (
            <p>暂无活动</p>
          ))}
      </section>
    );
  };
  return (
    <>
      {brand}
      <div className="la-shell">
        <nav data-expanded={expanded}>
          {panels.slice(0, info.admin ? 7 : 6).map((v, i) => {
            const Icon = icons[i];
            return (
              <Button
                key={i}
                variant="ghost"
                aria-pressed={page === i}
                onClick={() => {
                  expand(false);
                  go(i);
                  setToken("");
                  setImage(undefined);
                  setCodes([]);
                  setUri("");
                  setFactor("");
                  warn("");
                  note("");
                }}
              >
                <Icon />
                {v}
              </Button>
            );
          })}
          <Button variant="link" onClick={logout}>
            退出登录
          </Button>
        </nav>
        <main>
          {!page || page === 1 ? (
            <>
              <div className="avatar">
                {image || user.image ? (
                  <img
                    alt=""
                    src={image || user.image}
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  user.name.slice(0, 1)
                )}
              </div>
              <h1>欢迎回来，{user.name}</h1>
              <p>{user.email}</p>
              <Button variant="outline" onClick={() => go(1)}>
                管理个人资料
              </Button>
            </>
          ) : (
            <div className="intro">
              <h1>{panels[page]}</h1>
              {page === 2 && <p>管理登录方式和两步验证，保护账号安全。</p>}
            </div>
          )}
          {msg}
          <div className={page ? "single" : "cards"}>
            {page ? panel(page) : [2, 3, 4, 5].map(panel)}
            {page === 2 && (
              <>
                <Passkeys fresh={info.fresh} run={run} pending={pending} />
                <section>
                  <div className="heading">
                    <Smartphone />
                    两步验证<small>{info.enrolled ? "已启用" : "未启用"}</small>
                  </div>
                  {codes.length > 0 && (
                    <>
                      <p>
                        请离线保存恢复码。每个只能使用一次，离开页面后不再显示。
                      </p>
                      <pre>{codes.join("\n")}</pre>
                      <Button onClick={() => setCodes([])}>已保存</Button>
                    </>
                  )}
                  {!codes.length &&
                    info.fresh &&
                    (uri || info.enrolled ? (
                      <>
                        <p>
                          {uri
                            ? "用身份验证器扫码，然后输入动态验证码。"
                            : "关闭需输入当前动态验证码或恢复码。"}
                        </p>
                        {uri && (
                          <QRCodeSVG value={uri} size={160} marginSize={4} />
                        )}
                        {factorField}
                        <Button
                          disabled={pending}
                          onClick={() =>
                            run(async () => {
                              const r = await call<{ codes?: string[] }>(
                                uri ? "enable" : "disable",
                                { code: factor },
                              );
                              setCodes(r.codes ?? []);
                              setUri("");
                              await reload();
                            })
                          }
                        >
                          {uri ? "确认开启" : "关闭两步验证"}
                        </Button>
                      </>
                    ) : (
                      <Button
                        disabled={pending}
                        onClick={() =>
                          run(async () =>
                            setUri((await call<{ uri: string }>("setup")).uri),
                          )
                        }
                      >
                        设置身份验证器
                      </Button>
                    ))}
                  {!info.fresh && !codes.length && (
                    <p>验证主邮箱后可更改两步验证设置。</p>
                  )}
                </section>
              </>
            )}
            <Dialog
              open={!!confirm}
              onOpenChange={(open) => {
                if (!open) ask(undefined);
              }}
            >
              <DialogContent>
                <DialogTitle>{confirm?.title}</DialogTitle>
                <DialogDescription>{confirm?.description}</DialogDescription>
                <DialogFooter>
                  <Button variant="outline" onClick={() => ask(undefined)}>
                    取消
                  </Button>
                  <Button
                    onClick={() => {
                      if (confirm) run(confirm.action);
                      ask(undefined);
                    }}
                  >
                    确认
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
        </main>
      </div>
    </>
  );
}
function Passkeys({
  fresh,
  run,
  pending,
}: {
  fresh: boolean;
  run: (fn: () => Promise<void>) => void;
  pending: boolean;
}) {
  const keys = useListPasskeys(client),
    add = useAddPasskey(client),
    remove = useDeletePasskey(client);
  return (
    <section>
      <div className="heading">
        <KeyRound />
        通行密钥
      </div>
      <p>使用设备的指纹、面容或锁屏密码登录当前域名。</p>
      {keys.isError && <p role="alert">无法读取通行密钥</p>}
      {keys.data?.map((k) => (
        <div key={k.id}>
          {k.name || "通行密钥"}
          <Button
            disabled={!fresh || pending}
            variant="outline"
            onClick={() =>
              run(async () => {
                await remove.mutateAsync({ id: k.id });
                await keys.refetch();
              })
            }
          >
            移除
          </Button>
        </div>
      ))}
      <Button
        disabled={!fresh || pending}
        onClick={() =>
          run(async () => {
            const r = await add.mutateAsync({
              name:
                (navigator.userAgent.includes("Android")
                  ? "Android"
                  : "通行密钥") +
                " · " +
                new Date().toLocaleDateString(),
            });
            if (r.error) throw Error("未添加通行密钥");
            await keys.refetch();
          })
        }
      >
        添加通行密钥
      </Button>
    </section>
  );
}
createRoot(document.getElementById("identity")!).render(
  <QueryClientProvider client={cache}>
    <App />
  </QueryClientProvider>,
);
