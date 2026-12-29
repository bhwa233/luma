import { test, expect } from "@playwright/test";
test("AI 推荐等待确认并保留正文，目录图标可切换为彩色图标", async ({
  page: p,
}) => {
  let sent = "";
  await p.route("**/api/ai/settings", (r) =>
    r.fulfill({
      json: { provider: "cloudflare", model: "test", services: [] },
    }),
  );
  await p.route("**/api/ai/chat", (r) => {
    sent = r.request().postDataJSON().prompt;
    return r.fulfill({
      contentType: "text/event-stream",
      body: 'data: {"text":"🍂 ☕ 🥐"}\n\ndata: {"done":true}\n\n',
    });
  });
  await p.goto("/");
  await p.getByRole("button", { name: "新建", exact: true }).click();
  await p.getByLabel("标题", { exact: true }).fill("秋日旅行");
  await p.locator(".tiptap").click();
  await p.keyboard.insertText("京都的咖啡馆");
  const add = p.getByRole("button", { name: "添加图标", exact: true });
  const before = (await p.locator(".note-title input").boundingBox())!;
  await add.click();
  const picker = p.locator(".icon-picker");
  await picker.getByRole("button", { name: "AI 推荐" }).click();
  await picker.getByRole("button", { name: "☕", exact: true }).click();
  expect(sent).toContain("京都的咖啡馆");
  expect(sent).toContain("秋日旅行");
  await expect(p.locator(".note-title .page-symbol")).toHaveCount(0);
  await picker.getByRole("button", { name: "关闭", exact: true }).click();
  await expect(add).toBeVisible();
  await add.click();
  await picker.getByRole("button", { name: "AI 推荐" }).click();
  await picker.getByRole("button", { name: "☕", exact: true }).click();
  await p.screenshot({ path: test.info().outputPath("picker.png") });
  await picker.getByText("确认应用").click();
  const icon = p.locator(".note-title .page-symbol");
  await expect(icon).toHaveText("☕");
  await expect(p.locator(".note-title input")).toHaveCSS("font-size", "32px");
  expect((await p.locator(".note-title input").boundingBox())!.y).toBe(
    before.y,
  );
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
  await p.reload();
  await expect(icon).toHaveText("☕");
  await p.getByRole("button", { name: "更换图标 · 秋日旅行" }).click();
  await picker.getByRole("tab", { name: "图标", exact: true }).click();
  await picker.getByLabel("绿色", { exact: true }).click();
  await picker.getByRole("textbox").fill("火箭");
  await picker.getByTitle("火箭项目", { exact: true }).click();
  await expect(icon.locator("img")).toHaveAttribute("src", /39a679/);
  await expect(p.locator(".tiptap")).toContainText("京都的咖啡馆");
  await p.setViewportSize({ width: 390, height: 844 });
  await expect(p.locator(".note-title input")).toHaveCSS("font-size", "26px");
  await icon.click();
  await expect(p.getByRole("dialog")).toBeVisible();
  await p.screenshot({ path: test.info().outputPath("phone.png") });
  await picker.getByText("移除图标").click();
  await expect(icon).toHaveCount(0);
  const title = p.locator(".note-title");
  expect((await title.locator("input").boundingBox())!.x).toBe(
    (await title.boundingBox())!.x,
  );
});

test("文件夹、表格、默认工作台支持独立图标，上传与链接先预览", async ({
  page: p,
}) => {
  test.setTimeout(40000);
  await p.goto("/#plan");
  const picker = p.locator(".icon-picker");
  const folder = p.getByRole("button", {
    name: "更换图标 · 工作项目",
    exact: true,
  });
  await folder.click();
  await picker.getByRole("textbox").fill("旅行");
  await picker.getByTitle("地图旅行", { exact: true }).click();
  await expect(folder).toHaveText("🗺️");
  const title = p.getByRole("button", { name: "添加图标", exact: true });
  await title.click();
  await picker.getByRole("tab", { name: "上传" }).click();
  const buffer = Buffer.from(
    await p.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = c.height = 64;
      c.getContext("2d")!.fillRect(0, 0, 64, 64);
      return c.toDataURL().split(",")[1];
    }),
    "base64",
  );
  await picker
    .locator("input[type=file]")
    .setInputFiles({ name: "icon.png", mimeType: "image/png", buffer });
  await expect(picker.locator("img")).toBeVisible();
  await picker.getByText("确认应用").click();
  await expect(p.locator(".page-table .title-symbol img")).toBeVisible();
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
  await p.reload();
  await expect(p.locator(".page-table .title-symbol img")).toBeVisible();
  await expect(folder).toHaveText("🗺️");
  await p.getByRole("button", { name: "工作台", exact: true }).first().click();
  await title.click();
  await picker.getByRole("tab", { name: "链接" }).click();
  await p.route("https://example.invalid/icon.png", (r) =>
    r.fulfill({
      contentType: "image/png",
      body: buffer,
      headers: { "access-control-allow-origin": "*" },
    }),
  );
  await picker
    .getByPlaceholder("https://")
    .fill("https://example.invalid/icon.png");
  await picker.getByText("加载", { exact: true }).click();
  await picker.getByText("确认应用").click();
  await expect(p.locator(".page-note .title-symbol img")).toBeVisible();
});

