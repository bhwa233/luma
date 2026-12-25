import { test, expect, type Page } from "@playwright/test";
import { simulate, validateFlow } from "../packages/automation/src";
import {
  type SheetResource,
  type Definition,
  validateResources,
} from "../packages/contracts/src";
import { executeExternal, atPath } from "../apps/worker/src/external";
import { Assistant } from "../apps/worker/src/ai";
import type { Env } from "../apps/worker/src/env";
test("外部动作只在执行时请求，按字段写回，关联摘要去重", async () => {
  const table: SheetResource = {
    id: "prices",
    title: "行情",
    revision: 1,
    parent: null,
    kind: "table",
    fields: [
      { id: "symbol", type: "text", title: "代码" },
      { id: "price", type: "number", title: "价格" },
      { id: "note", type: "note", title: "报告" },
    ],
    rows: [{ id: "one", cells: { symbol: "AAA" } }],
  };
  const def: Definition = {
    name: "报告",
    trigger: "daily",
    interval: 60,
    actions: [
      {
        kind: "http",
        value: "summarize",
        external: {
          connection: "quotes",
          inputs: [{ key: "symbol", field: "symbol" }],
          outputs: [{ path: "$.data[0].price", field: "price" }],
          summary: { path: "$.report", field: "note", notify: true },
        },
      },
    ],
  };
  const env = {
    LUMA_HTTP_CONNECTIONS: JSON.stringify({
      quotes: { url: "https://example.org/quote", params: ["symbol"] },
    }),
  } as Env;
  let calls = 0,
    summaries = 0;
  const ai = {
    async complete() {
      summaries++;
      return "results";
    },
  } as unknown as Assistant;
  const fetch = globalThis.fetch;
  globalThis.fetch = async (u) => {
    expect(String(u)).toBe("https://example.org/quote?symbol=AAA");
    calls++;
    return Response.json({ data: [{ price: 32.16 }], report: "new results" });
  };
  try {
    const run = simulate(def, table, [table]);
    expect(calls).toBe(0);
    expect(run.error).toBeUndefined();
    expect(run.changes[0].target).toBe("external");
    const result = await executeExternal(
      env,
      ai,
      table,
      structuredClone(run),
      def.actions[0],
      () => false,
    );
    expect(table.rows[0].cells).toMatchObject({
      price: "32.16",
      note: result.notes[0].id,
    });
    expect(table.reminders?.length).toBe(1);
    validateResources([table, ...result.notes]);
    const replay = await executeExternal(
      env,
      ai,
      table,
      run,
      def.actions[0],
      (id) => result.receipts.includes(id),
    );
    expect(replay.notes).toHaveLength(0);
    expect(summaries).toBe(1);
    env.LUMA_HTTP_CONNECTIONS = JSON.stringify({
      quotes: {
        url: "https://example.org/report",
        method: "POST",
        params: ["symbol"],
        body: { period: "latest" },
      },
    });
    env.AI = {
      toMarkdown: async () => ({ data: "quarterly earnings" }),
    } as unknown as Ai;
    globalThis.fetch = async (_u, options) => {
      expect(options?.method).toBe("POST");
      expect(new Headers(options?.headers).get("Idempotency-Key")).toBeTruthy();
      expect(JSON.parse(String(options?.body))).toEqual({
        period: "latest",
        symbol: "AAA",
      });
      return new Response("fixture", {
        headers: { "content-type": "application/pdf" },
      });
    };
    const step = def.actions[0];
    step.external!.outputs = [];
    step.external!.summary!.path = "$";
    const resultPdf = await executeExternal(
      env,
      ai,
      table,
      simulate(def, table, [table]),
      step,
      () => false,
    );
    expect(resultPdf.notes).toHaveLength(1);
    expect(summaries).toBe(2);
    const over = {
      ...table,
      rows: Array.from({ length: 21 }, (_, j) => ({
        id: "r" + j,
        cells: { symbol: "ABC" },
      })),
    };
    expect(simulate(def, over, [over])).toMatchObject({
      error: "limit",
      changes: [],
    });

    expect(
      validateFlow({ ...def, trigger: "change" }, table, [table]),
    ).toBeTruthy();
    expect(() => atPath({}, "$.constructor")).toThrow();
  } finally {
    globalThis.fetch = fetch;
  }
});
async function mock(p: Page) {
  await p.route("**/api/ai/settings", (r) =>
    r.fulfill({
      json: {
        provider: "cloudflare",
        model: "demo",
        limit: 10,
        used: 0,
        bases: [],
        services: [{ id: "cloudflare", available: true, models: ["demo"] }],
      },
    }),
  );
  await p.route("**/api/ai/chat", (r) =>
    r.fulfill({
      contentType: "text/event-stream",
      body: 'data: {"text":"改写"}\n\ndata: {"text":"成功"}\n\ndata: {"done":true}\n\n',
    }),
  );

  await p.goto("/#intro");
  await expect(p.locator(".tiptap").first()).toBeVisible();
}
test("AI 追加须确认，保存后可重载，内置操作保留差异", async ({ page: p }) => {
  await mock(p);
  await p.getByLabel("打开 AI", { exact: true }).click();
  const ai = p.locator(".ai-panel");
  await ai.getByLabel("更多操作").click();
  await p.getByRole("menuitem", { name: "追加到笔记" }).click();
  await respond(p, JSON.stringify({ change: "改写成功" }));
  await ai.locator("textarea").fill("追加一个段落");
  await ai.getByLabel("发送给 AI").click();

  await expect(
    ai.getByText("改写成功", { exact: false }).first(),
  ).toBeVisible();
  await expect(p.locator(".tiptap").first()).not.toContainText("改写成功");
  await ai.getByRole("button", { name: "确认添加", exact: true }).click();
  await expect(ai.getByText("已应用")).toBeVisible();
  await expect(p.locator(".tiptap").first()).toContainText("改写成功");
  await p.reload();
  await expect(p.locator(".tiptap").first()).toContainText("改写成功");
  await p.goto("/#/activity");
  await p.getByRole("button", { name: "内置 AI" }).click();
  await expect(p.getByText("追加一个段落").first()).toBeVisible();
});
test("AI 变更遇到并发修改拒绝应用", async ({ page: p }) => {
  await mock(p);
  await p.getByLabel("打开 AI", { exact: true }).click();
  const ai = p.locator(".ai-panel");
  await ai.getByLabel("更多操作").click();
  await p.getByRole("menuitem", { name: "生成标题" }).click();
  await ai.locator("textarea").fill("生成标题");
  await ai.getByLabel("发送给 AI").click();

  await expect(
    ai.getByRole("button", { name: "应用", exact: true }),
  ).toBeEnabled();
  await p.locator(".tiptap").first().press("End");
  await p.keyboard.insertText("new");
  await expect(ai.getByText("内容已变更")).toBeVisible();
  await expect(
    ai.getByRole("button", { name: "应用", exact: true }),
  ).toBeDisabled();
});
function respond(p: Page, text: string) {
  return p.route("**/api/ai/chat", (r) =>
    r.fulfill({
      contentType: "text/event-stream",
      body: "data: " + JSON.stringify({ text }) + '\n\ndata: {"done":true}\n\n',
    }),
  );
}
test("AI 公式三行预览与二次确认", async ({ page: p }) => {
  await mock(p);
  await respond(p, "1+2");
  await p.goto("/#plan");
  await p.getByLabel("新增字段").click();
  await p.getByLabel("字段名称").fill("计算");
  await p.getByLabel("字段类型").click();
  await p.getByRole("option", { name: "公式", exact: true }).click();
  await p.getByRole("button", { name: "编辑公式" }).click();
  await p.getByPlaceholder("描述你想计算的内容").fill("一加二");
  await p.getByRole("button", { name: "用 AI 写公式" }).click();

  await expect(p.getByText("1 · 3", { exact: true })).toBeVisible();
  await p.getByRole("button", { name: "应用公式" }).click();
  await expect(p.getByLabel("公式表达式")).toHaveValue("1+2");
});
test("AI 选区与 Markdown、公式、来源", async ({ page: p }) => {
  await mock(p);
  const editor = p.locator(".tiptap").first();
  await editor.press("Control+Home");
  await p.keyboard.press("Shift+End");
  await p.getByRole("button", { name: "AI", exact: true }).click();
  const ai = p.locator(".ai-panel");
  await ai.getByRole("button", { name: "润色" }).click();
  await ai.getByLabel("发送给 AI").click();

  await ai.getByRole("button", { name: "应用", exact: true }).click();
  await expect(editor).toContainText("改写成功");
  await ai.getByLabel("新对话").click();
  await respond(
    p,
    "**摘要**\n\n```js\nconst x = 1;\n```\n\n$$x^2$$\n\n[表格](#memo=plan)\n\n![private](https://example.org/leak)",
  );
  await ai.locator("textarea").fill("总结");
  await ai.getByLabel("发送给 AI").click();

  await expect(
    ai.locator('[data-streamdown="strong"]').filter({ hasText: "摘要" }),
  ).toBeVisible();
  await expect(ai.locator("code")).toContainText("const x = 1");
  await expect(ai.locator(".katex").first()).toBeVisible();
  await expect(ai.locator("img")).toHaveCount(0);
  await ai.locator('a[href="#memo=plan"]').click();
  await expect(p.locator(".vgrid canvas")).toBeVisible();
});
test("搜索问 AI，直接发送无需确认", async ({ page: p }) => {
  await mock(p);
  let sent = false;
  p.on("request", (r) => {
    if (r.url().includes("/api/ai/chat")) sent = true;
  });
  await p.keyboard.press("Control+k");
  await p.getByRole("tab", { name: "问 AI" }).click();
  await p.getByRole("combobox", { name: "搜索" }).fill("今天如何安排");
  await p.getByText("仅发送问题").click();
  const ai = p.locator(".ai-panel");
  await expect(ai.locator("textarea")).toHaveValue("今天如何安排");
  await ai.getByLabel("发送给 AI").click();
  await expect.poll(() => sent).toBeTruthy();
  await expect(p.getByText("发送前确认")).toHaveCount(0);
});
import { DatabaseSync } from "node:sqlite";
test("Workers AI 分片流、配额与凭据隔离", async () => {
  const db = new DatabaseSync(":memory:");
  const sql = {
    exec(stmt: string, ...args: string[]) {
      if (stmt.startsWith("CREATE")) db.exec(stmt);
      else {
        const rows = db.prepare(stmt).all(...args);
        return { toArray: () => rows };
      }
    },
  } as unknown as SqlStorage;
  const env = {
    LUMA_AI_MODELS: "demo",
    AI: {
      run: async () =>
        new ReadableStream({
          start(out) {
            const bytes = new TextEncoder().encode(
              'data: {"response":"摘要"}\n\ndata: [DONE]\n\n',
            );
            out.enqueue(bytes.slice(0, 20));
            out.enqueue(bytes.slice(20));
            out.close();
          },
        }),
    },
  } as unknown as Env;
  const ai = new Assistant(sql, env);
  try {
    const service = {
      id: "sandbox",
      models: ["demo"],
      base: "https://api.openai.com/v1",
      key: "not-a-real-key",
    };
    await expect(
      ai.settings({
        action: "add",
        service: { ...service, base: "https://other.example.org/" },
      }),
    ).rejects.toThrow();
    expect(
      await (await ai.settings({ action: "add", service })).text(),
    ).not.toContain(service.key);
    const originalFetch = globalThis.fetch;
    try {
      let workspace = false,
        native = false;
      globalThis.fetch = async (_url, init) => {
        const { tools } = JSON.parse(String(init?.body));
        if (native) {
          const names = tools.map(
            (t: { function: { name: string } }) => t.function.name,
          );
          expect(names).toContain("insert");
          expect(names).not.toContain("append");
        } else
          expect(tools[0].function.name).toBe(
            workspace ? "workspace" : "proposeChange",
          );
        const delta = {
          tool_calls: [
            {
              index: 0,
              id: "call1",
              type: "function",
              function: {
                name: native
                  ? "insert"
                  : workspace
                    ? "workspace"
                    : "proposeChange",
                arguments: JSON.stringify(
                  native
                    ? {
                        target: "plan",
                        values: [{ field: "task", value: "记录丙" }],
                      }
                    : workspace
                      ? {
                          steps: [
                            {
                              op: "insert",
                              target: "plan",
                              values: [{ field: "task", value: "记录乙" }],
                            },
                          ],
                        }
                      : { change: "记录甲" },
                ),
              },
            },
          ],
        };
        return new Response(
          "data: " +
            JSON.stringify({
              choices: [{ index: 0, delta, finish_reason: "tool_calls" }],
            }) +
            "\n\ndata: [DONE]\n\n",
          { headers: { "Content-Type": "text/event-stream" } },
        );
      };
      const response = await ai
        .stream(
          {
            provider: "sandbox",
            model: "demo",
            proposal: "append",
            prompt: "追加记录甲",
          },
          new AbortController().signal,
        )
        .text();
      expect(response).toContain("记录甲");
      workspace = true;
      expect(
        await ai
          .stream(
            {
              provider: "sandbox",
              model: "demo",
              proposal: "workspace",
              prompt: "加一行记录乙",
            },
            new AbortController().signal,
          )
          .text(),
      ).toContain("记录乙");
      native = true;
      expect(
        await ai
          .stream(
            {
              provider: "sandbox",
              model: "demo",
              proposal: "workspace",
              agent: { mode: "Agent", notes: false, tables: true },
              prompt: "加一行记录丙",
            },
            new AbortController().signal,
          )
          .text(),
      ).toContain("记录丙");
    } finally {
      globalThis.fetch = originalFetch;
    }
    await ai.settings({
      action: "defaults",
      model: "demo",
      provider: "cloudflare",
      limit: 4,
    });
    expect(
      await ai.stream({ prompt: "hello" }, new AbortController().signal).text(),
    ).toContain("摘要");
    await expect(ai.complete("again")).rejects.toThrow("quota");
  } finally {
    db.close();
  }
});
test("AI 按当前视图填充列，可逐行拒绝或应用", async ({ page: p }) => {
  await mock(p);
  await p.goto("/#plan");
  await p.route("**/api/ai/chat", (r) => {
    const { sources } = JSON.parse(r.request().postDataJSON().prompt);
    const text = JSON.stringify(
      sources[0].rows.slice(0, 2).map(({ id }: { id: string }, j: number) => ({
        row: id,
        value: "AI draft " + j,
      })),
    );
    return r.fulfill({
      contentType: "text/event-stream",
      body: "data: " + JSON.stringify({ text }) + '\n\ndata: {"done":true}\n\n',
    });
  });
  await p.locator(".vgrid canvas").waitFor();
  await p.getByLabel("打开 AI", { exact: true }).click();
  const ai = p.locator(".ai-panel");
  await ai.getByLabel("更多操作").click();
  await p.getByRole("menuitem", { name: "填充列", exact: true }).click();
  await ai.locator("textarea").fill("填写任务");
  await ai.getByLabel("发送给 AI").click();

  await expect(ai.getByRole("button", { name: "全部应用" })).toBeVisible();
  await ai.getByRole("button", { name: "拒绝", exact: true }).first().click();
  await ai.getByRole("button", { name: "应用", exact: true }).click();
  await expect(ai.getByText("已应用")).toBeVisible();
  await expect(ai.getByText("已拒绝")).toBeVisible();
});
test("停止 AI 不生成写入提案", async ({ page: p }) => {
  await mock(p);
  await p.route("**/api/ai/chat", () => {});
  await p.getByLabel("打开 AI", { exact: true }).click();
  const ai = p.locator(".ai-panel");
  await ai.locator("textarea").fill("等待");
  await ai.getByLabel("发送给 AI").click();

  await ai.getByLabel("停止", { exact: true }).click();
  await expect(ai.getByRole("alert")).toHaveText("已停止");
  await expect(
    ai.getByRole("button", { name: "应用", exact: true }),
  ).toHaveCount(0);
});
test("定时行情配置模拟、确认发布及重载", async ({ page: p }) => {
  await p.route("**/api/ai/connections", (r) =>
    r.fulfill({ json: [{ id: "quotes", method: "GET", params: ["symbol"] }] }),
  );
  await p.goto("/#plan");
  await p.getByRole("button", { name: "工作区自动化" }).click();
  await p.getByText("新建工作流").click();
  await p.getByLabel("工作流名称").fill("定时行情");
  const pick = async (label: string, value: string) => {
    await p.getByRole("combobox", { name: label, exact: true }).click();
    await p.getByRole("option", { name: value, exact: true }).click();
  };
  await pick("触发时机", "每天定时");
  await pick("重复周期", "按分钟或小时");
  await p.getByLabel("间隔分钟（60 为每小时）").fill("45");
  await p
    .getByRole("navigation", { name: "工作流步骤" })
    .getByText("更新当前记录")
    .click();
  await pick("动作类型", "HTTP 请求");
  await pick("HTTP 连接", "GET · quotes");
  await p.getByRole("button", { name: "添加映射" }).click();
  await p.getByLabel("响应路径", { exact: true }).fill("$.price");
  await p.getByText("模拟执行").click();
  await expect(p.getByRole("dialog")).toContainText("8 条记录");
  await p.getByText("确认发布").click();
  await p.getByText("确认发送").click();
  await expect(p.getByRole("status", { includeHidden: true })).toHaveText(
    "已保存到本地",
  );
  // Wait for the actual committed work-flow before reloading rather than a stale status label.
  await expect
    .poll(() =>
      p.evaluate(
        () =>
          new Promise<boolean>((resolve, reject) => {
            const r = indexedDB.open("luma");
            r.onerror = () => reject(r.error);
            r.onsuccess = () => {
              const db = r.result;
              const q = db
                .transaction("resources")
                .objectStore("resources")
                .get("plan");
              q.onerror = () => {
                db.close();
                reject(q.error);
              };
              q.onsuccess = () => {
                db.close();
                resolve(
                  !!q.result?.workflows?.some(
                    (w: any) => w.live?.name === "定时行情" && w.enabled,
                  ),
                );
              };
            };
          }),
      ),
    )
    .toBe(true);
  await p.reload();
  await p.getByRole("button", { name: "工作区自动化" }).click();
  await p.getByRole("button", { name: "编辑工作流" }).click();
  await expect(p.getByLabel("间隔分钟（60 为每小时）")).toHaveValue("45");
  await p
    .getByRole("navigation", { name: "工作流步骤" })
    .getByText("HTTP 请求")
    .click();
  await expect(p.getByLabel("响应路径", { exact: true })).toHaveValue(
    "$.price",
  );
});
test("bhwa-stock 限制六位代码并将文本行情转成数字", async () => {
  const { parseStock } = await import("../apps/worker/src/external");
  const payload = {
    content: "🇨🇳 贵州茅台(600519): 1530 (📈+1.94%)",
    type: "text",
  };
  expect(parseStock(payload, "600519")).toMatchObject({
    symbol: "600519",
    name: "贵州茅台",
    price: 1530,
    changePercent: 1.94,
  });
  expect(
    parseStock(
      { ...payload, content: "某公司(000001): 10.20 (📉-0.5%)" },
      "000001",
    ),
  ).toMatchObject({ price: 10.2, changePercent: -0.5 });
  expect(() => parseStock(payload, "000001")).toThrow();
  expect(() =>
    parseStock({ ...payload, content: "未找到股票" }, "600519"),
  ).toThrow();
  const table: SheetResource = {
    kind: "table",
    title: "报价",
    id: "quotes",
    revision: 0,
    parent: null,
    fields: [
      { id: "code", type: "text", title: "代码" },
      { id: "price", type: "number", title: "价格" },
    ],
    rows: [{ id: "one", cells: { code: "600519" } }],
  };
  const def: Definition = {
    name: "报价",
    trigger: "manual",
    actions: [
      {
        kind: "http",
        value: "",
        external: {
          connection: "bhwa-stock",
          inputs: [{ key: "symbol", field: "code" }],
          outputs: [{ path: "$.price", field: "price" }],
        },
      },
    ],
  };
  const run = () =>
    executeExternal(
      {} as Env,
      {} as Assistant,
      table,
      simulate(def, table, [table]),
      def.actions[0],
      () => false,
    );
  const original = globalThis.fetch;
  let calls = 0;
  try {
    globalThis.fetch = async (url, options) => {
      calls++;
      expect(String(url)).toBe(
        "https://api.bhwa233.com/api/command?command=s%20600519",
      );
      expect(options?.redirect).toBe("manual");
      return Response.json(payload);
    };
    await run();
    expect(table.rows[0].cells.price).toBe("1530");
    table.rows[0].cells.code = "600519&command=x";
    await expect(run()).rejects.toThrow("symbol");
    expect(calls).toBe(1);
  } finally {
    globalThis.fetch = original;
  }
});

