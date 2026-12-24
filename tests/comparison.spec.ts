import { test, expect } from "@playwright/test";
import { adjacentMerge } from "../apps/web/src/comparison";
test("相邻值合并跳过空白与表头，转置互换行列", () => {
  for (const transpose of [false, true]) {
    const merge = adjacentMerge(
      ["", "", "甲", "甲", "甲", "乙", "甲"],
      1,
      transpose,
    );
    const at = (i: number) =>
      transpose ? { col: i, row: 1 } : { col: 1, row: i };
    const span = (i: number) => merge(at(i).col, at(i).row, null!);
    for (const i of [0, 1, 2, 6, 7]) expect(span(i)).toBeUndefined();
    for (const i of [3, 4, 5])
      expect(span(i)).toEqual({
        range: { start: at(3), end: at(5) },
        text: "甲",
      });
  }
});
for (const width of [1280, 375])
  test("只读对照记住转置与合并 " + width, async ({ page: p }) => {
    const errors: string[] = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto("/#plan");
    await p.getByLabel("导入导出").click();
    await p.getByLabel("导入预览").setInputFiles({
      name: "对照.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        "城市,项目,区域,进度\n上海,甲,一,80\n上海,乙,二,70\n杭州,丙,三,60\n杭州,丁,四,50",
      ),
    });
    await p.getByRole("button", { name: "导入 · 4 条记录" }).click();
    await expect(p.getByLabel("标题", { exact: true })).toHaveValue("对照");
    await p.setViewportSize({ width, height: 740 });
    const open = p.getByRole("button", { name: "对照阅读" });
    await p.evaluate(() => {
      const draw = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function (
        text,
        x,
        y,
        maxWidth,
      ) {
        if (this.canvas.closest(".comparison")) {
          const log = this.canvas.dataset;
          log.painted = (log.painted ?? "").slice(-1000) + text + "|";
        }
        draw.call(this, text, x, y, maxWidth);
      };
    });
    await open.click();
    const dialog = p.getByRole("dialog");
    const canvas = dialog.locator("canvas").first();
    await expect(canvas).toBeVisible();
    await expect(canvas).toHaveAttribute("data-painted", /上海/);
    await canvas.click({ position: { x: 18, y: 57 } });

    await expect(canvas).toHaveAttribute("data-painted", /字段/);
    await canvas.evaluate((el) => el.removeAttribute("data-painted"));
    await canvas.click({ position: { x: 18, y: 57 } });
    await expect(canvas).toHaveAttribute("data-painted", /杭州/);
    await canvas.evaluate((el) => el.removeAttribute("data-painted"));
    await canvas.click({ position: { x: 18, y: 57 } });
    await expect(canvas).toHaveAttribute("data-painted", /字段/);
    const picker = dialog.getByLabel("合并相邻相同值");
    await picker.click();
    await p.getByRole("option", { name: "城市", exact: true }).click();
    const toggle = dialog.getByRole("switch", { name: "转置" });
    await expect(picker).toContainText("城市");
    await expect(canvas).toHaveAttribute("data-painted", /上海/);
    await toggle.click();
    await expect(toggle).toBeChecked();
    await expect(canvas).toBeVisible();
    await expect(canvas).toHaveAttribute("data-painted", /城市/);
    if (width === 375) {
      await canvas.hover();
      await p.mouse.wheel(550, 0);
      await expect(canvas).toHaveAttribute("data-painted", /丁/);
      await expect(canvas).toHaveAttribute("data-painted", /杭州/);
    }
    expect((await canvas.boundingBox())!.width).toBeLessThanOrEqual(width);
    await p.keyboard.press("Escape");
    await expect(canvas).toHaveCount(0);
    await p.reload();
    await open.click();
    await expect(toggle).toBeChecked();
    await expect(picker).toContainText("城市");
    expect(errors).toEqual([]);
  });
test.describe("移动端访客", () => {
  test.use({ hasTouch: true, viewport: { width: 375, height: 720 } });
  test("空分享表格对照阅读不发起写入", async ({ page: p }) => {
    const { publicLinkHtml } =
      await import("../apps/worker/src/public-link-html");
    const page = {
      live: true,
      title: "空表",
      revision: 1,
      mode: "read",
      fields: [{ id: "city", title: "城市", type: "text" }],
      rows: [],
    };
    let writes = 0;
    await p.route("**/s/links/example", (r) =>
      r.fulfill({ contentType: "text/html", body: publicLinkHtml(page) }),
    );
    await p.route("**/api/public/links/example", (r) => {
      if (r.request().method() === "POST") writes++;
      return r.fulfill({ json: page });
    });
    await p.goto("/s/links/example");
    await p.getByRole("button", { name: "对照阅读" }).tap();
    await expect(p.getByText("当前筛选条件下暂无可见数据")).toBeVisible();
    await p.getByRole("switch", { name: "转置" }).tap();
    expect(writes).toBe(0);
  });
});