test("分享页渲染彩色图标，旧版文本图标按纯文本输出", async () => {
  const { publicPage } = await import("../apps/worker/src/public-page");
  const note = {
    kind: "note" as const,
    id: "icons",
    parent: null,
    title: "公开",
    revision: 1,
    doc: { type: "doc", content: [] },
    pageStyle: { icon: "lucide:blue:Rocket" },
  };
  expect(String(await publicPage(note, false))).toContain("data:image/svg+xml");
  note.pageStyle.icon = "<b>test</b>";
  expect(String(await publicPage(note, false))).toContain(
    "&lt;b&gt;test&lt;/b&gt;",
  );
});

test("品牌与双色图标可收藏，离线重开仍能显示，网格按需渲染", async ({
  page: p,
}) => {
  test.setTimeout(35000);
  await p.emulateMedia({ colorScheme: "dark" });
  await p.goto("/#intro");
  const picker = p.locator(".icon-picker");
  const open = p.getByRole("button", { name: "更换图标 · 产品设计原则" });
  await open.click();
  await picker.getByRole("tab", { name: "图标", exact: true }).click();
  await picker.getByRole("tab", { name: "双色" }).click();
  await picker.getByRole("textbox").fill("huojian");
  const rocket = picker.getByTitle("火箭项目", { exact: true });
  await expect(rocket).toBeVisible();
  await expect(rocket.locator("img")).toHaveAttribute("src", /opacity/);
  await picker.getByRole("button", { name: "收藏", exact: true }).click();
  await rocket.click();
  await expect(rocket.locator("svg")).toHaveCount(1);
  await picker.getByRole("tab", { name: "我的" }).click();
  await rocket.click();
  await expect(open.locator("img")).toHaveAttribute("src", /^data:image\/webp/);
  await open.click();
  await picker.getByRole("tab", { name: "品牌" }).click();
  await expect(picker.getByTitle(".ENV")).toBeVisible();
  expect(await picker.locator("img").count()).toBeLessThan(90);
  await picker.getByRole("textbox").fill("Cloudflare");
  await picker.getByTitle("Cloudflare", { exact: true }).click();
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
  const saved = await open.locator("img").getAttribute("src");
  await p.reload();
  await expect(open.locator("img")).toHaveAttribute("src", saved!);
  await p.setViewportSize({ width: 390, height: 844 });
  const symbol = p.locator(".note-title .page-symbol");
  await symbol.click();
  await picker.getByRole("tab", { name: "品牌" }).click();
  await expect(picker.getByTitle(".ENV")).toBeVisible();
  await p.context().setOffline(true);
  await picker.getByRole("textbox").fill("github");
  await expect(picker.getByTitle("GitHub", { exact: true })).toBeVisible();
  await p.screenshot({ path: test.info().outputPath("brands.png") });
  expect(
    await picker.evaluate((e) => e.scrollWidth - e.clientWidth),
  ).toBeLessThanOrEqual(1);
  await picker.getByTitle("GitHub", { exact: true }).click();
  await expect(symbol.locator("img")).not.toHaveAttribute("src", saved!);
});

