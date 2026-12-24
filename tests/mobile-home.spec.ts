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
  await p.getByText("切换到列表").tap();
  await expect(p.getByText("切换到网格")).toBeVisible();
  await p.setViewportSize({ width: 1200, height: 800 });
  await expect(p.getByText(/切换到(网格|列表)/)).toHaveCount(0);
  await expect(p.locator(".vgrid canvas")).toBeVisible();
});

test("手机从底栏打开 AI，沿用当前笔记和表格视图，放宽窗口后回到顶部", async ({
  page: p,
}) => {
  const nav = p.getByRole("navigation", { name: "移动导航" });
  const ai = nav.getByRole("button", { name: "打开 AI" });
  const header = p.locator("header").getByLabel("打开 AI");
  await p.goto("/#intro");
  await expect(header).toHaveCount(0);
  await expect(nav.getByRole("button")).toHaveCount(5);
  await expect(ai).toBeInViewport();
  await ai.tap();
  const panel = p.locator(".ai-panel");
  await expect(panel.getByText("产品设计原则", { exact: true })).toBeVisible();
  await panel.getByLabel("关闭 AI").tap();
  await p.goto("/#plan");
  await p.getByText("切换到网格").tap();
  await expect(p.locator(".vgrid canvas")).toBeVisible();
  await ai.tap();
  await expect(panel.getByText(/迭代计划 · 默认视图/)).toBeVisible();
  await panel.getByLabel("关闭 AI").tap();
  await p.setViewportSize({ width: 1100, height: 800 });
  await expect(header).toBeVisible();
  await expect(ai).toHaveCount(0);
});

test("窄屏表格选项从底部打开，取消保留原状态", async ({ page: p }) => {
  await p.goto("/#plan");
  const canvas = p.locator(".vgrid canvas");
  await p
    .locator(".vgrid canvas")
    .or(p.getByText("切换到网格", { exact: true }))
    .first()
    .waitFor();
  if (await p.getByText("切换到网格", { exact: true }).isVisible())
    await p.getByText("切换到网格", { exact: true }).tap();
  await canvas.click({ position: { x: 75, y: 56 } });
  await p.keyboard.press("ArrowRight");
  await p.keyboard.press("Enter");
  const sheet = p.locator(".choice-sheet");
  await expect(sheet).toBeVisible();
  await expect
    .poll(() =>
      sheet.evaluate((el) => Math.round(el.getBoundingClientRect().bottom)),
    )
    .toEqual(800);
  await expect(sheet.getByRole("option", { selected: true })).toHaveText(
    "已完成",
  );
  await sheet.getByText("取消", { exact: true }).tap();
  await expect(sheet).toHaveCount(0);
});
