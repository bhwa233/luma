/// <reference types="@cloudflare/workers-types" />
import { Hono } from "hono";
import { DurableObject } from "cloudflare:workers";
export class WorkspaceDO extends DurableObject {}
const app = new Hono();
app.get("/api/health", (c) => c.json({ name: "Luma", storage: "local" }));
export default app;
