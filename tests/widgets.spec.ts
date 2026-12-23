import { test, expect, type Page } from "@playwright/test";
async function start(p: Page) {
  await p.goto("/");
  await p.getByRole("button", { name: "新建", exact: true }).click();
  await p.locator(".tiptap").click();
}
async function slash(p: Page, kind: string, title: string) {
  await p.keyboard.type("/" + kind);
  await p.getByRole("option", { name: title, exact: true }).click();
}
async function save(p: Page) {
  await p
    .locator(".tiptap form")
    .getByRole("button", { name: "保存", exact: true })
    .click();
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
}
test("公式渲染与目录跟随标题", async ({ page: p }) => {
  await start(p);
  await slash(p, "h2", "标题 2");
  await p.keyboard.insertText("动力学");
  await p.keyboard.press("Enter");
  await slash(p, "toc", "正文目录");
  const nav = p.getByRole("navigation", { name: "正文目录" });
  await expect(nav).toContainText("动力学");
  await p.locator(".tiptap h2").fill("运动学");
  await expect(nav).toContainText("运动学");
  await p.locator(".tiptap > p").last().click();
  await slash(p, "math", "数学公式");
  await p.getByLabel("LaTeX").fill("x^2");
  await save(p);
  await expect(p.locator(".katex")).toBeVisible();
  await p.reload();
  await expect(p.locator(".katex")).toBeVisible();
  await expect(nav).toContainText("运动学");
});
for (const [kind, title] of [
  ["bookmark", "网页书签"],
  ["embed", "嵌入网页"],
])
  test(title + "仅主动加载", async ({ page: p }) => {
    await start(p);
    let visits = 0;
    await p.route("https://example.org/**", (r) => {
      visits++;
      return r.fulfill({ body: "Hello" });
    });
    await slash(p, kind, title);
    await p.getByLabel("显示名称").fill("资源");
    await p.getByLabel("URL").fill("javascript:alert(1)");
    await save(p);
    await expect(p.locator("form [role=alert]")).toBeVisible();
    await p.getByLabel("URL").fill("https://example.org/");
    await save(p);
    await p.reload();
    await expect(p.locator(".tiptap a")).toHaveAttribute(
      "href",
      "https://example.org/",
    );
    expect(visits).toBe(0);
    if (kind === "embed") {
      await p.getByText("加载网页").click();
      await expect(p.locator(".tiptap iframe")).toHaveAttribute(
        "sandbox",
        "allow-scripts",
      );
      await expect.poll(() => visits).toBe(1);
    }
  });
test("日期块添加独立提醒", async ({ page: p }) => {
  await start(p);
  await slash(p, "date", "日期提醒");
  await p.getByLabel("显示名称").fill("回访客户");
  await save(p);
  const add = p.locator(".tiptap").getByText("添加提醒");
  await add.click();
  await expect(add).toBeDisabled();
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
  await p.reload();
  await expect(add).toBeDisabled();
});
test("页面按钮执行已发布的手动工作流", async ({ page: p }) => {
  await p.goto("/#intro");
  if (
    (await p
      .getByRole("button", { name: "工作区工具" })
      .getAttribute("aria-expanded")) === "false"
  )
    await p.getByRole("button", { name: "工作区工具" }).click();
  await p.getByText("工作区自动化").click();
  await p.getByText("新建工作流").click();
  await p.getByLabel("工作流名称").fill("添加复盘");
  await p
    .getByRole("navigation", { name: "工作流步骤" })
    .getByText("创建笔记")
    .click();
  await p.getByLabel("动作值").fill("复盘结果");
  await p.getByText("模拟执行").click();
  await p.getByText("确认发布").click();
  await p.keyboard.press("Escape");
  await p.locator(".tiptap").click();
  await p.keyboard.press("Control+End");
  await p.keyboard.press("Enter");
  await slash(p, "button", "页面按钮");
  await p.getByLabel("显示名称").fill("开始复盘");
  await save(p);
  p.once("dialog", (d) => d.accept());
  await p.getByText("开始复盘").click();
  await expect(p.locator(".row").getByText("复盘结果")).toBeVisible();
});
test("更换图片并保存对齐、宽度和说明", async ({ page: p }) => {
  await start(p);
  const file = {
    name: "first.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
      "base64",
    ),
  };
  await p.getByLabel("选择附件").setInputFiles(file);
  await p.getByText("图片设置").click();
  await p.getByLabel("图片对齐").selectOption("right");
  await p.getByLabel("图片宽度 (%)").fill("60");
  await p.getByLabel("图片说明").fill("样本示意");
  await p.getByLabel("替换图片").setInputFiles({
    ...file,
    name: "next.png",
    buffer: Buffer.concat([file.buffer, Buffer.from([0])]),
  });
  await p.getByRole("dialog").getByText("保存", { exact: true }).click();
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
  await p.reload();
  await expect(p.getByText("样本示意")).toHaveCSS("text-align", "right");
  await expect(p.getByText("样本示意").locator("..")).toHaveAttribute(
    "style",
    /width: 60%/,
  );
  await expect(p.getByRole("img", { name: "next.png" })).toBeVisible();
});
test("拖动分栏、取消分栏、批量复制与撤销", async ({ page: p }) => {
  await start(p);
  await p.keyboard.insertText("左栏");
  await p.keyboard.press("Enter");
  await p.keyboard.insertText("右栏");
  const paragraphs = p.locator(".tiptap > p");
  await paragraphs.first().hover({ position: { x: 5, y: 12 } });
  const box = (await paragraphs.nth(1).boundingBox())!;
  await p.getByLabel("块操作").dragTo(paragraphs.nth(1), {
    targetPosition: { x: 10, y: box.height / 2 },
  });
  await expect(p.locator("[data-column] p")).toHaveText(["左栏", "右栏"]);
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
  await p.reload();
  await expect(p.locator("[data-column] p")).toHaveText(["左栏", "右栏"]);
  const multi = p.getByLabel("多选块");
  await multi.click();
  const checks = p.getByRole("dialog").getByRole("checkbox");
  await checks.first().check();
  await p.getByText("取消分栏").click();
  await expect(paragraphs.nth(1)).toHaveText("右栏");
  await multi.click();
  await checks.first().check();
  await checks.nth(1).check();
  await p.getByText("复制所选块").click();
  await expect(paragraphs.nth(3)).toHaveText("右栏");
  await paragraphs.first().click();
  await p.keyboard.press("Control+z");
  await expect(paragraphs.nth(1)).toHaveText("右栏");
  await expect(paragraphs.nth(3)).toHaveCount(0);
});
