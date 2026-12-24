import { useState, useEffect } from "react";
import { api } from "./sync";
import { Button } from "./ui/button";
import { Switch } from "./ui/switch";
import { tr } from "./i18n";

type Settings = { key?: string; push: boolean; mail: boolean; email: boolean };
export default function Channels() {
  const [settings, set] = useState<Settings>(),
    [busy, wait] = useState(false),
    [error, warn] = useState(false);
  const supported = "serviceWorker" in navigator && "PushManager" in window;
  const device = async () =>
    supported
      ? (
          await navigator.serviceWorker.getRegistration()
        )?.pushManager.getSubscription()
      : undefined;
  async function send(data: object) {
    set(await api<Settings>("notifications", "POST", data));
  }
  async function load() {
    await send({ action: "status", endpoint: (await device())?.endpoint });
  }
  useEffect(() => {
    load().catch(() => warn(true));
  }, []);
  async function toggle(push: boolean) {
    if (!settings) return;
    wait(true);
    warn(false);
    try {
      if (!push) {
        await send({ action: "email", enabled: !settings.email });
        await load();
      } else if (settings.push) {
        const sub = await device();
        if (sub) {
          await send({ action: "remove", endpoint: sub.endpoint });
          await sub.unsubscribe();
        }
        await load();
      } else {
        if ((await Notification.requestPermission()) !== "granted")
          throw Error();
        const reg = await navigator.serviceWorker.getRegistration();
        if (!reg?.active) throw Error();
        const subscription = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: settings.key,
        });
        await send({ action: "subscribe", subscription });
      }
    } catch {
      warn(true);
    } finally {
      wait(false);
    }
  }
  return (
    <div className="channel-settings flex gap-2 flex-wrap mb-2">
      {settings?.key && supported && (
        <label>
          {tr("本机推送")}
          <Switch
            checked={settings.push}
            disabled={busy}
            onCheckedChange={() => toggle(true)}
          />
        </label>
      )}
      {settings?.mail && (
        <label>
          {tr("邮件提醒")}
          <Switch
            checked={settings.email}
            disabled={busy}
            onCheckedChange={() => toggle(false)}
          />
        </label>
      )}
      {error && (
        <small role="alert">
          {tr("通知设置失败，请检查网络和设备权限")}
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => {
              wait(true);
              load()
                .then(() => warn(false))
                .catch(() => warn(true))
                .finally(() => wait(false));
            }}
          >
            {tr("重新加载")}
          </Button>
        </small>
      )}
    </div>
  );
}
