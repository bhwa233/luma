import { profile } from "./spaces";
import { tr } from "./i18n";
import { api } from "./sync";

const key = "luma-workspace-return";
export function consumeReturn() {
  const done = sessionStorage.getItem(key) === "connected";
  if (done) sessionStorage.removeItem(key);
  return done;
}

export async function workspaceUser() {
  const status = await api<{
    user?: { id: string; name: string; email: string };
    admin?: boolean;
  }>("identity/status", "POST", {});
  if (!status.user) throw Error(tr("登录未完成，请重试"));
  if (!status.admin) throw Error(tr("此账号没有工作区权限"));
  const { id: userId, name, email } = status.user;
  if (profile && profile.userId !== userId)
    throw Error(tr("请先退出当前账号，再切换账号"));
  return { userId, name, email };
}

export function startLogin(signal: AbortSignal): Promise<boolean> {
  if (!navigator.onLine) throw Error(tr("网络离线，请联网后重试"));
  const url = new URL("/account?from=workspace", location.origin);
  const id = crypto.randomUUID();
  const desktop = !matchMedia(
    "(max-width: 900px), (pointer: coarse), (display-mode: standalone), (display-mode: fullscreen)",
  ).matches;
  if (desktop) {
    const left = Math.round(screenX + (outerWidth - 460) / 2);
    const top = Math.round(screenY + (outerHeight - 680) / 2);
    const popup = window.open(
      url.href + "&popup=" + id,
      "_blank",
      `popup,width=460,height=680,left=${left},top=${top}`,
    );
    if (popup)
      return new Promise((resolve) => {
        const finish = (ok: boolean) => {
          window.clearInterval(timer);
          window.removeEventListener("message", receive);
          signal.removeEventListener("abort", abort);
          popup.close();
          resolve(ok);
        };
        const abort = () => finish(false);
        const receive = (event: MessageEvent) => {
          if (
            event.origin === location.origin &&
            event.source === popup &&
            event.data?.workspace === id
          )
            finish(event.data.ok === true);
        };
        const timer = window.setInterval(() => {
          if (popup.closed) abort();
        }, 400);
        signal.addEventListener("abort", abort, { once: true });
        window.addEventListener("message", receive);
      });
  }
  sessionStorage.setItem(key, location.href);
  location.assign(url.href);
  return Promise.resolve(false);
}
