import type { AgentMode, agentContext } from "@luma/contracts";
import type { z } from "zod";
export type Context = z.infer<typeof agentContext>;
import { openDB } from "idb";
import { profile, space, online } from "./spaces";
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
  background?: boolean;
  mode?: AgentMode;
  choices?: string[];
  checkpoint?: { pass: number; summary: string };

  plan?: {
    steps: import("@luma/contracts").AssistantStep[];
    versions: Record<string, number>;
    following?: import("./cloud-tools").CloudCall[];
    receipts?: { id?: string; revision?: number; summary: string }[];
    cloud?: import("./cloud-tools").CloudCall;
    transform?: import("@luma/contracts").PageAction;
    conversion?: { note: string; table: string; keep: boolean };
    visibleRows?: Record<string, string[]>;
    duplicatesAllowed?: number[];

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
let sync = Promise.resolve();
export async function rounds(includeCloud = false) {
  const local = (await history((d) => d.getAll("rounds"))) as Round[];
  const byId = new Map(local.map((r) => [r.id, r]));
  if (includeCloud && online) {
    const remote = await api<{ turns: (Round & { outcome: string })[] }>(
      "ai/session",
      "POST",
      { action: "list" },
    ).catch(() => undefined);
    for (const t of remote?.turns ?? [])
      if (!byId.has(t.id))
        byId.set(t.id, {
          ...t,
          intent: { id: t.sources[0]?.id, mode: "chat" },
          answer: t.outcome === "pending" ? "此提案需在原设备确认" : t.answer,
        });
  }
  return [...byId.values()].sort((a, b) => a.at - b.at);
}
export async function saveRound(r: Round) {
  await history((d) => d.put("rounds", r));
  if (online && r.mode) {
    const turn = {
      id: r.id,
      thread: r.thread,
      at: r.at,
      question: r.question,
      answer: r.answer.slice(0, 12000),
      mode: r.mode,
      status: r.status,
      model: r.model,
      sources: r.sources,
      outcome:
        r.plan?.state ??
        (r.plan
          ? "pending"
          : r.proposals?.some((p) => p.state === "applied")
            ? "applied"
            : r.proposals?.length
              ? r.proposals.every((p) => p.state === "rejected")
                ? "rejected"
                : "pending"
              : "answer"),
    };
    sync = sync
      .then(() => api<void>("ai/session", "POST", { action: "save", turn }))
      .catch(() => {
        window.dispatchEvent(new Event("ai-sync-error"));
      });
  }
  window.dispatchEvent(new Event("ai-history"));
}
export async function clearRounds() {
  if (online) {
    await sync;
    await api("ai/session", "POST", { action: "clear" });
  }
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
  agent?: Context,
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
      agent,
      provider: s.provider,
      model: s.model,
      prompt,
      system,
    }),
    signal,
  });
  if (!res.ok)
    throw Error(
      [401, 403].includes(res.status)
        ? "auth"
        : res.status === 429
          ? "quota"
          : "network",
    );
  if (
    !res.body ||
    !res.headers.get("content-type")?.includes("text/event-stream")
  )
    throw Error("format");
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) throw Error("interrupted");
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
const errors: Record<string, string> = {
  auth: "登录已失效或没有访问权限，请重新登录",
  quota: "已达到今日调用上限",
  limit: "模型返回内容过长，请缩小任务范围",
  provider: "当前模型不可用，请检查模型设置",
  network: "无法连接模型服务，请稍后重试",
  format: "模型没有返回有效操作，未写入。请指定目标页面或字段。",
  interrupted: "响应中断，未执行操作，请重试",
  scope: "操作超出当前引用或可见范围，请用 @ 引用目标页面",
  rich: "笔记含特殊内容或篇幅过长，请选中要修改的文字后再试。",
  tool: "未找到对应的工作区操作，请明确要修改的内容。",
  noTable: "当前笔记没有可添加记录的表格，请先引用目标表格。",
  transform: "当前内容无法安全转换，请检查页面类型、空内容或锁定状态。",
  separate: "此任务含需单独确认的操作，请分步执行。未写入任何内容。",
  budget: "已达到本次任务的读取上限，请缩小范围后继续",
  model: "模型服务未能完成请求，请重试或切换模型",
  context: "上下文过长，请减少引用或缩小选区",
};
export const problem = (e: unknown) =>
  tr(
    e instanceof Error && Object.hasOwn(errors, e.message)
      ? errors[e.message]
      : e instanceof TypeError
        ? errors.network
        : errors.format,
  );
export const formulaInstruction =
  "Return only one formula without = or Markdown. Use {fieldId} references, arithmetic, IF, SUM, ROUND, ISBLANK, DATE_DIFF, TODAY.";
export const unfence = (s: string) =>
  s
    .trim()
    .replace(/^\x60\x60\x60[^\n]*\n/, "")
    .replace(/\x60\x60\x60$/, "")
    .trim();
