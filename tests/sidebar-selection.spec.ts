import { test, expect, type Page } from "@playwright/test";
async function setup(p: Page) {
  await p.goto("/#intro");
  const nav = p.getByRole("navigation", { name: "目录" });
  const first = nav.getByText("产品设计原则", { exact: true }),
    last = nav.getByText("用户访谈", { exact: true });
  await first.click({ modifiers: ["Control"] });
  await last.click({ modifiers: ["Shift"] });
  const selection = nav.locator('[data-picked="true"]');
  await expect(selection).toHaveCount(2);
  await expect(p.getByLabel("标题", { exact: true })).toHaveValue(
    "产品设计原则",
  );
  const life = nav.getByText("生活手记", { exact: true });
  const ideas = nav.getByText("灵感创作", { exact: true });
  const inFolder = (name: string) =>
    nav.locator(".row").filter({ hasText: name }).locator("..");
  return { nav, first, last, selection, life, ideas, inFolder };
}
test("多选拖入、跨目录拖动、整批撤销重做并持久化", async ({ page: p }) => {
  const { nav, first, last, life, ideas, inFolder } = await setup(p);
  await last.dragTo(life);
  await expect(inFolder("生活手记")).toContainText("用户访谈");
  await expect(inFolder("生活手记")).toContainText("产品设计原则");
  await p.keyboard.press("Control+z");
  await expect(inFolder("工作项目")).toContainText("用户访谈");
  await expect(inFolder("工作项目")).toContainText("产品设计原则");
  await p.keyboard.press("Control+Shift+z");
  await expect(inFolder("生活手记")).toContainText("产品设计原则");
  await first.dragTo(ideas);
  await expect(inFolder("灵感创作")).toContainText("产品设计原则");
  await first.click({ modifiers: ["Control"] });
  await last.click({ modifiers: ["Control"] });
  await last.dragTo(nav.getByText("Luma", { exact: true }));
  await expect(inFolder("工作项目")).toContainText("用户访谈");
  await p.keyboard.press("Control+z");
  await expect(inFolder("生活手记")).toContainText("用户访谈");
  await expect(inFolder("灵感创作")).toContainText("产品设计原则");
  await p.reload();
  await expect(inFolder("生活手记")).toContainText("用户访谈");
  await expect(inFolder("灵感创作")).toContainText("产品设计原则");
});
test("Ctrl 切换，Esc 和空白清除，拒绝拖入选中项", async ({ page: p }) => {
  const { first, last, selection, inFolder } = await setup(p);
  await first.dragTo(last);
  await expect(inFolder("工作项目")).toContainText("用户访谈");
  await expect(selection).toHaveCount(2);
  await first.click({ modifiers: ["Control"] });
  await expect(selection).toHaveCount(1);
  await p.keyboard.press("Escape");
  await expect(selection).toHaveCount(0);
  await last.click({ modifiers: ["Meta"] });
  await expect(selection).toHaveCount(1);
  await p.locator(".rail-directory-head").click({ position: { x: 68, y: 12 } });
  await expect(selection).toHaveCount(0);
});
test("选中项右键收藏、取消收藏、移动、回收和一次撤销", async ({ page: p }) => {
  await p.emulateMedia({ colorScheme: "dark" });
  const { first, last, selection, inFolder } = await setup(p);
  const menu = async (name: string) => {
    await first.click({ button: "right" });
    await expect(p.getByRole("menu")).toContainText("2 篇笔记");
    await p.getByRole("menuitem", { name, exact: true }).click();
  };
  const select = async () => {
    await first.click({ modifiers: ["Control"] });
    await last.click({ modifiers: ["Control"] });
    await expect(selection).toHaveCount(2);
  };
  await menu("收藏");
  await expect(selection).toHaveCount(0);
  await select();
  await menu("取消收藏");
  await expect(selection).toHaveCount(0);
  await select();
  await menu("移动到");
  const dialog = p.getByRole("dialog");
  await dialog.getByText("生活手记").click();
  await dialog.getByRole("button", { name: "确认移动" }).click();
  await expect(inFolder("生活手记")).toContainText("用户访谈");
  await select();
  await menu("移到回收站");
  await dialog.getByRole("button", { name: "移到回收站" }).click();
  await expect(last).toHaveCount(0);
  await expect(first).toHaveCount(0);
  await p.getByRole("button", { name: "撤销 (Ctrl+Z)", exact: true }).click();
  await expect(first).toBeVisible();
  await expect(last).toBeVisible();
});
test("最近编辑和目录去重，父子一起拖动保留嵌套", async ({ page: p }) => {
  await p.goto("/#intro");
  const nav = p.getByRole("navigation", { name: "目录" });
  const recent = p.getByRole("region", { name: "最近编辑" });
  await p.getByLabel("标题", { exact: true }).fill("归档父页");
  const parent = nav.getByText("归档父页", { exact: true }),
    child = nav.getByText("用户访谈", { exact: true });
  const link = recent.getByText("归档父页", { exact: true });
  await expect(link).toBeVisible();
  await child.dragTo(parent);
  const branch = nav
    .locator(".row")
    .filter({ hasText: "归档父页" })
    .locator("..");
  await expect(branch).toContainText("用户访谈");
  await link.click({ modifiers: ["Control"] });
  await expect(nav.locator("[data-picked]")).toHaveCount(1);
  await child.click({ modifiers: ["Control"] });
  await expect(p.locator(".selection-ghost")).toContainText("2 篇笔记");
  await link.dragTo(nav.getByText("生活手记", { exact: true }));
  await expect(p.locator(".crumb")).toContainText("生活手记");
  await expect(branch).toContainText("用户访谈");
  await expect(nav.getByText("用户访谈", { exact: true })).toHaveCount(1);
  await p.keyboard.press("Control+z");
  await expect(p.locator(".crumb")).toContainText("工作项目");
  await expect(branch).toContainText("用户访谈");
});
test("批量同级排序保留目录顺序，撤销恢复原顺序", async ({ page: p }) => {
  const { nav, first } = await setup(p);
  const work = nav.getByRole("button", { name: /工作项目/ }).first();
  await first.dragTo(work, { targetPosition: { x: 50, y: 1 } });
  const roots = nav.locator('.row[style*="margin-left: 0px"]');
  await expect(roots.nth(0)).toContainText("产品设计原则");
  await expect(roots.nth(1)).toContainText("用户访谈");
  await p.keyboard.press("Control+z");
  await expect(roots.nth(0)).toContainText("工作项目");
  await expect(nav.locator(".row").nth(2)).toContainText("产品设计原则");
  await expect(nav.locator(".row").nth(4)).toContainText("用户访谈");
});
