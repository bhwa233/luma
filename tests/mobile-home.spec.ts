import { test, expect } from "@playwright/test";
test.use({
  viewport: { width: 390, height: 800 },
  hasTouch: true,
  isMobile: true,
});
test("移动首页快速创建待办和表格视图切换", async ({ page: p }) => {
  await p.goto("/#/home");
  const nav = p.getByRole("navigation", { name: "移动导航" });
  await nav.getByText("快速记录").tap();
  await p.getByRole("dialog").getByText("新建待办").tap();
  await expect(p.locator(".tiptap input[type=checkbox]")).toBeVisible();
  await p.getByLabel("标题", { exact: true }).blur();
  await nav.getByText("首页").tap();
  await p.getByText("迭代计划", { exact: true }).first().tap();
  await expect(p.getByText("完成多维表视图切换交互")).toBeVisible();
  await p.getByText("切换到网格").tap();
  await expect(p.locator(".vgrid canvas")).toBeVisible();
});
