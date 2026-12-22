import { expect, test, type Page } from "@playwright/test";
const path = (p: Page) => p.getByRole("group", { name: "页面路径" });
const crumb = (p: Page, name: string) =>
  path(p).getByRole("button", { name, exact: true });
const picker = (p: Page) => p.getByRole("dialog", { name: "切换页面" });
const row = (p: Page, name: string) =>
  picker(p).getByRole("option", { name, exact: true });
const search = (p: Page) => picker(p).getByRole("combobox");
test.beforeEach(async ({ page: p }) => {
  await p.goto("/#intro");
  await expect(crumb(p, "产品设计原则")).toBeVisible();
});
test("收起侧栏后搜索同级笔记、键盘切换及返回上级", async ({ page: p }) => {
  await p.getByLabel("收起目录").click();
  await crumb(p, "产品设计原则").click();
  await expect(search(p)).toBeFocused();
  await expect(row(p, "产品设计原则")).toHaveAttribute("aria-selected", "true");
  await search(p).fill("访谈");
  await expect(picker(p).getByRole("option")).toHaveCount(1);
  await search(p).press("Enter");
  await expect(p).toHaveURL(/#interview$/);
  await crumb(p, "用户访谈").click();
  await picker(p).getByRole("button", { name: "返回上一级" }).click();
  await row(p, "Luma").click();
  await row(p, "迭代计划").click();
  await expect(p.locator(".vgrid canvas")).toBeVisible();
  await expect(p.getByLabel("展开目录")).toBeVisible();
});
test("从根目录逐级进入，在所选文件夹内新建和回到原路径", async ({
  page: p,
}) => {
  await crumb(p, "工作项目").click();
  await row(p, "灵感创作").click();
  await picker(p).getByLabel("新建文件夹").click();
  await picker(p).getByPlaceholder("文件夹名称").fill("新方向");
  await picker(p).getByRole("button", { name: "创建", exact: true }).click();
  await expect(picker(p)).toContainText("新方向");
  await picker(p).getByLabel("新建笔记").click();
  await expect(p.getByLabel("标题", { exact: true })).toHaveValue("");
  await expect(crumb(p, "新方向")).toBeVisible();
  await p.getByLabel("标题", { exact: true }).fill("选题");
  await crumb(p, "新方向").click();
  await picker(p).getByLabel("新建表格").click();
  await expect(p.locator(".vgrid canvas")).toBeVisible();
  await expect(crumb(p, "灵感创作")).toBeVisible();
});
test("窄屏折叠路径，键盘选择目录并退出", async ({ page: p }) => {
  await p.setViewportSize({ width: 390, height: 740 });
  await crumb(p, "更多层级").click();
  await row(p, "Luma").click();
  await expect(row(p, "Luma")).toBeVisible();
  await search(p).press("ArrowRight");
  await expect(row(p, "用户访谈")).toBeVisible();
  await search(p).press("ArrowDown");
  await search(p).press("Escape");
  await expect(picker(p)).toBeHidden();
  await expect(crumb(p, "产品设计原则")).toBeInViewport();
});
test("从收藏页的工作区入口打开笔记", async ({ page: p }) => {
  await p.getByRole("button", { name: "收藏", exact: true }).click();
  await crumb(p, "工作区").click();
  await row(p, "工作项目").click();
  await row(p, "Luma").click();
  await row(p, "用户访谈").click();
  await expect(p).toHaveURL(/#interview$/);
});
test("长路径收起中间目录，快捷方式打开目标且不增加页头高度", async ({
  page: p,
}) => {
  const height = await p
    .locator("main > header")
    .evaluate((el) => el.clientHeight);
  const tree = p.getByRole("navigation", { name: "目录" });
  await tree.getByText("用户访谈", { exact: true }).click({ button: "right" });
  await p.getByRole("menuitem", { name: "创建快捷方式" }).click();
  await p
    .getByRole("dialog")
    .getByText("创建快捷方式", { exact: true })
    .last()
    .click();
  await crumb(p, "工作项目").click();
  await picker(p)
    .getByRole("option", { name: "用户访谈", exact: true })
    .click();
  await expect(p).toHaveURL(/#interview$/);
  await crumb(p, "用户访谈").click();
  for (const title of ["资料", "产品", "归档"]) {
    await picker(p).getByLabel("新建文件夹").click();
    await picker(p).getByLabel("文件夹名称").fill(title);
    await picker(p).getByRole("button", { name: "创建", exact: true }).click();
    await expect(picker(p)).toContainText(title);
  }
  await picker(p).getByLabel("新建笔记").click();
  await p.getByLabel("标题", { exact: true }).fill("长标题".repeat(36));
  await expect(crumb(p, "更多层级")).toBeVisible();
  expect(
    await p.locator("main > header").evaluate((el) => el.clientHeight),
  ).toBe(height);
  await crumb(p, "更多层级").click();
  await row(p, "资料").click();
  await row(p, "产品设计原则").click();
  await expect(p).toHaveURL(/#intro$/);
});
