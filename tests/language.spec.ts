import { test, expect } from "@playwright/test";
test("切换语言保留用户标题和正文，设置与表格工具栏使用英文", async ({
  page: p,
}) => {
  await p.goto("/");
  await p.getByLabel("标题", { exact: true }).fill("我自己的标题");
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
  await p.getByText("个人设置").click();
  await p.getByRole("combobox", { name: "语言" }).click();
  await p.getByRole("option", { name: "English" }).click();
  await expect(p.locator("html")).toHaveAttribute("lang", "en");
  await expect(p.getByLabel("Title", { exact: true })).toHaveValue(
    "我自己的标题",
  );
  await expect(p.locator(".tiptap")).toContainText("上次停下");
  await p.getByText("迭代计划", { exact: true }).click();
  await expect(p.locator("canvas")).toBeVisible();
  await expect(p.locator(".tools")).not.toContainText(/[\u4e00-\u9fff]/);
  await p.getByLabel("Add field", { exact: true }).click();
  await expect(p.getByLabel("Field name")).toBeVisible();
  await p.keyboard.press("Escape");
  await p.getByText("Settings", { exact: true }).click();
  await p.getByRole("combobox", { name: "Language" }).click();
  await p.getByRole("option", { name: "简体中文" }).click();
  await expect(p.getByText("个人设置")).toBeVisible();
});
test("英文新工作区使用英文示例、字段与日历", async ({ page: p }) => {
  await p.addInitScript(() => localStorage.setItem("luma-language", "en"));
  await p.goto("/#plan");
  const grid = p.locator("canvas");
  await expect(grid).toBeVisible();
  await expect(p.getByLabel("Search Task", { exact: true })).toBeVisible();
  await p.getByText("Filter", { exact: true }).click();
  await expect(p.getByLabel("Filter by Status")).toContainText("All Status");
  await p.getByLabel("Close and clear").click();
  await grid.click({
    position: { x: (await grid.boundingBox())!.width * 0.7, y: 54 },
  });
  await expect(p.getByLabel("Due date", { exact: true })).toBeVisible();
  await expect(p.getByText("Today", { exact: true })).toBeVisible();
  await expect(p.locator("body")).not.toContainText(/[\u4e00-\u9fff]/);
});
for (const width of [1024, 1440])
  test("长标题、深浅色、键盘与弹层焦点 " + width, async ({ page: p }) => {
    await p.setViewportSize({ width, height: 820 });
    await p.goto("/#plan");
    await expect(p.locator("canvas")).toBeVisible();
    await p
      .getByLabel("标题", { exact: true })
      .fill("中文标题较长时测试布局".repeat(16));
    for (const value of ["dark", "light"] as const) {
      await p.emulateMedia({ colorScheme: value });
      await expect(p.locator("html")).toHaveAttribute("data-theme", value);
      await p.getByLabel("收起目录").click();
      await p.getByLabel("展开目录").click();
      await p.getByLabel("新增字段").click();
      await expect(p.getByLabel("字段名称")).toBeFocused();
      await p.keyboard.press("Escape");
      await expect(p.getByLabel("新增字段")).toBeFocused();
      expect(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    }
  });
