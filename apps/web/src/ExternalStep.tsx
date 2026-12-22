import { ArrowRight, Plus, X, Check } from "lucide-react";
import { useConsent } from "./AIConsent";
import { Workspace } from "./References";
import { reasonText } from "./flowText";
import { useContext, useEffect, useState } from "react";
import {
  type Step,
  type Resource,
  initialFields,
  cellText,
} from "@luma/contracts";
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
  const { items } = useContext(Workspace);
  const { confirm, dialog } = useConsent();
  const [preview, show] = useState<{
    values?: { path: string; value: string }[];
    error?: string;
  }>();
  const [busy, wait] = useState(false);
  const [record, choose] = useState("");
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
    links = cols.filter((f) => ["text", "note"].includes(f.type) && !f.system);
  const row = source.rows.find((r) => r.id === record) ?? source.rows[0];
  const tables = items.filter(
    (r) => r.kind === "table" && r.id !== source.id && !r.detailOf,
  );
  const h = action.snapshot;
  const dest = tables.find((t) => t.id === h?.table);
  const targets = dest ? writable(dest).filter((f) => f.type !== "button") : [];
  const dates = targets.filter((f) => f.type === "date");
  const snapshot = (v: Partial<NonNullable<Step["snapshot"]>>) =>
    change({ snapshot: { ...h!, ...v } });
  const x = action.external!,
    ai = action.kind === "ai",
    service = services.find((s) => s.id === x.connection);
  const options = (fields: typeof cols) =>
    fields.map((f) => ({ value: f.id, label: f.title }));
  const patch = (v: Partial<typeof x>) => change({ external: { ...x, ...v } });
  async function testRequest() {
    if (!row || !service || service.method !== "GET") return;
    const params = Object.fromEntries(
      x.inputs.map((i) => [
        i.key,
        cellText(
          inputs.find((f) => f.id === i.field)!,
          row.cells[i.field] ?? "",
        ),
      ]),
    );
    if (
      !(await confirm(
        tr("测试将发送选中记录的参数，不会写入表格。"),
        JSON.stringify({ connection: service.id, params }),
      ))
    )
      return;
    wait(true);
    try {
      show(
        await api("ai/preview-http", "POST", {
          connection: service.id,
          params,
        }),
      );
    } catch {
      show({ error: "request" });
    } finally {
      wait(false);
    }
  }
  return (
    <div className="flow-external grid gap-2 min-w-0">
      {dialog}
      <small>
        {tr("仅手动或定时，每批最多 20 行。模拟不外发，发布后由云端执行。")}
      </small>
      {!ai &&
        (services.length ? (
          <Picker
            label={tr("HTTP 连接")}
            value={x.connection ?? ""}
            options={[
              { value: "", label: tr("HTTP 连接") },
              ...services.map((s) => ({
                value: s.id,
                label: s.method + " · " + s.id,
              })),
            ]}
            change={(connection) => {
              show(undefined);
              patch({ connection });
            }}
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
        {tr("输入参数")}
        {service?.params.length ? " · " + service.params.join(", ") : ""}
      </b>
      {x.inputs.map((p, i) => {
        const setInput = (v: Partial<typeof p>) => {
          show(undefined);
          patch({
            inputs: x.inputs.map((old, j) => (i === j ? { ...p, ...v } : old)),
          });
        };
        return (
          <div className="flow-mapping" key={i}>
            <Input
              aria-label={tr("参数名")}
              value={p.key}
              onChange={(e) => setInput({ key: e.target.value })}
            />
            <ArrowRight size={14} />
            <Picker
              label={tr("来源字段")}
              value={p.field}
              options={options(inputs)}
              change={(field) => setInput({ field })}
            />
            <Button
              size="icon-sm"
              aria-label={tr("移除参数")}
              variant="ghost"
              disabled={x.inputs.length === 1}
              onClick={() => patch({ inputs: x.inputs.filter((a) => a !== p) })}
            >
              <X />
            </Button>
          </div>
        );
      })}
      <Button
        variant="ghost"
        size="sm"
        disabled={x.inputs.length >= 10 || !inputs.length}
        onClick={() =>
          patch({ inputs: [...x.inputs, { key: "", field: inputs[0].id }] })
        }
      >
        <Plus />
        {tr("添加参数")}
      </Button>
      {!ai && (
        <>
          {service?.method === "GET" && (
            <>
              <div className="flex gap-2">
                <Picker
                  label={tr("测试记录")}
                  value={row?.id ?? ""}
                  options={source.rows.map((r, i) => ({
                    value: r.id,
                    label:
                      i +
                      1 +
                      " · " +
                      (r.cells[x.inputs[0]?.field] ?? r.id).slice(0, 50),
                  }))}
                  change={(v) => {
                    choose(v);
                    show(undefined);
                  }}
                />
                <Button
                  variant="outline"
                  disabled={
                    busy ||
                    !row ||
                    x.inputs.some(
                      (i) =>
                        !service.params.includes(i.key) ||
                        !inputs.some((f) => f.id === i.field),
                    )
                  }
                  onClick={testRequest}
                >
                  {tr(busy ? "测试中…" : "测试请求")}
                </Button>
              </div>
              {preview?.error && (
                <small role="alert">{reasonText(preview.error)}</small>
              )}
              {preview?.values && (
                <div className="rounded-lg border border-border p-2 grid min-w-0 gap-1 max-h-52 overflow-auto">
                  <small>{tr("点击响应字段添加映射")}</small>
                  {preview.values.map((v) => (
                    <Button
                      key={v.path}
                      size="sm"
                      variant="ghost"
                      className="min-w-0 justify-between"
                      disabled={x.outputs.length >= 4 || !outputs.length}
                      onClick={() => {
                        const available = outputs.filter(
                          (f) => !x.outputs.some((o) => o.field === f.id),
                        );
                        const target =
                          available.find((f) => f.id === v.path.slice(2)) ??
                          available.find(
                            (f) =>
                              f.type ===
                              (Number.isFinite(Number(v.value))
                                ? "number"
                                : "text"),
                          ) ??
                          available[0] ??
                          outputs[0];
                        patch({
                          outputs: [
                            ...x.outputs,
                            { path: v.path, field: target.id },
                          ],
                        });
                      }}
                    >
                      <code className="truncate">{v.path}</code>
                      <span className="truncate text-muted-foreground">
                        {v.value}
                      </span>
                    </Button>
                  ))}
                </div>
              )}
            </>
          )}
          <b>{tr("响应路径与目标字段")}</b>
          {x.outputs.map((o, i) => {
            const setOutput = (v: Partial<typeof o>) =>
              patch({
                outputs: x.outputs.map((old, j) =>
                  i === j ? { ...o, ...v } : old,
                ),
              });
            return (
              <div className="flow-mapping" key={i}>
                <Input
                  aria-label={tr("响应路径")}
                  value={o.path}
                  onChange={(e) => setOutput({ path: e.target.value })}
                />
                <ArrowRight size={14} />
                <Picker
                  label={tr("目标字段")}
                  value={o.field}
                  options={options(outputs)}
                  change={(field) => setOutput({ field })}
                />
                <Button
                  size="icon-sm"
                  aria-label={tr("移除映射")}
                  variant="ghost"
                  onClick={() =>
                    patch({ outputs: x.outputs.filter((a) => a !== o) })
                  }
                >
                  <X />
                </Button>
              </div>
            );
          })}
          <Button
            variant="ghost"
            size="sm"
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
            <Plus />
            {tr("添加映射")}
          </Button>
          <Button
            variant={x.summary ? "secondary" : "ghost"}
            aria-pressed={!!x.summary}
            onClick={() =>
              patch({
                summary: x.summary ? undefined : { path: "$", field: "" },
              })
            }
          >
            {x.summary ? <Check /> : <Plus />}
            {tr("AI 总结")}
          </Button>
        </>
      )}
      {x.summary && (
        <>
          {!links.length ? (
            <small>{tr("请创建文本或关联笔记字段")}</small>
          ) : (
            <Picker
              label={tr("摘要写入字段")}
              value={x.summary.field}
              options={[
                { value: "", label: tr("摘要写入字段") },
                ...links.map((f) => ({
                  value: f.id,
                  label:
                    f.title +
                    " · " +
                    tr(f.type === "text" ? "文本" : "关联笔记"),
                })),
              ]}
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
      <Button
        variant={h ? "secondary" : "ghost"}
        aria-pressed={!!h}
        onClick={() =>
          change({
            snapshot: h ? undefined : { table: "", date: "", fields: [] },
          })
        }
      >
        {h ? <Check /> : <Plus />}
        {tr("每日快照")}
      </Button>
      {h && (
        <>
          <small>
            {tr("按来源记录和本地日期写入另一张表，同日重跑更新原快照。")}
          </small>
          {!tables.length && <small>{tr("请先创建含日期字段的历史表")}</small>}
          <div className="grid gap-2 sm:grid-cols-2">
            <Picker
              label={tr("历史表")}
              value={h.table}
              options={[
                { value: "", label: tr("历史表") },
                ...tables.map((t) => ({ value: t.id, label: t.title })),
              ]}
              change={(table) => snapshot({ table, date: "", fields: [] })}
            />
            <Picker
              label={tr("快照日期")}
              value={h.date}
              options={[
                { value: "", label: tr("快照日期") },
                ...options(dates),
              ]}
              change={(date) => snapshot({ date })}
            />
          </div>
          {dest && !dates.length && <small>{tr("请先添加日期字段")}</small>}
          {h.fields.map((m, i) => {
            const map = (v: Partial<typeof m>) =>
              snapshot({
                fields: h.fields.map((x, j) => (i === j ? { ...x, ...v } : x)),
              });
            return (
              <div className="flow-mapping" key={i}>
                <Picker
                  label={tr("来源字段")}
                  value={m.from}
                  options={options(inputs)}
                  change={(from) => map({ from })}
                />
                <ArrowRight size={14} />
                <Picker
                  label={tr("快照字段")}
                  value={m.to}
                  options={options(targets.filter((t) => t.id !== h.date))}
                  change={(to) => map({ to })}
                />
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={tr("移除映射")}
                  onClick={() =>
                    snapshot({ fields: h.fields.filter((x) => x !== m) })
                  }
                >
                  <X />
                </Button>
              </div>
            );
          })}
          <Button
            variant="ghost"
            size="sm"
            disabled={
              !dest ||
              !h.date ||
              !inputs.length ||
              h.fields.length >= 16 ||
              targets.length <= h.fields.length + 1
            }
            onClick={() => {
              const target = targets.find(
                (t) => t.id !== h.date && !h.fields.some((m) => m.to === t.id),
              );
              if (target)
                snapshot({
                  fields: [
                    ...h.fields,
                    {
                      from: (
                        inputs.find((f) => f.title === target.title) ??
                        inputs[0]
                      ).id,
                      to: target.id,
                    },
                  ],
                });
            }}
          >
            <Plus />
            {tr("添加快照字段")}
          </Button>
        </>
      )}
    </div>
  );
}
