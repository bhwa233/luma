import { test, expect, type Page } from "@playwright/test";
const saved = (p: Page) =>
  expect(p.getByRole("status", { includeHidden: true })).toHaveText(
    "已保存到本地",
  );
async function details(p: Page) {
  return p.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const r = indexedDB.open("luma");
      r.onsuccess = () => resolve(r.result);
    });
    const req = db.transaction("resources").objectStore("resources").getAll();
    return new Promise<any[]>((resolve) => {
      req.onsuccess = () => {
        db.close();
        resolve(req.result.filter((x) => x.detailOf));
      };
    });
  });
}
async function open(p: Page, i = 1) {
  await p.getByLabel("第 " + i + " 行操作", { exact: true }).click();
  await p.getByText("打开详情", { exact: true }).click();
  await expect(p.locator(".tiptap")).toBeVisible();
}
test.beforeEach(async ({ page: p }) => {
  await p.goto("/#plan");
  await expect(p.locator("canvas")).toBeVisible();
});
test("按需创建独立详情，复制、删除和恢复表格保留正文", async ({ page: p }) => {
  await open(p);
  expect(await details(p)).toHaveLength(0);
  await p.locator(".tiptap").click();
  await p.keyboard.insertText("独立的详情文档");
  await saved(p);
  await p.keyboard.press("Escape");
  expect(await details(p)).toHaveLength(1);
  await p.getByLabel("第 1 行操作", { exact: true }).click();
  await p.getByText("复制行").click();
  await saved(p);
  expect(await details(p)).toHaveLength(2);
  await open(p, 2);
  await expect(p.locator(".tiptap")).toContainText("独立的详情文档");
  await p.keyboard.press("Escape");
  await p.getByLabel("第 1 行操作", { exact: true }).click();
  await p.getByText("删除行").click();
  await saved(p);
  await p.getByLabel("更多").click();
  await p.getByText("版本历史", { exact: true }).click();
  await p.getByText("初始版本", { exact: true }).click();
  await p.getByText("预览恢复").click();
  await p.getByText("确认恢复").click();
  await saved(p);
  await p.reload();
  await open(p);
  await expect(p.locator(".tiptap")).toContainText("独立的详情文档");
  await p.getByText("正文历史", { exact: true }).click();
  await expect(p.getByText("查看逐次修改")).toBeVisible();
});
test("关闭与自动创建行详情", async ({ page: p }) => {
  async function setMode(label: string) {
    await p.getByText("列配置", { exact: true }).click();
    await p.getByLabel("行详情模式").click();
    await p.getByRole("option", { name: label }).click();
    await p.keyboard.press("Escape");
  }
  await setMode("关闭");
  await p.getByLabel("第 1 行操作", { exact: true }).click();
  await expect(p.getByText("打开详情")).toHaveCount(0);
  await p.keyboard.press("Escape");
  await setMode("自动创建");
  await p.getByText("新增行").click();
  await saved(p);
  expect(await details(p)).toHaveLength(1);
});
