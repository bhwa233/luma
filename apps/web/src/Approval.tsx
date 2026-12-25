import { useState, useMemo } from "react";
import {
  Confirmation,
  ConfirmationActions,
  ConfirmationAction,
  ConfirmationRequest,
  ConfirmationAccepted,
  ConfirmationRejected,
} from "./ai-elements/confirmation";
import { type Resource, initialFields } from "@luma/contracts";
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
}: {
  r: Round;
  items: Resource[];
  busy: boolean;
  execute: (plan: Plan) => void;
  cancel: () => void;
  undo?: () => void;
  locate: (id: string, row?: string) => void;
}) {
  const saved = r.plan!;
  const [draft, set] = useState(saved);
  const [edit, toggle] = useState(false);
  const { state } = saved;
  const tables = items.filter(
    (x) => x.kind === "table" && Object.hasOwn(draft.versions, x.id),
  );
  const preview = useMemo(() => {
    if (state) return;
    try {
      return { data: prepare(draft, items, r.id) };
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
  }, [draft, items, r.id, state]);
  const risky = draft.steps.some((s) => s.op === "remove" || s.op === "trash");
  const first = draft.steps[0];
  const target = saved.steps[0];
  const disabled = busy || policy() === "read";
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
          已读取 {r.sources.length} 个来源 · 等待确认
        </div>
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
                  steps: draft.steps.map((s) => ({ ...s, target })),
                })
              }
            />
          )}
        <div className="grid gap-3 max-h-[45dvh] overflow-auto">
          {draft.steps.map((s, j) => {
            const t = items.find((x) => x.id === s.target);
            const label = preview?.data?.labels[j];
            return (
              <div className="border-t border-border pt-2 grid gap-1" key={j}>
                <strong>{label?.split("\n")[0] ?? t?.title}</strong>
                {label
                  ?.split("\n")
                  .slice(1)
                  .map((line, k) => (
                    <div className="whitespace-pre-wrap break-words" key={k}>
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
                              set(copy);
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
                              set(copy);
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
                        set(copy);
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
          {draft.steps.some((s) => s.values || s.text !== undefined) && (
            <ConfirmationAction variant="outline" onClick={() => toggle(!edit)}>
              {edit ? "完成编辑" : "编辑内容"}
            </ConfirmationAction>
          )}
          <ConfirmationAction variant="ghost" disabled={busy} onClick={cancel}>
            取消
          </ConfirmationAction>
          <ConfirmationAction
            disabled={disabled || !preview?.data || edit}
            variant={risky ? "destructive" : "default"}
            onClick={() => execute(draft)}
          >
            {risky
              ? "确认删除"
              : draft.steps.length > 1
                ? "确认全部变更 (" + draft.steps.length + ")"
                : first.op === "insert"
                  ? "确认添加"
                  : "确认修改"}
          </ConfirmationAction>
        </ConfirmationActions>
      </ConfirmationRequest>
      <ConfirmationRejected>已取消</ConfirmationRejected>
      <ConfirmationAccepted>
        <div className="flex gap-1 items-center">
          <Check size={15} className="text-emerald-500" />
          {state === "undone"
            ? "已撤销"
            : "已写入 " + saved.steps.length + " 项"}
          {state === "applied" && (
            <>
              {target.op !== "trash" && (
                <Button
                  className="ml-auto"
                  variant="ghost"
                  size="xs"
                  onClick={() =>
                    locate(
                      target.op === "createNote" ? r.id + "-0" : target.target,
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
                  onClick={undo}
                >
                  撤销
                </Button>
              )}
            </>
          )}
        </div>
        <details>
          <summary>查看变更</summary>
          <div className="whitespace-pre-wrap">{saved.labels?.join("\n")}</div>
        </details>
      </ConfirmationAccepted>
    </Confirmation>
  );
}
