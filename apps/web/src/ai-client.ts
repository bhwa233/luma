import { openDB } from "idb";
import { profile, space } from "./spaces";
import { tr } from "./i18n";
import { api } from "./sync";
export type Intent = {
  id?: string;
  prompt?: string;
  mode?:
    "chat" | "append" | "title" | "replace" | "fill" | "formula" | "workflow";
  selection?: { from: number; to: number; text: string; revision: number };
  follow?: boolean;
  view?: { id: string; title: string; layout: string; total: number };
  cells?: { row: string; columns: string[] }[];
  field?: string;
  rows?: string[];
  columns?: string[];
  readonly?: boolean;
};
export function askAI(detail: Intent = {}) {
  window.dispatchEvent(new CustomEvent("luma-ai", { detail }));
}
export type Proposal = {
  before: string;
  after: string;
  label: string;
  row?: string;
  state?: "applied" | "rejected";
};
export type Round = {
  plan?: {
    steps: import("@luma/contracts").AssistantStep[];
    versions: Record<string, number>;
    columns?: Record<string, string[]>;
    state?: "applied" | "rejected" | "undone";
    labels?: string[];
    row?: string;
  };
  appliedAt?: number;
  id: string;
  thread: string;
  at: number;
  duration?: number;
  question: string;
  intent: Intent;
  revision?: number;
  answer: string;
  sources: { id: string; title: string }[];
  status: "running" | "done" | "error" | "stopped";
  model: string;
  tools?: { name: string; status: Round["status"]; count?: number }[];
  proposals?: Proposal[];
  message?: string;
};
const db = () =>
  openDB(space + ":ai", 1, {
    upgrade(d) {
      d.createObjectStore("rounds", { keyPath: "id" });
    },
  });
async function history<T>(
  fn: (d: Awaited<ReturnType<typeof db>>) => Promise<T>,
) {
  const d = await db();
  try {
    return await fn(d);
  } finally {
    d.close();
  }
}
export const rounds = async () =>
  ((await history((d) => d.getAll("rounds"))) as Round[]).sort(
    (a, b) => a.at - b.at,
  );
export async function saveRound(r: Round) {
  await history((d) => d.put("rounds", r));
  window.dispatchEvent(new Event("ai-history"));
}
export async function clearRounds() {
  await history((d) => d.clear("rounds"));
  window.dispatchEvent(new Event("ai-clear"));
  window.dispatchEvent(new Event("ai-history"));
}
export const policyKey = space + ":ai-policy";
export const policy = () => localStorage.getItem(policyKey) || "propose";
export type Settings = {
  services: {
    id: string;
    models: string[];
    base?: string;
    available: boolean;
  }[];
  bases: string[];
  provider: string;
  model: string;
  used: number;
  limit: number;
};
export const settings = (body: object = { action: "status" }) =>
  api<Settings>("ai/settings", "POST", body);
export const serviceName = (s: Settings) => s.provider + " · " + s.model;
export async function stream(
  s: Settings,
  prompt: string,
  system: string,
  signal: AbortSignal,
  append: (v: string) => void,
  proposal?: Intent["mode"] | "workspace",
) {
  const res = await fetch("/api/ai/chat", {
    method: "POST",
    headers: {
      "X-Luma": "1",
      "Content-Type": "application/json",
      ...(profile ? { "X-Luma-User": profile.userId } : {}),
    },
    body: JSON.stringify({
      proposal,
      provider: s.provider,
      model: s.model,
      prompt,
      system,
    }),
    signal,
  });
  if (
    !res.ok ||
    !res.body ||
    !res.headers.get("content-type")?.includes("text/event-stream")
  )
    throw Error();
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) throw Error();
      buffer += value;
      const lines = buffer.split("\n");
      buffer = lines.pop()!;
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const part = JSON.parse(line.slice(5));
        if (part.done) return;
        if (part.error) throw Error(part.error);
        if (typeof part.text === "string") append(part.text);
      }
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
}
export function toolSummary(r: Round) {
  return (r.tools ?? []).map(
    (t) =>
      tr(t.name) +
      " · " +
      tr(
        { running: "运行中", done: "完成", error: "失败", stopped: "已停止" }[
          t.status
        ],
      ) +
      (t.count === undefined ? "" : " · " + t.count),
  );
}
export const problem = (e: unknown) =>
  tr(
    e instanceof Error && e.message === "quota"
      ? "已达到今日调用上限"
      : "请求失败，请检查登录状态、模型服务和返回格式",
  );
export const formulaInstruction =
  "Return only one formula without = or Markdown. Use {fieldId} references, arithmetic, IF, SUM, ROUND, ISBLANK, DATE_DIFF, TODAY.";
export const unfence = (s: string) =>
  s
    .trim()
    .replace(/^\x60\x60\x60[^\n]*\n/, "")
    .replace(/\x60\x60\x60$/, "")
    .trim();
