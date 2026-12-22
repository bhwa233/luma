import { useEffect, useRef, useState } from "react";
import { tr } from "./i18n";

// Keep persistence, unload warnings and sync controls on the actual state.
// Short writes stay quiet. Once visible, progress spans a burst of updates.
export function useSaveStatus(
  pending: boolean,
  cloud: string,
  failed: boolean,
) {
  const local = tr("已保存到本地"),
    synced = tr("已同步");
  const issue = failed
    ? tr("保存异常")
    : cloud && ![synced, tr("等待同步"), tr("同步中…")].includes(cloud)
      ? cloud
      : "";
  const active = pending || cloud === tr("等待同步") || cloud === tr("同步中…");
  const connected = !!cloud;
  const stable = cloud ? synced : local;
  const progress = cloud ? tr("同步中…") : tr("保存中…");
  const [shown, setShown] = useState(cloud || local);
  const since = useRef(0);
  useEffect(() => {
    if (issue) {
      since.current = 0;
      setShown(issue);
      return;
    }
    if (active) {
      if (shown === progress) return;
      const timer = setTimeout(
        () => {
          since.current = performance.now();
          setShown(progress);
        },
        connected ? 500 : 220,
      );
      return () => clearTimeout(timer);
    }
    if (shown === stable) return;
    const remaining = since.current
      ? 400 - (performance.now() - since.current)
      : 0;
    if (remaining <= 0) {
      setShown(stable);
      return;
    }
    const timer = setTimeout(() => setShown(stable), remaining);
    return () => clearTimeout(timer);
  }, [issue, active, connected, progress, stable, shown]);
  return {
    text: issue || shown,
    tone: issue
      ? "warning"
      : shown === progress || shown === tr("等待同步")
        ? "busy"
        : "saved",
  };
}
