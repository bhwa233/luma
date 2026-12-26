import { requiresReview, mayExecute } from "@luma/contracts";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { Context } from "hono";
import type { AppEnv } from "./auth";
import type { Scope } from "./operations";
import { clipperOperation } from "@luma/contracts";
type Result = { content: { type: "text"; text: string }[]; isError?: boolean };
export function registry(c: Context<AppEnv>) {
  const trace = c.get("trace");
  const ops = new Map<
    string,
    {
      description: string;
      scope: Scope;
      schema: z.ZodObject;
      run: (arg: unknown) => Promise<Result>;
    }
  >();
  function fail(code: number, text: string): Result {
    trace.code = code;
    return { isError: true, content: [{ type: "text", text }] };
  }
  function register<S extends z.ZodRawShape>(
    name: string,
    config: { description: string; inputSchema: S; scope?: Scope },
    handle: (arg: z.output<z.ZodObject<S>>) => Promise<Result>,
  ) {
    if (trace.clipper && !clipperOperation(name)) return;
    const schema = z.strictObject({
      ...config.inputSchema,
      ...("mutationId" in config.inputSchema
        ? {
            operationGroupId: z
              .string()
              .uuid()
              .optional()
              .describe(
                "同一次任务的多个写入可共用此 UUID，mutationId 仍须逐次独立",
              ),
          }
        : {}),
    });
    const scope =
      config.scope ?? ("mutationId" in config.inputSchema ? "edit" : "read");
    ops.set(name, {
      schema,
      scope,
      description: config.description,
      run: async (arg) => {
        const parsed = schema.safeParse(arg);
        if (!parsed.success) return fail(400, "参数无效");
        const { operationGroupId, ...input } = parsed.data as Record<
          string,
          unknown
        >;
        if (typeof operationGroupId === "string")
          trace.group = operationGroupId;
        const ids = input as { mutationId?: string; id?: string };
        if (ids.id) trace.resource = ids.id;
        if (ids.mutationId) trace.mutation = ids.mutationId;
        if (scope !== "read" && !trace.scopes.includes(scope) && !trace.clipper)
          return fail(403, "缺少权限 " + scope);
        try {
          return await handle(input as z.output<z.ZodObject<S>>);
        } catch {
          return fail(400, "操作失败，请检查参数或资源状态");
        }
      },
    });
  }
  async function serve() {
    if (trace.api) {
      const name = c.req.param("operation");
      if (trace.clipper && name && !clipperOperation(name))
        return c.json({ error: "Clipper permission only" }, 403);
      if (c.req.method === "GET" && !name)
        return c.json({
          operations: Array.from(ops, ([name, o]) => ({
            name,
            description: o.description,
            scope: o.scope,
            inputSchema: z.toJSONSchema(o.schema, { io: "input" }),
          })),
        });
      const op = name && ops.get(name);
      if (!op) return c.json({ error: "Unknown operation" }, 404);
      let args = await c.req.json().catch(() => null);
      if (c.req.path.startsWith("/api/ai/tools/")) {
        if (c.req.method === "GET")
          return c.json({
            name,
            scope: op.scope,
            description: op.description,
            inputSchema: z.toJSONSchema(op.schema, { io: "input" }),
          });
        if (args?.preview === true)
          return c.json({ valid: op.schema.safeParse(args.args).success });
        const request = z
          .strictObject({
            mode: z.enum(["Ask", "Plan", "Agent"]),
            confirmed: z.literal(true),
            scope: z.literal(op.scope),
            confirmName: z.string().optional(),
            args: z.record(z.string(), z.unknown()),
          })
          .safeParse(args);
        if (
          !request.success ||
          !mayExecute(request.data.mode, request.data.mode, op.scope, false) ||
          (requiresReview(name!, op.scope) && request.data.confirmName !== name)
        )
          return c.json({ error: "请确认操作及权限" }, 403);
        args = request.data.args;
      }
      const result = await op.run(args);
      const value = result.content[0].text;
      return Response.json(
        result.isError ? { error: value } : JSON.parse(value),
        { status: trace.code ?? (result.isError ? 400 : 200) },
      );
    }
    const server = new McpServer({ name: "luma", version: "1.1.0" });
    for (const [name, o] of ops)
      server.registerTool(
        name,
        {
          description: o.description + " [" + o.scope + "]",
          inputSchema: o.schema,
        },
        async (input) => o.run(input),
      );
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    await server.connect(transport);
    return transport.handleRequest(c.req.raw);
  }
  return { register, serve, fail };
}
