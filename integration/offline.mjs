import { expect } from "@playwright/test";

export async function offline(browser, base) {
  const ctx = await browser.newContext();
  try {
    const p = await ctx.newPage();
    p.setDefaultTimeout(9000);
    await p.goto(base + "/#interview");
    const title = p.getByLabel("标题", { exact: true });
    await expect(title).toHaveValue("用户访谈");
    await p.waitForFunction(() => !!navigator.serviceWorker.controller);
    const keys = await p.evaluate(async () => {
      const all = await Promise.all(
        (await caches.keys()).map(async (k) => (await caches.open(k)).keys()),
      );
      return all.flat().map((r) => new URL(r.url).pathname);
    });
    expect(keys).toContain("/index.html");
    expect(keys.some((k) => k.includes("/assets/Grid-"))).toBe(true);
    expect(
      keys.every(
        (k) =>
          k.startsWith("/assets/") ||
          /^\/(index\.html|manifest\.webmanifest|[\w-]+\.(svg|png))$/.test(k),
      ),
    ).toBe(true);
    await ctx.setOffline(true);
    await p.reload();
    await expect(title).toHaveValue("用户访谈");
    await title.fill("离线笔记 517");
    await p.locator(".tiptap").fill("离线保存的段落 518");
    await expect(p.getByRole("status")).toHaveText("已保存到本地");
    await p.reload();
    await expect(title).toHaveValue("离线笔记 517");
    await expect(p.locator(".tiptap")).toContainText("离线保存的段落 518");
    await p
      .getByRole("navigation")
      .getByText("迭代计划", { exact: true })
      .click();
    await expect(p.locator("canvas").first()).toBeVisible();
    await p.reload();
    await expect(p.locator("canvas").first()).toBeVisible();
    const responses = await p.evaluate(() =>
      Promise.all(
        ["/api/account", "/mcp", "/s/test"].map((path) =>
          fetch(path)
            .then((r) => r.status)
            .catch(() => 0),
        ),
      ),
    );
    expect(responses).toEqual([0, 0, 0]);
    console.log(
      "Offline refresh, note editing, lazy grid and static-only precache confirmed",
    );
  } finally {
    await ctx.close();
  }
}
