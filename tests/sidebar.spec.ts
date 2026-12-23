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
  const tools = p.getByRole("button", { name: "工作区工具" });
  await expect(tools).toHaveAttribute("aria-expanded", "false");
  const buttons = p.locator(".rail-shortcuts .nav");
  await expect(buttons).toHaveText([
    "工作台",
    "收件箱",
    "全部",
    "收藏",
    "回收站",
    "工具",
  ]);
  await expect(buttons.first()).toHaveCSS("font-size", "11px");
  await expect(tools).toHaveCSS("height", "48px");
  await expect(p.locator("aside > .nav,aside .account-footer")).toHaveCount(0);
  await expect(p.locator("aside .row").first()).toHaveCSS("font-size", "14px");
  expect(
    await buttons.evaluateAll((bs) =>
      bs.every((b) => b.scrollWidth <= b.clientWidth),
    ),
  ).toBe(true);
  expect(
    await buttons.evaluateAll(
      (bs) => new Set(bs.map((b) => b.getBoundingClientRect().y)).size,
    ),
  ).toBe(1);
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
  const tools = p.getByRole("button", { name: "工作区工具" });
  await expect(p.locator(".rail-shortcuts .nav")).toHaveCount(6);
  await expect(p.locator(".rail-shortcuts .nav > span").first()).toBeHidden();
  await expect(tools).toHaveCSS("height", "32px");
  const trash = p.getByRole("button", { name: "回收站", exact: true });
  await expect(tools).toBeVisible();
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
  expect((await trash.boundingBox())!.y).toBeLessThan(trashTop);
  expect((await create.boundingBox())!.y).toBeLessThan(start);
  await tools.click();
  await expect(p.getByRole("menu")).toBeVisible();
  expect(await account.boundingBox()).toEqual(before);
  await p.keyboard.press("Escape");
  await p.reload();
  await expect.poll(() => el.evaluate((e) => e.scrollTop)).toBe(top);
  await expect(account).toBeInViewport();
});

test("手机端工具菜单向下打开，导航整体滚动", async ({ page: p }) => {
  await p.setViewportSize({ width: 390, height: 430 });
  await p.goto("/");
  await p.getByLabel("展开目录").click();
  const scroll = p.locator(".sidebar-pages");
  await scroll.evaluate((el) => (el.scrollTop = el.scrollHeight));
  await expect(p.locator("aside .new")).not.toBeInViewport();
  await scroll.evaluate((el) => (el.scrollTop = 0));
  await p.getByRole("button", { name: "工作区工具" }).click();
  const menu = p.getByRole("menu");
  await expect(menu).toHaveAttribute("data-side", "bottom");
  await expect(menu).toBeInViewport({ ratio: 1 });
  await menu.getByRole("menuitem", { name: "AI 变更记录" }).click();
  await expect(p).toHaveURL(/#\/activity$/);
});