test("顺序写回、快照同日去重和 AI 失败隔离", async () => {
  const { pipeline, previewRequest } =
    await import("../apps/worker/src/external");
  const source: SheetResource = {
    id: "stock",
    kind: "table",
    title: "行情",
    parent: null,
    revision: 2,
    fields: [
      { id: "code", title: "代码", type: "text" },
      { id: "price", title: "价格", type: "number" },
      { id: "brief", title: "简报", type: "text" },
    ],
    rows: [{ id: "m", cells: { code: "600519" } }],
  };
  const history: SheetResource = {
    ...source,
    id: "history",
    fields: [...source.fields!, { id: "day", type: "date", title: "日期" }],
    rows: [],
  };
  const def: Definition = {
    name: "行情",
    trigger: "manual",
    zone: "Asia/Shanghai",
    actions: [
      {
        kind: "http",
        value: "",
        external: {
          connection: "bhwa-stock",
          inputs: [{ key: "symbol", field: "code" }],
          outputs: [{ path: "$.price", field: "price" }],
        },
        snapshot: {
          table: "history",
          date: "day",
          fields: [{ from: "price", to: "price" }],
        },
      },
      {
        kind: "ai",
        value: "总结",
        external: {
          inputs: [{ key: "price", field: "price" }],
          outputs: [],
          summary: { path: "$", field: "brief" },
        },
      },
    ],
  };
  expect(validateFlow(def, source, [source, history])).toBe("");
  const original = globalThis.fetch;
  let price = 100;
  globalThis.fetch = async () =>
    Response.json({
      content: "贵州茅台(600519): " + price + " (+1%)",
      type: "text",
    });
  try {
    const execute = (
      table: SheetResource,
      prev: SheetResource,
      fail = false,
    ) => {
      const run = simulate(def, table, [table, prev]);
      run.at = "2026-01-04T16:01:00Z";
      return pipeline(
        {} as Env,
        {
          complete: async (prompt: string) => {
            expect(prompt).toContain(String(price));
            if (fail) throw Error("quota");
            return "价格 " + price;
          },
        } as Assistant,
        table,
        run,
        def,
        () => false,
        () => prev,
      );
    };
    const one = await execute(source, history);
    expect(one.run.error).toBeUndefined();
    expect(one.table.rows[0].cells.brief).toBe("价格 100");
    const first = one.targets.get(history.id)!;
    expect(first.rows[0].cells).toMatchObject({
      day: "2026-01-05",
      price: "100",
    });
    price = 105;
    const two = await execute(one.table, first, true);
    expect(two.run).toMatchObject({
      error: "external",
      failedStep: 2,
      reason: "quota",
    });
    expect(two.table.rows[0].cells).toMatchObject({
      price: "105",
      brief: "价格 100",
    });
    expect(two.targets.get(history.id)?.rows).toHaveLength(1);
    expect(two.targets.get(history.id)?.rows[0].cells.price).toBe("105");
    expect(first.rows[0].cells.price).toBe("100");
    expect(two.notes).toEqual([]);
    expect(
      two.run.changes.filter((c) => c.target === history.id),
    ).toMatchObject([{ before: "100", after: "105" }]);
    await expect(
      previewRequest(
        {
          LUMA_HTTP_CONNECTIONS: JSON.stringify({
            post: {
              url: "https://example.org",
              params: ["symbol"],
              method: "POST",
            },
          }),
        } as Env,
        "post",
        { symbol: "600519" },
      ),
    ).rejects.toThrow("connection");
  } finally {
    globalThis.fetch = original;
  }
});

