import { test, expect } from "@playwright/test";
test("全局搜索键盘选中、预览开关、跳转及正文命中", async ({ page: p }) => {
  await p.goto("/#intro");
  const title = p.getByLabel("标题", { exact: true });
  await expect(title).toHaveValue("产品设计原则");
  await p.keyboard.press("Control+k");
  const input = p.getByRole("combobox", { name: "搜索" });
  const preview = p.getByRole("region", { name: "搜索预览" });
  await expect(input).toBeFocused();
  await expect(preview.locator("h2")).toHaveText("产品设计原则");
  await input.press("ArrowDown");
  await expect(preview.locator("h2")).toHaveText("迭代计划");
  await expect(title).toHaveValue("产品设计原则");
  await input.press("Control+p");
  await expect(preview).toHaveCount(0);
  await input.press("Control+p");
  await input.fill("表");
  await expect(
    p.getByRole("option").first().locator("mark").first(),
  ).toHaveText("表");
  await input.fill("上次停下");
  await expect(preview.locator("mark")).toHaveText("上次停下");
  await expect(p.getByRole("option", { selected: true })).toContainText(
    "工作项目 / Luma",
  );
  await input.fill("完成多维表");
  await expect(preview.locator("td mark")).toHaveText("完成多维表");
  const opened = p.waitForEvent("popup");
  await input.press("Control+Enter");
  const tab = await opened;
  await expect(tab).toHaveURL(/#plan$/);
  await tab.close();
  await input.press("Enter");
  await expect(p.getByRole("dialog")).toHaveCount(0);
  await expect(title).toHaveValue("迭代计划");
});
test("搜索筛选排序与无结果重置", async ({ page: p }) => {
  await p.goto("/#intro");
  await p.getByLabel("标题", { exact: true }).waitFor();
  await p.keyboard.press("Control+k");
  const dialog = p.getByRole("dialog");
  await dialog.getByRole("button", { name: "筛选" }).click();
  await p.getByRole("menuitem", { name: "笔记" }).click();
  await expect(dialog.getByRole("option")).toHaveCount(2);
  await dialog.getByRole("button", { name: "排序" }).click();
  await p.getByRole("menuitem", { name: "最近编辑" }).click();
  await expect(dialog.getByText("最近编辑")).toBeVisible();
  await dialog.getByRole("combobox").fill("迭代计划");
  await expect(dialog.getByText("没有匹配的内容")).toBeVisible();
  await dialog.getByText("清除搜索").click();
  await expect(dialog.getByRole("option")).toHaveCount(7);
  await p.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});
test("英文窄屏点选搜索结果进入预览，返回后保留检索词", async ({ page: p }) => {
  await p.setViewportSize({ width: 360, height: 640 });
  await p.addInitScript(() => localStorage.setItem("luma-language", "en"));
  await p.goto("/#intro");
  await p.getByLabel("Title", { exact: true }).waitFor();
  await p.keyboard.press("Control+k");
  const dialog = p.getByRole("dialog"),
    input = dialog.getByRole("combobox");
  await input.fill("design");
  await dialog.getByRole("option").first().click();
  await expect(dialog.getByRole("region")).toBeInViewport();
  await expect(dialog).not.toContainText(/[\u4e00-\u9fff]/);
  await dialog.getByLabel("Back to results").click();
  await expect(input).toHaveValue("design");
  await expect(dialog.getByRole("listbox")).toBeVisible();
  expect(
    await dialog.evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
  ).toBeTruthy();
});
