import type { WorkspaceDO } from "./workspace";
export interface Env {
  DB: D1Database;
  FILES: R2Bucket;
  WORKSPACE: DurableObjectNamespace<WorkspaceDO>;
  OWNER_KEY: string;
}
