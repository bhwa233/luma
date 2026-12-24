import { triggers, actions, reasonText } from "./flowText";
import "./workflow.css";
import { AutomationManager, schedule } from "./AutomationManager";
import { useConsent } from "./AIConsent";
import { ExternalStep } from "./ExternalStep";
import { askAI } from "./ai-client";
import { Recycle } from "./Recycle";
import { useContext, useState, useRef, useLayoutEffect } from "react";
import {
  Clock,
  Zap,
  ChevronLeft,
  Table2,
  FileText,
  ArrowUp,
  Plus,
  ChevronRight,
  Play,
  Trash2,
  ArrowDown,
} from "lucide-react";
import {
  type Definition,
  type Flow,
  type Step,
  type FlowRun,
  type Resource,
  initialFields,
  readSheet,
} from "@luma/contracts";
import { publish, simulate, validateFlow, writable } from "@luma/automation";
import {
  inspectFormula,
  displayFormula,
  encodeFormula,
  calculate,
} from "@luma/formula";
import { Workspace } from "./References";
import { tr, locale } from "./i18n";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Picker } from "./TableControls";
const labels = (o: Record<string, string>) =>
  Object.entries(o).map(([value, k]) => ({ value, label: tr(k) }));
const options = (rs: { id: string; title: string }[]) =>
  rs.map((r) => ({ value: r.id, label: r.title || tr("未命名") }));
