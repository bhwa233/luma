import type { WorkspaceDO } from "./workspace";
export interface Env {
  ASSETS: Fetcher;
  LUMA_SESSION: DurableObjectNamespace<import("./agent-session").LumaSession>;
  LUMA_PLANNING: Workflow<{ prompt: string; provider: string; model: string }>;
  AI?: Ai;
  LUMA_AI_BASES?: string;
  LUMA_AI_MODELS?: string;
  LUMA_HTTP_CONNECTIONS?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
  MAIL?: SendEmail;
  ACCOUNT_MAIL?: SendEmail;
  GOOGLE_CLIENT_ID?: string;
  MAIL_FROM?: string;
  MAIL_TO?: string;
  TURNSTILE_SECRET?: string;
  TURNSTILE_SITE_KEY?: string;
  LUMA_PHOTON_URL?: string;
  LUMA_VALHALLA_URL?: string;
  LUMA_WEBHOOK_URL?: string;
  DB: D1Database;
  FILES: R2Bucket;
  WORKSPACE: DurableObjectNamespace<WorkspaceDO>;
  LUMA_TOKEN_KEY?:string;
  BETTER_AUTH_SECRET: string;
}
