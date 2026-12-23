import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));

test("工作区和设置共用版本号，关闭关于弹窗后保留设置", async ({ page }) => {
  await page.goto("/");
  const workspace = page.getByLabel("切换工作区");
  const title = page.getByRole("heading", { name: "关于 Luma" });
  const name = "Luma v" + version;
  await workspace.click();
  await page.getByRole("menuitem", { name }).click();
  await expect(title).toBeVisible();
  await page.context().setOffline(true);
  await page.getByRole("button", { name: "检查更新" }).click();
  await expect(page.getByText("请联网后再检查更新")).toBeVisible();
  await page.context().setOffline(false);
  await page.keyboard.press("Escape");
  await expect(title).toBeHidden();
  await workspace.click();
  await page.getByRole("menuitem", { name: "个人设置" }).click();
  const entry = page.getByRole("button", { name });
  await entry.click();
  await expect(title).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(title).toBeHidden();
  await expect(entry).toBeVisible();
});

test("新建下拉按钮悬停与展开时保持对比度和完整高度", async ({ page }) => {
  await page.goto("/");
  const arrow = page.getByLabel("新建类型", { exact: true });
  const group = page.locator(".new");
  await arrow.waitFor();
  for (const theme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    const color = await group.evaluate((el) => getComputedStyle(el).color);
    await arrow.hover();
    await expect(arrow).toHaveCSS("color", color);
    await expect(arrow).toHaveCSS(
      "height",
      await group.evaluate((el) => getComputedStyle(el).height),
    );
    await arrow.click();
    await expect(arrow).toHaveAttribute("aria-expanded", "true");
    await expect(arrow).toHaveCSS("color", color);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toBeHidden();
  }
});
