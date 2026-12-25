import { operationNames, type AssistantStep } from "@luma/contracts";
import { api } from "./sync";
export type Tool = {
  name: string;
  description: string;
  scope: string;
  inputSchema: { properties: Record<string, unknown>; required?: string[] };
};
export type CloudCall = Pick<Tool, "name" | "description" | "scope"> & {
  args: Record<string, unknown>;
};
export const cloudInstructions =
  'For online workspace tasks prefer operation. First discover the exact operation using target=name without text. Then call operation with the same target and text containing a serialized JSON object following the returned schema. Omit mutationId and operationGroupId, the client supplies them. Never guess revisions. One operation per approval. If a tool is missing use target as a keyword to find more tools. Example: {"steps":[{"op":"operation","target":"create_note"}]}. Do not claim success.';
export function toolsFor(question: string) {
  const words = question.toLowerCase().match(/[a-z_]+|[\u4e00-\u9fff]+/g) ?? [];
  const parts = words.flatMap((w) =>
    w.length < 2 || /^[a-z_]/.test(w)
      ? [w]
      : Array.from({ length: w.length - 1 }, (_, i) => w.slice(i, i + 2)),
  );
  return Object.entries(operationNames)
    .sort(([a, x], [b, y]) => score(b, y) - score(a, x))
    .slice(0, 16)
    .map(([name, label]) => name + " " + label);
  function score(name: string, label: string) {
    return parts.filter((s) => name.includes(s) || label.includes(s)).length;
  }
}
export async function discover(name: string) {
  if (!Object.hasOwn(operationNames, name)) throw Error("tool");
  return api<Tool>("ai/tools/" + name);
}
export function cloudCall(
  step: AssistantStep,
  tool: Tool,
  id: string,
): CloudCall {
  const args = JSON.parse(step.text ?? "{}");
  if (!args || typeof args !== "object" || Array.isArray(args))
    throw Error("format");
  const keys = tool.inputSchema.properties;
  if ("mutationId" in keys) args.mutationId = id;
  if ("operationGroupId" in keys) args.operationGroupId = id;
  if (
    Object.keys(args).some((k) => !Object.hasOwn(keys, k)) ||
    tool.inputSchema.required?.some((k) => !Object.hasOwn(args, k))
  )
    throw Error("format");
  return {
    name: tool.name,
    scope: tool.scope,
    description: tool.description,
    args,
  };
}
export function sensitive(call: CloudCall) {
  return (
    !["read", "edit"].includes(call.scope) ||
    /delete|trash|share|publish|purge|batch|remove|revoke|workflow/.test(
      call.name,
    )
  );
}
