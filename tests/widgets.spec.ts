import { pickOption } from "./pick-option";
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
  await p.getByRole("button", { name: "工作区自动化" }).click();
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
  await p.getByRole("img", { name: "first.png" }).hover();
  await p.getByRole("button", { name: "图片设置" }).click();
  await pickOption(p.getByLabel("图片对齐"), "right");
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
  const multi = p.getByRole("button", { name: "多选块", exact: true });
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
async function insertPhoto(p: Page, width: number, height: number) {
  const data = await p.evaluate(
    ([w, h]) => {
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d")!;
      const sky = ctx.createLinearGradient(0, 0, w, h);
      sky.addColorStop(0, "#6788b2");
      sky.addColorStop(1, "#e9bf98");
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#1c4358";
      ctx.fillRect(0, h * 0.75, w, h * 0.25);
      return canvas.toDataURL().split(",")[1];
    },
    [width, height],
  );
  await p.getByLabel("选择附件").setInputFiles({
    name: "sample.png",
    mimeType: "image/png",
    buffer: Buffer.from(data, "base64"),
  });
  const photo = p.getByRole("img", { name: "sample.png" });
  await expect(photo).toBeVisible();
  return photo;
}

test("笔记竖图保持比例，悬停预览和拖动宽度后重载", async ({ page: p }) => {
  await start(p);
  const photo = await insertPhoto(p, 900, 1600);
  const tools = p.locator(".note-image-tools");
  await p.mouse.move(0, 0);
  await expect(tools).toHaveCSS("opacity", "0");
  const box = (await photo.boundingBox())!;
  expect(box.height).toBeCloseTo(p.viewportSize()!.height * 0.75, 0);
  expect(box.width / box.height).toBeCloseTo(9 / 16, 2);
  const column = (await p.locator(".tiptap").boundingBox())!;
  expect(
    Math.abs(box.x + box.width / 2 - column.x - column.width / 2),
  ).toBeLessThan(2);
  await photo.hover();
  await expect(tools).toHaveCSS("opacity", "1");
  await p.screenshot({ path: test.info().outputPath("desktop.png") });
  await photo.click();
  await expect(p.getByRole("dialog").getByRole("img")).toBeVisible();
  await p.keyboard.press("Escape");
  await photo.hover();
  const grip = p.getByRole("separator", { name: "调整图片宽度" }).last();
  await grip.hover();
  const rect = (await grip.boundingBox())!;
  await p.mouse.down();
  await p.mouse.move(rect.x + rect.width / 2 + 60, rect.y + rect.height / 2, {
    steps: 5,
  });
  await p.mouse.up();
  await expect
    .poll(async () => (await photo.boundingBox())?.width)
    .toBeGreaterThan(box.width + 100);
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
  await p.reload();
  await expect(photo).toBeVisible();
  expect((await photo.boundingBox())!.width).toBeGreaterThan(box.width + 100);
});

test("手机笔记图片保留预览和设置，横图不超正文宽度", async ({ page: p }) => {
  await start(p);
  await p.setViewportSize({ width: 390, height: 844 });
  await p.emulateMedia({ colorScheme: "dark" });
  const photo = await insertPhoto(p, 1600, 900);
  const frame = p.locator(".note-image");
  await expect(frame.getByRole("button", { name: "图片设置" })).toBeVisible();
  await expect(frame.locator(".note-image-tools")).toHaveCSS("opacity", "1");
  await expect(frame.getByRole("separator")).toHaveCount(0);
  const box = (await photo.boundingBox())!;
  expect(box.width / box.height).toBeCloseTo(16 / 9, 2);
  expect(box.width).toBeGreaterThan(270);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  await p.screenshot({ path: test.info().outputPath("phone.png") });
  await frame.getByRole("button", { name: "图片设置" }).click();
  await expect(p.getByLabel("图片宽度 (%)")).toBeVisible();
});
