import { useEffect, useState } from "react";
import { type Step, type Resource, initialFields } from "@luma/contracts";
import { writable } from "@luma/automation";
import { Picker } from "./TableControls";
import { Input } from "./ui/input";
import { Button } from "./ui/button";
import { api } from "./sync";
import { tr } from "./i18n";
export function ExternalStep({
  action,
  source,
  change,
}: {
  action: Step;
  source: Resource;
  change: (s: Partial<Step>) => void;
}) {
  const [services, set] = useState<
    { id: string; method: string; params: string[] }[]
  >([]);
  useEffect(() => {
    api<typeof services>("ai/connections")
      .then(set)
      .catch(() => set([]));
  }, []);
  if (source.kind !== "table") return null;
  const cols = source.fields ?? initialFields,
    inputs = cols.filter(
      (f) =>
        !f.system &&
        !["formula", "lookup", "attachment", "button"].includes(f.type),
    ),
    outputs = writable(source).filter((f) => f.type !== "button"),
    links = cols.filter((f) => f.type === "note" && !f.system);
  const x = action.external!,
    ai = action.kind === "ai",
    service = services.find((s) => s.id === x.connection);
  const options = (fields: typeof cols) =>
    fields.map((f) => ({ value: f.id, label: f.title }));
  const patch = (v: Partial<typeof x>) => change({ external: { ...x, ...v } });
  return (
    <div className="grid gap-2 min-w-0">
      <small>
        {tr("仅手动或定时，每批最多 20 行。模拟不外发，发布后由云端执行。")}
      </small>
      {!ai &&
        (services.length ? (
          <Picker
            label={tr("HTTP 连接")}
            value={x.connection ?? ""}
            options={services.map((s) => ({
              value: s.id,
              label: s.method + " · " + s.id,
            }))}
            change={(connection) => patch({ connection })}
          />
        ) : (
          <small>{tr("请在 Worker 配置 LUMA_HTTP_CONNECTIONS")}</small>
        ))}
      {!ai && x.connection === "bhwa-stock" && (
        <small>
          {tr(
            "股票代码使用六位文本。价格 $.price，涨跌幅（百分点）$.changePercent，名称 $.name",
          )}
        </small>
      )}
      <b>
        {tr("输入参数")} · {service?.params.join(", ")}
      </b>
      {x.inputs.map((p, i) => {
        const setInput = (v: Partial<typeof p>) =>
          patch({
            inputs: x.inputs.map((old, j) => (i === j ? { ...p, ...v } : old)),
          });
        return (
          <div className="flex gap-2" key={i}>
            <Input
              aria-label={tr("参数名")}
              value={p.key}
              onChange={(e) => setInput({ key: e.target.value })}
            />
            <Picker
              label={tr("来源字段")}
              value={p.field}
              options={options(inputs)}
              change={(field) => setInput({ field })}
            />
            <Button
              variant="ghost"
              disabled={x.inputs.length === 1}
              onClick={() => patch({ inputs: x.inputs.filter((a) => a !== p) })}
            >
              ×
            </Button>
          </div>
        );
      })}
      <Button
        variant="outline"
        disabled={x.inputs.length >= 10 || !inputs.length}
        onClick={() =>
          patch({ inputs: [...x.inputs, { key: "", field: inputs[0].id }] })
        }
      >
        {tr("添加参数")}
      </Button>
      {!ai && (
        <>
          <b>{tr("响应路径与目标字段")}</b>
          {x.outputs.map((o, i) => {
            const setOutput = (v: Partial<typeof o>) =>
              patch({
                outputs: x.outputs.map((old, j) =>
                  i === j ? { ...o, ...v } : old,
                ),
              });
            return (
              <div className="flex gap-2" key={i}>
                <Input
                  aria-label={tr("响应路径")}
                  value={o.path}
                  onChange={(e) => setOutput({ path: e.target.value })}
                />
                <Picker
                  label={tr("目标字段")}
                  value={o.field}
                  options={options(outputs)}
                  change={(field) => setOutput({ field })}
                />
                <Button
                  variant="ghost"
                  onClick={() =>
                    patch({ outputs: x.outputs.filter((a) => a !== o) })
                  }
                >
                  ×
                </Button>
              </div>
            );
          })}
          <Button
            variant="outline"
            disabled={x.outputs.length >= 4 || !outputs.length}
            onClick={() =>
              patch({
                outputs: [
                  ...x.outputs,
                  {
                    path: "$.price",
                    field: (
                      outputs.find((f) => f.type === "number") ?? outputs[0]
                    ).id,
                  },
                ],
              })
            }
          >
            {tr("添加映射")}
          </Button>
          <Button
            variant={x.summary ? "secondary" : "outline"}
            aria-pressed={!!x.summary}
            onClick={() =>
              patch({
                summary: x.summary
                  ? undefined
                  : { path: "$", field: links[0]?.id ?? "" },
              })
            }
          >
            {tr("AI 总结并关联笔记")}
          </Button>
        </>
      )}
      {x.summary && (
        <>
          {!links.length ? (
            <small>{tr("请先创建关联笔记字段")}</small>
          ) : (
            <Picker
              label={tr("关联笔记")}
              value={x.summary.field}
              options={options(links)}
              change={(field) => patch({ summary: { ...x.summary!, field } })}
            />
          )}
          {!ai && (
            <label>
              {tr("财报内容路径，PDF 使用 $")}
              <Input
                value={x.summary.path}
                onChange={(e) =>
                  patch({ summary: { ...x.summary!, path: e.target.value } })
                }
              />
            </label>
          )}
          <Input
            placeholder={tr("摘要要求")}
            value={action.value}
            onChange={(e) => change({ value: e.target.value })}
          />
          <Button
            variant="outline"
            aria-pressed={!!x.summary.notify}
            onClick={() =>
              patch({ summary: { ...x.summary!, notify: !x.summary?.notify } })
            }
          >
            {x.summary.notify ? "✓ " : ""}
            {tr("生成后通知我")}
          </Button>
        </>
      )}
    </div>
  );
}
