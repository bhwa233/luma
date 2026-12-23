import { useEffect, useState } from "react";
import { Copy, Eye, Info } from "lucide-react";
import { tr } from "./i18n";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Switch } from "./ui/switch";
import { api } from "./sync";
import type { MapOptions } from "@luma/contracts";

type State = {
  slug?: string;
  download: boolean;
  maps?: Record<string, MapOptions>;
  summary?: { title: string; count: number; map: boolean }[];
};
export function NoteShare({
  id,
  revision,
  synced,
}: {
  id: string;
  revision: number;
  synced: boolean;
}) {
  const path = "shares/" + id;
  const [state, set] = useState<State>();
  const [busy, saving] = useState(false);
  const [message, report] = useState("");
  useEffect(() => {
    let active = true;
    api<State>(path + "?summary=1")
      .then((value) => {
        if (active) set(value);
      })
      .catch(() => {
        if (active) report(tr("读取分享设置失败，请重新打开"));
      });
    return () => {
      active = false;
    };
  }, [path]);
  const url = state?.slug ? location.origin + "/s/" + state.slug : "";
  async function update(enabled: boolean, download = false) {
    if (!state || busy) return;
    saving(true);
    report("");
    try {
      if (enabled) {
        const { slug } = await api<{ slug: string }>(path, "POST", {
          revision,
          download,
          maps: state.maps,
        });
        set({ ...state, slug, download });
      } else {
        await api(path, "DELETE");
        set({ ...state, slug: undefined, download: false });
        report(tr("分享已撤销"));
      }
    } catch {
      report(tr("未能更新分享设置，请重新打开后重试"));
    } finally {
      saving(false);
    }
  }
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 text-sm">
      <div className="flex items-center justify-between gap-3">
        <div>
          <strong>{tr("公开分享整篇笔记")}</strong>
          <p className="text-xs text-muted-foreground">
            {tr(!synced && !url ? "等待同步" : "持有链接的任何人均可查看")}
          </p>
        </div>
        <Switch
          aria-label={tr("公开分享整篇笔记")}
          checked={!!url}
          disabled={!state || busy || (!url && !synced)}
          onCheckedChange={(enabled) => update(enabled)}
        />
      </div>
      {url && (
        <div className="flex items-center gap-2">
          <Input
            aria-label={tr("只读链接")}
            value={url}
            readOnly
            onFocus={(e) => e.target.select()}
          />
          <Button
            variant="outline"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(url);
                report(tr("已复制"));
              } catch {
                report(tr("复制失败"));
              }
            }}
          >
            <Copy />
            {tr("复制链接")}
          </Button>
        </div>
      )}
      <div className="flex gap-2 rounded-lg border border-border bg-muted/30 p-3 text-xs leading-relaxed text-muted-foreground">
        <Info className="mt-0.5 size-4 shrink-0 text-[var(--blue)]" />
        <div className="grid min-w-0 gap-2">
          <p>
            {tr(
              "当前及后续嵌入的地图和表格随笔记一起分享。关闭分享后，原链接立即失效。",
            )}
          </p>
          {state?.summary?.map((s, i) => (
            <div className="break-words font-medium text-foreground" key={i}>
              {s.title} · {s.count} {tr(s.map ? "个地点" : "条记录")}
            </div>
          ))}
          <p>
            {tr(
              "地图包含坐标。表格仅展示当前视图中可公开的可见字段和筛选后的记录，随原表更新。",
            )}
          </p>
        </div>
      </div>
      <div className="flex items-center justify-between gap-3">
        <div>
          {tr("允许访客下载数据")}
          <p className="text-xs text-muted-foreground">
            {tr("关闭下载后，访客仍可复制可见内容。")}
          </p>
        </div>
        <Switch
          aria-label={tr("允许访客下载数据")}
          checked={state?.download ?? false}
          disabled={!url || busy || !synced}
          onCheckedChange={(v) => update(true, v)}
        />
      </div>
      {message && <small role="status">{message}</small>}
      {url && (
        <div className="flex justify-end border-t border-border pt-3">
          <Button
            variant="outline"
            onClick={() => window.open(url, "_blank", "noopener,noreferrer")}
          >
            <Eye />
            {tr("访客预览")}
          </Button>
        </div>
      )}
    </div>
  );
}
