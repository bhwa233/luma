import { pickOption } from "./pick-option";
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
  await expect(p.locator(".version-browser")).toHaveCount(0);
  await saved(p);
  await p.reload();
  await open(p);
  await expect(p.locator(".tiptap")).toContainText("独立的详情文档");
  await p.getByText("正文历史", { exact: true }).click();
  await expect(p.getByText("查看逐次修改")).toBeVisible();
});
test("关闭与自动创建行详情", async ({ page: p }) => {
  async function setMode(label: string) {
    await p.getByText("视图设置", { exact: true }).click();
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
test("关闭行详情后画册只允许编辑字段", async ({ page: p }) => {
  await p.getByText("视图设置", { exact: true }).click();
  await p.getByLabel("行详情模式").click();
  await p.getByRole("option", { name: "关闭", exact: true }).click();
  await p.keyboard.press("Escape");
  await p.getByRole("button", { name: "新建视图", exact: true }).click();
  await p.getByLabel("视图名称").fill("预览");
  await p.getByLabel("视图布局").click();
  await p.getByRole("option", { name: "画册" }).click();
  await p.getByText("创建视图", { exact: true }).click();
  await p.getByText("完成多维表视图切换交互", { exact: true }).click();
  await expect(
    p.getByRole("dialog").getByLabel("任务", { exact: true }),
  ).toBeVisible();
  await expect(p.getByText("正文历史")).toHaveCount(0);
  await expect(p.locator(".tiptap")).toHaveCount(0);
  expect(await details(p)).toHaveLength(0);
});
test("详情分区与默认侧边打开跨记录保存，可切换全屏", async ({ page: p }) => {
  await open(p, 3);
  await p.getByText("详情布局", { exact: true }).click();
  const config = p.getByRole("dialog", { name: "详情布局" });
  await pickOption(config.getByLabel("打开方式"), "side");
  await config.getByLabel("双栏").check();
  await config.getByLabel("隐藏空值").check();
  await config.getByLabel("任务 置顶").check();
  await config.getByLabel("状态 分区").fill("交付进度");
  await config.getByLabel("优先级 分区").fill("交付进度");
  await config.getByText("默认折叠 · 交付进度").click();
  await config.getByText("保存布局").click();
  await saved(p);
  await p.reload();
  await open(p, 3);
  const dialog = p.locator(".mobile-detail");
  await expect(dialog.getByLabel("打开方式")).toContainText("侧边打开");
  await expect(dialog.getByLabel("置顶", { exact: true })).toContainText(
    "任务",
  );
  await expect(dialog.getByText("状态", { exact: true })).toBeHidden();
  await dialog.getByText("交付进度", { exact: true }).click();
  await expect(dialog.getByText("状态", { exact: true })).toBeVisible();
  await expect(dialog.getByText("关联笔记", { exact: true })).toHaveCount(0);
  await dialog.getByText(/显示空值/).click();
  await expect(dialog.getByText("关联笔记", { exact: true })).toBeVisible();
  await pickOption(dialog.getByLabel("打开方式"), "full");
  await expect
    .poll(async () => Math.round((await dialog.boundingBox())!.width))
    .toBe(p.viewportSize()!.width);
  await p.keyboard.press("Escape");
  await open(p, 1);
  await expect(dialog.getByLabel("打开方式")).toContainText("侧边打开");
});
test("搜索记录正文，按表保存范围并重新定位", async ({ page: p }) => {
  await open(p);
  await p.locator(".tiptap").click();
  await p.keyboard.insertText("可定位的记录正文");
  await saved(p);
  await p.keyboard.press("Escape");
  await p.keyboard.press("Control+k");
  const scope = p.getByLabel("搜索范围和常用搜索");
  await p.getByRole("combobox", { name: "搜索" }).fill("可定位");
  await scope.click();
  await pickOption(p.getByRole("combobox", { name: "搜索范围" }), "plan");
  await pickOption(p.getByRole("combobox", { name: "匹配位置" }), "detail");
  await p.getByText("保存为常用搜索").click();
  await p.reload();
  await expect(p.locator("canvas")).toBeVisible();
  await p.keyboard.press("Control+k");
  await scope.click();
  await p.getByRole("button", { name: /可定位/ }).click();
  await expect(p.getByRole("option")).toHaveCount(1);
  await p.getByRole("button", { name: /记录正文 1/ }).click();
  await expect(p.locator(".tiptap")).toContainText("可定位的记录正文");
});

test("记录详情可唤起对应正文的 AI 面板", async ({ page: p }) => {
  await open(p);
  await p.locator(".tiptap").click();
  await p.keyboard.insertText("正文上下文");
  await saved(p);
  await p.evaluate(async () => {
    const req = indexedDB.open("luma");
    const db = await new Promise<IDBDatabase>((resolve) => {
      req.onsuccess = () => resolve(req.result);
    });
    const all = db.transaction("resources").objectStore("resources").getAll();
    const rows = await new Promise<any[]>((resolve) => {
      all.onsuccess = () => resolve(all.result);
    });
    db.close();
    window.dispatchEvent(
      new CustomEvent("luma-ai", {
        detail: { id: rows.find((r) => r.detailOf).id },
      }),
    );
  });
  await expect(p.locator(".ai-panel")).toBeVisible();
  await expect(p.locator(".ai-panel")).toContainText("记录详情");
  await expect(p.locator(".tiptap")).toHaveCount(0);
});

test("记录详情正文使用当前弹窗的查找框", async ({ page: p }) => {
  await open(p);
  await p.locator(".tiptap").click();
  await p.keyboard.insertText("正文搜索测试");
  await saved(p);
  await p.keyboard.press("Control+f");
  const search = p.getByRole("dialog").getByLabel("查找正文");
  await expect(search).toBeFocused();
  await search.fill("搜索");
  await expect(p.locator(".find-current")).toHaveText("搜索");
});
