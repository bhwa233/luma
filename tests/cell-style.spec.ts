import { test, expect } from "@playwright/test";

test("表格 AI 入口仅保留页面右上角按钮", async ({ page }) => {
  await page.goto("/#plan");
  await page
    .locator(".vgrid canvas")
    .click({ position: { x: 88, y: 56 }, button: "right" });
  await expect(page.getByRole("menuitem", { name: "打开详情" })).toBeVisible();
  await expect(page.getByRole("menu")).not.toContainText(
    /AI|解释单元格|解释这条记录|补全单元格/,
  );
  await expect(
    page
      .locator(".view-tools")
      .getByRole("button", { name: "AI", exact: true }),
  ).toHaveCount(0);
  await expect(page.getByLabel("打开 AI", { exact: true })).toHaveCount(1);
});

test("旧规则默认背景，切换为文字颜色后重载保留", async ({ page }) => {
  await page.goto("/#plan");
  await page.getByLabel("视图样式").click();
  await page.getByRole("button", { name: "添加规则", exact: true }).click();
  const mode = page.getByRole("combobox", { name: "着色方式" });
  await expect(mode).toContainText("背景色");
  await mode.click();
  await page.getByRole("option", { name: "文字颜色" }).click();
  await expect(page.getByRole("status")).toHaveAttribute("aria-busy", "false");
  await page.reload();
  await page.getByLabel("视图样式").click();
  await expect(mode).toContainText("文字颜色");
});

test("实际画布按数字正负显示绿红，零值与其他列保持原色", async ({ page }) => {
  await page.addInitScript(() => {
    const draw = CanvasRenderingContext2D.prototype.fillText;
    const seen: Record<string, string> = {};
    Object.assign(window, { drawColors: seen });
    CanvasRenderingContext2D.prototype.fillText = function (
      ...args: Parameters<typeof draw>
    ) {
      seen[args[0]] = String(this.fillStyle);
      return draw.apply(this, args);
    };
  });
  await page.goto("/#plan");
  await page.locator(".vgrid canvas").waitFor();
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((ok) => {
      const r = indexedDB.open("luma");
      r.onsuccess = () => ok(r.result);
    });
    const tx = db.transaction("resources", "readwrite"),
      store = tx.objectStore("resources"),
      req = store.get("plan");
    req.onsuccess = () => {
      const t = req.result;
      t.fields = [
        { id: "name", type: "text", title: "股票名称" },
        { id: "pct", type: "number", title: "涨跌幅（%）" },
      ];
      t.rows = ["1.94", "-2.13", "0", ""].map((pct, i) => ({
        id: "r" + i,
        cells: { name: "样例" + i, pct },
      }));
      t.views = [
        {
          id: "default",
          title: "行情",
          sort: false,
          filter: "",
          highlights: [
            {
              conditions: [{ field: "name", op: "filled", value: "" }],
              color: "#3b82f6",
            },
            ...["gt", "lt"].map((op, i) => ({
              conditions: [{ field: "pct", op, value: "0" }],
              mode: "text",
              target: "pct",
              color: i === 0 ? "#22a65a" : "#ef5350",
            })),
          ],
        },
      ];
      store.put(t);
    };
    await new Promise<void>((ok) => {
      tx.oncomplete = () => ok();
    });
    db.close();
  });
  await page.reload();
  await page.locator(".vgrid canvas").waitFor();
  const colors = () =>
    page.evaluate(
      () =>
        (window as Window & { drawColors?: Record<string, string> }).drawColors,
    );
  await expect
    .poll(colors)
    .toMatchObject({ "1.94": "#22a65a", "-2.13": "#ef5350" });
  const c = await colors();
  expect(c?.["样例0"]).toBeTruthy();
  expect(c?.["0"]).toBe(c?.["样例0"]);
});
