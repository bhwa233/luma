import { test, expect, type Page } from "@playwright/test";

async function fixture(page: Page) {
  await page.goto("/#plan");
  await page.locator(".page-table").waitFor();
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const r = indexedDB.open("luma");
      r.onsuccess = () => resolve(r.result);
    });
    const tx = db.transaction("resources", "readwrite"),
      store = tx.objectStore("resources"),
      req = store.get("plan");
    req.onsuccess = () => {
      const table = req.result;
      const now = Date.now();
      table.title = "股票行情";
      table.rows[0].cells.task = "贵州茅台";
      const change = {
        target: "plan",
        step: 1,
        row: table.rows[0].id,
        field: "最新价",
        before: "1520.00",
        after: "1536.00",
      };
      const run = {
        id: "a",
        flow: "f",
        at: new Date(now).toISOString(),
        version: 1,
        origin: "daily",
        count: 1,
        revision: table.revision,
        name: "更新股票行情",
        changes: [
          change,
          { ...change, field: "涨跌幅", before: "−0.52%", after: "+1.05%" },
          {
            ...change,
            field: "AI 简报",
            before: "股价小幅回落，成交量较上一交易日有所减少。",
            after: "今日股价上涨，成交量回升。",
          },
          { ...change, target: "external", field: "不显示" },
        ],
      };
      table.workflowRuns = [
        run,
        {
          ...run,
          id: "empty",
          name: "仅查询",
          changes: [{ ...change, before: change.after }],
        },
        { ...run, id: "fail", name: "执行失败", error: "formula" },
        {
          ...run,
          id: "partial",
          name: "部分写入",
          at: new Date(now - 86400000).toISOString(),
          failedStep: 2,
          error: "external",
          changes: [change, { ...change, field: "失败步骤", step: 2 }],
        },
      ];
      store.put(table);
    };
    await new Promise((resolve) => (tx.oncomplete = resolve));
    db.close();
    // Seed real browser-local AI history, including unaccepted proposals.
    // @ts-expect-error Vite serves the browser module in the test workspace.
    const { saveRound } = await import("/src/ai-client.ts");
    for (const [id, state] of [
      ["a", "applied"],
      ["b", "rejected"],
      ["c", undefined],
    ]) {
      await saveRound({
        id,
        thread: "t",
        at: Date.now() - 7200000,
        model: "demo",
        question: id === "a" ? "编辑产品设计原则" : "未应用",
        answer: "",
        intent: { id: "intro" },
        sources: [],
        status: "done",
        proposals: [
          { label: "正文", state, before: "旧内容", after: "新内容" },
        ],
      });
    }
  });
  await page.reload();
  await page.goto("/#/activity");
}
test("变更流仅展示已落地的提案和自动化写入，手机单栏可返回", async ({
  page,
}) => {
  await fixture(page);
  const list = page.getByLabel("变更时间线");
  await expect(list.getByRole("button")).toHaveCount(3);
  await expect(list).not.toContainText(/未应用|执行失败|仅查询/);
  const detail = page.getByRole("article", { name: "变更详情" });
  await expect(detail).toContainText("1536.00");
  await expect(detail).not.toContainText("不显示");
  await list.getByText("部分写入").click();
  await expect(detail).toContainText("执行部分成功");
  await expect(detail).not.toContainText("失败步骤");
  await page.getByLabel("搜索变更或资源").fill("产品设计");
  await expect(list.getByRole("button")).toHaveCount(1);
  await page.getByLabel("搜索变更或资源").clear();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(detail).toBeHidden();
  await list.getByText("更新股票行情").click();
  await expect(list).toBeHidden();
  await expect(detail).toContainText("贵州茅台");
  await page.getByText("返回时间线").click();
  await page.getByRole("button", { name: "内置 AI", exact: true }).click();
  await list.getByText("编辑产品设计原则").click();
  await expect(detail.locator("del")).toContainText("旧内容");
  await detail.getByText("查看原文").click();
  await expect(page).toHaveURL(/#intro$/);
});
test("设置的开发者分组可打开独立操作审计", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("切换工作区").click();
  await page.getByText("个人设置", { exact: true }).click();
  await page.getByRole("button", { name: "操作审计", exact: true }).click();
  await page.getByText("打开操作审计").click();
  await expect(page).toHaveURL(/#\/audit$/);
  await expect(page.getByRole("button", { name: "MCP / API" })).toBeVisible();
});
test("同一客户端的显式任务分组，旧请求保持独立", async ({ page }) => {
  await page.goto("/");
  const result = await page.evaluate(async () => {
    // @ts-expect-error Browser module.
    const { timeline } = await import("/src/change-feed.ts");
    const r = {
      method: "api",
      operation_group_id: "g",
      client: "a",
      tool: "update_record",
      resource: "plan",
      started: 1,
      count: 1,
    };
    return timeline(
      [],
      [],
      [
        r,
        { ...r, method: "tools/call" },
        { ...r, client: "b" },
        { ...r, seq: 1, operation_group_id: null },
        { ...r, seq: 2, operation_group_id: null },
      ],
    ).map((t: { parts: unknown[] }) => t.parts.length);
  });
  expect(result).toEqual([2, 1, 1, 1]);
});
