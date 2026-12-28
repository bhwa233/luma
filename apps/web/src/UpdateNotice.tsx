import {
  createContext,
  useContext,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { RefreshCw } from "lucide-react";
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

// Only use a worker which has already finished installing. Don't wait for
// the network or a new download before opening an offline workspace.
export async function activateOnOpen() {
  const sw = navigator.serviceWorker;
  if (!sw?.controller) return false;
  if (
    window.lumaInitialController &&
    window.lumaInitialController !== sw.controller
  )
    return true;
  const prior = sw.controller;
  return new Promise<boolean>((resolve) => {
    let done = false;
    function finish(changed: boolean) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      sw.removeEventListener("controllerchange", check);
      resolve(changed);
    }
    function check() {
      if (sw.controller && sw.controller !== prior) finish(true);
    }
    const timer = setTimeout(() => finish(false), 3000);
    sw.addEventListener("controllerchange", check);
    sw.getRegistration()
      .then((registration) => {
        if (done) return;
        const worker = registration?.waiting;
        if (worker?.state === "installed")
          worker.postMessage({ type: "SKIP_WAITING" });
        else if (registration?.active?.state !== "activating") finish(false);
      })
      .catch(() => finish(false));
  });
}

const idleMs = 30_000;
function useUpdates(blocked: boolean, writing: () => boolean) {
  const [about, openAbout] = useState(false);
  const [available, show] = useState(false);
  const idleSince = useRef(Date.now());
  const composing = useRef(false);
  const manualRefresh = useRef(false);
  const isWriting = useRef(writing);
  isWriting.current = writing;
  function safe() {
    return (
      !blockedNow.current &&
      !isWriting.current() &&
      window.dispatchEvent(
        new Event("luma-before-update", { cancelable: true }),
      )
    );
  }
  function idle() {
    return (
      !document.hidden &&
      !composing.current &&
      Date.now() - idleSince.current >= idleMs &&
      !document.activeElement?.matches(
        'input, textarea, select, [contenteditable="true"], [role="textbox"]',
      ) &&
      !document.querySelector(
        '[role="dialog"], [role="alertdialog"], [aria-modal="true"]',
      )
    );
  }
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
      // Another tab can activate the worker. Each tab independently waits
      // until its own edits are safe, including edits begun during activation.
      if (requested.current && (manualRefresh.current || idle()) && safe()) {
        location.reload();
        return;
      }
      show(true);
      requested.current = false;
      setUpdating(false);
    }
    function inspect() {
      if (closed || !registration) return;
      const worker = registration.waiting;
      if (worker && sw.controller && worker.state === "installed") {
        clearTimeout(stalled);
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
    function activity(event: Event) {
      idleSince.current = Date.now();
      if (event.type === "compositionstart") composing.current = true;
      if (event.type === "compositionend") composing.current = false;
    }
    const events = [
      "pointerdown",
      "pointermove",
      "keydown",
      "input",
      "compositionstart",
      "compositionend",
      "paste",
      "drop",
      "scroll",
      "wheel",
    ];
    for (const event of events)
      window.addEventListener(event, activity, {
        capture: true,
        passive: true,
      });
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
      for (const event of events)
        window.removeEventListener(event, activity, true);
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

  useEffect(() => {
    if (!available || blocked || updating) return;
    const attempt = () => {
      if (idle()) refresh(false);
    };
    const timer = window.setInterval(attempt, 1000);
    document.addEventListener("visibilitychange", attempt);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", attempt);
    };
  }, [available, blocked, updating]);

  function refresh(manual = true) {
    if (requested.current || !safe()) return;
    manualRefresh.current = manual;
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
    refresh: () => refresh(),
    about,
    openAbout,
  };
}

type Updates = ReturnType<typeof useUpdates>;
const UpdateContext = createContext<Updates | null>(null);

export function UpdateProvider({
  blocked,
  writing,
  children,
}: {
  blocked: boolean;
  writing: () => boolean;
  children: ReactNode;
}) {
  const updates = useUpdates(blocked, writing);
  return (
    <UpdateContext.Provider value={updates}>
      {children}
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
          <li>{tr("已下载的更新会在重新打开或空闲时自动应用。")}</li>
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
