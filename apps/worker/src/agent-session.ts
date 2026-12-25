import { Agent, getAgentByName } from "agents";
import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from "cloudflare:workers";
import { z } from "zod";
import type { Env } from "./env";
import { agentModes } from "@luma/contracts";

const turn = z.object({
  id: z.string().uuid(),
  thread: z.string().uuid(),
  at: z.number().int(),
  question: z.string().max(8000),
  answer: z.string().max(12000),
  mode: agentModes,
  status: z.enum(["running", "done", "stopped", "error"]),
  outcome: z.enum(["pending", "rejected", "applied", "undone", "answer"]),
  model: z.string().max(400),
  sources: z
    .array(z.object({ id: z.string().max(200), title: z.string().max(500) }))
    .max(100),
});
// Keep conversation summaries separate from executable proposals. Only the
// initiating browser owns an approval and its version-bound local changes.
export class LumaSession extends Agent<Env> {
  onStart() {
    this.ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS turns(id TEXT PRIMARY KEY, at INTEGER, body TEXT)",
    );
  }
  history() {
    return this.ctx.storage.sql
      .exec<{ body: string }>(
        "SELECT body FROM turns ORDER BY at DESC LIMIT 100",
      )
      .toArray()
      .map((r) => JSON.parse(r.body) as z.infer<typeof turn>);
  }
  record(body: unknown) {
    const t = turn.parse(body);
    this.ctx.storage.sql.exec(
      "INSERT INTO turns VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body",
      t.id,
      t.at,
      JSON.stringify(t),
    );
    this.ctx.storage.sql.exec(
      "DELETE FROM turns WHERE id IN (SELECT id FROM turns ORDER BY at DESC LIMIT -1 OFFSET 100)",
    );
  }
  clearHistory() {
    this.ctx.storage.sql.exec("DELETE FROM turns");
  }
}
export function sessionAgent(env: Env, id: string) {
  return getAgentByName(env.LUMA_SESSION, id);
}
export const planning = z.object({
  prompt: z.string().min(1).max(48000),
  provider: z.string().max(150),
  model: z.string().max(150),
});
type Planning = z.infer<typeof planning>;
// The workflow never has an edit tool or a user approval. It can only
// produce a read-only plan from the explicitly submitted snapshots.
export class LumaPlanning extends WorkflowEntrypoint<Env, Planning> {
  async run(event: WorkflowEvent<Planning>, step: WorkflowStep) {
    const input = await step.do("check context", async () =>
      planning.parse(event.payload),
    );
    return step.do(
      "prepare plan",
      { retries: { limit: 0, delay: "1 second" }, timeout: "2 minutes" },
      async () => {
        const result = await this.env.WORKSPACE.getByName("personal").fetch(
          "https://workspace/ai/plan",
          { method: "POST", body: JSON.stringify(input) },
        );
        if (!result.ok) throw Error("model");
        return result.json<{ answer?: string; error?: string }>();
      },
    );
  }
}