export function Summary({ run, items }: { run: FlowRun; items: Resource[] }) {
  return (
    <div className="grid gap-2 text-xs rounded-lg bg-muted p-3 break-words">
      <strong>
        {run.name} · {run.count} {tr("条记录")} ·{" "}
        {run.error
          ? tr("失败")
          : run.changes.some((c) => c.target === "external")
            ? tr("等待执行")
            : tr("成功")}
      </strong>
      {run.changes.some((c) => c.target === "webhook") && (
        <span>
          {tr("仅显示 Webhook 发送计划，实际投递结果请通过云端查询。")}
        </span>
      )}
      {run.error && (
        <span role="alert">
          {run.failedStep && tr("动作") + " " + run.failedStep + " · "}
          {reasonText(run.reason ?? run.error)}
          {!!run.changes.length && run.failedStep && (
            <div>{tr("已保留此前成功步骤的结果")}</div>
          )}
        </span>
      )}
      {run.changes.map((c, i) => (
        <div key={i} className="border-t border-border pt-2">
          {c.step}.{" "}
          {c.target === "webhook"
            ? "Webhook"
            : (items.find((r) => r.id === c.target)?.title ??
              tr("新资源"))}{" "}
          ·{" "}
          {c.field === "snapshot"
            ? tr("每日快照")
            : c.field === "append"
              ? tr(actions.append)
              : c.field === "note"
                ? tr(actions.note)
                : c.field}{" "}
          · {c.row.slice(0, 8)}
          <div className="mt-1 whitespace-pre-wrap">
            {c.before || "—"} → {c.after || "—"}
          </div>
        </div>
      ))}
    </div>
  );
}
export default function Flows({
  initial,
  scoped = false,
  close,
  connected = false,
}: {
  initial?: string;
  scoped?: boolean;
  close?: () => void;
  connected?: boolean;
}) {
  const { confirm, dialog } = useConsent();
  const { items, save, all: resources } = useContext(Workspace);
  const [picked, pick] = useState("");
  const [id, select] = useState(initial);
  const [active, activate] = useState(0);
  const navigation = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    navigation.current
      ?.querySelector('[aria-current="step"]')
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active]);
  const [draft, edit] = useState<Flow>();
  const [removing, remove] = useState<string>();
  const [simulation, review] = useState<{
    result: ReturnType<typeof simulate>;
    resources: Resource[];
  }>();
  const preview =
    simulation?.resources === resources ? simulation.result : undefined;
  const [selected, inspect] = useState<FlowRun>();
  const pages = items.filter((r) => r.kind === "table" || r.kind === "note");
  const source = pages.find((r) => r.id === id) ?? pages[0];
  if (!source) return <p>{tr("暂无内容")}</p>;
  const table = source.kind === "table";
  const cols = table
    ? (source.fields ?? initialFields)
    : [{ id: "title", type: "text" as const, title: tr("标题") }];
  const flows = source.workflows ?? [];
  const fields = writable(source);
  const def = draft?.draft;
  const error = def ? validateFlow(def, source, items) : "";
  const clear = () => {
    activate(0);
    edit(undefined);
    review(undefined);
    inspect(undefined);
  };
  function persist(flow: Flow, remove = false) {
    const next = remove
      ? flows.filter((f) => f.id !== flow.id)
      : flows.some((f) => f.id === flow.id)
        ? flows.map((f) => (f.id === flow.id ? flow : f))
        : [...flows, flow];
    save(
      { ...source, workflows: next },
      { op: "command", label: tr("工作流") },
    );
    pick(source.id + "/flow/" + flow.id);
    clear();
  }
  function patch(change: Partial<Definition>) {
    if (draft && def) edit({ ...draft, draft: { ...def, ...change } });
    review(undefined);
  }
  function step(i: number, change: Partial<Step>) {
    if (def)
      patch({
        actions: def.actions.map((x, j) => (j === i ? { ...x, ...change } : x)),
      });
  }
  function blank(kind: Step["kind"]): Step {
    const dest = pages.find((r) =>
      kind === "insert"
        ? r.kind === "table" && r.id !== source.id
        : r.kind === "note" && r.id !== source.id,
    );
    return {
      kind,
      ...(["http", "ai"].includes(kind)
        ? {
            external: {
              inputs: [{ key: "symbol", field: fields[0]?.id ?? "" }],
              outputs: [],
              summary:
                kind === "ai"
                  ? {
                      field:
                        fields.find(
                          (f) => f.type === "text" && f.id !== fields[0]?.id,
                        )?.id ?? "",
                      path: "$",
                    }
                  : undefined,
            },
          }
        : {}),
      resource: kind === "insert" || kind === "append" ? dest?.id : undefined,
      field:
        kind === "set"
          ? fields[0]?.id
          : kind === "insert" && dest
            ? writable(dest)[0]?.id
            : undefined,
      value: "",
    };
  }
  function nextAI(prev: Step) {
    const action = blank("ai");
    const fields = prev.external?.outputs.map((o) => o.field) ?? [];
    if (fields.length) {
      action.external!.inputs = [
        ...new Set([
          ...(prev.external?.inputs ?? []).map((i) => i.field),
          ...fields,
        ]),
      ]
        .slice(0, 10)
        .map((field) => ({ key: field, field }));
      if (
        action.external!.inputs.some(
          (i) => i.field === action.external!.summary!.field,
        )
      )
        action.external!.summary!.field = "";
    }
    return action;
  }
  function start(template = false) {
    const date = fields.find((f) => f.type === "date");
    const status = fields.find((f) => f.type === "choice" && f.options?.length);
    const complete = template && date && status;
    const rule: Definition = {
      name: complete ? tr("完成时填写日期") : "",
      trigger: complete ? "change" : "manual",
      watch: complete ? status.id : cols[0]?.id,
      zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      hour: 9,
      condition: complete
        ? "AND({" +
          status.id +
          "} == " +
          JSON.stringify(status.options!.at(-1)) +
          ", ISBLANK({" +
          date.id +
          "}))"
        : "",
      actions: [
        complete
          ? { kind: "set", field: date.id, value: "TODAY()", expression: true }
          : blank(fields.length ? "set" : "note"),
      ],
    };
    edit({ id: crypto.randomUUID(), enabled: false, version: 0, draft: rule });
  }
  const from = (v: string) => encodeFormula(v, cols);
  const display = (v = "") => displayFormula(v, cols);
  const all = scoped ? [source] : pages;
  const history = all
    .flatMap((r) => r.workflowRuns ?? [])
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 100);
  if (draft && def) {
    const result = active === -1 ? preview : undefined;
    const current = result ? -1 : Math.max(0, active);
    function move(i: number, delta: number) {
      const actions = def!.actions.slice();
      actions.splice(i + delta, 0, ...actions.splice(i, 1));
      activate(i + delta + 1);
      patch({ actions });
    }
    const nodes = [
      { title: tr("触发时机"), hint: schedule(def) },
      ...def.actions.map((a) => {
        const field = a.external?.summary?.field ?? a.field;
        return {
          title: tr(actions[a.kind]),
          hint:
            a.external?.connection ??
            writable(pages.find((p) => p.id === a.resource) ?? source).find(
              (f) => f.id === field,
            )?.title ??
            a.value,
        };
      }),
    ];
    return (
      <div className="flow-editor flow-studio">
        {dialog}
        <div className="flow-top">
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={tr("返回")}
            onClick={clear}
          >
            <ChevronLeft />
          </Button>
          {table ? <Table2 size={15} /> : <FileText size={15} />}
          <span className="truncate max-w-[22%] text-muted-foreground">
            {source.title}
          </span>
          <span className="text-muted-foreground">/</span>
          <Input
            className="flex-1 min-w-0 max-w-md font-medium border-transparent bg-transparent shadow-none hover:border-border"
            aria-label={tr("工作流名称")}
            placeholder={tr("工作流名称")}
            value={def.name}
            onChange={(e) => patch({ name: e.target.value })}
          />
          <span className="rounded-full bg-muted px-2 py-1 text-xs text-muted-foreground">
            {tr("草稿")} v{draft.version + 1}
          </span>
        </div>
        <div className="flow-body">
          <nav ref={navigation} aria-label={tr("工作流步骤")}>
            {nodes.map(({ title, hint }, index) => (
              <Button
                key={index}
                variant="ghost"
                className="flow-node"
                aria-current={current === index ? "step" : undefined}
                onClick={() => activate(index)}
              >
                <span>
                  {index || (def.trigger === "daily" ? <Clock /> : <Zap />)}
                </span>
                <span className="grid min-w-0 gap-1 text-left">
                  <span className="truncate">{title}</span>
                  {hint && (
                    <span className="truncate text-xs font-normal text-muted-foreground">
                      {hint}
                    </span>
                  )}
                </span>
              </Button>
            ))}
            <div className="grid gap-2">
              <Button
                className="w-full border-dashed"
                variant="outline"
                disabled={
                  !!(def.actions[0].external && def.actions[0].when) ||
                  def.actions.length >= (def.actions[0].external ? 4 : 16)
                }
                onClick={() => {
                  activate(def.actions.length + 1);
                  patch({
                    actions: [
                      ...def.actions,
                      def.actions[0].external
                        ? nextAI(def.actions.at(-1)!)
                        : blank(fields.length ? "set" : "note"),
                    ],
                  });
                }}
              >
                <Plus />
                {tr("添加动作")}
              </Button>
              {!def.actions[0].external && (
                <Button
                  size="sm"
                  variant={def.cascade ? "secondary" : "ghost"}
                  aria-pressed={!!def.cascade}
                  onClick={() => patch({ cascade: !def.cascade })}
                >
                  {def.cascade ? "✓ " : ""}
                  {tr("允许联动其他工作流")}
                </Button>
              )}
            </div>
            {draft.history?.length ? (
              <Picker
                label={tr("恢复旧版本")}
                value=""
                options={[
                  { value: "", label: tr("恢复旧版本") },
                  ...draft.history.map((h) => ({
                    value: String(h.version),
                    label: "v" + h.version + " · " + h.definition.name,
                  })),
                ]}
                change={(v) => {
                  const h = draft.history?.find((h) => h.version === Number(v));
                  if (h) {
                    activate(0);
                    edit({ ...draft, draft: h.definition });
                    review(undefined);
                  }
                }}
              />
            ) : null}

            {preview && (
              <Button
                aria-current={result ? "step" : undefined}
                variant={result ? "secondary" : "outline"}
                onClick={() => activate(-1)}
              >
                <Play />
                {tr("模拟结果")}
              </Button>
            )}
          </nav>
          <div className="flow-inspector" key={current}>
            {result ? (
              <>
                <strong>{tr("模拟结果")}</strong>
                <small>
                  {tr("按当前数据模拟，不会写入。最多显示 100 项变更。")}
                </small>
                <Summary run={result} items={items} />
                {result.downstream.map((run) => (
                  <Summary key={run.id} run={run} items={items} />
                ))}
              </>
            ) : (
              <>
                {current === 0 && (
                  <div className="grid gap-4 min-w-0">
                    <strong>{tr("触发时机")}</strong>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Picker
                        label={tr("触发时机")}
                        value={def.trigger}
                        options={labels(triggers).filter(
                          (o) =>
                            ["manual", "daily"].includes(o.value) ||
                            (table
                              ? o.value !== "document"
                              : o.value === "document"),
                        )}
                        change={(v) =>
                          patch({
                            trigger: v as Definition["trigger"],
                            interval: undefined,
                            weekdaysOnly: undefined,
                            weekday: undefined,
                            monthday: undefined,
                            dateField: undefined,
                          })
                        }
                      />
                      {def.trigger === "change" && (
                        <Picker
                          label={tr("触发字段")}
                          value={def.watch ?? ""}
                          options={options(
                            cols.filter(
                              (f) => !["lookup", "formula"].includes(f.type),
                            ),
                          )}
                          change={(v) => patch({ watch: v })}
                        />
                      )}
                      {def.trigger === "daily" && (
                        <>
                          <Picker
                            label={tr("重复周期")}
                            value={
                              def.interval !== undefined
                                ? "interval"
                                : def.weekdaysOnly
                                  ? "weekdays"
                                  : def.weekday !== undefined
                                    ? "week"
                                    : def.monthday !== undefined
                                      ? "month"
                                      : "day"
                            }
                            options={labels({
                              interval: "按分钟或小时",
                              day: "每天",
                              weekdays: "周一至周五",
                              week: "每周",
                              month: "每月",
                            })}
                            change={(v) =>
                              patch({
                                interval: v === "interval" ? 60 : undefined,
                                dateField: undefined,
                                weekdaysOnly: v === "weekdays" || undefined,
                                weekday: v === "week" ? 1 : undefined,
                                monthday: v === "month" ? 1 : undefined,
                              })
                            }
                          />
                          {def.weekday !== undefined && (
                            <Picker
                              label={tr("星期")}
                              value={String(def.weekday)}
                              options={Array.from({ length: 7 }, (_, i) => ({
                                value: String(i),
                                label: new Date(
                                  2024,
                                  0,
                                  7 + i,
                                ).toLocaleDateString(locale, {
                                  weekday: "long",
                                }),
                              }))}
                              change={(v) => patch({ weekday: Number(v) })}
                            />
                          )}
                          {def.monthday !== undefined && (
                            <Picker
                              label={tr("每月日期")}
                              value={String(def.monthday)}
                              options={Array.from({ length: 31 }, (_, i) => ({
                                value: String(i + 1),
                                label: String(i + 1),
                              }))}
                              change={(v) => patch({ monthday: Number(v) })}
                            />
                          )}
                          {def.interval !== undefined && (
                            <label>
                              {tr("间隔分钟（60 为每小时）")}
                              <Input
                                type="number"
                                min={1}
                                max={1440}
                                value={def.interval}
                                onChange={(e) =>
                                  patch({ interval: Number(e.target.value) })
                                }
                              />
                            </label>
                          )}
                          {table && def.interval === undefined && (
                            <Picker
                              label={tr("日期字段")}
                              value={def.dateField ?? ""}
                              options={[
                                { value: "", label: tr("不限定日期字段") },
                                ...options(
                                  cols.filter((f) => f.type === "date"),
                                ),
                              ]}
                              change={(v) =>
                                patch({ dateField: v || undefined })
                              }
                            />
                          )}
                          {def.dateField && (
                            <label>
                              {tr("偏移天数（提前为负）")}
                              <Input
                                type="number"
                                min={-365}
                                max={365}
                                value={def.offsetDays ?? 0}
                                onChange={(e) =>
                                  patch({ offsetDays: Number(e.target.value) })
                                }
                              />
                            </label>
                          )}
                        </>
                      )}
                      {def.trigger === "daily" &&
                        def.interval === undefined && (
                          <div className="flex gap-2 items-center min-w-0">
                            <Input
                              aria-label={tr("每天定时")}
                              type="time"
                              step={60}
                              value={[def.hour ?? 9, def.minute ?? 0]
                                .map((n) => String(n).padStart(2, "0"))
                                .join(":")}
                              onChange={(e) => {
                                if (e.target.value) {
                                  const [hour, minute] = e.target.value
                                    .split(":")
                                    .map(Number);
                                  patch({ hour, minute });
                                }
                              }}
                            />
                            <Picker
                              label={tr("时区")}
                              value={def.zone ?? "UTC"}
                              options={Array.from(
                                new Set([
                                  def.zone ?? "UTC",
                                  Intl.DateTimeFormat().resolvedOptions()
                                    .timeZone,
                                  "Asia/Shanghai",
                                  "UTC",
                                  ...Intl.supportedValuesOf("timeZone"),
                                ]),
                              ).map((value) => ({ value, label: value }))}
                              change={(zone) => patch({ zone })}
                            />
                          </div>
                        )}
                    </div>
                    <small>
                      {tr("条件公式，留空不限")} ·{" "}
                      {cols.map((c) => "{" + c.title + "}").join(" ")}
                    </small>
                    <Input
                      aria-label={tr("条件公式")}
                      placeholder="AND(…, …)"
                      value={display(def.condition)}
                      onChange={(e) =>
                        patch({ condition: from(e.target.value) })
                      }
                    />
                  </div>
                )}
                {def.actions.map((action, i) => {
                  if (current !== i + 1) return null;
                  const dest = pages.find((p) => p.id === action.resource);
                  return (
                    <div key={i} className="grid gap-3 min-w-0">
                      <div className="flex items-center gap-2">
                        <div className="flow-kind">
                          <Picker
                            label={tr("动作类型")}
                            value={action.kind}
                            options={labels(actions).filter(
                              (o) =>
                                (table || !["http", "ai"].includes(o.value)) &&
                                (def.actions.length === 1 ||
                                  !!def.actions[0].external ===
                                    ["http", "ai"].includes(o.value)) &&
                                (o.value !== "set" || fields.length),
                            )}
                            change={(v) =>
                              patch({
                                ...(["http", "ai"].includes(v)
                                  ? { cascade: false }
                                  : {}),
                                actions: def.actions.map((a, j) =>
                                  i === j ? blank(v as Step["kind"]) : a,
                                ),
                              })
                            }
                          />
                        </div>
                        <div className="flex-1" />
                        {i > 0 && (
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={tr("上移")}
                            onClick={() => move(i, -1)}
                          >
                            <ArrowUp />
                          </Button>
                        )}
                        {i + 1 < def.actions.length && (
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={tr("下移")}
                            onClick={() => move(i, 1)}
                          >
                            <ArrowDown />
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={tr("移除动作")}
                          disabled={def.actions.length === 1}
                          onClick={() => {
                            activate(Math.min(i + 1, def.actions.length - 1));
                            patch({
                              actions: def.actions.filter((_, j) => i !== j),
                            });
                          }}
                        >
                          <Trash2 />
                        </Button>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-2 empty:hidden">
                        {["insert", "append"].includes(action.kind) && (
                          <Picker
                            label={tr("目标资源")}
                            value={action.resource ?? ""}
                            options={options(
                              pages.filter(
                                (r) =>
                                  r.id !== source.id &&
                                  r.kind ===
                                    (action.kind === "insert"
                                      ? "table"
                                      : "note"),
                              ),
                            )}
                            change={(resource) =>
                              step(i, {
                                resource,
                                field: writable(
                                  pages.find((r) => r.id === resource)!,
                                )[0]?.id,
                              })
                            }
                          />
                        )}
                        {(action.kind === "set" ||
                          action.kind === "insert") && (
                          <Picker
                            label={tr("写入字段")}
                            value={action.field ?? ""}
                            options={options(
                              action.kind === "set"
                                ? fields
                                : dest
                                  ? writable(dest)
                                  : [],
                            )}
                            change={(field) => step(i, { field })}
                          />
                        )}
                      </div>
                      {action.external ? (
                        <ExternalStep
                          key={action.kind}
                          source={source}
                          action={action}
                          change={(s) => step(i, s)}
                        />
                      ) : (
                        <div className="flex gap-2">
                          <Input
                            aria-label={tr("动作值")}
                            placeholder={tr(
                              action.kind === "note" ? "笔记标题" : "写入值",
                            )}
                            value={
                              action.expression
                                ? display(action.value)
                                : action.value
                            }
                            onChange={(e) =>
                              step(i, {
                                value: action.expression
                                  ? from(e.target.value)
                                  : e.target.value,
                              })
                            }
                          />
                          <Button
                            variant={action.expression ? "default" : "outline"}
                            aria-pressed={!!action.expression}
                            onClick={() =>
                              step(i, {
                                expression: !action.expression,
                                value: action.expression
                                  ? display(action.value)
                                  : from(action.value),
                              })
                            }
                          >
                            ƒx {tr("公式")}
                          </Button>
                        </div>
                      )}
                      {(!action.external || def.actions.length === 1) && (
                        <Input
                          placeholder={tr("分支条件，留空总是执行")}
                          aria-label={tr("分支条件")}
                          value={display(action.when)}
                          onChange={(e) =>
                            step(i, { when: from(e.target.value) })
                          }
                        />
                      )}
                      {action.kind === "remind" && (
                        <label>
                          {tr("延迟分钟")}
                          <Input
                            type="number"
                            min={0}
                            max={525600}
                            value={action.delay ?? 60}
                            onChange={(e) =>
                              step(i, { delay: Number(e.target.value) })
                            }
                          />
                        </label>
                      )}
                      {action.kind === "cancel" && (
                        <small>{tr("取消当前来源下标题相同的提醒")}</small>
                      )}
                      {action.kind === "webhook" && (
                        <small>
                          {tr("仅向服务端预设的地址发送，联网后执行")}
                        </small>
                      )}
                    </div>
                  );
                })}
              </>
            )}
          </div>
        </div>
        {error && (
          <small
            className="px-5 py-2 text-destructive border-t border-border"
            role="alert"
          >
            {reasonText(error)}
          </small>
        )}
        <div className="flow-footer">
          <Button variant="ghost" onClick={clear}>
            {tr("取消")}
          </Button>
          <Button
            variant="outline"
            disabled={!!error}
            onClick={() => persist(draft)}
          >
            {tr("保存草稿")}
          </Button>
          <Button
            variant="outline"
            disabled={!!error}
            onClick={() => {
              activate(-1);
              review({ result: simulate(def, source, resources), resources });
            }}
          >
            {tr("模拟执行")}
          </Button>
          <Button
            disabled={
              !preview ||
              !!error ||
              !!preview.error ||
              preview.downstream.some((run) => run.error)
            }
            onClick={async () => {
              if (
                !def.actions.some((a) => a.external) ||
                (await confirm(
                  tr("允许云端按规则发送所选字段并调用配置的服务？"),
                ))
              )
                persist(publish(draft));
            }}
          >
            {tr("确认发布")}
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="grid gap-4 min-w-0">
      <div className="flex gap-2 items-center flex-wrap">
        {!scoped && (
          <div className="min-w-0 flex-1">
            <Picker
              label={tr("来源页面")}
              value={source.id}
              options={options(pages)}
              change={(v) => {
                pick("");
                edit(undefined);
                select(v);
              }}
            />
          </div>
        )}
        {fields.some((f) => f.type === "date") &&
          fields.some((f) => f.type === "choice") && (
            <Button variant="outline" size="sm" onClick={() => start(true)}>
              {tr("完成时填写日期")}
            </Button>
          )}
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            close?.();
            askAI({
              id: source.id,
              mode: "workflow",
              prompt: tr("生成工作流"),
            });
          }}
        >
          {tr("AI 创建")}
        </Button>
        <Recycle resource={source} flows />
        <Button size="sm" onClick={() => start()}>
          <Plus />
          {tr("新建工作流")}
        </Button>
      </div>
      <div className="grid gap-2">
        {all.flatMap((r) =>
          r.kind !== "table"
            ? []
            : (r.formulaDrafts ?? []).map((d) => {
                const fields = r.fields ?? initialFields;
                const analysis = inspectFormula(d.formula, fields);
                const col = {
                  type: "formula" as const,
                  id: d.id,
                  title: d.title,
                  formula: d.formula,
                  dependencies: analysis.refs,
                };
                const invalid =
                  analysis.error ||
                  fields.some((f) => f.title === d.title || f.id === d.id);
                const preview = invalid
                  ? []
                  : calculate(
                      { ...readSheet(r), fields: [...fields, col] },
                      items,
                      tr("未命名记录"),
                      undefined,
                      undefined,
                      undefined,
                      3,
                    );
                const accept = (add: boolean) =>
                  save(
                    {
                      ...r,
                      formulaDrafts: r.formulaDrafts?.filter((x) => x !== d),
                      ...(add ? { fields: [...fields, col] } : {}),
                    },
                    { op: "command", label: tr("公式草稿") },
                  );
                return (
                  <div
                    key={d.id}
                    className="grid gap-2 border border-border rounded-lg p-3"
                  >
                    <strong>
                      {r.title} · {tr("公式草稿")} · {d.title}
                    </strong>
                    <code className="break-all">
                      {displayFormula(d.formula, fields)}
                    </code>
                    <small>
                      {invalid
                        ? tr("请检查字段、表达式和目标资源")
                        : preview.map((row) => row.cells[d.id]).join(" · ")}
                    </small>
                    <div className="flex justify-end gap-2">
                      <Button variant="outline" onClick={() => accept(false)}>
                        {tr("丢弃草稿")}
                      </Button>
                      <Button disabled={!!invalid} onClick={() => accept(true)}>
                        {tr("应用公式")}
                      </Button>
                    </div>
                  </div>
                );
              }),
        )}
        {!scoped ? (
          <AutomationManager
            key={source.id + picked}
            picked={picked}
            connected={connected}
            pages={pages}
            source={source.id}
            close={close}
            onEdit={(r, f) => {
              select(r.id);
              edit(f);
              review(undefined);
            }}
            summary={(run) => <Summary run={run} items={items} />}
          />
        ) : (
          all.flatMap((r) =>
            (r.workflows ?? []).map((f) => {
              const rule = f.draft ?? f.live!;
              function switchFlow(enabled: boolean) {
                save(
                  {
                    ...r,
                    workflows: r.workflows?.map((x) =>
                      x === f ? { ...x, enabled } : x,
                    ),
                  },
                  { op: "command", label: tr("工作流") },
                );
              }
              return (
                <div
                  className="flex flex-wrap items-center gap-1 rounded-lg border border-border p-2"
                  key={r.id + f.id}
                >
                  <Button
                    variant="ghost"
                    className="flex-1 min-w-0 justify-start h-auto"
                    onClick={() => {
                      select(r.id);
                      edit({ ...f, draft: rule });
                      review(undefined);
                    }}
                  >
                    <span className="grid text-left min-w-0">
                      <span className="truncate">{rule.name}</span>
                      <small className="truncate text-muted-foreground">
                        {r.title} · {tr(triggers[rule.trigger])} ·{" "}
                        {f.draft ? tr("草稿") : "v" + f.version}
                      </small>
                    </span>
                    <ChevronRight />
                  </Button>
                  {f.enabled && f.live?.trigger === "manual" && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        save(r, {
                          op: "command",
                          label: tr("手动运行"),
                          runFlow: f.id,
                        })
                      }
                    >
                      <Play />
                      {tr("手动运行")}
                    </Button>
                  )}
                  {f.live && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!f.enabled && !!validateFlow(f.live, r, items)}
                      onClick={() => switchFlow(!f.enabled)}
                    >
                      {tr(f.enabled ? "停用" : "启用")}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      select(r.id);
                      edit({
                        id: crypto.randomUUID(),
                        version: 0,
                        enabled: false,
                        draft: { ...rule, name: rule.name + tr("（副本）") },
                      });
                      review(undefined);
                    }}
                  >
                    {tr("复用")}
                  </Button>
                  {removing === f.id ? (
                    <>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => remove(undefined)}
                      >
                        {tr("取消")}
                      </Button>
                      <Button
                        variant="destructive"
                        size="sm"
                        onClick={() => {
                          save(
                            {
                              ...r,
                              workflows: r.workflows?.filter((x) => x !== f),
                            },
                            { op: "command", label: tr("工作流") },
                          );
                          remove(undefined);
                        }}
                      >
                        {tr("确认删除工作流？")}
                      </Button>
                    </>
                  ) : (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={tr("删除工作流")}
                      onClick={() => remove(f.id)}
                    >
                      <Trash2 />
                    </Button>
                  )}
                </div>
              );
            }),
          )
        )}
        {scoped &&
          !all.some(
            (r) =>
              r.workflows?.length ||
              (r.kind === "table" && r.formulaDrafts?.length),
          ) && (
            <p className="p-4 text-muted-foreground text-center">
              {tr("暂无工作流")}
            </p>
          )}
      </div>
      {scoped && (
        <>
          {" "}
          <strong>{tr("最近执行")}</strong>
          <div className="grid sm:grid-cols-2 gap-3">
            <div className="max-h-72 overflow-auto">
              {selected && <Summary run={selected} items={items} />}
            </div>
            <div className="max-h-72 overflow-auto">
              {history.map((run) => (
                <Button
                  key={run.id}
                  variant="ghost"
                  className="grid h-auto w-full justify-start text-left"
                  onClick={() => inspect(run)}
                >
                  <span>
                    {run.name} ·{" "}
                    {tr(
                      run.error
                        ? "失败"
                        : run.changes.some((c) => c.target === "external")
                          ? "等待执行"
                          : "成功",
                    )}{" "}
                    · v{run.version}
                  </span>
                  <small>
                    {new Date(run.at).toLocaleString(locale)} ·{" "}
                    {run.origin === "daily"
                      ? tr(triggers.daily)
                      : run.origin === "manual"
                        ? tr(triggers.manual)
                        : run.origin.toUpperCase()}{" "}
                    · {run.count} {tr("条记录")}
                  </small>
                </Button>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
