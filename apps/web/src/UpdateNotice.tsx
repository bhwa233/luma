import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { RefreshCw, X } from "lucide-react";
import { Button } from "./ui/button";
import { tr } from "./i18n";

export function UpdateNotice({ blocked }: { blocked: boolean }) {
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

  if (!available) return null;
  function refresh() {
    if (compact) return minimize(false);
    if (blocked || requested.current) return;
    if (!waiting.current || waiting.current.state === "activated") {
      location.reload();
      return;
    }
    requested.current = true;
    setUpdating(true);
    waiting.current.postMessage({ type: "SKIP_WAITING" });
  }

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
        onClick={refresh}
      >
        <RefreshCw className={updating ? "animate-spin" : "text-[var(--blue)]"} />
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
