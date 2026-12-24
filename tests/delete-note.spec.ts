import { test, expect, type Page } from "@playwright/test";
const title = (p: Page) => p.getByLabel("标题", { exact: true });
const saved = (p: Page) =>
  expect(p.getByRole("status")).toHaveText("已保存到本地");
async function create(p: Page) {
  await p.goto("/");
  await p.getByRole("button", { name: "新建", exact: true }).click();
  await title(p).fill("删除测试");
  await p.locator(".tiptap").click();
  await p.keyboard.insertText("保留内容");
  await saved(p);
  return p.url();
}
test("侧栏当前笔记按 Delete 回收，按住不连删，撤销后重载还原", async ({
  page: p,
}) => {
  const url = await create(p);
  await p
    .locator('.sidebar-directory button[aria-current="page"]')
    .filter({ hasText: "删除测试" })
    .first()
    .click();
  await p.keyboard.down("Delete");
  await expect(p).not.toHaveURL(url);
  const after = p.url();
  await p.keyboard.down("Delete");
  await p.keyboard.up("Delete");
  await saved(p);
  await expect(p).toHaveURL(after);
  await p.keyboard.press("Control+z");
  await expect(p).toHaveURL(url);
  await saved(p);
  await p.reload();
  await expect(title(p)).toHaveValue("删除测试");
  await expect(p.locator(".tiptap")).toContainText("保留内容");
});
test("页面 Delete 只处理普通笔记，编辑、菜单和锁定状态不误删", async ({
  page: p,
}) => {
  const url = await create(p);
  await p.keyboard.press("Home");
  await p.keyboard.press("Delete");
  await expect(p.locator(".tiptap")).toContainText("留内容");
  await title(p).press("Home");
  await p.keyboard.press("Delete");
  await expect(title(p)).toHaveValue("除测试");
  await p.getByLabel("更多", { exact: true }).click();
  await expect(p.locator('[aria-keyshortcuts="Delete"]')).toContainText(
    "移到回收站",
  );
  await p.keyboard.press("Delete");
  await p.getByText("锁定页面", { exact: true }).click();
  await saved(p);
  await p.reload();
  await expect(p.getByText("解锁页面", { exact: true }).first()).toBeVisible();
  await p.keyboard.press("Delete");
  await expect(p).toHaveURL(url);
  await p.getByText("解锁页面", { exact: true }).first().click();
  await saved(p);
  await p.reload();
  await expect(title(p)).toHaveValue("除测试");
  await saved(p);
  await p.keyboard.press("Shift+Delete");
  await expect(p).toHaveURL(url);
  await p.keyboard.press("Delete");
  await expect(p).not.toHaveURL(url);
  await saved(p);
  await p.reload();
  await expect(
    p.locator(".sidebar-directory button").filter({ hasText: "除测试" }),
  ).toHaveCount(0);
});
test("Delete 不删除多维表格", async ({ page: p }) => {
  await p.goto("/#plan");
  await expect(p.locator(".vgrid canvas").first()).toBeVisible();
  await p.keyboard.press("Delete");
  await expect(p).toHaveURL(/#plan$/);
  await expect(title(p)).toHaveValue("迭代计划");
});
