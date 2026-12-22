import { test, expect } from "@playwright/test";
test("切换语言保留用户标题和正文，设置与表格工具栏使用英文", async ({
  page: p,
}) => {
  await p.goto("/");
  await p.getByLabel("标题", { exact: true }).fill("我自己的标题");
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
  await p.getByText("个人设置").click();
  await p.getByRole("button", { name: "English" }).click();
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
  await p.getByText("简体中文").click();
  await expect(p.getByText("个人设置")).toBeVisible();
});
test("英文新工作区使用英文示例、字段与日历", async ({ page: p }) => {
  await p.addInitScript(() => localStorage.setItem("luma-language", "en"));
  await p.goto("/#plan");
  const grid = p.locator("canvas");
  await expect(grid).toBeVisible();
  await grid.click({
    position: { x: (await grid.boundingBox())!.width * 0.7, y: 54 },
  });
  await expect(p.getByLabel("Due date", { exact: true })).toBeVisible();
  await expect(p.getByText("Today", { exact: true })).toBeVisible();
  await expect(p.locator("body")).not.toContainText(/[\u4e00-\u9fff]/);
});
