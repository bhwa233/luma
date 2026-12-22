import { test, expect, type Page } from "@playwright/test";
const saved = (p: Page) =>
  expect(p.getByRole("status")).toHaveText("已保存到本地");
test.beforeEach(async ({ page: p }) => {
  await p.goto("/");
  await p.getByRole("button", { name: "新建", exact: true }).click();
  await p.locator(".tiptap").click();
});
test("普通表格插入、编辑、调整行列和重载", async ({ page: p }) => {
  await p.keyboard.type("/table");
  await p.getByRole("option", { name: "普通表格" }).click();
  const table = p.locator(".tiptap table");
  await expect(table.locator("th")).toHaveCount(3);
  await p.keyboard.insertText("事项");
  await p.keyboard.press("Tab");
  await p.keyboard.insertText("日期");
  await expect(table.locator("th").nth(1)).toHaveText("日期");
  await p.getByLabel("下方插入行").click();
  await expect(table.locator("tr")).toHaveCount(4);
  await p.getByLabel("右侧插入列").click();
  await expect(table.locator("th")).toHaveCount(4);
  await p.getByLabel("切换表头").click();
  await expect(table.locator("th")).toHaveCount(0);
  await saved(p);
  await p.reload();
  await expect(table.locator("td")).toHaveCount(16);
  await expect(table.locator("td").first()).toHaveText("事项");
  await table.locator("td").last().click();
  await p.getByLabel("删除表格").click();
  await expect(table).toHaveCount(0);
  await p.keyboard.press("Control+z");
  await expect(table.locator("td").first()).toHaveText("事项");
});
test("折叠列表展开编辑、收起、刷新再展开", async ({ page: p }) => {
  await p.keyboard.type("/toggle");
  await p.keyboard.press("Enter");
  await p.keyboard.insertText("会议详情");
  await expect(p.locator(".tiptap summary")).toHaveText("会议详情");
  await p.keyboard.press("Enter");
  await p.keyboard.insertText("决定周五发布");
  const body = p.locator(".tiptap [data-type=detailsContent]");
  await expect(body).toContainText("决定周五发布");
  await p.getByLabel("收起内容").click();
  await expect(body).toBeHidden();
  await saved(p);
  await p.reload();
  await p.getByLabel("展开内容").click();
  await expect(body).toBeVisible();
  await expect(body).toContainText("决定周五发布");
});
test("通过块菜单将已有段落转为提示块", async ({ page: p }) => {
  await p.keyboard.insertText("请及时核对");
  await p
    .locator(".tiptap p")
    .first()
    .hover({ position: { x: 6, y: 12 } });
  await p.getByLabel("块操作").click();
  await p.getByRole("button", { name: "转换为" }).click();
  await p.getByRole("button", { name: "提示块" }).click();
  const callout = p.locator(".tiptap [data-type=callout]");
  await expect(callout).toHaveText("请及时核对");
  await saved(p);
  await p.reload();
  await expect(callout).toHaveText("请及时核对");
});
test("文末表格后继续写作并导出 Markdown", async ({ page: p }) => {
  await p.keyboard.type("/table");
  await p.keyboard.press("Enter");
  await p.keyboard.insertText("负责人");
  await p.keyboard.press("Control+End");
  await p.keyboard.insertText("会议结束");
  await expect(p.locator(".tiptap > p").last()).toHaveText("会议结束");
  await saved(p);
  const d = p.waitForEvent("download");
  await p.getByLabel("笔记操作", { exact: true }).click();
  await p.getByRole("menuitem", { name: "导出 Markdown" }).click();
  const md = await (
    await import("node:fs/promises")
  ).readFile(await (await d).path(), "utf8");
  expect(md).toMatch(/\|\s*负责人\s*\|/);
  expect(md).toContain("会议结束");
});
test("提示块可保留格式转回正文", async ({ page: p }) => {
  await p.keyboard.type("/callout");
  await p.keyboard.press("Enter");
  await p.keyboard.press("Control+b");
  await p.keyboard.insertText("重点");
  const callout = p.locator(".tiptap [data-type=callout]");
  await callout.hover({ position: { x: 6, y: 16 } });
  await p.getByLabel("块操作").click();
  await p.getByRole("button", { name: "转回正文" }).click();
  await expect(p.locator(".tiptap > p strong")).toHaveText("重点");
  await expect(callout).toHaveCount(0);
});
test("折叠块转回正文时保留标题和内容", async ({ page: p }) => {
  await p.keyboard.type("/toggle");
  await p.keyboard.press("Enter");
  await p.keyboard.insertText("讨论事项");
  await p.keyboard.press("Enter");
  await p.keyboard.insertText("暂定下周");
  await p.getByLabel("收起内容").click();
  await p.locator(".tiptap summary").hover({ position: { x: 6, y: 12 } });
  await p.getByLabel("块操作").click();
  await p.getByRole("button", { name: "转回正文" }).click();
  await saved(p);
  await p.reload();
  await expect(p.locator(".tiptap > p").first()).toHaveText("讨论事项");
  await expect(p.locator(".tiptap")).toContainText("暂定下周");
  await expect(p.locator(".tiptap summary")).toHaveCount(0);
});
