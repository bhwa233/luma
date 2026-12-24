import { test, expect, type Page } from "@playwright/test";
const canvas = (p: Page) => p.locator(".vgrid canvas");
async function menu(p: Page, x = 32) {
  await canvas(p).click({ position: { x, y: 18 }, button: "right" });
  await expect(p.getByRole("menu", { name: "字段操作" })).toBeVisible();
}
async function width(p: Page, x = 32) {
  await menu(p, x);
  await p.getByRole("menuitem", { name: "设置列宽…" }).click();
  const input = p.getByRole("spinbutton", { name: "列宽" });
  await expect(input).toBeVisible();
  return input;
}
async function saved(p: Page) {
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
}
test.beforeEach(async ({ page: p }) => {
  await p.goto("/#plan");
});
test("精确宽度、重载、双击边界、撤销", async ({ page: p }) => {
  const input = await width(p);
  await input.fill("1");
  const ok = p.getByRole("button", { name: "确定", exact: true });
  await expect(ok).toBeDisabled();
  await input.fill("324");
  await ok.click();
  await saved(p);
  await p.reload();
  await expect(await width(p)).toHaveValue("324");
  await p.keyboard.press("Escape");
  await canvas(p).dblclick({ position: { x: 323, y: 18 } });
  await saved(p);
  const result = Number(await (await width(p)).inputValue());
  expect(result).toBeLessThan(324);
  expect(result).toBeGreaterThan(120);
  await p.keyboard.press("Escape");
  await p.keyboard.press("Control+z");
  await expect(await width(p)).toHaveValue("324");
});
test("全部自适应、均分、恢复默认", async ({ page: p }) => {
  const orig = await (await width(p)).inputValue();
  await p.keyboard.press("Escape");
  await menu(p);
  await p.getByRole("menuitem", { name: "所有列自适应" }).click();
  await saved(p);
  const size = Number(await (await width(p)).inputValue());
  expect(size).toBeLessThan(Number(orig));
  await p.keyboard.press("Escape");
  const second = Number(await (await width(p, size + 25)).inputValue());
  expect(second).toBeLessThan(size);
  await p.keyboard.press("Escape");
  const settings = p.getByRole("button", { name: "视图设置" });
  await settings.click();
  await p.getByRole("button", { name: "均分列宽" }).click();
  await p.keyboard.press("Escape");
  const equal = Number(await (await width(p)).inputValue());
  expect(
    Math.abs(equal - (await canvas(p).boundingBox())!.width / 5),
  ).toBeLessThan(4);
  await p.keyboard.press("Escape");
  await settings.click();
  await p.getByRole("button", { name: "恢复默认列宽" }).click();
  await p.keyboard.press("Escape");
  await expect(await width(p)).toHaveValue(orig);
});
test.describe("手机", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  test("长按表头打开列宽面板", async ({ page: p }) => {
    await p.getByText("切换到网格", { exact: true }).click();
    await expect(canvas(p)).toBeVisible();
    const pos = (await canvas(p).boundingBox())!;
    const session = await p.context().newCDPSession(p);
    async function hold() {
      await session.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x: pos.x + 35, y: pos.y + 18 }],
      });
      await expect(p.getByRole("spinbutton", { name: "列宽" })).toBeVisible();
      await session.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
    }
    await hold();
    const input = p.getByRole("spinbutton", { name: "列宽" });
    const previous = await input.inputValue();
    await p.getByRole("button", { name: "自适应列宽", exact: true }).click();
    await expect(input).toBeHidden();
    await hold();
    await expect(input).not.toHaveValue(previous);
  });
});
test("框选多列后右键只调整选中列", async ({ page: p }) => {
  const box = (await canvas(p).boundingBox())!;
  await p.mouse.move(box.x + 45, box.y + 57);
  await p.mouse.down();
  await p.mouse.move(box.x + box.width * 0.4, box.y + 85, { steps: 8 });
  await p.mouse.up();
  await menu(p);
  await p
    .getByRole("menuitem", { name: "选中列自适应" })
    .click({ timeout: 2500 });
  await saved(p);
  const size = Number(await (await width(p)).inputValue());
  expect(size).toBeLessThan(box.width * 0.36);
  await p.keyboard.press("Escape");
  const size2 = Number(await (await width(p, size + 25)).inputValue());
  expect(size2).toBeLessThan(box.width * 0.15);
});
test("多列双击与适应窗口", async ({ page: p }) => {
  const box = (await canvas(p).boundingBox())!;
  await p.mouse.move(box.x + 45, box.y + 57);
  await p.mouse.down();
  await p.mouse.move(box.x + box.width * 0.4, box.y + 85, { steps: 8 });
  await p.mouse.up();
  await canvas(p).dblclick({
    position: { x: Math.round(box.width * 0.36) - 1, y: 18 },
  });
  await saved(p);
  const first = Number(await (await width(p)).inputValue());
  expect(first).toBeLessThan(box.width * 0.36);
  await p.keyboard.press("Escape");
  const second = Number(await (await width(p, first + 25)).inputValue());
  expect(second).toBeLessThan(box.width * 0.15);
  await p.keyboard.press("Escape");
  await p.getByRole("button", { name: "视图设置" }).click();
  await p.getByRole("button", { name: "适应窗口宽度" }).click();
  await p.keyboard.press("Escape");
  expect(Number(await (await width(p)).inputValue())).toBeGreaterThan(first);
});
test("自适应读取屏幕外的长内容并限制宽度", async ({ page: p }) => {
  await p.getByLabel("导入导出").click();
  await p.getByLabel("导入预览").setInputFiles({
    name: "商品.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "品名,数量\n" + "茶,1\n".repeat(599) + "甘露茶".repeat(30) + ",2",
    ),
  });
  await p.getByRole("button", { name: "导入 · 600 条记录" }).click();
  await expect(p.getByLabel("标题", { exact: true })).toHaveValue("商品");
  await menu(p);
  await p.getByRole("menuitem", { name: "自适应列宽", exact: true }).click();
  await saved(p);
  await expect(await width(p)).toHaveValue("400");
});
test("手动拖动后隐藏该列，全部自适应保留其宽度", async ({ page: p }) => {
  const box = (await canvas(p).boundingBox())!;
  const x = box.x + Math.round(box.width * 0.36) - 1;
  await p.mouse.move(x, box.y + 18);
  await p.mouse.down();
  await p.mouse.move(x - 60, box.y + 18, { steps: 10 });
  await p.mouse.up();
  await saved(p);
  const size = Number(await (await width(p)).inputValue());
  expect(Math.abs(size - box.width * 0.36 + 60)).toBeLessThan(5);
  await p.keyboard.press("Escape");
  const settings = p.getByRole("button", { name: "视图设置" });
  await settings.click();
  await p.getByLabel("隐藏任务", { exact: true }).click();
  await p.getByRole("button", { name: "所有列自适应" }).click();
  await p.getByLabel("显示任务", { exact: true }).click();
  await p.keyboard.press("Escape");
  await expect(await width(p)).toHaveValue(String(size));
});
test("拖动表头后重载保留列序，右键删除二次确认并可撤销", async ({
  page: p,
}) => {
  const grid = canvas(p);
  const box = (await grid.boundingBox())!;
  await menu(p);
  await expect(p.getByRole("menuitem", { name: "删除字段" })).toHaveCount(0);
  await p.keyboard.press("Escape");
  await p.mouse.move(box.x + box.width * 0.43, box.y + 17);
  await p.mouse.down();
  await p.mouse.move(box.x + 36, box.y + 17, { steps: 18 });
  if (process.env.DRAG_SHOT)
    await p.screenshot({ path: "/tmp/columnmove.png" });
  await p.mouse.up();
  await saved(p);
  await menu(p);
  await expect(p.getByRole("menu").getByTitle("状态")).toBeVisible();
  await p.reload();
  await menu(p);
  const del = p.getByRole("menuitem", { name: "删除字段", exact: true });
  await expect(p.getByRole("menu").getByTitle("状态")).toBeVisible();
  if (process.env.DRAG_SHOT)
    await p.screenshot({ path: "/tmp/columnmenu.png" });
  await del.click();
  await expect(p.getByText("删除字段「状态」？")).toBeVisible();
  await p.getByRole("button", { name: "取消", exact: true }).click();
  await menu(p);
  await del.click();
  await p.getByText("确认删除字段").click();
  await saved(p);
  await menu(p);
  await expect(p.getByRole("menu").getByTitle("任务")).toBeVisible();
  await p.keyboard.press("Escape");
  await p.getByLabel("撤销", { exact: true }).click();
  await menu(p);
  await expect(p.getByRole("menu").getByTitle("状态")).toBeVisible();
});

test("窄列原生提示展示完整任务，宽列不提示", async ({ page: p }) => {
  const grid = canvas(p);
  const input = await width(p);
  await input.fill("90");
  await p.getByRole("button", { name: "确定", exact: true }).click();
  await saved(p);
  await grid.hover({ position: { x: 40, y: 56 } });
  const tip = p.locator(".vtable__bubble-tooltip-element--shown");
  await expect(tip).toContainText("完成多维表视图切换交互");
  await grid.hover({ position: { x: 40, y: 17 } });
  await expect(tip).toHaveCount(0);
});
