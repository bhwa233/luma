import { test, expect } from "@playwright/test";
test("历史网格按 ID 对齐，删除原位显示，敏感值不进入画布和变更提示", async ({
  page,
}) => {
  await page.goto("/#intro");
  const result = await page.evaluate(async (path) => {
    const { versionDiff, projectHistory, annotatedBlock } = await import(path);
    const before = {
      kind: "table",
      title: "示例",
      fields: [
        { id: "name", type: "text", title: "项目" },
        { id: "token", type: "text", title: "密钥" },
      ],
      rows: [
        { id: "1", cells: { name: "甲" } },
        { id: "2", cells: { name: "乙" } },
        { id: "3", cells: { name: "丙", token: "private-a" } },
      ],
    };
    const after = {
      ...before,
      rows: [
        before.rows[0],
        { id: "3", cells: { name: "丙", token: "private-b" } },
        { id: "4", cells: { name: "丁" } },
      ],
    };
    const { table, hits } = versionDiff(before, after, after);
    const records = projectHistory(table, undefined, hits, false).records;
    const only = projectHistory(table, undefined, hits, true).records;
    const para = (text: string) => ({
      type: "paragraph",
      content: [{ type: "text", text, marks: [{ type: "bold" }] }],
    });
    return {
      records,
      hits,
      only,
      block: annotatedBlock(para("第一个"), para("第二个")),
    };
  }, "/src/version-diff.ts");
  expect(result.records.map((r: { id: string }) => r.id)).toEqual([
    "1",
    "2",
    "3",
    "4",
  ]);
  expect(result.only).toHaveLength(3);
  expect(result.hits.map((h: { kind: string }) => h.kind)).toEqual([
    "remove",
    "edit",
    "add",
  ]);
  expect(JSON.stringify(result)).not.toContain("private-");
  expect(result.block.content.map((n: { text: string }) => n.text)).toEqual([
    "第",
    "一",
    "二",
    "个",
  ]);
  expect(result.block.content[2].marks).toEqual([
    { type: "bold" },
    { type: "historyAdded" },
  ]);
});

test("全屏表格历史按单元格导航，过滤高亮和切换比较均不写回", async ({
  page: p,
}) => {
  await p.goto("/#plan");
  const grid = p.locator(".vgrid canvas").first();
  for (const [y, text] of [
    [55, "第一个改动"],
    [97, "第二个改动"],
  ] as const) {
    await grid.dblclick({ position: { x: 65, y } });
    const input = p.getByRole("textbox", { name: "任务", exact: true });
    await input.fill(text);
    await input.press("Enter");
    await expect(p.getByRole("status")).toHaveText("已保存到本地");
  }
  await p.getByLabel("更多", { exact: true }).click();
  await p.getByText("版本历史", { exact: true }).click();
  const browser = p.locator(".version-browser");
  await expect(browser.locator("canvas").first()).toBeVisible();
  await expect(browser.locator(".version-hint")).toContainText("第一个改动");
  await browser.getByLabel("下一处").click();
  await expect(browser.locator(".version-hint")).toContainText("第二个改动");
  await browser.getByText("仅看变更").click();
  await expect(browser.locator("tbody tr")).toHaveCount(2);
  await browser.getByRole("switch").click();
  await expect(browser.locator("tbody tr")).toHaveCount(8);
  await browser.getByRole("tab", { name: "自定义比较" }).click();
  await browser.getByText("初始版本", { exact: true }).click();
  await expect(browser.locator("tbody")).not.toContainText("第一个改动");
  await browser.getByRole("tab", { name: "与当前比较" }).click();
  await expect(browser.locator("tbody")).toContainText("第一个改动");
  await browser.getByText("预览恢复").click();
  await expect(browser.getByRole("alertdialog")).toContainText("修改 2");
  await browser.getByText("取消", { exact: true }).click();
  await browser.getByText("返回编辑").click();
  await grid.dblclick({ position: { x: 65, y: 55 } });
  await expect(
    p.getByRole("textbox", { name: "任务", exact: true }),
  ).toHaveValue("第一个改动");
});
test("手机历史抽屉切换只读笔记，保留富文本和行内差异", async ({ page: p }) => {
  await p.goto("/#intro");
  const note = p.locator(".tiptap").first();
  await note.click();
  await p.keyboard.press("Control+End");
  await p.keyboard.insertText("历史新增文本");
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
  await p.getByLabel("更多", { exact: true }).click();
  await p.getByText("版本历史", { exact: true }).click();
  const preview = p.locator(".version-note");
  await expect(preview.locator("ins")).toContainText("历史新增文本");
  await expect(preview.locator("ol")).toBeVisible();
  await p.setViewportSize({ width: 375, height: 780 });
  const root = p.locator(".version-browser");
  await expect(root.locator(".version-rail")).toBeHidden();
  await root
    .locator(".version-mobile")
    .getByText(/版本历史/)
    .click();
  await root.getByText("初始版本", { exact: true }).click();
  await root.getByRole("switch").click();
  await expect(preview).not.toContainText("历史新增文本");
  await expect(root.locator("[contenteditable=true]")).toHaveCount(0);
  expect(
    await root.evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBeTruthy();
});
test("嵌入表格按笔记当时的版本预览，不混入后续原表编辑", async ({
  page: p,
}) => {
  await p.goto("/");
  await p.getByRole("button", { name: "新建", exact: true }).click();
  await p.getByLabel("标题", { exact: true }).fill("历史嵌入测试");
  await p.locator(".tiptap").click();
  await p.getByLabel("笔记操作").click();
  await p.getByRole("menuitem", { name: "嵌入资源" }).click();
  await p.getByRole("dialog").getByText("迭代计划", { exact: true }).click();
  await p
    .locator(".inline-grid-host canvas")
    .first()
    .dblclick({ position: { x: 75, y: 55 } });
  const input = p.getByRole("textbox", { name: "任务", exact: true });
  await input.fill("晚于笔记的修改");
  await input.press("Enter");
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
  await p.getByLabel("更多", { exact: true }).first().click();
  await p.getByText("版本历史", { exact: true }).click();
  const table = p.locator(".version-note table");
  await expect(table).toContainText("完成多维表视图切换交互");
  await expect(table).not.toContainText("晚于笔记的修改");
});
