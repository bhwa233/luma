import { test, expect } from "@playwright/test";

test("单元格右键合并 AI 操作，只读时隐藏补全", async ({ page }) => {
  await page.goto("/#plan");
  const right = async () => {
    await page
      .locator(".vgrid canvas")
      .click({ button: "right", position: { x: 86, y: 55 } });
    const ai = page.getByRole("menuitem", { name: "AI", exact: true });
    await expect(ai).toHaveCount(1);
    await expect(
      page.getByRole("menuitem", { name: "解释单元格" }),
    ).toHaveCount(0);
    await ai.hover();
    await expect(
      page.getByRole("menuitem", { name: "解释单元格" }),
    ).toBeVisible();
    await expect(
      page.getByRole("menuitem", { name: "解释这条记录" }),
    ).toBeVisible();
  };
  await right();
  await expect(
    page.getByRole("menuitem", { name: "补全单元格" }),
  ).toBeVisible();
  await page.mouse.click(15, 30);
  await page.getByLabel("视图样式").click();
  await page.getByRole("switch", { name: "只读视图" }).click();
  await page.keyboard.press("Escape");
  await right();
  await expect(page.getByRole("menuitem", { name: "补全单元格" })).toHaveCount(
    0,
  );
  await page.getByRole("menuitem", { name: "解释单元格" }).click();
  await expect(page.locator(".ai-panel")).toBeVisible();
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
