import {
  operationNames,
  primaryField,
  readSheet,
  type Resource,
  type ChangeDetail,
} from "@luma/contracts";
import type { Round } from "./ai-client";
import { tr } from "./i18n";

export type RemoteChange = {
  seq: number;
  started: number;
  client: string;
  method: string;
  tool: keyof typeof operationNames;
  resource: string;
  record_id: string | null;
  mutation_id: string;
  revision: number;
  operation_group_id: string | null;
  count: number;
};
export type Part = {
  resource: string;
  title: string;
  action: string;
  count: number;
  rows?: ChangeDetail["changes"];
  remote?: RemoteChange;
};
export type Task = {
  key: string;
  at: number;
  source: "MCP" | "API" | "MCP / API" | "内置 AI" | "自动化";
  name: string;
  parts: Part[];
  info: string;
  partial?: boolean;
};
export function timeline(
  items: Resource[],
  rounds: Round[],
  remote: RemoteChange[],
) {
  const byId = new Map(items.map((r) => [r.id, r]));
  const tasks = new Map<string, Task>();
  for (const r of remote) {
    const source = r.method === "api" ? "API" : "MCP";
    const key = r.operation_group_id
      ? [r.client, r.operation_group_id].join(":")
      : "request:" + r.seq;
    const title = byId.get(r.resource)?.title || r.resource;
    const action = tr(operationNames[r.tool] ?? r.tool);
    let task = tasks.get(key);
    if (!task) {
      task = {
        key,
        source,
        name: action + " · " + title,
        at: r.started,
        info: r.operation_group_id ?? r.mutation_id,
        parts: [],
      };
      tasks.set(key, task);
    }
    if (task.source !== source) task.source = "MCP / API";
    task.parts.push({
      resource: r.resource,
      title,
      action,
      count: r.count,
      remote: r,
    });
    if (task.parts.length > 1)
      task.name =
        tr("本次任务") +
        " · " +
        Array.from(new Set(task.parts.map((p) => p.title))).join(" / ");
  }
  for (const r of rounds) {
    if (r.plan?.labels && r.appliedAt) {
      const key = "ai:" + r.id;
      const parts = r.plan.steps.map((s, i) => {
        const resource = s.op === "createNote" ? r.id + "-" + i : s.target;
        const [action, ...body] = r.plan!.labels![i].split("\n");
        return {
          resource,
          title: byId.get(resource)?.title ?? resource,
          action,
          count: 1,
          rows: [{ field: action, before: "", after: body.join("\n") }],
        };
      });
      tasks.set(key, {
        key,
        at: r.appliedAt,
        source: "内置 AI",
        name: r.question + (r.plan.state === "undone" ? "（已撤销）" : ""),
        parts,
        info: r.model + " · " + r.id,
      });
      continue;
    }
    const resource = r.intent.id;
    const rows = r.proposals
      ?.filter((p) => p.state === "applied" && p.before !== p.after)
      .map((p) => ({ field: p.label, before: p.before, after: p.after }));
    if (!resource || !rows?.length) continue;
    const title =
      byId.get(resource)?.title ||
      r.sources.find((p) => p.id === resource)?.title ||
      resource;
    const key = "ai:" + r.id;
    tasks.set(key, {
      key,
      at: r.appliedAt ?? r.at,
      source: "内置 AI",
      name: r.question || title,
      parts: [{ resource, title, action: title, rows, count: rows.length }],
      info: r.model + " · " + r.id,
    });
  }
  for (const page of items) {
    if (!page.workflowRuns?.length) continue;
    const names = new Map<string, string>();
    if (page.kind === "table") {
      const primary = primaryField(readSheet(page)).id;
      for (const row of page.rows) names.set(row.id, row.cells[primary]);
    }
    for (const run of page.workflowRuns) {
      if (run.origin === "preview" || (run.error && !run.failedStep)) continue;
      const parts = new Map<string, Part>();
      for (const c of run.changes) {
        if (
          c.before === c.after ||
          ["external", "webhook"].includes(c.target) ||
          (run.failedStep && c.step >= run.failedStep)
        )
          continue;
        const target = byId.get(c.target);
        const title = target?.title || c.target;
        const part: Part = parts.get(c.target) ?? {
          resource: c.target,
          title,
          action: run.name,
          rows: [],
          count: 0,
        };
        const record = names.get(c.row);
        const label =
          (
            {
              snapshot: tr("每日快照"),
              append: tr("追加到笔记"),
              note: tr("创建笔记"),
            } as Record<string, string>
          )[c.field] ?? c.field;
        part.rows!.push({
          field: record ? record + " · " + label : label,
          before: c.before || null,
          after: c.after,
        });
        part.count++;
        parts.set(c.target, part);
      }
      if (!parts.size) continue;
      const key = "flow:" + run.id;
      tasks.set(key, {
        key,
        source: "自动化",
        name: run.name,
        at: Date.parse(run.at),
        parts: [...parts.values()],
        info: page.title + " · v" + run.version + " · " + run.id,
        partial: !!run.error,
      });
    }
  }
  return [...tasks.values()].sort((a, b) => b.at - a.at);
}