test("行情请求确认、响应映射、多步骤与管理页筛选", async ({ page: p }) => {
  let calls = 0;
  await p.route("**/api/ai/connections", (r) =>
    r.fulfill({ json: [{ id: "quote", method: "GET", params: ["symbol"] }] }),
  );
  await p.route("**/api/ai/preview-http", (r) => {
    calls++;
    return r.fulfill({
      json: { values: [{ path: "$.price", value: "1530" }] },
    });
  });
  await p.goto("/#plan");
  await p.getByRole("button", { name: "工作区自动化" }).click();
  await p.getByText("新建工作流").click();
  await p.getByLabel("工作流名称").fill("自动更新股票");
  const pick = async (name: string, value: string) => {
    await p.getByRole("combobox", { name, exact: true }).click();
    await p.getByRole("option", { name: value, exact: true }).click();
  };
  await pick("触发时机", "每天定时");
  await pick("重复周期", "周一至周五");
  await p.locator("input[type=time]").fill("15:37");
  await p
    .getByRole("navigation", { name: "工作流步骤" })
    .getByText("更新当前记录")
    .click();
  await pick("动作类型", "HTTP 请求");
  await pick("HTTP 连接", "GET · quote");
  await p.getByText("测试请求", { exact: true }).click();
  expect(calls).toBe(0);
  await p.getByText("确认发送").click();
  await p.getByText("$.price", { exact: true }).click();
  await expect(p.getByLabel("响应路径", { exact: true })).toHaveValue(
    "$.price",
  );
  await p.getByText("添加动作").click();
  await expect(p.getByLabel("摘要写入字段")).toBeVisible();
  await p.getByLabel("移除动作").last().click();
  await p.getByText("模拟执行").click();
  await p.getByText("确认发布").click();
  await p.getByText("确认发送").click();
  await expect(p.getByText(/周一至周五 15:37/)).toBeVisible();
  await p.getByLabel("搜索自动化或来源").fill("没有此任务");
  await expect(p.getByText("没有匹配的自动化")).toBeVisible();
  await p.getByLabel("搜索自动化或来源").clear();
  await p.getByRole("button", { name: "停用", exact: true }).click();
  await expect(
    p.getByRole("button", { name: "启用", exact: true }),
  ).toBeVisible();
  expect(calls).toBe(1);
});

