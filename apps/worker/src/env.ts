import type { WorkspaceDO } from "./workspace";
export interface Env {
  DB: D1Database;
  FILES: R2Bucket;
  WORKSPACE: DurableObjectNamespace<WorkspaceDO>;
  BETTER_AUTH_SECRET: string;
}
