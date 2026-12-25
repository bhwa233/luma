import {
  bindStep,
  mayExecute,
  createdTargets,
  operationNames,
  toolsFor,
  type AssistantStep,
  type AgentMode,
} from "@luma/contracts";
import {
  cloudCall,
  discover,
  sensitive,
  type Tool,
  type CloudCall,
} from "./cloud-tools";
import { policy, type Round } from "./ai-client";
import type { Plan } from "./ai-workspace";
import { api } from "./sync";
import { online } from "./spaces";

export function calls(plan: Plan) {
  return plan.cloud ? [plan.cloud, ...(plan.following ?? [])] : [];
}
type Receipt = NonNullable<Plan["receipts"]>[number];
function compact(tool: Tool) {
  if (JSON.stringify(tool).length < 9000) return tool;
  return {
    ...tool,
    inputSchema: {
      required: tool.inputSchema.required,
      properties: Object.fromEntries(
        Object.entries(tool.inputSchema.properties).map(([k, v]) => [
          k,
          JSON.stringify(v).length > 1000
            ? { type: (v as { type?: string }).type }
            : v,
        ]),
      ),
    },
  };
}
export async function planOperations(
  steps: AssistantStep[],
  mode: AgentMode,
  group: string,
  known: Map<string, Tool>,
): Promise<{ plan: Plan } | { feedback: object }> {
  if (steps.length > 5 || steps.some((s) => s.op !== "operation"))
    throw Error("scope");
  const missing = steps.find((s) => !Object.hasOwn(operationNames, s.target));
  if (missing)
    return {
      feedback: {
        operations: toolsFor(missing.target),
        hint: "Select exact operation names.",
      },
    };
  const names = [...new Set(steps.map((s) => s.target))];
  const pending = names.some((name) => !known.has(name));
  for (const name of names) {
    const tool = known.get(name) ?? (await discover(name));
    if (mode === "Ask" && tool.scope !== "read") throw Error("scope");
    known.set(name, tool);
  }
  const definitions = names.map((name) => compact(known.get(name)!));
  const schemas =
    definitions.length === 1 ? { operation: definitions[0] } : { definitions };
  if (pending || steps.some((s) => !s.text)) return { feedback: schemas };
  const batch = steps.map((s, i) =>
    cloudCall(s, known.get(s.target)!, i ? crypto.randomUUID() : group, group),
  );
  if (batch.length > 1 && batch.some(sensitive))
    return {
      feedback: {
        ...schemas,
        correction:
          "Sensitive operations require a separate approval. Put fields directly into create_table for new tables instead of calling create_field. Otherwise propose only the sensitive operation or ask to split the task.",
      },
    };
  const previews: Receipt[] = [];
  for (const call of batch) {
    const valid = await api<{ valid: boolean }>(
      "ai/tools/" + call.name,
      "POST",
      { preview: true, args: bindStep(call.args, previews) },
    );
    if (!valid.valid)
      return {
        feedback: {
          ...schemas,
          correction:
            "Invalid arguments for " +
            call.name +
            ". Correct the plan. Nothing was executed.",
        },
      };
    previews.push({ id: "preview", revision: 1, summary: "" });
  }
  return {
    plan: {
      cloud: batch[0],
      following: batch.slice(1),
      steps: batch.map((c) => ({ op: "operation", target: c.name })),
      versions: {},
    },
  };
}

export async function executeOperations(
  r: Round,
  plan: Plan,
  mode: AgentMode,
  record: (r: Round) => Promise<void>,
) {
  const batch = calls(plan);
  if (
    !online ||
    plan.state ||
    !batch.length ||
    batch.length > 5 ||
    mode === "Plan" ||
    r.mode === "Plan" ||
    (batch.length > 1 && batch.some(sensitive))
  )
    throw Error("请重新确认执行范围");
  const receipts = [...(plan.receipts ?? [])];
  for (const call of batch.slice(receipts.length)) {
    if (
      !Object.hasOwn(operationNames, call.name) ||
      !mayExecute(
        mode,
        r.mode,
        call.scope,
        policy() === "read" || !!r.intent.readonly,
      )
    )
      throw Error("当前权限不允许执行");
    try {
      const result = await api<unknown>("ai/tools/" + call.name, "POST", {
        mode,
        confirmed: true,
        confirmName: call.name,
        scope: call.scope,
        args: bindStep(call.args, receipts),
      });
      const output = result as { id?: unknown; revision?: unknown } | null;
      receipts.push({
        id: typeof output?.id === "string" ? output.id : undefined,
        revision:
          typeof output?.revision === "number" ? output.revision : undefined,
        summary: JSON.stringify(result).slice(
          0,
          Math.floor(12000 / batch.length),
        ),
      });
      window.dispatchEvent(new Event("luma-sync"));
      const done = receipts.length === batch.length;
      await record({
        ...r,
        answer: done
          ? "操作完成 · " + batch.map((c) => c.name).join(" → ")
          : "已完成 " + receipts.length + " 项",
        appliedAt: done ? Date.now() : undefined,
        plan: {
          ...plan,
          receipts: [...receipts],
          state: done ? "applied" : undefined,
          labels: receipts.map(
            (x, i) => batch[i].description + "\n" + x.summary,
          ),
        },
      });
    } catch (err) {
      throw Error(
        "已完成 " +
          receipts.length +
          "/" +
          batch.length +
          "，" +
          (err instanceof Error ? err.message : "操作中断"),
      );
    }
  }
}

export function undoTargets(plan: Plan) {
  if (!plan.cloud || plan.state !== "applied" || !plan.receipts) return;
  return createdTargets(calls(plan), plan.receipts);
}
export async function undoCreated(
  r: Round,
  plan: Plan,
  mode: AgentMode,
  record: (r: Round) => Promise<void>,
) {
  const targets = undoTargets(plan);
  if (
    !online ||
    !targets ||
    !mayExecute(
      mode,
      r.mode,
      "manage",
      policy() === "read" || !!r.intent.readonly,
    )
  )
    throw Error("无法撤销该操作");
  await api("ai/tools/batch_resources", "POST", {
    mode,
    confirmed: true,
    confirmName: "batch_resources",
    scope: "edit",
    args: {
      mutationId: crypto.randomUUID(),
      operationGroupId: r.id,
      targets,
      patch: { deleted: true },
    },
  });
  window.dispatchEvent(new Event("luma-sync"));
  await record({ ...r, answer: "已撤销", plan: { ...plan, state: "undone" } });
}