test("右上角 AI 与快捷键引用筛选后的当前视图和实时选区，切换视图不丢输入", async ({
  page: p,
}) => {
  await mock(p);
  await p.goto("/#plan");
  await p.getByRole("button", { name: "新建视图", exact: true }).click();
  await p.getByLabel("视图名称").fill("已完成任务");
  await p.getByText("创建视图").click();
  await p.getByText("筛选", { exact: true }).click();
  await p.getByLabel("按状态筛选").click();
  await p.getByRole("option", { name: "已完成" }).click();
  await expect(p.getByText("共 3 条记录")).toBeVisible();
  const grid = p.locator(".vgrid canvas");
  await grid.click({ position: { x: 65, y: 95 } });
  await p.getByLabel("打开 AI", { exact: true }).click();
  const ai = p.locator(".ai-panel");
  await expect(ai.getByText(/迭代计划 · 已完成任务/)).toBeVisible();
  await expect(ai.getByText(/选区 · 1 · 任务/)).toBeVisible();
  await ai.locator("textarea").fill("分析当前选区");
  const request = p.waitForRequest("**/api/ai/chat");
  await ai.getByLabel("发送给 AI").click();

  const payload = JSON.parse((await request).postDataJSON().prompt).sources[0];
  expect(payload.view.title).toBe("已完成任务");
  expect(payload.rows).toHaveLength(3);
  expect(payload.selectedCells).toEqual([
    { row: payload.rows[1].id, columns: ["task"] },
  ]);
  expect(payload.rows[1].values[0]).toContain("Markdown");
  await ai.locator("textarea").fill("继续分析");
  const box = (await grid.boundingBox())!;
  await p.mouse.move(box.x + 50, box.y + 55);
  await p.mouse.down();
  await p.mouse.move(box.x + 75, box.y + 99, { steps: 8 });
  await p.mouse.up();
  await expect(ai.getByText(/选区 · 2 · 任务/)).toBeVisible();
  await p.getByRole("button", { name: "默认视图", exact: true }).click();
  await expect(ai.getByText(/迭代计划 · 默认视图/)).toBeVisible();
  await expect(ai.getByText(/选区 ·/)).toHaveCount(0);
  await expect(ai.locator("textarea")).toHaveValue("继续分析");
  await p.getByLabel("打开 AI", { exact: true }).click();
  await grid.click({ position: { x: 65, y: 54 } });
  await p.keyboard.press("Control+j");
  await expect(ai.getByText(/选区 · 1 · 任务/)).toBeVisible();
  await p.goto("/#interview");
  await expect(ai.getByText(/迭代计划 ·/)).toHaveCount(0);
  await expect(ai.getByText(/选区 ·/)).toHaveCount(0);
});

