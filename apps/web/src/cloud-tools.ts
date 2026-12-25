import {
  operationNames,
  requiresReview,
  type AssistantStep,
} from "@luma/contracts";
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
  'For online workspace tasks prefer operation. Tools are ordered by relevance. Creating a table is create_table. Adding a row to an existing table is create_record. For custom table assistants or scheduled AI summaries use draft_workflow (inactive until simulated and separately published). Use a named definition, trigger manual or daily with hour, minute and zone, actions [{kind:"ai",value:"task instructions",external:{inputs:[{key:"source",field:"input field ID"}],outputs:[],summary:{field:"text or note field ID",path:"$"}}}]. Ask for missing inputs. First discover the exact operation using target=name without text. Then call operation with the same target and text containing a serialized JSON object following the returned schema. Omit mutationId and operationGroupId, the client supplies them. Never guess revisions. Use read for referenced sources and search for the directory. For create_table specify fields as [{id:"name",title:"名称",type:"text"}]. create_record cells use field IDs and string values. For related edits discover ALL operations in one steps array first, then propose up to 5 operations together. Use $1.id and $1.revision (1-based earlier result) as id and expectedRevision for a resource created by step 1. Never bundle destructive or sensitive actions. If a tool is missing use target as a keyword to find more tools. Example: {"steps":[{"op":"operation","target":"create_note"}]}. Do not claim success.';
export async function discover(name: string) {
  if (!Object.hasOwn(operationNames, name)) throw Error("tool");
  return api<Tool>("ai/tools/" + name);
}
export function cloudCall(
  step: AssistantStep,
  tool: Tool,
  id: string,
  group = id,
): CloudCall {
  const args = JSON.parse(step.text ?? "{}");
  if (!args || typeof args !== "object" || Array.isArray(args))
    throw Error("format");
  const keys = tool.inputSchema.properties;
  if ("mutationId" in keys) args.mutationId = id;
  if ("operationGroupId" in keys) args.operationGroupId = group;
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
  return requiresReview(call.name, call.scope);
}
