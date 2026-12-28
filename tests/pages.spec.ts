import { test, expect } from "@playwright/test";
test.beforeEach(async ({ page: p }) => {
  await p.goto("/");
  await p.getByRole("button", { name: "新建", exact: true }).click();
  await p.getByLabel("标题", { exact: true }).fill("周报");
  await p.locator(".tiptap").click();
});
test("子页转换、预览与还原", async ({ page: p }) => {
  await p.keyboard.insertText("阶段进展");
  await p
    .locator(".tiptap p")
    .first()
    .hover({ position: { x: 6, y: 12 } });
  await p.getByLabel("块操作").click();
  await p.getByText("转为子页面", { exact: true }).click();
  await expect(p.getByText("转为正文块")).toBeVisible();
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
  await p.reload();
  await p.getByText("侧边预览", { exact: true }).click();
  await expect(p.getByRole("dialog").locator("p")).toHaveText("阶段进展");
  await p.keyboard.press("Escape");
  p.once("dialog", (d) => d.accept());
  await p.getByText("转为正文块").click();
  await expect(p.locator(".tiptap > p").first()).toHaveText("阶段进展");
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
  await p.reload();
  await expect(p.getByText("转为正文块")).toHaveCount(0);
  await expect(p.locator(".tiptap > p").first()).toHaveText("阶段进展");
});
test("页面设置、锁定和正文创建子页", async ({ page: p }) => {
  const more = p.getByLabel("更多", { exact: true });
  const settings = p.locator("main > header").getByRole("button", {
    name: "页面设置",
  });
  await settings.click();
  await p.getByLabel("页面图标").fill("📓");
  await p.getByLabel("海洋").click();
  await p.getByText("全宽", { exact: true }).click();
  await p.getByRole("dialog").getByText("完成").click();
  await more.click();
  await expect(p.getByRole("menuitem", { name: "页面设置" })).toHaveCount(0);
  await p.getByText("锁定页面", { exact: true }).click();
  await expect(settings).toBeDisabled();
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
  await p.reload();
  await expect(p.locator(".wide-note .page-cover")).toHaveAttribute(
    "data-cover",
    "ocean",
  );
  await expect(p.locator(".tiptap")).toHaveAttribute(
    "contenteditable",
    "false",
  );
  await expect(p.getByText("大纲", { exact: true })).toBeVisible();
  await expect(p.getByLabel("插入块")).toHaveCount(0);
  await p.keyboard.press("Control+f");
  await expect(p.getByLabel("查找正文")).toBeVisible();
  await expect(p.getByLabel("替换为")).toHaveCount(0);
  await p.keyboard.press("Escape");
  await p.getByText("解锁页面").click();
  await p.locator(".tiptap").click();
  const indent = await p
    .locator(".row.selected")
    .evaluate((el) => parseInt(getComputedStyle(el).marginLeft));
  await p.keyboard.type("/subpage");
  await p.getByRole("option", { name: "子页面" }).click();
  await expect(p.getByLabel("标题", { exact: true })).toHaveValue("");
  await expect(p.locator(".row.selected")).toHaveCSS(
    "margin-left",
    indent + 14 + "px",
  );
});
test("块链接、反向引用、跨页同步和独立副本", async ({ page: p, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await p.keyboard.insertText("同步之前");
  const handle = async () => {
    await p
      .locator(".tiptap p")
      .first()
      .hover({ position: { x: 6, y: 12 } });
    await p.getByLabel("块操作").click();
  };
  await handle();
  await p.getByText("复制块链接").click();
  const link = await p.evaluate(() => navigator.clipboard.readText());
  expect(link).toContain("/block/");
  await p.getByRole("button", { name: "新建", exact: true }).click();
  await p.getByLabel("标题", { exact: true }).fill("引用页");
  const dest = p.url();
  await p.locator(".tiptap").click();
  await p.keyboard.press("Control+v");
  await p.getByText("转为同步块").click();
  await p.getByText("编辑同步块").click();
  await p.getByLabel("同步块内容").fill("同步之后");
  await p.getByText("保存到原块").click();
  await expect(p.locator("main .tiptap")).toContainText("同步之后");
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
  await p.goto(link);
  await expect(p.locator("main .tiptap")).toHaveText("同步之后");
  await handle();
  await expect(p.getByText("引用自 引用页")).toBeVisible();
  await p.keyboard.press("Escape");
  await p.goto(dest);
  await p.getByText("解除同步").click();
  await expect(p.locator("main .tiptap > p").first()).toHaveText("同步之后");
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
  await p.reload();
  await expect(p.getByText("解除同步")).toHaveCount(0);
});

test("窄屏顶部栏可直接打开页面设置", async ({ page: p }) => {
  await p.setViewportSize({ width: 320, height: 720 });
  const header = p.locator("main > header");
  for (const name of ["分享", "页面设置", "更多"]) {
    await expect(
      header.getByRole("button", { name, exact: true }),
    ).toBeInViewport({
      ratio: 1,
    });
  }
  await header.getByRole("button", { name: "页面设置" }).click();
  await expect(p.getByRole("dialog", { name: "页面设置" })).toBeVisible();
});

test("悬停末段后全选剪切，编辑器仍可撤销、粘贴和操作块", async ({ page: p }) => {
  const editor = p.locator(".tiptap");
  const errors: string[] = [];
  p.on("pageerror", (error) => errors.push(error.message));
  const first = "剪切测试".repeat(77);
  await p.keyboard.insertText(first);
  await p.keyboard.press("Enter");
  await p.keyboard.insertText("最后一段");
  const last = editor.locator("p").last();
  await last.hover({ position: { x: 6, y: 12 } });
  await expect(p.getByLabel("块操作")).toBeVisible();
  await p.keyboard.press("Control+a");
  await p.keyboard.press("Control+x");
  await expect(editor).toHaveText("");
  await p.keyboard.press("Control+z");
  await expect(editor).toHaveText(first + "最后一段");
  await p.keyboard.press("Control+a");
  await p.keyboard.press("Control+x");
  await p.keyboard.press("Control+v");
  await expect(editor).toHaveText(first + "最后一段");
  await p.mouse.move(1, 1);
  await last.hover({ position: { x: 6, y: 12 } });
  await p.getByLabel("块操作").click();
  await p.getByText("删除块", { exact: true }).click();
  await expect(editor).toHaveText(first);
  expect(errors).toEqual([]);
});

test("属性弹窗长标题换行，别名输入框占满表单", async ({ page }) => {
  await page.getByLabel("标题", { exact: true }).fill("A".repeat(100));
  await page.getByRole("button", { name: "编辑属性", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("别名", { exact: true })).toBeVisible();
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 480 });
    await expect
      .poll(() =>
        dialog.evaluate((el) => {
          const form = el.querySelector("form")!;
          const alias =
            form.querySelector<HTMLInputElement>('[aria-label="别名"]')!;
          return (
            el.scrollWidth <= el.clientWidth &&
            alias.offsetWidth === form.clientWidth
          );
        }),
      )
      .toBe(true);
  }
});
