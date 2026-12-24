import { test, expect } from "@playwright/test";
for (const width of [390, 1320])
  test("实时共享表格 " + width, async ({ page: p }) => {
    await p.setViewportSize({ width, height: 820 });
    await p.emulateMedia({ colorScheme: width === 390 ? "dark" : "light" });
    const changes: any[] = [];
    const errors: string[] = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.route("**/s/links/example", (r) =>
      r.fulfill({
        contentType: "text/html",
        body: '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'self\'; style-src \'self\' \'unsafe-inline\'; font-src \'self\'; connect-src \'self\'"><link rel="stylesheet" href="/share.css"><link rel="stylesheet" href="/share-links.css"><main id="links"></main><script src="/share-links.js"></script></html>',
      }),
    );
    await p.route("**/api/public/links/example", (r) => {
      if (r.request().method() === "POST") {
        changes.push(r.request().postDataJSON());
        return r.fulfill({ json: { revision: changes.length } });
      }
      return r.fulfill({
        json: {
          live: true,
          title: "题材清单",
          mode: "edit",
          revision: changes.length,
          fields: [
            { id: "label", title: "标签", type: "text" },
            { id: "alias", title: "昵称", type: "multi" },
            {
              id: "stocks",
              title: "股票",
              type: "multi",
              options: ["甲", "乙"],
            },
          ],
          rows: [
            {
              id: "one",
              cells: { label: "示例", alias: "示范", stocks: "甲，乙" },
            },
          ],
        },
      });
    });
    await p.goto("/s/links/example");
    await expect(p.locator(".live-grid canvas").first()).toBeVisible({
      timeout: 16000,
    });
    expect(errors).toEqual([]);
    if (process.env.LIVE_SHOTS)
      await p.screenshot({ path: "/tmp/live-screen-" + width + ".png" });
    await p.getByText("＋ 新增记录").click();
    await p.getByLabel("标签", { exact: true }).fill("新题材");
    await p.getByLabel("股票", { exact: true }).click();
    const search = p.getByPlaceholder("查找或创建选项");
    await search.evaluate((input) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData("text", "乙、甲、乙、丙");
      input.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    await p.getByLabel("移除 甲").press("ArrowLeft");
    if (process.env.LIVE_SHOTS)
      await p.screenshot({ path: "/tmp/live-picker-" + width + ".png" });
    await p.getByText("完成", { exact: true }).click();
    await p.getByText("保存", { exact: true }).click();
    await expect(p.getByText("已保存")).toBeVisible();
    expect(changes[0].change.cells).toEqual({
      label: "新题材",
      stocks: "甲，乙，丙",
    });
    await p.locator(".live-grid").click({ position: { x: 105, y: 56 } });
    await expect(p.getByLabel("标签", { exact: true })).toHaveValue("示例");
    expect(errors).toEqual([]);
  });

test("配置整表协作和映射 API", async ({ page: p }) => {
  let config: any;
  await p.route("**/api/directory", (r) => {
    const input = r.request().postDataJSON();
    if (input.action === "set_live_table") config = input.config;
    return r.fulfill({
      json: {
        version: config ? 1 : 0,
        revision: 0,
        ...(config ? { slug: "visitor", reader: "readonly", config } : {}),
      },
    });
  });
  await p.goto("/#plan");
  await expect(p.locator(".vgrid canvas")).toBeVisible();
  await p.evaluate(async () => {
    document.body.replaceChildren();
    const mount = document.createElement("div");
    mount.style.cssText = "width:min(500px,100%);margin:4rem auto;";
    document.body.appendChild(mount);
    const mod = (path: string) => import(path);
    const loaded = (name: string) =>
      performance
        .getEntriesByType("resource")
        .find((e) => e.name.includes("/deps/" + name + ".js?"))!.name;
    const react = (await mod(loaded("react"))).default,
      dom = (await mod(loaded("react-dom_client"))).default;
    const { LiveSettings } = await mod("/src/LiveSettings.tsx");
    dom.createRoot(mount).render(
      react.createElement(LiveSettings, {
        table: {
          id: "t",
          revision: 0,
          fields: [
            { id: "label", type: "text", title: "标签" },
            { id: "stocks", type: "multi", title: "股票" },
            { id: "aliases", type: "multi", title: "别名" },
          ],
        },
        library: () => "股票库",
        synced: true,
      }),
    );
  });

  await p.getByText("实时表格 · 协作与 API").click();
  await p.getByLabel("独立只读 API").click();
  await p.getByText("映射", { exact: true }).click();
  await p.getByLabel("值字段", { exact: true }).click();
  await p.getByRole("option", { name: "股票" }).click();
  await p.getByLabel("别名字段", { exact: true }).click();
  await p.getByRole("option", { name: "别名" }).click();
  await p.getByRole("button", { name: "保存", exact: true }).click();
  await expect(p.getByLabel("API 地址", { exact: true })).toHaveValue(
    /links\/readonly/,
  );
  expect(config).toEqual({
    mode: "edit",
    key: "label",
    aliases: "aliases",
    value: "stocks",
    api: "map",
  });
  if (process.env.LIVE_SHOTS)
    await p.screenshot({ path: "/tmp/live-settings-actual.png" });
});