for (const theme of ["dark", "light"] as const) {
  test("手机 AI 面板覆盖正文并避开键盘 · " + theme, async ({ page: p }) => {
    await p.setViewportSize({ width: 390, height: 844 });
    await p.emulateMedia({ colorScheme: theme });
    await p.goto("/#intro");
    await p.getByLabel("打开 AI", { exact: true }).click();
    const panel = p.locator(".ai-panel");
    await expect(panel).toBeVisible();
    const paper = await p.evaluate(
      () => getComputedStyle(document.body).backgroundColor,
    );
    expect(paper).not.toBe("rgba(0, 0, 0, 0)");
    await expect(panel).toHaveCSS("background-color", paper);
    await expect(panel).toHaveCSS("width", "390px");
    await expect(panel.getByLabel("全屏", { exact: true })).toBeHidden();
    await panel.locator("textarea").fill("手机输入");
    await p.evaluate(() => {
      Object.defineProperty(window.visualViewport!, "height", {
        configurable: true,
        value: innerHeight - 320,
      });
      window.visualViewport!.dispatchEvent(new Event("resize"));
    });
    await expect(panel).toHaveCSS("padding-bottom", "320px");
    const send = panel.getByLabel("发送给 AI");
    await expect(send).toBeVisible();
    expect(
      await send.evaluate((el) => el.getBoundingClientRect().bottom),
    ).toBeLessThanOrEqual(524);
    await panel.getByLabel("关闭 AI").click();
    await expect(panel).toBeHidden();
    await expect(p.locator(".tiptap").first()).toBeVisible();
  });
}

