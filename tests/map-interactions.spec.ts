import { test, expect, type Page } from "@playwright/test";
async function fixture(p: Page) {
  await p.route("https://tile.openstreetmap.org/**", (r) => r.abort());
  const data = {
    title: "周末餐厅地图",
    style: { center: [34.76, 113.67, 13] },
    options: { navigation: false },
    places: [
      ["巷口小馆", 113.655],
      ["茶社", 113.68],
      ["甲店", 113.7],
      ["乙店", 113.7],
      ["南街", 113.6401],
      ["北街", 113.641],
    ].map(([name, lng], i) => ({
      id: String(i),
      name,
      lng,
      lat: 34.76,
      address: "金水区",
      note: "招牌菜 <b>面</b>",
    })),
  };
  await p.route("**/poi-test", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/share.css"><link rel="stylesheet" href="/share-map.css"><div class="published-map" data-places='${JSON.stringify(data)}'></div><script src="/share-map.js"></script></html>`,
    }),
  );
  await p.goto("/poi-test");
}
test("悬停仅预览，点击固定且不缩放，列表双向联动，Esc 分层关闭", async ({
  page: p,
}) => {
  await fixture(p);
  const pin = p.getByRole("button", { name: "巷口小馆", exact: true }),
    tip = p.locator(".poi-hover"),
    detail = p.locator(".poi-detail");
  const at = await pin.boundingBox();
  await pin.hover();
  await expect(tip).toContainText("招牌菜 <b>面</b>");
  await expect(tip.locator("b")).toHaveCount(0);
  await expect(p.locator(".place-row.poi-hot")).toContainText("巷口小馆");
  await tip.hover();
  await expect(tip).toBeVisible();
  await pin.click();
  await expect(detail).toContainText("巷口小馆");
  await expect(detail.locator("a")).toHaveCount(0);
  expect(await pin.boundingBox()).toEqual(at);
  await p.getByRole("button", { name: "茶社", exact: true }).hover();
  await expect(detail).toContainText("巷口小馆");
  await expect(tip).toBeHidden();
  await p.getByText("全屏", { exact: true }).click();
  await p.keyboard.press("Escape");
  await expect(detail).toBeHidden();
  await expect(p.locator(".is-wide")).toBeVisible();
  await p.keyboard.press("Escape");
  await expect(p.locator(".is-wide")).toHaveCount(0);
  await p.locator(".place-row").nth(1).hover();
  await expect(p.locator(".luma-pin.poi-hot")).toHaveAttribute(
    "aria-label",
    "茶社",
  );
});
test("鼠标停住时聚合点不偏移，预览持续可见", async ({ page: p }) => {
  await fixture(p);
  const cluster = p.locator(".map-cluster").first();
  await expect(cluster).toBeVisible();
  const before = await cluster.boundingBox();
  await cluster.hover();
  await expect(cluster).toHaveClass(/poi-hot/);
  expect(await cluster.boundingBox()).toEqual(before);
  const preview = p.locator(".poi-hover");
  await expect(preview).toBeVisible();
  // Observe beyond the 150 ms leave delay and 200 ms preview delay.
  const stable = await cluster.evaluate(async (el) => {
    const tip = el
      .closest(".place-stage")!
      .querySelector<HTMLElement>(".poi-hover")!;
    const deadline = performance.now() + 450;
    while (performance.now() < deadline) {
      await new Promise(requestAnimationFrame);
      if (!el.matches(":hover") || tip.hidden) return false;
    }
    return true;
  });
  expect(stable).toBe(true);
  await p.mouse.move(1, 1);
  await expect(preview).toBeHidden();
  expect(await cluster.boundingBox()).toEqual(before);
});
test("聚合点预览，同址选店，展开后可返回原范围", async ({ page: p }) => {
  await fixture(p);
  const groups = p.locator(".map-cluster");
  await expect(groups).toHaveCount(2);
  await groups.nth(0).hover();
  await expect(p.locator(".poi-hover")).toContainText("乙店");
  await groups.nth(0).click();
  await p.locator(".poi-group").getByText("乙店").click();
  await expect(p.locator(".poi-detail")).toContainText("乙店");
  await groups.nth(1).click();
  await expect(p.locator(".poi-back")).toBeVisible();
  await p.locator(".poi-back").click();
  await expect(groups).toHaveCount(2);
});
test("手机可切换摘要与详情，筛选移除已选项", async ({ page: p }) => {
  await p.setViewportSize({ width: 390, height: 800 });
  await fixture(p);
  await p.getByRole("button", { name: "茶社", exact: true }).click();
  await expect(p.locator(".poi-info")).toBeHidden();
  await p.locator(".poi-toggle").click();
  await expect(p.locator(".poi-info")).toBeVisible();
  await p.getByRole("searchbox").fill("巷口");
  await expect(p.locator(".poi-detail")).toHaveCount(0);
  await p.getByText("清除筛选").click();
  await expect(p.locator(".place-row")).toHaveCount(6);
});
test("键盘聚焦预览、切换与选中", async ({ page: p }) => {
  await fixture(p);
  await p.keyboard.press("Tab");
  await p.locator(".luma-pin").first().focus();
  await expect(p.locator(".poi-hover")).toContainText("巷口小馆");
  await p.keyboard.press("ArrowRight");
  await expect(p.locator(".poi-hover")).toContainText("茶社");
  await p.keyboard.press("Enter");
  await expect(p.locator(".poi-detail")).toContainText("茶社");
  await expect(p.locator(".poi-title button").last()).toBeFocused();
  await p.keyboard.press("Escape");
  await expect(p.locator(".poi-detail")).toHaveCount(0);
});
test.describe("触屏", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 740 },
  });
  test("分享地图单指直接平移，图外滚动正文，点图钉后上拉详情", async ({
    page: p,
  }) => {
    await fixture(p);
    await p.evaluate(() => (document.body.style.minHeight = "1800px"));
    const session = await p.context().newCDPSession(p);
    async function swipe(y: number) {
      for (let i = 0; i < 9; i++)
        await session.send("Input.dispatchTouchEvent", {
          type: i ? "touchMove" : "touchStart",
          touchPoints: [{ x: 108, y: y - 15 * i }],
        });
      await session.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
    }
    const pane = p.locator(".leaflet-map-pane");
    const before = await pane.evaluate((el) => el.getBoundingClientRect().top);
    await swipe(330);
    await expect
      .poll(() => pane.evaluate((el) => el.getBoundingClientRect().top))
      .toBeLessThan(before - 30);
    expect(await p.evaluate(() => window.scrollY)).toBe(0);
    await swipe(710);
    await expect
      .poll(() => p.evaluate(() => window.scrollY))
      .toBeGreaterThan(30);
    await p.reload();
    await p.evaluate(() => window.scrollTo(0, 0));
    await p.locator(".luma-pin").last().tap();
    const title = p.locator(".poi-title");
    await expect(title).toBeVisible();
    await title.scrollIntoViewIfNeeded();
    await swipe((await title.boundingBox())!.y + 16);
    await expect(p.locator(".poi-info")).toBeVisible();
  });
});
test("列表选择聚合内的地点时展开对应图钉", async ({ page: p }) => {
  await fixture(p);
  const pin = p.locator('.luma-pin[aria-label="南街"]');
  await expect(p.locator(".map-cluster").first()).toBeVisible();
  await expect(pin).toHaveCount(0);
  await p.locator(".place-row").filter({ hasText: "南街" }).click();
  await expect(pin).toHaveClass(/selected/);
});
