import { test, expect, type Page } from "@playwright/test";
const saved = (p: Page) =>
  expect(p.getByRole("status")).toHaveAttribute("aria-busy", "false");
test.beforeEach(async ({ page: p }) => {
  await p.setViewportSize({ width: 1620, height: 900 });
  await p.goto("/#plan");
  await expect(p.locator(".vgrid canvas")).toBeVisible();
});
test("单选创建和写入一起撤销，拖动整项后保留选中值", async ({ page: p }) => {
  const grid = p.locator(".vgrid canvas");
  const cell = (y = 54) => grid.click({ position: { x: gridWidth * 0.42, y } });
  const gridWidth = (await grid.boundingBox())!.width;
  const search = p.getByLabel("查找或创建选项");
  const option = p.getByRole("option", { name: "待评审" });
  await cell();
  await search.fill("待评审");
  await search.press("Enter");
  await saved(p);
  await p.getByLabel("撤销", { exact: true }).click();
  await cell();
  await expect(search).toBeVisible();
  await expect(option).toHaveCount(0);
  await search.press("Escape");
  await p.getByLabel("重做", { exact: true }).click();
  await cell(15);
  const a = (await p.getByLabel("移动选项 1").boundingBox())!;
  const z = (await p.getByLabel("移动选项 3").boundingBox())!;
  await p.mouse.move(a.x + 10, a.y + 10);
  await p.mouse.down();
  await p.mouse.move(z.x + 12, z.y + 11, { steps: 14 });
  await expect(p.locator(".option-overlay")).toContainText("待处理");
  await p.mouse.up();
  await expect(p.getByPlaceholder("选项名称").nth(2)).toHaveValue("待处理");
  await p.getByRole("button", { name: "保存", exact: true }).click();
  await saved(p);
  await p.reload();
  await cell();
  await expect(option).toHaveAttribute("aria-selected", "true");
  // The picker groups options by phase. Reopen the field to verify stored drag order independently.
  await expect(p.getByRole("option").nth(1)).toContainText("待处理");
  await p.keyboard.press("Escape");
  await cell(15);
  await expect(p.getByPlaceholder("选项名称").nth(2)).toHaveValue("待处理");
});
test("新增空多选字段，取消丢弃新选项，完成后持久化", async ({ page: p }) => {
  const grid = p.locator(".vgrid canvas");
  const position = { x: (await grid.boundingBox())!.width - 75, y: 56 };
  await p.getByLabel("新增字段").click();
  await p.getByLabel("字段类型").click();
  await p.getByRole("option", { name: "多选", exact: true }).click();
  await expect(p.getByLabel("字段名称")).toHaveAttribute("placeholder", "多选");
  await p.getByText("创建字段").click();
  await saved(p);
  const search = p.getByLabel("查找或创建选项");
  const option = p.getByRole("button", { name: "评审", exact: true });
  for (const cancel of [true, false]) {
    await grid.click({ position });
    await expect(search).toBeVisible();
    await expect(option).toHaveCount(0);
    await search.fill("评审");
    await search.press("Enter");
    await expect(option).toHaveAttribute("aria-pressed", "true");
    if (cancel) await search.press("Escape");
    else await p.getByText("完成", { exact: true }).click();
  }
  await saved(p);
  await p.reload();
  await grid.hover();
  await p.mouse.wheel(1600, 0);
  await p.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  await grid.click({ position });
  await expect(option).toHaveAttribute("aria-pressed", "true");
});
test("平铺视图按布局自动编号并可直接切换", async ({ page: p }) => {
  for (const name of ["看板", "看板 2"]) {
    await p.getByLabel("新建视图").click();
    await p.getByLabel("视图布局").click();
    await p.getByRole("option", { name: "看板" }).click();
    await expect(p.getByLabel("视图名称")).toHaveAttribute("placeholder", name);
    await p.getByText("创建视图").click();
    await expect(p.getByRole("button", { name, exact: true })).toBeVisible();
  }
  await p.setViewportSize({ width: 760, height: 800 });
  await p.getByRole("button", { name: "默认视图", exact: true }).click();
  await expect(p.locator(".vgrid canvas")).toBeVisible();
  await expect(p.getByLabel("新建视图")).toBeInViewport();
});
