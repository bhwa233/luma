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
  await add.click();
  const picker = p.locator(".icon-picker");
  await picker.getByRole("button", { name: "AI 推荐" }).click();
  await picker.getByRole("button", { name: "☕", exact: true }).click();
  expect(sent).toContain("京都的咖啡馆");
  expect(sent).toContain("秋日旅行");
  await expect(p.locator(".page-symbol-slot .page-symbol")).toHaveCount(0);
  await picker.getByRole("button", { name: "关闭", exact: true }).click();
  await expect(add).toBeVisible();
  await add.click();
  await picker.getByRole("button", { name: "AI 推荐" }).click();
  await picker.getByRole("button", { name: "☕", exact: true }).click();
  await p.screenshot({ path: test.info().outputPath("picker.png") });
  await picker.getByText("确认应用").click();
  const icon = p.locator(".page-symbol-slot .page-symbol");
  await expect(icon).toHaveText("☕");
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
  await p.reload();
  await expect(icon).toHaveText("☕");
  await p.getByRole("button", { name: "更换图标 · 秋日旅行" }).click();
  await picker.getByRole("tab", { name: "图标", exact: true }).click();
  await picker.getByLabel("绿色", { exact: true }).click();
  await picker.locator("input").fill("火箭");
  await picker.getByTitle("火箭项目").click();
  await expect(icon.locator("img")).toHaveAttribute("src", /39a679/);
  await expect(p.locator(".tiptap")).toContainText("京都的咖啡馆");
  await p.setViewportSize({ width: 390, height: 844 });
  await icon.click();
  await expect(p.getByRole("dialog")).toBeVisible();
  await p.screenshot({ path: test.info().outputPath("phone.png") });
  await picker.getByText("移除图标").click();
  await expect(icon).toHaveCount(0);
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
  await picker.locator("input").fill("旅行");
  await picker.getByTitle("地图旅行").click();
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
