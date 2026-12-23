import { expect } from "@playwright/test";
export async function shares(browser, base, one) {
  await shareDialog(one, base);
  const page = await browser.newPage({
    locale: "zh-CN",
    viewport: { width: 1360, height: 900 },
  });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.startsWith("/api"))
      errors.push("Private request");
  });
  async function open(id, data = {}) {
    const result = await one.request.post(base + "/api/shares/" + id, {
      headers: { "X-Luma": "1" },
      data,
    });
    expect(result.ok()).toBeTruthy();
    await page.goto(base + "/s/" + (await result.json()).slug);
    await expect(page.locator("#actions button")).toHaveCount(2);
    await page.evaluate(() => document.fonts.ready);
  }
  async function capture(name, width, height) {
    await page.setViewportSize({ width, height });
    await expect
      .poll(() => page.evaluate(() => document.body.scrollWidth))
      .toBeLessThanOrEqual(width);
    if (process.env.LUMA_SHARE_DIR)
      await page.screenshot({
        path: process.env.LUMA_SHARE_DIR + "/" + name + ".png",
        fullPage: true,
      });
  }
  const button = (name) => page.getByRole("button", { name, exact: true });
  await open("intro");
  await expect(page.locator("nav a")).toHaveCount(2);
  expect(
    await page.locator(".tasks").evaluate((el) => el.clientHeight),
  ).toBeLessThan(170);
  await capture("note", 1360, 900);
  await capture("mobile-note", 390, 844);
  await button("更多").click();
  await button("深色").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const { events } = await (await one.request.get(base + "/api/pull")).json();
  const plan = events.find((e) => e.resourceId === "plan").snapshot;
  await open("plan", {
    revision: plan.revision,
    fields: ["task", "status", "priority", "due"],
    rows: plan.rows.map((r) => r.id),
  });
  await expect(button("列表视图")).toBeVisible();
  await capture("mobile-grid", 390, 844);
  await button("列表视图").click();
  await expect
    .poll(() =>
      page.locator(".scroll").evaluate((el) => el.scrollWidth > el.clientWidth),
    )
    .toBe(true);
  await button("表格视图").click();
  await capture("grid", 1360, 900);
  expect(
    await page
      .locator("tbody tr")
      .first()
      .evaluate((el) => el.clientHeight),
  ).toBeLessThan(52);
  await button("放大").click();
  await expect(page.locator("main")).toHaveClass(/wide/);
  await button("还原").click();
  await button("筛选").click();
  await button("已完成").click();
  await button("关闭").click();
  await expect(page.locator("tbody tr:visible")).toHaveCount(3);
  await button("排序").click();
  await button("截止日期升序").click();
  await button("关闭").click();
  await expect(page.locator("tbody tr:visible").first()).toContainText(
    "2025-05-08",
  );
  await button("搜索").click();
  await page.getByPlaceholder("搜索记录").fill("Markdown");
  await expect(page.locator("#count")).toHaveText("共 1 条记录");
  await page.locator("tbody tr:visible").click();
  await expect(page.locator("dialog dt")).toHaveCount(4);
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog")).toBeHidden();
  expect(errors).toEqual([]);
  await page.close();
  await one.request.delete(base + "/api/shares/plan", {
    headers: { "X-Luma": "1" },
  });
  console.log(
    "Anonymous note and table layout, controls and details confirmed",
  );
}
async function shareDialog(p, base) {
  const button = (name) => p.getByRole("button", { name, exact: true });
  const dialog = p.getByRole("dialog", { name: "分享", exact: true });
  const capture = async (name) => {
    expect(
      await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    if (process.env.LUMA_SHARE_DIR)
      await dialog.screenshot({
        path: process.env.LUMA_SHARE_DIR + "/" + name + ".png",
      });
  };
  const viewport = p.viewportSize();
  await p.emulateMedia({ colorScheme: "dark" });
  for (const id of ["plan", "intro"]) {
    await p.goto(base + "/#" + id);
    if (id === "plan") await expect(p.locator(".vgrid canvas")).toBeVisible();
    await button("分享").click();
    await expect(dialog).toBeVisible();
    if (id === "plan") {
      await expect(dialog.locator("tbody tr")).toHaveCount(3);
      await capture("share-table");
      await button("展开完整预览").click();
      await expect(
        p.getByRole("dialog", { name: /快照预览/ }).locator("tbody tr"),
      ).toHaveCount(8);
      await p.keyboard.press("Escape");
      await button("整张表").click();
      await expect(dialog.getByText(/整张表包含隐藏列/)).toBeVisible();
      await p.setViewportSize({ width: 390, height: 740 });
      await capture("share-mobile");
      await p.setViewportSize(viewport);
    } else await capture("share-note");
    const toggle = dialog.getByRole("switch", { name: "公开分享整篇笔记" });
    if (id === "intro") await toggle.click();
    else await button("创建只读链接").click();
    const link = dialog.getByLabel("只读链接");
    await expect(link).toHaveValue(/\/s\//);
    const url = await link.inputValue();
    expect((await p.request.get(url)).ok()).toBe(true);
    if (id === "intro") {
      await expect(toggle).toBeChecked();
      await expect(
        dialog.getByRole("switch", { name: "允许访客下载数据" }),
      ).not.toBeChecked();
      await toggle.click();
    } else {
      await button("撤销分享").click();
      await button("取消").click();
      await expect(link).toHaveValue(url);
      await button("撤销分享").click();
      await button("确认撤销").click();
    }
    await expect(dialog.getByText("分享已撤销")).toBeVisible();
    expect((await p.request.get(url)).status()).toBe(404);
    await p.keyboard.press("Escape");
  }
  await p.emulateMedia({ colorScheme: "light" });
}
