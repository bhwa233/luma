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
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import "./style.css";
import "./identity.css";

type State = {
  user?: { email: string; name: string; emailVerified: boolean };
  admin: boolean;
  google?: string;
  linked: boolean;
  nonce: string;
  sid: string;
  devices: { id: string; used: number }[];
  sessions: { id: string; userAgent: string }[];
  events: { label: string; created: number }[];
};
const params = new URLSearchParams(location.search);
const challenge = params.get("code_challenge"),
  state = params.get("state");
const pocket =
  params.get("client_id") === "pocket" &&
  params.get("code_challenge_method") === "S256" &&
  challenge?.match(/^[-\w]{43}$/) &&
  state?.match(/^[-\w]{32,128}$/);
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
  "最近活动",
];
const icons = [LayoutGrid, User, ShieldCheck, Monitor, LayoutGrid, History];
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
  useEffect(() => {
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
  return (
    <div ref={ref} className="google">
      {info.google ? "正在加载 Google 登录…" : "Google 登录尚未配置"}
    </div>
  );
}
function App() {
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
  async function run(fn: () => Promise<void>) {
    if (pending) return;
    busy(true);
    warn("");
    note("");
    try {
      await fn();
    } catch (e) {
      warn(e instanceof Error ? e.message : "请求失败");
    } finally {
      busy(false);
    }
  }
  async function reload() {
    const data = await call<State>("status");
    set(data);
    rename(data.user?.name ?? "");
    mail(data.user?.email ?? "");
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
          await call("google", { token });
          await reload();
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
      <i />
      Luma Account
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
    <form className="grid"
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          if (mode === "password")
            await api("login", { email, password: pass });
          else if (mode === "otp") await call("otp", { email, invite, otp });
          else {
            await call("send", { email, invite });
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
          {google}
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
      <Button disabled={pending} type="submit">
        {mode === "password"
          ? "登录"
          : mode === "otp"
            ? "验证并继续"
            : "获取验证码"}
      </Button>
      {mode !== "mail" ? (
        <Button variant="link" onClick={() => change("mail")}>
          返回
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
  if (!user)
    return (
      <>
        {brand}
        <main className="la-card">
          <h1>登录 Luma Account</h1>
          <p>{pocket ? "继续前往 Pocket" : "管理你的 Luma 账号"}</p>
          {login}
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
                onClick={() => location.replace("/account.html")}
              >
                取消
              </Button>
              <Button
                disabled={pending}
                onClick={() =>
                  run(async () => {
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
  const panel = (i: number) => {
    const Icon = icons[i];
    return (
      <section key={i}>
        <button className="heading" onClick={() => go(i)}>
          <Icon />
          {panels[i]}
        </button>
        {i === 1 && (
          <>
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
                  await call("profile", { name });
                  await reload();
                  note("已保存");
                })
              }
            >
              保存
            </Button>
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
            {page === 2 &&
              (!user.emailVerified ? (
                login
              ) : info.linked ? (
                <Button
                  variant="outline"
                  onClick={() =>
                    run(async () => {
                      await call("unlink");
                      await reload();
                    })
                  }
                >
                  解绑 Google
                </Button>
              ) : (
                <>
                  <p>绑定与账号邮箱一致的 Google 账号</p>
                  {google}
                </>
              ))}
          </>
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
                Pocket · {date(d.used)}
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
        <nav>
          {panels.map((v, i) => {
            const Icon = icons[i];
            return (
              <Button
                key={i}
                variant="ghost"
                aria-pressed={page === i}
                onClick={() => {
                  go(i);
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
          <div className="avatar">{user.name.slice(0, 1)}</div>
          <h1>欢迎回来，{user.name}</h1>
          <p>{user.email}</p>
          <Button variant="outline" onClick={() => go(1)}>
            管理个人资料
          </Button>
          {msg}
          <div className={page ? "single" : "cards"}>
            {page ? panel(page) : [2, 3, 4, 5].map(panel)}
          </div>
        </main>
      </div>
    </>
  );
}
createRoot(document.getElementById("identity")!).render(<App />);
