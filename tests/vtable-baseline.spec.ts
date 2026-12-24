import { test, expect } from "@playwright/test";
test("VTable 5000 行滚动与独立工作簿生命周期", async ({ page: p }) => {
  test.setTimeout(100000);
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const cdp = await p.context().newCDPSession(p);
  const start = Date.now();
  await p.goto("/#plan");
  const grid = p.locator(".vgrid canvas").first();
  await expect(grid).toBeVisible({ timeout: 30000 });
  const first = Date.now() - start;
  const mainPageJS = () =>
    p.evaluate(() =>
      performance
        .getEntriesByType("resource")
        .filter(
          (r) =>
            r.name.startsWith(location.origin) && /\.js(\?|$)/.test(r.name),
        )
        .reduce(
          (n, r) => n + (r as PerformanceResourceTiming).encodedBodySize,
          0,
        ),
    );
  const gridJS = await mainPageJS();
  const exchange = p.getByLabel("导入导出");
  await exchange.click();
  const rows = Array.from({ length: 5000 }, (_, i) =>
    ["任务" + i, i, "示例" + (i % 20)].join(","),
  );
  await p.getByLabel("导入预览").setInputFiles({
    name: "五千行.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(["事项,编号,分组", ...rows].join("\n")),
  });
  const imported = Date.now();
  await p.getByRole("button", { name: "导入 · 5000 条记录" }).click();
  await expect(p.getByLabel("标题", { exact: true })).toHaveValue("五千行", {
    timeout: 15000,
  });
  await expect(grid).toBeVisible();
  const importMs = Date.now() - imported;
  await grid.hover();
  const scroll = Date.now();
  await p.mouse.wheel(0, 5000);
  await expect(
    p.getByRole("button", { name: "第 1 行操作", exact: true }),
  ).not.toBeInViewport();
  const scrollMs = Date.now() - scroll;
  const heap = [];
  const canvas = await p.locator("canvas").count();
  for (let i = 0; i < 8; i++) {
    await exchange.click();
    await p.getByText("在电子表格中打开副本").click();
    const host = p
      .frameLocator("iframe.workbook")
      .locator(".vtable-sheet-container");
    await expect(host.locator("canvas").first()).toBeVisible({
      timeout: 15000,
    });
    await p.getByRole("button", { name: "关闭", exact: true }).last().click();
    await expect(p.locator("iframe.workbook")).toHaveCount(0);
    await expect(p.locator("canvas")).toHaveCount(canvas);
    await p.waitForTimeout(400);
    await cdp.send("HeapProfiler.collectGarbage");
    heap.push(
      Math.round((await cdp.send("Runtime.getHeapUsage")).usedSize / 1048576),
    );
  }
  console.log({
    first,
    gridJS,
    importMs,
    scrollMs,
    mainPageJSAfterClose: await mainPageJS(),
    heapMiB: heap,
  });
  expect(heap[7] - heap[1]).toBeLessThan(12);
  expect(errors).toEqual([]);
});