test("普通问答和单次追加分离，模型拒绝不会成为提案", async ({ page: p }) => {
  await mock(p);
  await p.getByLabel("打开 AI", { exact: true }).click();
  const panel = p.locator(".ai-panel");
  await expect(panel.getByRole("combobox")).toHaveCount(0);
  const send = async (q: string, result: string) => {
    await respond(p, result);
    await panel.locator("textarea").fill(q);
    await panel.getByLabel("发送给 AI").click();
  };
  await send("追加到当前笔记一个任务", JSON.stringify({ change: "任务甲" }));
  await panel.getByRole("button", { name: "取消", exact: true }).click();
  await send("已经有这个任务了吗？", "**已经有了**");
  await expect(
    panel.locator('[data-streamdown="strong"]').filter({ hasText: "已经有了" }),
  ).toBeVisible();
  await send("追加任务甲", "不需要重复写入");
  await expect(
    panel.getByText("不需要重复写入", { exact: true }),
  ).toBeVisible();
  await expect(panel.getByText("已拒绝")).toHaveCount(1);
  await expect(panel.getByRole("button", { name: "确认添加" })).toHaveCount(0);
  await expect(p.locator(".tiptap").first()).not.toContainText("任务甲");
});
test("AI 返回字段 ID 时公式编辑器显示字段标题", async ({ page: p }) => {
  await mock(p);
  await respond(p, "DATE_DIFF({due}, TODAY())");
  await p.goto("/#plan");
  await p.getByLabel("新增字段").click();
  await p.getByLabel("字段名称").fill("天数");
  await p.getByLabel("字段类型").click();
  await p.getByRole("option", { name: "公式", exact: true }).click();
  await p.getByRole("button", { name: "编辑公式" }).click();
  await p.getByPlaceholder("描述你想计算的内容").fill("剩余天数");
  await p.getByRole("button", { name: "用 AI 写公式" }).click();

  await expect(p.locator(".cm-content")).toContainText("{截止日期}");
});

test("嵌入原表直接预览、编辑、确认和撤销，无需刷新", async ({ page: p }) => {
  await mock(p);
  await p.getByLabel("笔记操作").click();
  await p.getByRole("menuitem", { name: "嵌入资源" }).click();
  await p.getByRole("dialog").getByText("迭代计划", { exact: true }).click();
  const host = p.locator(".inline-grid-host");
  await expect(host.locator("canvas")).toBeVisible();
  let requests = 0;
  await p.route("**/api/ai/chat", async (r) => {
    requests++;
    const prompt = JSON.parse(r.request().postDataJSON().prompt);
    expect(prompt.sources[1].id).toBe("plan");
    const text = JSON.stringify({
      steps: [
        {
          op: "insert",
          target: "plan",
          values: [
            { field: "task", value: "Argus" },
            { field: "status", value: "进行中" },
          ],
        },
      ],
    });
    await r.fulfill({
      contentType: "text/event-stream",
      body: "data: " + JSON.stringify({ text }) + '\n\ndata: {"done":true}\n\n',
    });
  });
  await p.getByLabel("打开 AI", { exact: true }).click();
  const ai = p.locator(".ai-panel");
  await ai.locator("textarea").fill("加一行 Argus");
  await ai.getByLabel("发送给 AI").click();
  await expect(ai.getByText("确认添加")).toBeEnabled();
  await expect(host).toContainText(/8\s*条记录/);
  await ai.getByText("编辑内容").click();
  await ai
    .getByRole("textbox", { name: "任务", exact: true })
    .fill("Argus Pro");
  await ai.getByText("完成编辑").click();
  await ai.getByText("确认添加").click();
  await expect(host).toContainText(/9\s*条记录/);
  await expect(
    ai.getByText("已写入 1 项", { exact: false }).first(),
  ).toBeVisible();
  expect(requests).toBe(1);
  await ai.getByText("撤销", { exact: true }).click();
  await expect(p.locator(".inline-grid-host")).toContainText(/8\s*条记录/);
  await expect(ai.getByText("已撤销", { exact: false }).first()).toBeVisible();
});

