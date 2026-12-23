import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
const saved = (p: Page) =>
  expect(p.getByRole("status")).toHaveText("已保存到本地");
test.beforeEach(async ({ page: p }) => {
  await p.goto("/");
  await p.getByRole("button", { name: "新建", exact: true }).click();
  await p.getByLabel("标题", { exact: true }).fill("我的新文档");
  await p.locator(".tiptap").click();
});
test("斜杠、标题、大纲、选区工具栏和全文检索", async ({ page: p }) => {
  await p.keyboard.type("/");
  await p.getByRole("option", { name: "标题 2" }).click();
  await p.keyboard.insertText("可搜索的标题");
  await p.keyboard.press("Enter");
  await p.keyboard.insertText("测试正文");
  await p.keyboard.press("Shift+Home");
  await p.getByLabel("粗体").click();
  await expect(p.locator(".tiptap strong")).toHaveText("测试正文");
  await p.getByText("大纲", { exact: true }).click();
  await expect(p.getByRole("button", { name: "可搜索的标题" })).toBeVisible();
  await saved(p);
  await p.reload();
  await expect(p.locator(".tiptap h2")).toHaveText("可搜索的标题");
  await p.keyboard.press("Control+k");
  await p.getByPlaceholder("搜索标题和正文…").fill("测试正文");
  await expect(p.getByRole("dialog")).toContainText("我的新文档");
});
test("Markdown 交换、附件独立保存和表格嵌入", async ({ page: p }) => {
  await p.getByLabel("选择 Markdown").setInputFiles({
    name: "demo.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("## 导入标题\n\n**强调**"),
  });
  await expect(p.locator(".tiptap h2")).toHaveText("导入标题");
  await p.getByLabel("选择附件").setInputFiles({
    name: "说明.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("附件原文"),
  });
  await expect(p.getByText("说明.txt")).toBeVisible();
  await p.getByLabel("笔记操作").click();
  await p.getByRole("menuitem", { name: "嵌入资源" }).click();
  await p.getByRole("dialog").getByText("迭代计划", { exact: true }).click();
  await p.getByRole("button", { name: "紧凑预览" }).click();
  await expect(p.locator(".tiptap table")).toContainText("快捷键");
  await saved(p);
  await p.reload();
  await p.getByRole("button", { name: "紧凑预览" }).click();
  await expect(p.locator(".tiptap table")).toContainText("快捷键");
  await expect(p.getByText("说明.txt")).toBeVisible();
  const d = p.waitForEvent("download");
  await p.getByLabel("笔记操作").click();
  await p.getByRole("menuitem", { name: "导出 Markdown" }).click();
  const text = await readFile(await (await d).path(), "utf8");
  expect(text).toContain("## 导入标题");
  expect(text).toContain("luma://resource/plan");
  expect(text).toContain("luma://asset/");
});
test("选区添加链接、拖动段落并刷新", async ({ page: p }) => {
  const note = p.locator(".tiptap");
  await p.keyboard.insertText("第一段");
  await p.keyboard.press("Enter");
  await p.keyboard.insertText("第二段");
  await p.keyboard.press("Enter");
  await p.keyboard.insertText("第三段");
  await p.keyboard.press("Shift+Home");
  await p.getByLabel("编辑链接").click();
  await p.getByLabel("网址").fill("https://example.org/path");
  await p.getByRole("button", { name: "保存", exact: true }).click();
  await expect(note.locator("a")).toHaveText("第三段");
  await p.keyboard.press("ArrowRight");
  const first = note.locator("p").first();
  await first.hover({ position: { x: 5, y: 12 } });
  const handle = p.getByLabel("块操作");
  await expect(handle).toBeVisible();
  const second = note.locator("p").nth(1);
  const box = (await second.boundingBox())!;
  await handle.dragTo(second, { targetPosition: { x: 10, y: box.height - 1 } });
  await expect(first).toHaveText("第二段");
  await saved(p);
  await p.reload();
  await expect(first).toHaveText("第二段");
  await expect(note.locator("a")).toHaveAttribute(
    "href",
    "https://example.org/path",
  );
});
test("Markdown 中的 Luma 引用可恢复，代码块中的链接保持原文", async ({
  page: p,
}) => {
  const link = "[迭代计划](luma://resource/plan)";
  await p.getByLabel("选择 Markdown").setInputFiles({
    name: "a.md",
    mimeType: "text/markdown",
    buffer: Buffer.from(link + "\n\n```\n" + link + "\n```"),
  });
  await expect(p.locator(".tiptap .inline-grid-host canvas")).toHaveCount(1);
  await expect(p.locator(".tiptap pre")).toHaveText(link);
});

test("窄屏在笔记内新建多维表格，刷新后可直接编辑", async ({ page: p }) => {
  await p.setViewportSize({ width: 375, height: 740 });
  await p.getByLabel("笔记操作").click();
  await p.getByRole("menuitem", { name: "嵌入资源" }).click();
  const dialog = p.getByRole("dialog");
  await dialog.getByLabel("搜索多维表格").fill("调研清单");
  await dialog.getByRole("button", { name: /新建多维表格/ }).click();
  await expect(p.locator(".inline-grid-host canvas")).toBeVisible();
  await expect(p.getByRole("status", { includeHidden: true })).toHaveText(
    "已保存到本地",
  );
  await p.reload();
  await expect(p.locator(".tiptap").getByText("调研清单")).toBeVisible();
  await expect(p.locator(".inline-grid-host canvas")).toBeVisible();
});
test("嵌入面板可切换笔记、按主字段搜索并插入单条记录", async ({ page: p }) => {
  await p.getByLabel("笔记操作").click();
  await p.getByRole("menuitem", { name: "嵌入资源" }).click();
  const dialog = p.getByRole("dialog");
  await dialog.getByRole("button", { name: "笔记", exact: true }).click();
  await expect(dialog.getByText("产品设计原则", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "多维表格", exact: true }).click();
  await dialog.getByLabel("选择视图或记录 · 迭代计划").click();
  await dialog.getByLabel("搜索视图或记录").fill("快捷键");
  await dialog.getByText(/快捷键/).click();
  await expect(p.locator(".tiptap tbody tr")).toHaveCount(1);
  await expect(p.locator(".tiptap tbody")).toContainText("快捷键");
});
