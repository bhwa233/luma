import type { WorkspaceDO } from "./workspace";
export interface Env {
  LUMA_PHOTON_URL?: string;
  LUMA_WEBHOOK_URL?: string;
  DB: D1Database;
  FILES: R2Bucket;
  WORKSPACE: DurableObjectNamespace<WorkspaceDO>;
  BETTER_AUTH_SECRET: string;
}