test("AI 读取后合并跨页计划，确认后实时更新正文和子页", async ({ page: p }) => {
  await mock(p);
  let requests = 0;
  await p.route("**/api/ai/chat", (r) => {
    const text = JSON.stringify({
      steps:
        ++requests === 1
          ? [{ op: "read", target: "intro" }]
          : [
              { op: "append", target: "intro", text: "**跨页结果**" },
              {
                op: "createNote",
                target: "intro",
                text: "会议归档",
                match: "- [ ] 复核",
              },
            ],
    });
    return r.fulfill({
      contentType: "text/event-stream",
      body: "data: " + JSON.stringify({ text }) + '\n\ndata: {"done":true}\n\n',
    });
  });
  await p.getByLabel("打开 AI", { exact: true }).click();
  const ai = p.locator(".ai-panel");
  await ai.locator("textarea").fill("阅读内容，整理会议并创建子页");
  await ai.getByLabel("发送给 AI").click();
  await ai.getByText(/确认全部变更/).click();
  await expect(
    p.locator(".tiptap strong").filter({ hasText: "跨页结果" }),
  ).toBeVisible();
  expect(requests).toBe(2);
  await ai.getByText("撤销", { exact: true }).click();
  await expect(p.locator(".tiptap")).not.toContainText("跨页结果");
});
test("AI 拒绝伪成功和 Markdown 追加，取消操作不会改笔记", async ({
  page: p,
}) => {
  await mock(p);
  await p.getByLabel("打开 AI", { exact: true }).click();
  const ai = p.locator(".ai-panel");
  for (const result of [
    "已添加记录",
    JSON.stringify({
      steps: [{ op: "append", target: "intro", text: "| Argus |" }],
    }),
  ]) {
    await respond(p, result);
    await ai.locator("textarea").fill("加一行 Argus");
    await ai.getByLabel("发送给 AI").click();
    await expect(ai.getByText(/未执行修改|未新增记录/).last()).toBeVisible();
  }
  await expect(ai.getByText("确认添加")).toHaveCount(0);
  await expect(p.locator(".tiptap")).not.toContainText("Argus");
});
test("AI 表格批量更新和删除在审批前可取消，审批后可撤销", async ({
  page: p,
}) => {
  await mock(p);
  await p.goto("/#plan");
  await expect(p.locator(".vgrid canvas").first()).toBeVisible();
  await p.getByLabel("打开 AI", { exact: true }).click();
  const ai = p.locator(".ai-panel");
  await p.route("**/api/ai/chat", (r) => {
    const [a, b] = JSON.parse(r.request().postDataJSON().prompt).sources[0]
      .rows;
    const text = JSON.stringify({
      steps: [
        {
          op: "update",
          target: "plan",
          row: a.id,
          values: [{ field: "task", value: "第一行已调整" }],
        },
        { op: "remove", target: "plan", row: b.id },
      ],
    });
    return r.fulfill({
      contentType: "text/event-stream",
      body: "data: " + JSON.stringify({ text }) + '\n\ndata: {"done":true}\n\n',
    });
  });
  for (const name of ["取消", "确认删除"]) {
    await ai.locator("textarea").fill("修改第一行并删除第二行");
    await ai.getByLabel("发送给 AI").click();
    await expect(ai.getByText("确认删除")).toBeEnabled();
    await ai.getByText(name, { exact: true }).click();
    if (name === "取消") await expect(ai.getByText("已取消")).toBeVisible();
  }
  await expect(ai.getByText(/已写入 2 项/)).toBeVisible();
  await ai.getByText("撤销", { exact: true }).click();
  await expect(ai.getByText(/已撤销/)).toBeVisible();
});
test("Agent 连续新增、查重、转为纯多维表格并撤销", async ({ page: p }) => {
  await mock(p);
  await p.getByRole("button", { name: "新建", exact: true }).click();
  await p.getByLabel("标题", { exact: true }).fill("常用工具");
  await p.locator(".tiptap").first().click();
  await p.getByLabel("笔记操作").click();
  await p.getByRole("menuitem", { name: "嵌入资源" }).click();
  await p.getByRole("dialog").getByText("迭代计划", { exact: true }).click();
  const host = p.locator(".inline-grid-host");
  await expect(host.locator("canvas")).toBeVisible();
  let calls = 0;
  await p.route("**/api/ai/chat", (r) => {
    calls++;
    const text = JSON.stringify({
      steps: [
        {
          op: "insert",
          target: "plan",
          values: [{ field: "task", value: "Argus" }],
        },
      ],
    });
    return r.fulfill({
      contentType: "text/event-stream",
      body: "data: " + JSON.stringify({ text }) + '\n\ndata: {"done":true}\n\n',
    });
  });
  await p.getByLabel("打开 AI", { exact: true }).click();
  const ai = p.locator(".ai-panel");
  const send = async (text: string) => {
    await ai.locator("textarea").fill(text);
    await ai.getByLabel("发送给 AI").click();
  };
  await send("加一行 Argus");
  await ai.getByText("确认添加").click();
  await expect(host).toContainText(/9\s*条记录/);
  await send("加一行 Argus");
  await expect(ai.getByText("确认添加")).toBeDisabled();
  await ai.getByText("跳过", { exact: true }).click();
  await send("我意思把笔记改为纯多维表格");
  await ai.getByText("确认转换", { exact: true }).click();
  await expect(p).toHaveURL(/#plan$/);
  await expect(p.locator("body")).toContainText(/9\s*条记录/);
  expect(calls).toBe(2);
  await expect(
    ai.getByText("已转换为独立表格", { exact: false }).first(),
  ).toBeVisible();
  await ai.getByText("撤销", { exact: true }).last().click();
  await expect(ai.getByText(/已撤销/)).toBeVisible();
});
test("Ask 禁止修改，Plan 转 Agent 需要单独审批", async ({ page: p }) => {
  await mock(p);
  await respond(
    p,
    JSON.stringify({
      steps: [{ op: "rename", target: "intro", text: "计划标题" }],
    }),
  );
  await p.getByLabel("打开 AI", { exact: true }).click();
  const ai = p.locator(".ai-panel");
  for (const name of ["Ask", "Plan"]) {
    await ai.getByLabel("工作模式").click();
    await p.getByRole("menuitem", { name: new RegExp(name) }).click();
    await ai.locator("textarea").fill("整理这个页面");
    await ai.getByLabel("发送给 AI").click();
    if (name === "Ask")
      await expect(ai.getByText(/当前为只读模式/)).toBeVisible();
  }
  await expect(ai.getByText("确认修改")).toHaveCount(0);
  await ai.getByText("转为 Agent 执行").click();
  await expect(p.getByLabel("标题", { exact: true })).not.toHaveValue(
    "计划标题",
  );
  await ai.getByText("确认修改").click();
  await expect(p.getByLabel("标题", { exact: true })).toHaveValue("计划标题");
});

test("Agent 转独立表格不会回收有业务元数据的原笔记", async ({ page: p }) => {
  await mock(p);
  await p.getByRole("button", { name: "新建", exact: true }).click();
  await p.getByLabel("标题", { exact: true }).fill("属性保护测试");
  const hash = new URL(p.url()).hash;
  await p.locator(".tiptap").first().click();
  await p.getByLabel("笔记操作").click();
  await p.getByRole("menuitem", { name: "嵌入资源" }).click();
  await p.getByRole("dialog").getByText("迭代计划", { exact: true }).click();
  await expect(p.locator(".inline-grid-host canvas")).toBeVisible();
  await p.getByRole("button", { name: "编辑属性", exact: true }).click();
  await p
    .getByRole("dialog")
    .getByLabel("别名", { exact: true })
    .fill("Protected alias");
  await p
    .getByRole("dialog")
    .getByRole("button", { name: "保存", exact: true })
    .click();
  await expect(p.getByRole("dialog")).toHaveCount(0);
  await p.getByLabel("打开 AI", { exact: true }).click();
  const ai = p.locator(".ai-panel");
  await ai.locator("textarea").fill("把笔记改为纯多维表格");
  await ai.getByLabel("发送给 AI").click();
  await expect(
    ai.getByText(/原笔记含其他内容、引用或受保护的设置/),
  ).toBeVisible();
  await ai.getByText("确认转换", { exact: true }).click();
  await expect(p).toHaveURL(/#plan$/);
  await p.goto("/" + hash);
  await expect(p.getByLabel("标题", { exact: true })).toHaveValue(
    "属性保护测试",
  );
  const props = p.getByRole("region", { name: "笔记属性" });
  if (
    (await props
      .getByRole("button", { name: "笔记属性", exact: true })
      .getAttribute("aria-expanded")) === "false"
  )
    await props.getByRole("button", { name: "笔记属性", exact: true }).click();
  await expect(p.getByRole("region", { name: "笔记属性" })).toContainText(
    "Protected alias",
  );
});

test("普通笔记转独立表格，纠正指令和整理格式不沿用目标表格", async ({
  page: p,
}) => {
  await mock(p);
  let calls = 0;
  await p.route("**/api/ai/chat", (r) => {
    calls++;
    return r.abort();
  });
  const editor = p.locator(".tiptap").first();
  await editor.press("Control+Home");
  await editor.press("Control+Shift+End");
  await p.keyboard.insertText("- [ ] 制作地图");
  await p.keyboard.press("Enter");
  await p.keyboard.insertText("- [x] 记录行情");
  await expect(p.getByRole("status")).toHaveAttribute("aria-busy", "false");
  await p.getByLabel("打开 AI", { exact: true }).click();
  const ai = p.locator(".ai-panel");
  async function send(v: string) {
    await ai.locator("textarea").fill(v);
    await ai.getByLabel("发送给 AI").click();
  }
  await send("改为纯多维表格");
  await expect(ai.getByText("确认转换", { exact: true })).toBeVisible();
  await ai.getByText("取消", { exact: true }).click();
  await send("整理一下笔记格式");
  await expect(ai).not.toContainText("请选择目标表格");
  await ai.getByText("确认整理", { exact: true }).click();
  await expect(editor.locator("li[data-checked]")).toHaveCount(2);
  await send("我意思把笔记改为纯多维表格");
  await ai.getByText("确认转换", { exact: true }).click();
  await expect(p.locator(".vgrid canvas")).toBeVisible();
  await expect(p.locator("body")).toContainText(/2\s*条记录/);
  await send("把表格转成笔记");
  await ai.getByText("确认转换", { exact: true }).click();
  await expect(editor).toContainText("制作地图");
  expect(calls).toBe(0);
});
test("全文润色须确认后替换正文", async ({ page: p }) => {
  await mock(p);
  const editor = p.locator(".tiptap").first();
  await editor.press("Control+Home");
  await editor.press("Control+Shift+End");
  await p.keyboard.insertText("测试原文");
  await expect(p.getByRole("status")).toHaveAttribute("aria-busy", "false");
  await p.getByLabel("打开 AI", { exact: true }).click();
  const ai = p.locator(".ai-panel");
  await respond(p, JSON.stringify({ change: "润色后的正文" }));
  await ai.locator("textarea").fill("润色全文");
  await ai.getByLabel("发送给 AI").click();
  const apply = ai.getByRole("button", { name: "应用", exact: true });
  await expect(apply).toBeVisible();
  await expect(editor).toContainText("测试原文");
  await apply.click();
  await expect(editor).toContainText("润色后的正文");
  await expect(editor).not.toContainText("测试原文");
});

test("转为多维表格处理有序待办和重复引用", async ({ page: p }) => {
  await mock(p);
  const editor = p.locator(".tiptap").first();
  await editor.press("Control+Home");
  await editor.press("Control+Shift+End");
  await p.keyboard.type("1. ");
  await p.keyboard.insertText("制作郑州美食表格，附上地图标点。");
  await p.keyboard.press("Enter");
  await p.keyboard.insertText("股票定时记录。");
  await p.keyboard.press("Enter");
  await p.keyboard.insertText(
    "- [ ] 做一个游戏：3 人自走棋，你可以控制其中一个角色玩该场游戏",
  );
  await expect(editor.locator("ol li")).toHaveCount(3);
  await expect(p.getByRole("status")).toHaveAttribute("aria-busy", "false");
  await p.getByLabel("打开 AI", { exact: true }).click();
  const ai = p.locator(".ai-panel");
  async function send() {
    await ai.locator("textarea").fill("转为多维表格");
    await ai.getByLabel("发送给 AI").click();
    await expect(ai.getByText("确认转换", { exact: true })).toBeVisible();
  }
  await send();
  await ai.getByText("取消", { exact: true }).click();
  await ai.getByLabel("引用内容").click();
  await p.getByRole("menuitem", { name: "产品设计原则" }).click();
  await send();
  await ai.getByText("取消", { exact: true }).click();
  await ai.getByRole("button", { name: "产品设计原则 ×" }).first().click();
  await send();
  await ai.getByText("确认转换", { exact: true }).click();
  await expect(p.locator(".vgrid canvas")).toBeVisible();
  await expect(p.locator("body")).toContainText(/3\s*条记录/);
});
