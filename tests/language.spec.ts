import { test, expect } from "@playwright/test";
test("切换语言保留用户标题和正文，设置与表格工具栏使用英文", async ({
  page: p,
}) => {
  await p.goto("/");
  await p.getByLabel("标题", { exact: true }).fill("我自己的标题");
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
  await p.getByLabel("切换工作区").click();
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
  await p.getByLabel("Switch workspace").click();
  await p.getByText("Settings", { exact: true }).click();
  await p.getByRole("combobox", { name: "Language" }).click();
  await p.getByRole("option", { name: "简体中文" }).click();
  await expect(p.getByLabel("切换工作区")).toBeVisible();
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

for (const width of [390, 1440])
  test("表级操作与标题同行，视图工具在下方 " + width, async ({ page: p }) => {
    await p.setViewportSize({ width, height: 850 });
    await p.goto("/#plan");
    await expect(p.locator("canvas")).toBeVisible();
    const title = p.getByLabel("标题", { exact: true });
    await title.fill("很长的迭代计划".repeat(18));
    const center = async (el: typeof title) =>
      el.evaluate((node) => {
        const { top, height } = node.getBoundingClientRect();
        return top + height / 2;
      });
    const y = await center(title);
    for (const name of ["自动化", "导入导出"]) {
      const button = p.getByRole("button", { name, exact: true });
      expect(Math.abs((await center(button)) - y)).toBeLessThan(2);
    }
    const settings = p.getByRole("button", { name: "视图设置", exact: true });
    expect(await center(settings)).toBeGreaterThan(y + 25);
    expect(
      await p
        .locator(".page-table")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    await expect(p.locator(".sheet").getByLabel("多选记录")).toBeVisible();
    await expect(p.locator(".sheet").getByLabel("新增字段")).toBeVisible();
    await p.getByRole("button", { name: "新建视图", exact: true }).click();
    await expect(p.getByLabel("视图名称")).toBeVisible();
  });

test("收起目录后新增字段按钮紧邻最后一列", async ({ page: p }) => {
  await p.goto("/#plan");
  const canvas = p.locator(".vgrid canvas");
  await expect(canvas).toBeVisible();
  const width = await canvas.evaluate((el) => el.clientWidth);
  await p.getByLabel("收起目录").click();
  await expect
    .poll(() => canvas.evaluate((el) => el.clientWidth))
    .toBeGreaterThan(width + 200);
  const add = await p.getByLabel("新增字段").boundingBox();
  await p.mouse.click(add!.x - 48, add!.y + 56);
  await expect(p.getByRole("option", { name: "用户访谈" })).toBeVisible();
});
