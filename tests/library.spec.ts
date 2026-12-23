import { test, expect } from "@playwright/test";
test("全部笔记共用 Canvas，筛选后打开和返回，收藏批量操作和回收站恢复", async ({
  page: p,
}) => {
  await p.goto("/#/all");
  const list = p.locator(".library");
  await list.getByText("多维表格", { exact: true }).click();
  await list.locator("canvas").click({ position: { x: 65, y: 55 } });
  await expect(p).toHaveURL(/#plan$/);
  await p.goBack();
  await expect(list.getByText("多维表格", { exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await list.getByText("全部", { exact: true }).click();
  await list.getByLabel("全选").click();
  await list.getByRole("button", { name: "收藏", exact: true }).click();
  await p.locator("aside").getByText("收藏", { exact: true }).click();
  await expect(list.getByLabel(/^选择 /)).toHaveCount(3);
  await list.getByLabel("自定义排序").click();
  await list
    .getByLabel("选择 用户访谈")
    .dragTo(list.getByLabel("选择 产品设计原则"));
  await expect(list.getByLabel(/^选择 /).first()).toHaveAccessibleName(
    "选择 用户访谈",
  );
  await p.reload();
  await expect(list.getByLabel(/^选择 /).first()).toHaveAccessibleName(
    "选择 用户访谈",
  );
  await list.getByLabel("全选").click();
  await list.getByLabel("移到回收站").click();
  await p
    .locator("aside")
    .getByRole("button", { name: "回收站", exact: true })
    .click();
  await expect(list.getByLabel(/^选择 /)).toHaveCount(3);
  await list.getByLabel("全选").click();
  await list.getByLabel("恢复", { exact: true }).click();
  await expect(list.getByText("暂无内容")).toBeVisible();
  await p.reload();
  await expect(list.getByText("暂无内容")).toBeVisible();
});
test("表格回收站单项恢复不回滚后续新增行", async ({ page: p }) => {
  await p.goto("/#plan");
  await p.getByLabel("第 1 行操作").click();
  await p.getByText("删除行", { exact: true }).click();
  await p.getByLabel("第 1 行操作").click();
  await p.getByText("复制行", { exact: true }).click();
  await p.reload();
  await p.getByLabel("表格回收站").click();
  await p.getByRole("button", { name: "恢复", exact: true }).click();
  await expect(p.getByText("共 9 条记录")).toBeVisible();
  await p.reload();
  await expect(p.getByText("共 9 条记录")).toBeVisible();
});
test("永久删除需确认，取消保留数据，确认后重载仍为空", async ({ page: p }) => {
  await p.goto("/#/all");
  const list = p.locator(".library");
  await list.getByLabel("选择 用户访谈").click();
  await list.getByLabel("移到回收站").click();
  await p
    .locator("aside")
    .getByRole("button", { name: "回收站", exact: true })
    .click();
  await list.getByText("清空回收站").click();
  await expect(p.getByRole("dialog")).toContainText("用户访谈");
  await p.keyboard.press("Escape");
  await list.getByLabel("永久删除 用户访谈").click();
  await p.getByRole("button", { name: "确认永久删除" }).click();
  await expect(list.getByText("暂无内容")).toBeVisible();
  await p.reload();
  await expect(list.getByText("暂无内容")).toBeVisible();
});

test("英文窄屏资源视图保留搜索并使用单列网格", async ({ page: p }) => {
  await p.setViewportSize({ width: 390, height: 780 });
  await p.addInitScript(() => localStorage.setItem("luma-language", "en"));
  await p.goto("/#/all");
  const list = p.locator(".library");
  await expect(list.locator("canvas")).toBeVisible();
  await list.getByRole("button", { name: "Search", exact: true }).click();
  await list.getByPlaceholder("Search").fill("nonexistent-query");
  await expect(list.getByText("Nothing here yet")).toBeVisible();
  await list.getByPlaceholder("Search").fill("");
  await expect(list.getByLabel(/^Select /)).toHaveCount(4);
  expect(await list.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  await list.locator("canvas").click({ position: { x: 64, y: 65 } });
  await expect(p).not.toHaveURL(/#\/all$/);
  await p.goBack();
  await expect(list.locator("canvas")).toBeVisible();
});
