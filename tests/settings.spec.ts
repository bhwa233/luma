import { test, expect } from "@playwright/test";
test.beforeEach(async ({ page }) => {
  await page.route("**/api/auth/status", (r) =>
    r.fulfill({ json: { mode: "login" } }),
  );
});
test("设置面板切换保持尺寸，登录使用独立窗口，窄屏可操作", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("切换工作区").click();
  await page.getByText("个人设置", { exact: true }).click();
  const dialog = page.getByRole("dialog");
  const active = dialog.locator("nav [aria-current=location]");
  const height = () => dialog.evaluate((e) => e.clientHeight);
  const original = await height();
  for (const name of ["存储与备份", "云同步", "外观", "云同步"]) {
    await dialog.getByRole("button", { name, exact: true }).click();
    await expect(active).toHaveText(name);
    expect(await height()).toEqual(original);
  }
  await page
    .context()
    .route("**/account?*", (r) =>
      r.fulfill({ contentType: "text/html", body: "Account" }),
    );
  const opened = page.waitForEvent("popup");
  await dialog.getByText("连接账号").click();
  const popup = await opened;
  await expect(popup).toHaveURL(/account\?from=workspace&popup=/);
  await expect(page.locator("input[type=password]")).toHaveCount(0);
  await popup.close();
  await page.setViewportSize({ width: 360, height: 600 });
  await expect(dialog.locator("nav")).toBeHidden();
  await dialog.getByLabel("返回设置目录").click();
  await expect(
    dialog.getByRole("button", { name: "云同步", exact: true }),
  ).toBeFocused();
  for (const name of ["云同步", "外观", "存储与备份"]) {
    await expect(dialog.locator(".settings-body")).toBeHidden();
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
test("窄屏从纵向设置目录进入详情，登录跳转到账号中心", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 620 });
  await page.addInitScript(() => localStorage.setItem("luma-language", "en"));
  await page.goto("/");
  await page.getByLabel("Expand sidebar").click();
  await page.getByLabel("Switch workspace").click();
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
  await page.route("**/account?*", (r) =>
    r.fulfill({ contentType: "text/html", body: "Account" }),
  );
  await page.getByText("Connect account").click();
  await expect(page).toHaveURL(/account\?from=workspace$/);
  expect(
    await page.evaluate(() => sessionStorage.getItem("luma-workspace-return")),
  ).toContain("localhost");
});
test("设置搜索只定位操作，目录跟随滚动，所有分组保持挂载", async ({ page }) => {
  await page.setViewportSize({ width: 1040, height: 480 });
  await page.goto("/");
  await page.getByLabel("切换工作区").click();
  await page.getByText("个人设置", { exact: true }).click();
  const d = page.getByRole("dialog");
  const nav = d.locator("nav");
  const active = nav.locator("[aria-current=location]");
  const scroll = d.locator(".settings-scroll");
  await expect(scroll.locator("section")).toHaveCount(10);
  await nav.getByText("模型与权限", { exact: true }).click();
  await expect(d.locator("#setting-ai")).toBeInViewport();
  await nav.getByText("云同步", { exact: true }).click();
  await expect(active).toHaveText("云同步");
  await expect(d.getByText("连接账号")).toBeInViewport();
  await scroll.evaluate((el) => (el.scrollTop = 0));
  await expect(active).toHaveText("账号");
  await page.keyboard.press("Control+k");
  const input = nav.getByPlaceholder("搜索设置");
  await expect(input).toBeFocused();
  await input.fill("备份");
  await expect(nav.getByText("2 个结果")).toBeVisible();
  const actions: string[] = [];
  page.on("download", () => actions.push("download"));
  page.on("filechooser", () => actions.push("filechooser"));
  await input.press("ArrowDown");
  await input.press("Enter");
  await expect(d.getByLabel("导入备份文件")).toBeFocused();
  await expect(d.locator("[data-located]")).toBeInViewport();
  await expect(scroll.locator("section")).toHaveCount(10);
  await page.keyboard.press("Escape");
  await expect(input).toHaveValue("");
  await input.fill("无此选项");
  await expect(nav.getByText("未找到匹配的设置")).toBeVisible();
  await input.fill("导出备份");
  await nav.getByRole("button", { name: /导出备份/ }).click();
  await expect(scroll.getByRole("button", { name: "导出备份" })).toBeFocused();
  expect(actions).toEqual([]);
});
test("工作区与应用图标共用紫色光点，切换深浅主题保持清晰", async ({ page }) => {
  await page.goto("/");
  const mark = page.locator(".brand .brand-mark");
  await expect(mark).toHaveCSS("color", "rgb(17, 17, 17)");
  await expect
    .poll(() => mark.evaluate((el) => (el as SVGSVGElement).getBBox().width))
    .toBeGreaterThan(0);
  const icon = await page.request.get("/icon.svg");
  expect(await icon.text()).toContain('fill="#9061FF"');
  await page.getByLabel("切换工作区").click();
  await page.getByText("个人设置", { exact: true }).click();
  await page.getByRole("button", { name: "深色", exact: true }).click();
  await expect(mark).toHaveCSS("color", "rgb(255, 255, 255)");
  await page.keyboard.press("Escape");
  await page.getByLabel("收起目录").click();
  await expect(page.locator(".mini-rail .brand-mark")).toBeVisible();
});

for (const scenario of ["popup-blocked", "standalone"]) {
  test("统一登录保留原页面 " + scenario, async ({ page }) => {
    await page.addInitScript((mode) => {
      if (mode === "popup-blocked") window.open = () => null;
      else {
        const media = window.matchMedia.bind(window);
        window.matchMedia = (query) =>
          media(query.includes("display-mode: standalone") ? "all" : query);
      }
    }, scenario);
    await page.route("**/account?*", (r) =>
      r.fulfill({ contentType: "text/html", body: "Account" }),
    );
    await page.goto("/#intro");
    await page.getByLabel("切换工作区").click();
    await page.getByText("登录同步", { exact: true }).click();
    await expect(page).toHaveURL(/account\?from=workspace$/);
    expect(
      await page.evaluate(() =>
        sessionStorage.getItem("luma-workspace-return"),
      ),
    ).toMatch(/#intro$/);
  });
}
