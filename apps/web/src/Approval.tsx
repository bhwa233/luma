import { calls } from "./agent-executor";
import { sensitive } from "./cloud-tools";
import { duplicates, inspection, promotion } from "./agent-tasks";
import { useState, useMemo } from "react";
import {
  Confirmation,
  ConfirmationActions,
  ConfirmationAction,
  ConfirmationRequest,
  ConfirmationAccepted,
  ConfirmationRejected,
} from "./ai-elements/confirmation";
import { type Resource, initialFields, operationNames } from "@luma/contracts";
import { prepare, type Plan } from "./ai-workspace";
import { policy, type Round } from "./ai-client";
import { Picker } from "./TableControls";
import { Button } from "./ui/button";
import { InputGroup, InputGroupTextarea } from "./ui/input-group";
import { Check } from "lucide-react";

export function Approval({
  r,
  items,
  busy,
  execute,
  cancel,
  undo,
  locate,
  mode,
  review,
  switchAgent,
  all,
}: {
  r: Round;
  mode: import("@luma/contracts").AgentMode;
  review: () => void;
  switchAgent: () => void;
  all: Resource[];
  items: Resource[];
  busy: boolean;
  execute: (plan: Plan) => void;
  cancel: () => void;
  undo?: () => void;
  locate: (id: string, row?: string) => void;
}) {
  const saved = r.plan!;
  const batch = calls(saved);
  const multi = batch.length > 1;
  const completed = saved.receipts?.length ?? 0;
  const titleFor = (j: number) =>
    operationNames[batch[j].name as keyof typeof operationNames] ??
    batch[j].name;
  const [draft, set] = useState(saved);
  const [edit, toggle] = useState(false);
  const { state } = saved;
  const [excluded, exclude] = useState<number[]>([]);
  const selected = draft.steps
    .map((_, j) => j)
    .filter((j) => !excluded.includes(j));
  const chosen = {
    ...draft,
    steps: selected.map((j) => draft.steps[j]),
    duplicatesAllowed: selected.flatMap((j, k) =>
      draft.duplicatesAllowed?.includes(j) ? [k] : [],
    ),
  };
  const conflicts = state
    ? new Map<number, string[]>()
    : duplicates(chosen, items);
  const conversion = draft.conversion;
  const note = items.find((x) => x.id === conversion?.note);
  const table = items.find((x) => x.id === conversion?.table);
  const locked =
    !note ||
    note.kind !== "note" ||
    note.detailOf ||
    note.pageStyle?.locked ||
    inspection(note, all);

  const tables = items.filter(
    (x) => x.kind === "table" && Object.hasOwn(draft.versions, x.id),
  );
  const preview = useMemo(() => {
    if (state) return;
    try {
      return { data: prepare(chosen, conversion ? all : items, r.id) };
    } catch (e) {
      return {
        error:
          e instanceof Error &&
          [
            "启用工作流的页面请分开修改",
            "请指定唯一文本",
            "请先处理子页面",
            "请使用表格模板新增",
            "请使用新增记录",
            "字段不明确",
          ].includes(e.message)
            ? e.message
            : "内容已变更或字段无效，请检查后重试",
      };
    }
  }, [draft, items, r.id, state, excluded, all]);
  const [armed, arm] = useState(false);
  const [confirmUndo, setConfirmUndo] = useState(false);
  const extraCheck = !!saved.cloud && sensitive(saved.cloud);
  const risky = chosen.steps.some((s) => s.op === "remove" || s.op === "trash");
  const first = draft.steps[0];
  const target = saved.steps[0];
  const disabled =
    busy || (policy() === "read" && saved.cloud?.scope !== "read");
  return (
    <Confirmation
      className="min-w-0 rounded-xl border border-border bg-muted/40 p-3 text-sm"
      approval={
        state ? { id: r.id, approved: state !== "rejected" } : { id: r.id }
      }
      state={
        !state
          ? "approval-requested"
          : state === "rejected"
            ? "output-denied"
            : "output-available"
      }
    >
      <ConfirmationRequest>
        <div className="text-xs text-muted-foreground flex gap-2 items-center">
          <Check size={14} className="text-emerald-500" />
          {multi ? (
            completed ? (
              "已完成 " + completed + "/" + batch.length
            ) : (
              "待确认 · " + batch.length + " 项操作"
            )
          ) : (
            <>
              已读取 {r.sources.length} 个来源 ·{" "}
              {r.mode === "Plan" ? "计划预览" : "等待确认"}
            </>
          )}
        </div>
        {conversion && note && table && (
          <>
            <strong>将嵌入表格转为独立表格</strong>
            <div className="flex gap-1 flex-wrap">
              <Button
                size="xs"
                variant="outline"
                onClick={() => locate(table.id)}
              >
                打开原表
              </Button>
              {[true, false].map((keep) => (
                <Button
                  key={String(keep)}
                  size="xs"
                  disabled={!keep && !!locked}
                  variant={conversion.keep === keep ? "default" : "ghost"}
                  onClick={() =>
                    set({
                      ...promotion(note, table, all, keep),
                      versions: saved.versions,
                    })
                  }
                >
                  {keep ? "保留原笔记" : "移至回收站"}
                </Button>
              ))}
            </div>
            {locked && (
              <small>
                原笔记含其他内容、引用或受保护的设置，将保留原笔记。
              </small>
            )}
          </>
        )}
        {tables.length > 1 &&
          draft.steps.every(
            (s) => s.op === "insert" && s.target === first.target,
          ) && (
            <Picker
              label="目标表格"
              value={first.target}
              options={tables.map((t) => ({ value: t.id, label: t.title }))}
              change={(target) =>
                set({
                  ...draft,
                  duplicatesAllowed: [],
                  steps: draft.steps.map((s) => ({ ...s, target })),
                })
              }
            />
          )}
        <div className="grid gap-3 max-h-[45dvh] overflow-auto">
          {draft.steps.map((s, j) => {
            const t = items.find((x) => x.id === s.target);
            const k = selected.indexOf(j);
            const label = preview?.data?.labels[k];
            const hits = conflicts.get(k);
            const canReplace =
              hits?.length === 1 &&
              draft.visibleRows?.[s.target]?.includes(hits[0]) !== false &&
              hits[0];
            return (
              <div className="border-t border-border pt-2 grid gap-1" key={j}>
                {!saved.cloud && !conversion && draft.steps.length > 1 && (
                  <Button
                    variant="ghost"
                    size="xs"
                    aria-pressed={k !== -1}
                    className="justify-start"
                    onClick={() =>
                      exclude(
                        k === -1
                          ? excluded.filter((n) => n !== j)
                          : [...excluded, j],
                      )
                    }
                  >
                    {k === -1 ? "□ 已跳过" : "☑ 已选择"} · {j + 1}
                  </Button>
                )}
                {hits && (
                  <div role="alert" className="grid gap-2">
                    <strong>发现相同名称或链接，请选择操作</strong>
                    <div className="flex gap-1 flex-wrap">
                      {canReplace && (
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={() => {
                            const copy = structuredClone(draft);
                            copy.steps[j] = {
                              ...s,
                              op: "update",
                              row: canReplace,
                            };
                            set(copy);
                          }}
                        >
                          更新已有记录
                        </Button>
                      )}
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() =>
                          set({
                            ...draft,
                            duplicatesAllowed: [
                              ...(draft.duplicatesAllowed ?? []),
                              j,
                            ],
                          })
                        }
                      >
                        仍然新增
                      </Button>
                      <Button
                        size="xs"
                        variant="ghost"
                        onClick={() =>
                          draft.steps.length === 1
                            ? cancel()
                            : exclude([...excluded, j])
                        }
                      >
                        跳过
                      </Button>
                    </div>
                  </div>
                )}
                {multi ? (
                  <details>
                    <summary className="flex cursor-pointer items-center gap-2 py-1">
                      <span className="rounded-full bg-muted px-2">
                        {j + 1}
                      </span>
                      {titleFor(j)}
                      <span className="ml-auto text-xs text-muted-foreground">
                        {j < completed ? "已完成" : "参数 ⌄"}
                      </span>
                    </summary>
                    <code>{batch[j].name}</code>
                    <pre className="whitespace-pre-wrap break-all">
                      {JSON.stringify(batch[j].args, null, 2)}
                    </pre>
                  </details>
                ) : saved.cloud ? (
                  <>
                    <strong>{saved.cloud.description}</strong>
                    <code>
                      {saved.cloud.name} · {saved.cloud.scope}
                    </code>
                    <pre className="whitespace-pre-wrap break-all">
                      {JSON.stringify(saved.cloud.args, null, 2)}
                    </pre>
                  </>
                ) : (
                  <>
                    <strong>{label?.split("\n")[0] ?? t?.title}</strong>
                    {label
                      ?.split("\n")
                      .slice(1)
                      .map((line, k) => (
                        <div
                          className="whitespace-pre-wrap break-words"
                          key={k}
                        >
                          {line.includes(" → ") ? (
                            <>
                              <del className="text-destructive">
                                {line.split(" → ")[0]}
                              </del>{" "}
                              →{" "}
                              <span className="text-emerald-600 dark:text-emerald-400">
                                {line.slice(line.indexOf(" → ") + 3)}
                              </span>
                            </>
                          ) : line.includes("  ") ? (
                            <span className="grid grid-cols-[30%_1fr] gap-2">
                              <span className="text-muted-foreground">
                                {line.slice(0, line.indexOf("  "))}
                              </span>
                              <span>{line.slice(line.indexOf("  ") + 2)}</span>
                            </span>
                          ) : (
                            line
                          )}
                        </div>
                      ))}
                  </>
                )}
                {edit &&
                  s.values?.map((v, k) => {
                    const f =
                      t?.kind === "table"
                        ? (t.fields ?? initialFields).find(
                            (f) => f.id === v.field,
                          )
                        : undefined;
                    return (
                      <div key={k}>
                        {!f && t?.kind === "table" ? (
                          <Picker
                            label="目标字段"
                            value={v.field}
                            options={(t.fields ?? initialFields)
                              .filter(
                                (f) =>
                                  !draft.columns?.[t.id] ||
                                  draft.columns[t.id].includes(f.id),
                              )
                              .map((f) => ({
                                value: f.id,
                                label: f.title,
                              }))}
                            change={(value) => {
                              const copy = structuredClone(draft);
                              copy.steps[j].values![k].field = value;
                              set({ ...copy, duplicatesAllowed: [] });
                            }}
                          />
                        ) : (
                          (f?.title ?? v.field)
                        )}
                        <InputGroup>
                          <InputGroupTextarea
                            aria-label={f?.title ?? v.field}
                            value={v.value}
                            onChange={(e) => {
                              const copy = structuredClone(draft);
                              copy.steps[j].values![k].value = e.target.value;
                              set({ ...copy, duplicatesAllowed: [] });
                            }}
                          />
                        </InputGroup>
                      </div>
                    );
                  })}
                {edit && s.text !== undefined && (
                  <InputGroup>
                    <InputGroupTextarea
                      aria-label="新内容"
                      value={s.text}
                      onChange={(e) => {
                        const copy = structuredClone(draft);
                        copy.steps[j].text = e.target.value;
                        set({ ...copy, duplicatesAllowed: [] });
                      }}
                    />
                  </InputGroup>
                )}
              </div>
            );
          })}
        </div>
        {!preview?.data && (
          <div role="alert">
            {first.target === "?" ? "请选择目标表格" : preview?.error}
          </div>
        )}
        <ConfirmationActions className="w-full flex-wrap border-t border-border pt-2">
          {!conversion &&
            draft.steps.some((s) => s.values || s.text !== undefined) && (
              <ConfirmationAction
                variant="outline"
                onClick={() => toggle(!edit)}
              >
                {edit ? "完成编辑" : "编辑内容"}
              </ConfirmationAction>
            )}
          <ConfirmationAction variant="ghost" disabled={busy} onClick={cancel}>
            取消
          </ConfirmationAction>
          {r.mode === "Plan" ? (
            <ConfirmationAction onClick={review} disabled={disabled}>
              转为 Agent 执行
            </ConfirmationAction>
          ) : saved.cloud &&
            (mode === "Agent" ||
              (saved.cloud.scope === "read" && mode === "Ask")) ? (
            <ConfirmationAction
              disabled={busy || disabled}
              variant={extraCheck ? "destructive" : "default"}
              onClick={() =>
                extraCheck && !armed ? arm(true) : execute(saved)
              }
            >
              {extraCheck && !armed
                ? "检查高风险操作"
                : multi
                  ? completed
                    ? "继续执行"
                    : "确认执行"
                  : saved.cloud.scope === "read"
                    ? "确认读取"
                    : "确认执行 " + saved.cloud.name}
            </ConfirmationAction>
          ) : mode !== "Agent" ? (
            <ConfirmationAction onClick={switchAgent}>
              切换到 Agent
            </ConfirmationAction>
          ) : (
            <ConfirmationAction
              disabled={
                disabled ||
                !selected.length ||
                !!conflicts.size ||
                !preview?.data ||
                edit
              }
              variant={risky ? "destructive" : "default"}
              onClick={() => execute(chosen)}
            >
              {saved.transform
                ? ["table", "note"].includes(saved.transform)
                  ? "确认转换"
                  : "确认整理"
                : conversion
                  ? preview?.data?.next.length === 0
                    ? "打开独立表格"
                    : "确认转换"
                  : risky
                    ? "确认删除"
                    : chosen.steps.length > 1
                      ? "确认全部变更 (" + chosen.steps.length + ")"
                      : first.op === "insert"
                        ? "确认添加"
                        : "确认修改"}
            </ConfirmationAction>
          )}
        </ConfirmationActions>
      </ConfirmationRequest>
      <ConfirmationRejected>
        {completed ? "已停止，已完成 " + completed + " 项" : "已取消"}
      </ConfirmationRejected>
      <ConfirmationAccepted>
        <div className="flex gap-1 items-center">
          <Check size={15} className="text-emerald-500" />
          {state === "undone"
            ? "已撤销"
            : saved.cloud
              ? multi
                ? "执行回执 · 已完成"
                : "已执行 · " + saved.cloud.name
              : saved.transform
                ? saved.labels?.[0]?.split("\n")[0]
                : saved.conversion
                  ? "已转换为独立表格"
                  : "已写入 " + saved.steps.length + " 项"}
          {state === "applied" && (
            <>
              {!saved.cloud && target.op !== "trash" && (
                <Button
                  className="ml-auto"
                  variant="ghost"
                  size="xs"
                  onClick={() =>
                    locate(
                      saved.transform &&
                        ["table", "note"].includes(saved.transform)
                        ? "page-" + r.id
                        : target.op === "createNote"
                          ? r.id + "-0"
                          : target.target,
                      saved.steps.length === 1 ? saved.row : undefined,
                    )
                  }
                >
                  定位
                </Button>
              )}
              {undo && (
                <Button
                  size="xs"
                  variant="outline"
                  disabled={disabled}
                  onClick={() =>
                    saved.cloud && !confirmUndo ? setConfirmUndo(true) : undo()
                  }
                >
                  {confirmUndo ? "确认移入回收站" : "撤销"}
                </Button>
              )}
            </>
          )}
        </div>
        {multi &&
          state === "applied" &&
          batch.map((call, j) => (
            <div className="flex items-center gap-2" key={j}>
              {j + 1}　{titleFor(j)}
              <span className="ml-auto text-emerald-500">✓ 已完成</span>
            </div>
          ))}
        <details open={!!saved.cloud && !multi}>
          <summary>查看变更</summary>
          <div className="whitespace-pre-wrap">{saved.labels?.join("\n")}</div>
        </details>
      </ConfirmationAccepted>
    </Confirmation>
  );
}
