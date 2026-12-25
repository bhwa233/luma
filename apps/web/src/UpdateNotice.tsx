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

  const [status, setStatus] = useState("");
  const [progress, setProgress] = useState<number>();
  const manual = useRef<() => void>(() =>
    setStatus("当前环境暂不支持检查更新"),
  );
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const sw = navigator.serviceWorker;
    let current = sw.controller;
    let registration: ServiceWorkerRegistration | undefined;
    let installing: ServiceWorker | null = null;
    let closed = false;
    let checking = false;
    let lastCheck = 0;
    let stalled: number | undefined;
    function deadline() {
      clearTimeout(stalled);
      stalled = window.setTimeout(() => {
        if (!closed && !waiting.current) setStatus("更新耗时较长，仍在下载");
      }, 60000);
    }
    function changed() {
      const prior = current;
      current = sw.controller;
      if (!current || prior === current) return;
      if (!prior) {
        clearTimeout(stalled);
        setProgress(undefined);
        setStatus("已是最新版本");
        return;
      }
      clearTimeout(stalled);
      waiting.current = null;
      show(true);
      if (requested.current && !blockedNow.current) location.reload();
      requested.current = false;
      setUpdating(false);
    }
    function inspect() {
      if (closed || !registration) return;
      const worker = registration.waiting;
      if (worker && sw.controller && worker.state === "installed") {
        clearTimeout(stalled);
        if (waiting.current !== worker) minimize(false);
        waiting.current = worker;
        show(true);
        return;
      }
      if (installing?.state === "redundant") {
        installing.removeEventListener("statechange", inspect);
        installing = null;
        clearTimeout(stalled);
        setProgress(undefined);
        setStatus("更新安装失败，请检查网络和可用空间后重试");
      }
    }
    function watch() {
      const next = registration?.installing;
      if (next && next !== installing) {
        installing?.removeEventListener("statechange", inspect);
        installing = next;
        installing.addEventListener("statechange", inspect);
        setStatus("正在准备更新…");
        setProgress(undefined);
        deadline();
        installing.postMessage({ type: "LUMA_PROGRESS" });
      }
      inspect();
    }
    function track(event: MessageEvent) {
      if (
        !installing ||
        event.source !== installing ||
        event.data?.type !== "LUMA_INSTALL" ||
        installing.state !== "installing"
      )
        return;
      const { completed, total } = event.data;
      if (total > 0 && completed >= 0 && completed <= total) {
        setProgress(Math.floor((completed * 100) / total));
        setStatus("正在准备更新…");
        deadline();
      }
    }
    function attach(reg: ServiceWorkerRegistration) {
      if (registration !== reg) {
        registration?.removeEventListener("updatefound", watch);
        registration = reg;
        reg.addEventListener("updatefound", watch);
      }
      watch();
    }
    async function check(user = false) {
      if (
        closed ||
        checking ||
        (!user &&
          (document.hidden ||
            !navigator.onLine ||
            Date.now() - lastCheck < 60000))
      )
        return;
      if (!navigator.onLine) return setStatus("请联网后再检查更新");
      checking = true;
      lastCheck = Date.now();
      if (user) setStatus("正在检查…");
      try {
        const reg = await sw.getRegistration();
        if (closed) return;
        if (!reg) return setStatus("当前环境暂不支持检查更新");
        attach(reg);
        if (!reg.installing && !reg.waiting) await reg.update();
        if (closed) return;
        watch();
        if (reg.installing) {
          setStatus("正在准备更新…");
          reg.installing.postMessage({ type: "LUMA_PROGRESS" });
        } else if (!reg.waiting && user) {
          setStatus((s) => (s === "正在检查…" ? "已是最新版本" : s));
        }
      } catch {
        if (!closed) setStatus("检查失败，请稍后重试");
      } finally {
        checking = false;
      }
    }
    const automatic = () => void check();
    manual.current = () => void check(true);
    sw.addEventListener("controllerchange", changed);
    sw.addEventListener("message", track);
    void sw.ready.then((reg) => {
      if (closed) return;
      attach(reg);
      if (current) automatic();
    });
    const timer = window.setInterval(automatic, 30 * 60 * 1000);
    window.addEventListener("focus", automatic);
    window.addEventListener("online", automatic);
    document.addEventListener("visibilitychange", automatic);
    return () => {
      closed = true;
      clearTimeout(stalled);
      clearInterval(timer);
      sw.removeEventListener("controllerchange", changed);
      sw.removeEventListener("message", track);
      registration?.removeEventListener("updatefound", watch);
      installing?.removeEventListener("statechange", inspect);
      window.removeEventListener("focus", automatic);
      window.removeEventListener("online", automatic);
      document.removeEventListener("visibilitychange", automatic);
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
    status,
    progress,
    check: () => manual.current(),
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
  const { available, blocked, updating, refresh, status, progress, check } =
    useContext(UpdateContext)!;
  const checking = status === "正在检查…" || status === "正在准备更新…";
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
          <li>{tr("更新时显示下载进度，安装失败后可以重试。")}</li>
          <li>{tr("独立表格铺满页面，滚动时固定视图栏、列头和底部统计。")}</li>
        </ul>
      </section>
      <div className="flex items-center justify-between gap-2">
        <span role="status" className="text-xs text-muted-foreground">
          {available
            ? tr(blocked ? "发现新版本，保存后可刷新" : "发现新版本")
            : status && (
                <>
                  {tr(status)}
                  {checking && progress !== undefined && status !== "正在检查…"
                    ? " " + progress + "%"
                    : ""}
                </>
              )}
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
