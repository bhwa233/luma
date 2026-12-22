import { useState, useEffect } from "react";
import type { Resource } from "@luma/contracts";
import { toolSummary, rounds, type Round } from "./ai-client";
import { Button } from "./ui/button";
import { TextDiff } from "./TextDiff";
import { tr, locale } from "./i18n";
export function AIActivity({
  items,
  automation,
}: {
  items: Resource[];
  automation: boolean;
}) {
  const [all, set] = useState<Round[]>([]),
    [id, select] = useState("");
  useEffect(() => {
    function refresh() {
      void rounds().then(set);
    }
    refresh();
    window.addEventListener("ai-history", refresh);
    return () => window.removeEventListener("ai-history", refresh);
  }, []);
  const list = automation
    ? items
        .flatMap((p) =>
          (p.workflowRuns ?? []).map((r) => ({
            id: r.id,
            at: Date.parse(r.at),
            name: r.name,
            status:
              r.error ??
              (r.changes.some((c) => c.target === "external")
                ? tr("等待执行")
                : tr("完成")),
            text: p.title + " · " + r.origin + " · v" + r.version,
            changes: r.changes.map((c) => ({
              ...c,
              label: c.field + " · " + c.row,
            })),
          })),
        )
        .sort((a, b) => b.at - a.at)
    : all
        .slice()
        .reverse()
        .map((r) => ({
          id: r.id,
          at: r.at,
          name: r.question,
          status: tr(
            {
              running: "运行中",
              done: "完成",
              stopped: "已停止",
              error: "失败",
            }[r.status],
          ),
          text: [
            r.model,
            (r.duration ?? 0) + " ms",
            ...toolSummary(r),
            r.sources.map((p) => p.title).join(" · "),
            r.message ?? r.answer,
          ].join("\n"),
          changes:
            r.proposals?.map((p) => ({
              ...p,
              label:
                p.label +
                " · " +
                tr(
                  p.state === "applied"
                    ? "已应用"
                    : p.state === "rejected"
                      ? "已拒绝"
                      : "待确认",
                ),
            })) ?? [],
        }));
  const active = list.find((r) => r.id === id) ?? list[0];
  if (!active) return <div className="p-6">{tr("暂无记录")}</div>;
  return (
    <div className="grid md:grid-cols-[1fr_320px] h-[calc(100dvh-120px)]">
      <div className="overflow-auto p-6 grid content-start gap-4 break-all">
        <h2>{active.name}</h2>
        <small>
          {active.id} · {active.status}
        </small>
        <div className="whitespace-pre-wrap">{active.text}</div>
        {active.changes.map((c, j) => (
          <div
            className="rounded-xl border border-border p-4 whitespace-pre-wrap"
            key={j}
          >
            <b>{c.label}</b>
            <div>
              <TextDiff before={c.before} after={c.after} signs />
            </div>
          </div>
        ))}
      </div>
      <div className="border-l border-border p-3 overflow-auto">
        {list.map((r) => (
          <Button
            key={r.id}
            variant={active.id === r.id ? "secondary" : "ghost"}
            className="w-full h-auto py-3 grid justify-start text-left"
            onClick={() => select(r.id)}
          >
            {r.name.slice(0, 20)}
            <small>
              {new Date(r.at).toLocaleString(locale)} · {r.status}
            </small>
          </Button>
        ))}
      </div>
    </div>
  );
}
