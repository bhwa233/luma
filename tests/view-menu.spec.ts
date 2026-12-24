import { test, expect } from "@playwright/test";
test("视图标签菜单定位目标，复制、重命名、排序、链接和删除", async ({
  page: p,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await p.goto("/#plan");
  const tab = (title: string) =>
    p.locator(".view-strip").getByTitle(title, { exact: true });
  const item = (name: string) => p.getByRole("menuitem", { name, exact: true });
  const first = tab("默认视图");
  await first.click();
  await expect(item("删除视图")).toBeDisabled();
  await item("复制视图").click();
  const copy = tab("默认视图（副本）");
  await expect(copy).toHaveAttribute("aria-pressed", "true");
  await first.click();
  await copy.click({ button: "right" });
  await item("重命名").click();
  const input = p.getByLabel("视图名称");
  await input.fill(" 默认视图 ");
  await expect(p.getByText("视图名称已存在")).toBeVisible();
  await input.fill("本周任务");
  await input.press("Enter");
  const target = tab("本周任务");
  await expect(target).toBeVisible();
  await expect(first).toHaveAttribute("aria-pressed", "true");
  await target.focus();
  await p.keyboard.press("Shift+F10");
  await item("左移视图").click();
  await expect(p.locator(".view-selector").first()).toHaveAttribute(
    "title",
    "本周任务",
  );
  await target.dragTo(first);
  await expect(p.locator(".view-selector").first()).toHaveAttribute(
    "title",
    "默认视图",
  );
  await target.click({ button: "right" });
  await item("复制视图链接").click();
  await expect(p.getByText("已复制", { exact: true })).toBeVisible();
  const link = await p.evaluate(() => navigator.clipboard.readText());
  expect(link).toContain("#plan/view/");
  await p.goto(link);
  await expect(target).toHaveAttribute("aria-pressed", "true");
  await p.reload();
  await expect(target).toHaveAttribute("aria-pressed", "true");
  await first.click();
  await target.click({ button: "right" });
  await item("删除视图").click();
  await p.getByRole("dialog").getByText("删除", { exact: true }).click();
  await expect(target).toHaveCount(0);
  await expect(first).toHaveAttribute("aria-pressed", "true");
  await expect(p.getByText("共 8 条记录")).toBeVisible();
});
