import {
  createContext,
  useContext,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { RefreshCw, X } from "lucide-react";
import { Button } from "./ui/button";
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "./ui/dialog";
import { DropdownMenuItem } from "./ui/dropdown-menu";
import { locale, tr } from "./i18n";

declare const __LUMA_BUILD__: {
  version: string;
  commit: string;
  builtAt: string;
};
const { version, commit, builtAt } = __LUMA_BUILD__;

function useUpdates(blocked: boolean) {
  const [about, openAbout] = useState(false);
  const [available, show] = useState(false);
  const [compact, minimize] = useState(false);
  const [updating, setUpdating] = useState(false);
  const waiting = useRef<ServiceWorker | null>(null);
  const requested = useRef(false);
  const blockedNow = useRef(blocked);
  useLayoutEffect(() => {
    blockedNow.current = blocked;
  }, [blocked]);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const sw = navigator.serviceWorker;
    let current = sw.controller;
    let registration: ServiceWorkerRegistration | undefined;
    let installing: ServiceWorker | null = null;
    let closed = false;
    let lastCheck = Date.now();

    function changed() {
      const prior = current;
      current = sw.controller;
      // The initial install also claims open pages.
      if (!prior || !current || prior === current) return;
      waiting.current = null;
      show(true);
      if (requested.current && !blockedNow.current) location.reload();
      requested.current = false;
      setUpdating(false);
    }
    function checkWaiting() {
      if (registration?.waiting && sw.controller) {
        waiting.current = registration.waiting;
        minimize(false);
        show(true);
      }
    }
    function watch() {
      installing?.removeEventListener("statechange", checkWaiting);
      installing = registration?.installing ?? null;
      installing?.addEventListener("statechange", checkWaiting);
      checkWaiting();
    }
    function check() {
      if (
        !registration ||
        document.hidden ||
        !navigator.onLine ||
        registration.installing ||
        Date.now() - lastCheck < 60000
      )
        return;
      lastCheck = Date.now();
      void registration.update().catch(() => {});
    }
    sw.addEventListener("controllerchange", changed);
    void sw.ready.then((reg) => {
      if (closed) return;
      registration = reg;
      reg.addEventListener("updatefound", watch);
      watch();
    });
    const timer = window.setInterval(check, 30 * 60 * 1000);
    window.addEventListener("focus", check);
    window.addEventListener("online", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      closed = true;
      clearInterval(timer);
      sw.removeEventListener("controllerchange", changed);
      registration?.removeEventListener("updatefound", watch);
      installing?.removeEventListener("statechange", checkWaiting);
      window.removeEventListener("focus", check);
      window.removeEventListener("online", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);

  useEffect(() => {
    if (!updating) return;
    const timer = window.setTimeout(() => {
      requested.current = false;
      setUpdating(false);
    }, 10000);
    return () => clearTimeout(timer);
  }, [updating]);

  function refresh() {
    if (blocked || requested.current) return;
    if (!waiting.current || waiting.current.state === "activated") {
      location.reload();
      return;
    }
    requested.current = true;
    setUpdating(true);
    waiting.current.postMessage({ type: "SKIP_WAITING" });
  }

  return {
    available,
    blocked,
    updating,
    refresh,
    compact,
    minimize,
    about,
    openAbout,
  };
}

type Updates = ReturnType<typeof useUpdates>;
const UpdateContext = createContext<Updates | null>(null);

export function UpdateProvider({
  blocked,
  children,
}: {
  blocked: boolean;
  children: ReactNode;
}) {
  const updates = useUpdates(blocked);
  return (
    <UpdateContext.Provider value={updates}>
      {children}
      {updates.available && <UpdateNotice {...updates} />}
      <Dialog open={updates.about} onOpenChange={updates.openAbout}>
        <AboutContent />
      </Dialog>
    </UpdateContext.Provider>
  );
}

export function VersionEntry({ menu = false }: { menu?: boolean }) {
  const { available, openAbout } = useContext(UpdateContext)!;
  const label = (
    <>
      Luma v{version}
      {available && (
        <span className="size-2 rounded-full bg-[var(--blue)]">
          <span className="sr-only">{tr("发现新版本")}</span>
        </span>
      )}
      {commit && (
        <span className="ml-auto font-mono text-xs text-muted-foreground">
          {commit.slice(0, 7)}
        </span>
      )}
    </>
  );
  if (menu)
    return (
      <DropdownMenuItem
        className="text-xs text-muted-foreground"
        onClick={() => openAbout(true)}
      >
        {label}
      </DropdownMenuItem>
    );
  return (
    <Dialog>
      <DialogTrigger
        render={
          <Button
            variant="ghost"
            className="my-2 justify-start px-2 text-xs text-muted-foreground"
          />
        }
      >
        {label}
      </DialogTrigger>
      <AboutContent />
    </Dialog>
  );
}

function AboutContent() {
  const { available, blocked, updating, refresh } = useContext(UpdateContext)!;
  const [status, setStatus] = useState("");
  const checking = status === "正在检查…";
  async function check() {
    if (!navigator.onLine) return setStatus("请联网后再检查更新");
    setStatus("正在检查…");
    try {
      const reg = await navigator.serviceWorker?.getRegistration();
      if (!reg || !navigator.serviceWorker.controller)
        return setStatus("当前环境暂不支持检查更新");
      if (!reg.installing && !reg.waiting) await reg.update();
      setStatus(
        reg.installing || reg.waiting ? "正在准备更新…" : "已是最新版本",
      );
    } catch {
      setStatus("检查失败，请稍后重试");
    }
  }
  return (
    <DialogContent className="studio update-panel sm:max-w-lg max-h-[90dvh] overflow-auto">
      <div className="grid gap-1 update-meta">
        <DialogTitle>{tr("关于 Luma")}</DialogTitle>
        <DialogDescription>
          v{version}{" "}
          {commit && <span title={commit}>· {commit.slice(0, 7)}</span>}
        </DialogDescription>
      </div>
      <div className="text-xs text-muted-foreground">
        {tr(import.meta.env.DEV ? "开发服务启动时间" : "构建时间")} ·{" "}
        <time dateTime={builtAt}>
          {new Date(builtAt).toLocaleString(locale)}
        </time>
      </div>
      <section className="grid gap-2 border-y border-border py-3">
        <strong>{tr("本次更新")}</strong>
        <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
          <li>{tr("修复分享页底图加载问题，点击地图后可用滚轮缩放。")}</li>
          <li>{tr("地图菜单支持导出地点，MCP 可将原表嵌入笔记。")}</li>
        </ul>
      </section>
      <div className="flex items-center justify-between gap-2">
        <span role="status" className="text-xs text-muted-foreground">
          {available
            ? tr(blocked ? "发现新版本，保存后可刷新" : "发现新版本")
            : status && tr(status)}
        </span>
        {available ? (
          <Button disabled={blocked || updating} onClick={refresh}>
            {tr(updating ? "正在刷新…" : "刷新更新")}
          </Button>
        ) : (
          <Button variant="outline" disabled={checking} onClick={check}>
            <RefreshCw className={checking ? "animate-spin" : ""} />
            {tr("检查更新")}
          </Button>
        )}
      </div>
    </DialogContent>
  );
}

function UpdateNotice({
  compact,
  updating,
  blocked,
  refresh,
  minimize,
}: Updates) {
  const label = tr(
    compact
      ? "发现新版本"
      : updating
        ? "正在刷新…"
        : blocked
          ? "发现新版本，保存后可刷新"
          : "发现新版本，点击刷新",
  );
  return (
    <div
      aria-live="polite"
      className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] right-4 z-40 flex items-center rounded-xl border border-border bg-popover p-1 text-popover-foreground shadow-lg md:bottom-5 md:right-5"
    >
      <Button
        size={compact ? "icon-sm" : "sm"}
        variant="ghost"
        title={label}
        aria-label={label}
        disabled={!compact && (blocked || updating)}
        onClick={compact ? () => minimize(false) : refresh}
      >
        <RefreshCw
          className={updating ? "animate-spin" : "text-[var(--blue)]"}
        />
        {!compact && label}
      </Button>
      {!compact && !updating && (
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={tr("收起更新提示")}
          onClick={() => minimize(true)}
        >
          <X />
        </Button>
      )}
    </div>
  );
}
