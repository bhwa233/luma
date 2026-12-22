import { test, expect } from "@playwright/test";
test("设置面板切换保持尺寸，密钥默认隐藏，窄屏可操作", async ({ page }) => {
  await page.goto("/");
  await page.getByText("个人设置", { exact: true }).click();
  const dialog = page.getByRole("dialog");
  const active = dialog.locator("nav [aria-current=page]");
  const height = () => dialog.evaluate((e) => e.clientHeight);
  const original = await height();
  for (const name of ["存储与备份", "云同步", "外观", "云同步"]) {
    await dialog.getByRole("button", { name, exact: true }).click();
    await expect(active).toHaveText(name);
    expect(await height()).toEqual(original);
  }
  const key = dialog.getByLabel("工作区密钥", { exact: true });
  await expect(key).toHaveAttribute("type", "password");
  await expect(dialog.getByText("登录并连接")).toBeDisabled();
  await key.fill("sample");
  await dialog.getByLabel("显示密钥").click();
  await expect(key).toHaveAttribute("type", "text");
  await dialog.getByLabel("隐藏密钥").click();
  await expect(key).toHaveAttribute("type", "password");
  await page.setViewportSize({ width: 360, height: 600 });
  await expect(dialog.locator("nav")).toBeHidden();
  await dialog.getByLabel("返回设置目录").click();
  await expect(
    dialog.getByRole("button", { name: "云同步", exact: true }),
  ).toBeFocused();
  for (const name of ["云同步", "外观", "存储与备份"]) {
    await expect(dialog.locator("section")).toBeHidden();
    await dialog.getByRole("button", { name, exact: true }).click();
    expect(
      await dialog.evaluate((el) =>
        [el, ...el.querySelectorAll("section,nav")].every(
          (x) => x.scrollWidth <= x.clientWidth + 1,
        ),
      ),
    ).toBeTruthy();
    await expect(dialog.locator("nav")).toBeHidden();
    await dialog.getByLabel("返回设置目录").click();
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});
test("窄屏从纵向设置目录进入详情，返回后清空密钥", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 620 });
  await page.addInitScript(() => localStorage.setItem("luma-language", "en"));
  await page.goto("/");
  await page.getByLabel("Expand sidebar").click();
  await page.getByText("Settings", { exact: true }).click();
  const dialog = page.getByRole("dialog"),
    nav = dialog.locator("nav");
  await expect(nav).toBeVisible();
  const buttons = nav.getByRole("button");
  const rects = await buttons.evaluateAll((nodes) =>
    nodes.map((n) => n.getBoundingClientRect().top),
  );
  expect(rects[2]).toBeGreaterThan(rects[1]);
  expect(rects[1]).toBeGreaterThan(rects[0]);
  const cloud = nav.getByRole("button", { name: "Cloud sync", exact: true });
  await cloud.click();
  const key = dialog.locator("#workspace-key");
  await key.fill("sample");
  await dialog.getByLabel("Back to settings").click();
  await cloud.click();
  await expect(key).toHaveValue("");
  await expect(
    dialog.getByRole("heading", { name: "Cloud sync", exact: true }),
  ).toBeVisible();
  await expect(nav).toBeHidden();
});
