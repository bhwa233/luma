import { useEffect, useState, useMemo } from "react";
import {
  CloudCheck,
  CloudOff,
  CloudAlert,
  RefreshCw,
  HardDrive,
  WifiOff,
  ChevronDown,
  Ellipsis,
  History,
  Zap,
} from "lucide-react";
import { profile, online } from "./spaces";
import { tr, locale } from "./i18n";
import { Button } from "./ui/button";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "./ui/dropdown-menu";
import type { Resource } from "@luma/contracts";

export function useConnection(
  cloud: string,
  pending: boolean,
  failed: boolean,
) {
  const [connected, set] = useState(navigator.onLine);
  useEffect(() => {
    const change = () => set(navigator.onLine);
    window.addEventListener("online", change);
    window.addEventListener("offline", change);
    return () => {
      window.removeEventListener("online", change);
      window.removeEventListener("offline", change);
    };
  }, []);
  const expired = cloud === tr("请重新登录"),
    offlineCopy = !!profile && !online;
  const network = tr(connected ? "在线" : "离线");
  const name = tr(
    !profile ? "本地工作区" : offlineCopy ? "离线副本" : "个人工作区",
  );
  const auth = tr(expired ? "登录失效" : !online ? "未登录" : "已登录");
  const busy = cloud === tr("同步中…") || cloud === tr("等待同步");
  const trouble = online && !busy && cloud !== tr("已同步");
  const sync = failed
    ? tr("保存异常")
    : expired
      ? tr("同步暂停")
      : pending
        ? tr("保存中…")
        : !online
          ? tr("仅本机")
          : !connected
            ? tr("待同步")
            : trouble
              ? tr("同步异常")
              : cloud;
  const tone =
    failed || expired
      ? "error"
      : !online
        ? "local"
        : !connected || trouble
          ? "warning"
          : busy || pending
            ? "busy"
            : "ok";
  const Icon =
    failed || expired
      ? CloudAlert
      : !connected
        ? WifiOff
        : !online
          ? HardDrive
          : trouble
            ? CloudOff
            : busy || pending
              ? RefreshCw
              : CloudCheck;
  return {
    connected,
    name,
    auth,
    network,
    sync,
    tone,
    Icon,
    expired,
    busy,
    issue:
      trouble && !expired && connected
        ? cloud === tr("离线 · 等待重试")
          ? tr("无法连接同步服务，正在重试")
          : cloud
        : "",
  };
}
type Info = ReturnType<typeof useConnection>;
export function AccountSummary({ info: s }: { info: Info }) {
  return (
    <>
      <span className="account-label" data-state={s.tone}>
        <strong>
          <span className="account-name">{s.name}</span>
          <em>{s.auth}</em>
        </strong>
        <span className="account-line">
          <s.Icon />
          {s.network} · {s.sync}
        </span>
      </span>
      <ChevronDown className="size-3.5 text-muted-foreground" />
    </>
  );
}
export function ConnectionDetails({
  info: s,
  last,
  sync,
}: {
  info: Info;
  last: number;
  sync: () => void;
}) {
  return (
    <>
      <div className="account-details" data-state={s.tone}>
        {profile && (
          <div className="account-user">
            <b>{profile.name}</b>
            <div>{profile.email}</div>
          </div>
        )}
        <p>
          {tr("当前空间")}
          <b>{s.name}</b>
        </p>
        <p>
          {tr("账号状态")}
          <b>{s.auth}</b>
        </p>
        <p>
          {tr("网络")}
          <b>{s.network}</b>
        </p>
        <p>
          {tr("云端同步")}
          <b className="connection">{s.sync}</b>
        </p>
        {profile && last > 0 && (
          <p>
            {tr("最近同步")}
            <time dateTime={new Date(last).toISOString()}>
              {new Date(last).toLocaleString(locale, {
                month: "numeric",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </time>
          </p>
        )}
        {s.issue && <small>{s.issue}</small>}
        {s.expired && <small>{tr("请重新登录以恢复同步")}</small>}
      </div>
      {online && !s.expired && (
        <DropdownMenuItem
          disabled={!s.connected || s.busy || s.tone === "error"}
          onClick={sync}
        >
          <RefreshCw />
          {tr("立即同步")}
        </DropdownMenuItem>
      )}
    </>
  );
}
export function WorkspaceTools({
  mini,
  pages,
  active,
  activity,
  automation,
}: {
  mini: boolean;
  pages: Resource[];
  active: boolean;
  activity: () => void;
  automation: () => void;
}) {
  const count = useMemo(
    () =>
      pages.reduce((total, p) => {
        if (!p.workflowRuns?.length) return total;
        const latest = new Map<
          string,
          NonNullable<Resource["workflowRuns"]>[number]
        >();
        for (const r of p.workflowRuns)
          if (!latest.has(r.flow) || latest.get(r.flow)!.at < r.at)
            latest.set(r.flow, r);
        return (
          total +
          [...latest.values()].filter(
            (r) =>
              r.error && p.workflows?.some((f) => f.id === r.flow && f.enabled),
          ).length
        );
      }, 0),
    [pages],
  );
  const badge = count > 0 && (
    <span className="tool-alert" title={tr("最近运行失败的自动化")}>
      {count}
    </span>
  );
  if (!mini)
    return (
      <>
        <Button
          variant="plain"
          className="nav rail-history"
          aria-pressed={active}
          title={tr("AI 变更记录")}
          aria-label={tr("AI 变更记录")}
          onClick={activity}
        >
          <History style={{color:"#9b76e6"}} />
          {tr("AI 记录")}
        </Button>
        <Button
          variant="plain"
          className="nav"
          aria-label={tr("工作区自动化")}
          title={tr("工作区自动化")}
          onClick={automation}
        >
          <Zap style={{color:"#ce9c29"}} />
          {badge}
        </Button>
      </>
    );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="plain"
            className="nav"
            aria-label={tr("工作区工具")}
            title={tr("工作区工具")}
            aria-pressed={active}
          />
        }
      >
        <Ellipsis />
        {badge}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="right"
        align="end"
        sideOffset={12}
        className="workspace-tools-menu w-48"
      >
        <DropdownMenuItem
          aria-current={active ? "page" : undefined}
          onClick={activity}
        >
          <History style={{color:"#9b76e6"}} />
          {tr("AI 变更记录")}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={automation}>
          <Zap style={{color:"#ce9c29"}} />
          {tr("工作区自动化")}
          {badge}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