test("多选批量 AI 图标先预览再应用，默认排除已设置图标的页面", async ({
  page: p,
}) => {
  let sent: string[] = [];
  await p.emulateMedia({ colorScheme: "dark" });
  await p.route("**/api/ai/settings", (r) =>
    r.fulfill({
      json: { provider: "cloudflare", model: "test", services: [] },
    }),
  );
  await p.route("**/api/ai/chat", (r) => {
    const input = JSON.parse(r.request().postDataJSON().prompt);
    sent = (Array.isArray(input) ? input : [input]).map((i) => i.title);
    const text = JSON.stringify(
      sent.map(() => ({
        emoji: ["🌻", "🍎"],
        keywords: ["temple", "cherry", "map", "restaurant"],
        color: "green",
      })),
    );
    return r.fulfill({
      contentType: "text/event-stream",
      body: "data: " + JSON.stringify({ text }) + '\n\ndata: {"done":true}\n\n',
    });
  });
  await p.goto("/#intro");
  const nav = p.getByRole("navigation", { name: "目录" });
  const first = nav.getByText("产品设计原则", { exact: true });
  const last = nav.getByText("用户访谈", { exact: true });
  await first.click({ modifiers: ["Control"] });
  await last.click({ modifiers: ["Shift"] });
  await first.click({ button: "right" });
  await p.getByRole("menuitem", { name: "AI 推荐图标" }).click();
  const dialog = p.getByRole("dialog");
  await expect(dialog.getByRole("checkbox")).toHaveCount(3);
  expect(sent).toEqual([]);
  await dialog.getByText("开始推荐").click();
  await expect(dialog.getByRole("button", { name: "🌻" })).toHaveCount(2);
  expect(sent).toEqual(["产品设计原则", "用户访谈"]);
  await expect(dialog.getByTitle("地点位置", { exact: true })).toHaveCount(2);
  await expect(dialog.getByTitle("餐厅餐具", { exact: true })).toHaveCount(2);
  await dialog.getByRole("button", { name: "🌻" }).first().click();
  await dialog.getByRole("checkbox", { name: "用户访谈" }).click();
  await p.screenshot({ path: test.info().outputPath("batch.png") });
  const a = nav.getByRole("button", { name: "更换图标 · 产品设计原则" });
  await expect(
    p.locator('button[aria-label="更换图标 · 产品设计原则"]'),
  ).toHaveText("");
  await dialog.getByText("确认应用 (1)").click();
  await expect(a).toHaveText("🌻");
  await p.reload();
  await expect(a).toHaveText("🌻");
  await p.getByLabel("目录操作").click();
  await p.getByRole("menuitem", { name: "AI 推荐图标" }).click();
  await expect(dialog).not.toContainText("产品设计原则");
  await expect(dialog).toContainText("用户访谈");
  await dialog.getByRole("checkbox", { name: "跳过已有图标" }).click();
  await expect(dialog).toContainText("产品设计原则");
  await p.setViewportSize({ width: 390, height: 844 });
  await p.screenshot({ path: test.info().outputPath("batch-phone.png") });
  await expect(dialog).toBeInViewport({ ratio: 0.98 });
  await dialog.getByText("取消").click();
  await expect(p.locator(".note-title .page-symbol")).toHaveText("🌻");
});

test("图标与面包屑名称之间无斜线，表格和工作台标题保持单行", async ({
  page: p,
}) => {
  await p.goto("/#plan");
  const path = p.locator(".breadcrumb-path");
  const picker = p.locator(".icon-picker");
  async function addIcon() {
    await p.getByRole("button", { name: "添加图标", exact: true }).click();
    await picker.getByRole("tab", { name: "图标", exact: true }).click();
    await picker.getByLabel("绿色", { exact: true }).click();
    await picker.getByRole("textbox").fill("火箭");
    await picker.getByTitle("火箭项目", { exact: true }).click();
  }
  async function checkTitle(selector: string) {
    const title = p.locator(selector);
    const symbol = title.locator(".page-symbol");
    await expect(symbol).toBeVisible();
    await expect(symbol).toHaveCSS("width", "28px");
    const icon = (await symbol.boundingBox())!;
    const label = (await title.locator("input, span.truncate").boundingBox())!;
    expect(
      Math.abs(icon.y + icon.height / 2 - label.y - label.height / 2),
    ).toBeLessThan(1);
    expect(label.x - icon.x - icon.width).toBeCloseTo(10);
  }
  await addIcon();
  for (const width of [1366, 375]) {
    await p.setViewportSize({ width, height: 780 });
    await checkTitle(".table-title");
    const current = path.locator("[aria-current=page]");
    const name = current.locator(".crumb-label");
    await expect(current.locator(".page-symbol")).toHaveCSS("width", "14px");
    await expect(name).toBeInViewport();
    expect(
      await name.evaluate((el) => getComputedStyle(el, "::before").content),
    ).toBe("none");
    await p.screenshot({
      path: test.info().outputPath("path-" + width + ".png"),
    });
  }
  await p.setViewportSize({ width: 1366, height: 780 });
  await p.locator(".table-title .title-symbol").click();
  await expect(picker).toBeVisible();
  await p.keyboard.press("Escape");
  await p.goto("/#/folder/luma/list");
  await addIcon();
  await expect(path.locator(".title-symbol + [aria-current=page]")).toHaveText(
    "Luma",
  );
  await path.locator(".title-symbol").click();
  await expect(picker).toBeVisible();
  await p.keyboard.press("Escape");
  await p.goto("/#/desk");
  await addIcon();
  await checkTitle(".wb h1");
  await p.setViewportSize({ width: 375, height: 780 });
  await checkTitle(".wb h1");
  await p.setViewportSize({ width: 1366, height: 780 });
  await p.goto("/#intro");
  await addIcon();
  for (const width of [1366, 375]) {
    await p.setViewportSize({ width, height: 780 });
    await checkTitle(".note-title");
    await p.screenshot({
      path: test.info().outputPath("note-" + width + ".png"),
    });
  }
});
