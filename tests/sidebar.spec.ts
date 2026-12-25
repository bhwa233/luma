import { expect, test } from "@playwright/test";
test("本地工作区联网与断网不改变身份，工具向右弹出且最近编辑偏好保留", async ({
  page: p,
  context,
}) => {
  await p.goto("/");
  const account = p.getByLabel("切换工作区");
  await expect(account).toContainText("本地工作区");
  await expect(account).toContainText("未登录");
  await expect(account).toContainText("在线 · 仅本机");
  await context.setOffline(true);
  await expect(account).toContainText("离线 · 仅本机");
  await context.setOffline(false);
  await account.click();
  await expect(p.getByRole("menuitem", { name: "立即同步" })).toHaveCount(0);
  await p.getByText("隐藏最近编辑").click();
  await expect(p.getByRole("region", { name: "最近编辑" })).toHaveCount(0);
  const buttons = p.locator(".rail-shortcuts .nav");
  await expect(buttons).toHaveText(["工作台", "笔记地图", "收件箱", "收藏", "日记与任务"]);
  await expect(buttons.first()).toHaveCSS("font-size", "12px");
  await expect(buttons.first()).toHaveCSS("height", "48px");
  await expect(p.locator("aside > .nav,aside .account-footer")).toHaveCount(0);
  await expect(p.locator("aside .row").first()).toHaveCSS("font-size", "14px");
  expect(
    await buttons.evaluateAll((bs) =>
      bs.every((b) => b.scrollWidth <= b.clientWidth),
    ),
  ).toBe(true);
  expect(
    await buttons.evaluateAll(
      (bs) => new Set(bs.slice(0, 4).map((b) => b.getBoundingClientRect().y)).size,
    ),
  ).toBe(1);
  const daily = buttons.last();
  await expect(daily).toHaveCSS("height", "28px");
  await expect(daily).toHaveCSS("font-size", "14px");
  const firstRow = (await buttons.first().boundingBox())!;
  const dailyRow = (await daily.boundingBox())!;
  expect(dailyRow.y).toBeGreaterThanOrEqual(firstRow.y + firstRow.height);
  expect(dailyRow.width).toBeGreaterThan(firstRow.width * 3);
  await p.getByLabel("收起目录").click();
  const tools = p.getByRole("button", { name: "工作区工具" });
  await tools.click();
  const popup = p.getByRole("menu");
  await expect(
    popup.getByRole("menuitem", { name: "AI 变更记录" }),
  ).toBeVisible();
  await expect(popup).toHaveAttribute("data-side", "right");
  const box = (await tools.boundingBox())!;
  expect((await popup.boundingBox())!.x).toBeGreaterThan(box.x + box.width);
  await p.keyboard.press("Escape");
  await expect(tools).toBeFocused();
  await p.reload();
  await expect(tools).toHaveAttribute("aria-expanded", "false");
  await expect(p.locator("aside")).toHaveCSS("width", "56px");
  await p.getByLabel("展开目录").click();
  await expect(p.locator("aside")).toHaveCSS("width", "240px");
  await expect(p.getByRole("region", { name: "最近编辑" })).toHaveCount(0);
  await account.click();
  await p.getByText("显示最近编辑").click();
  await expect(p.getByRole("region", { name: "最近编辑" })).toBeVisible();
});
test("深色窄侧栏滚动条可拖动，目录位置刷新恢复且顶部工作区固定", async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 1080, height: 380 });
  await p.emulateMedia({ colorScheme: "dark" });
  await p.addInitScript(() => (localStorage.width = "208"));
  await p.goto("/");
  await expect(p.locator(".rail-shortcuts .nav")).toHaveCount(5);
  await expect(p.locator(".rail-shortcuts .nav > span").first()).toBeVisible();
  const trash = p.getByRole("button", { name: "回收站", exact: true });

  const trashTop = (await trash.boundingBox())!.y;
  const create = p.locator("aside .new");
  await expect(create).toHaveCSS("height", "30px");
  const start = (await create.boundingBox())!.y;
  const el = p.locator(".sidebar-pages"),
    thumb = p.locator(".sidebar-scroll .luma-thumb"),
    account = p.locator(".account-trigger");
  await el.hover();
  const before = await account.boundingBox();
  const logo = (await account.locator(".brand-mark").boundingBox())!;
  const label = (await account.locator(".account-label").boundingBox())!;
  expect(label.x).toBeGreaterThan(logo.x + logo.width);
  expect(label.y + label.height).toBeLessThanOrEqual(
    before!.y + before!.height,
  );
  expect(
    await account
      .locator(".account-name")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
  await expect(thumb).toBeVisible();
  await expect(thumb).toHaveCSS("width", "12px");
  const box = (await thumb.boundingBox())!;
  await p.mouse.move(box.x + 6, box.y + 6);
  await p.mouse.down();
  await p.mouse.move(box.x + 6, box.y + 36, { steps: 6 });
  await p.mouse.up();
  await expect.poll(() => el.evaluate((e) => e.scrollTop)).toBeGreaterThan(10);
  const top = await el.evaluate((e) => e.scrollTop);
  expect(await account.boundingBox()).toEqual(before);
  expect((await trash.boundingBox())!.y).toBe(trashTop);
  expect((await create.boundingBox())!.y).toBeLessThan(start);
  await p.reload();
  await expect.poll(() => el.evaluate((e) => e.scrollTop)).toBe(top);
  await expect(account).toBeInViewport();
});

test("手机端抽屉导航整体滚动，底部工具可用", async ({ page: p }) => {
  await p.setViewportSize({ width: 390, height: 430 });
  await p.goto("/");
  await p.getByLabel("展开目录").click();
  const scroll = p.locator(".sidebar-pages");
  await scroll.evaluate((el) => (el.scrollTop = el.scrollHeight));
  await expect(p.locator("aside .new")).not.toBeInViewport();
  await scroll.evaluate((el) => (el.scrollTop = 0));
  await p.getByRole("button", { name: "AI 变更记录" }).click();
  await expect(p).toHaveURL(/#\/activity$/);
  await expect(p.locator("aside")).toHaveCount(0);
});
test("迷你栏不展开即可切换最近笔记", async ({ page: p }) => {
  await p.goto("/#intro");
  await p.getByLabel("标题", { exact: true }).fill("最近一篇");
  await expect(p.locator(".recent-link time")).toHaveText("刚刚");
  await p.getByLabel("收起目录").click();
  await p.getByRole("button", { name: "工作台", exact: true }).click();
  await p.getByRole("button", { name: "最近编辑" }).click();
  await p.getByRole("menuitem", { name: "最近一篇" }).click();
  await expect(p).toHaveURL(/#intro$/);
  await expect(p.getByLabel("展开目录")).toBeVisible();
});
