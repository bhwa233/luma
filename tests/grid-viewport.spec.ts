import { test, expect } from "@playwright/test";

test("独立表格占满页面，滚动主窗口联动虚拟行、工具栏和统计", async ({
  page: p,
}) => {
  test.setTimeout(50000);
  await p.setViewportSize({ width: 1380, height: 920 });
  await p.emulateMedia({ colorScheme: "dark" });
  await p.goto("/#plan");
  const main = p.locator("main"),
    canvas = p.locator(".vgrid canvas").first(),
    summary = p.locator(".grid-summary"),
    add = p.locator(".addrow");
  await expect(canvas).toBeVisible();
  const bottom = async () =>
    summary.evaluate((el) => innerHeight - el.getBoundingClientRect().bottom);
  await expect
    .poll(async () => Math.abs(await bottom()))
    .toBeLessThanOrEqual(1);
  await expect(add).toBeInViewport();
  await expect
    .poll(() => main.evaluate((el) => el.scrollHeight - el.clientHeight))
    .toBe(0);
  await p.screenshot({ path: test.info().outputPath("short.png") });
  await p.getByLabel("导入导出").click();
  const rows = Array.from(
    { length: 10000 },
    (_, i) => "任务" + (i + 1) + ",示例",
  );
  await p
    .getByLabel("导入预览")
    .setInputFiles({
      name: "项目清单.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(["任务,备注", ...rows].join("\n")),
    });
  await p.getByRole("button", { name: "导入 · 10000 条记录" }).click();
  await expect(p.getByLabel("标题", { exact: true })).toHaveValue("项目清单", {
    timeout: 15000,
  });
  await expect(add).not.toBeInViewport();
  await canvas.hover();
  await p.mouse.wheel(0, 750);
  await expect
    .poll(() => main.evaluate((el) => el.scrollTop))
    .toBeGreaterThan(700);
  await expect(
    p.getByRole("button", { name: "第 1 行操作", exact: true }),
  ).not.toBeInViewport();
  const header = p.locator("main > header");
  const pinned = async () =>
    p.locator(".view-tools").evaluate((el) => el.getBoundingClientRect().top);
  await expect
    .poll(pinned)
    .toBe(await header.evaluate((el) => el.getBoundingClientRect().bottom));
  await expect
    .poll(async () => Math.abs(await bottom()))
    .toBeLessThanOrEqual(1);
  await p.screenshot({ path: test.info().outputPath("long.png") });
  const box = (await canvas.boundingBox())!;
  const before = await main.evaluate((el) => el.scrollTop);
  await p.mouse.move(box.x + 80, box.y + 70);
  await p.mouse.down();
  await p.mouse.move(box.x + 80, box.y + box.height + 6, { steps: 10 });
  await expect
    .poll(() => main.evaluate((el) => el.scrollTop))
    .toBeGreaterThan(before);
  await p.mouse.up();
  await p.keyboard.press("Escape");
  await canvas.click({ position: { x: 75, y: 62 } });
  await main.evaluate((el) => (el.scrollTop = 750));
  await expect.poll(() => main.evaluate((el) => el.scrollTop)).toBe(750);
  const position = await main.evaluate((el) => el.scrollTop);
  await p.locator(".view-selector").first().click();
  await p.getByRole("menuitem", { name: "复制视图", exact: true }).click();
  await expect.poll(() => main.evaluate((el) => el.scrollTop)).toBe(0);
  await p.locator(".view-selector").first().click();
  await expect.poll(() => main.evaluate((el) => el.scrollTop)).toBe(position);
  await main.evaluate((el) => (el.scrollTop = el.scrollHeight));
  await expect(add).toBeInViewport({ ratio: 1 });
  await expect(
    p.getByRole("button", { name: "第 10000 行操作", exact: true }),
  ).toBeInViewport();
  await p.setViewportSize({ width: 1080, height: 710 });
  await expect
    .poll(async () => Math.abs(await bottom()))
    .toBeLessThanOrEqual(1);
  await main.evaluate((el) => (el.scrollTop = 0));
  await expect(
    p.getByRole("button", { name: "第 1 行操作", exact: true }),
  ).toBeInViewport();
});
