import { emptyGrid } from "./empty-grid";
import { test, expect, type Page } from "@playwright/test";
async function saved(p: Page) {
  const status = p.getByRole("status");
  await expect(status).toHaveAttribute("aria-busy", "false");
  await expect(status).toHaveText("已保存到本地");
}
test.beforeEach(async ({ page: p }) => {
  await p.goto("/#plan");
  await expect(p.locator(".vgrid canvas")).toBeVisible();
});
const input = (p: Page) =>
  p.getByRole("textbox", { name: "任务", exact: true });
async function value(p: Page, y = 55) {
  await p.locator("canvas").dblclick({ position: { x: 75, y } });
  const v = await input(p).inputValue();
  await input(p).press("Escape");
  return v;
}
test("行复制删除与拖动排序保留原始 ID", async ({ page: p }) => {
  await p.getByLabel("第 1 行操作").click();
  await p.getByText("复制行", { exact: true }).click();
  await expect(p.getByText("共 9 条记录")).toBeVisible();
  expect(await value(p, 98)).toContain("多维表");
  await p.getByLabel("第 2 行操作").click();
  await p.getByText("删除行", { exact: true }).click();
  await p.getByLabel("第 1 行操作").dragTo(p.getByLabel("第 3 行操作"));
  await saved(p);
  await p.reload();
  expect(await value(p, 140)).toContain("多维表");
});
test("TSV 按当前选区批量粘贴，非法值整批拒绝", async ({
  page: p,
  context,
  browserName,
}) => {
  if (browserName === "chromium")
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const paste = async (text: string) => {
    await p.locator("canvas").click({ position: { x: 75, y: 55 } });
    if (browserName !== "chromium") {
      await p.locator("canvas").evaluate((el, s) => {
        const clipboardData = new DataTransfer();
        clipboardData.setData("text/plain", s);
        const event = new ClipboardEvent("paste", {
          clipboardData,
          bubbles: true,
          cancelable: true,
        });
        // Firefox ignores clipboardData passed to the constructor.
        if (!event.clipboardData?.getData("text/plain"))
          Object.defineProperty(event, "clipboardData", {
            value: clipboardData,
          });
        el.dispatchEvent(event);
      }, text);
      return;
    }
    await p.evaluate((s) => navigator.clipboard.writeText(s), text);
    await p.keyboard.press("Control+v");
  };
  await paste("粘贴甲\t待处理\n粘贴乙\t已完成");
  await saved(p);
  await p.reload();
  expect(await value(p, 98)).toBe("粘贴乙");
  await paste("非法甲\t已完成\n非法乙\t不存在");
  await expect(p.getByRole("alert")).toContainText("未写入");
  expect(await value(p)).toBe("粘贴甲");
  await expect(p.getByLabel("撤销", { exact: true })).toBeDisabled();
});
test("列显示、顺序、冻结和删除支持撤销", async ({ page: p }) => {
  await p.getByText("视图设置", { exact: true }).click();
  await p.getByLabel("隐藏优先级").click();
  await p.getByLabel("移动状态").press("ArrowUp");
  await p.getByLabel("冻结至状态").click();
  await p.getByLabel("删除字段截止日期").click();
  await p.getByText("确认删除字段").click();
  await p.keyboard.press("Escape");
  await saved(p);
  await p.getByText("排序", { exact: true }).click();
  await expect(p.getByText("添加排序")).toBeVisible();
  await p.keyboard.press("Escape");
  await p.getByLabel("撤销", { exact: true }).click();
  await saved(p);
  await p.reload();
  await p.getByText("视图设置", { exact: true }).click();
  await expect(p.getByLabel("显示优先级")).toBeVisible();
  await expect(p.getByLabel("冻结至状态")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(p.getByLabel("隐藏截止日期")).toBeVisible();
});
test("分组后编辑以稳定 ID 落库", async ({ page: p }) => {
  await p.getByText("分组", { exact: true }).click();
  await p.getByLabel("分组字段").click();
  await p.getByRole("option", { name: "状态" }).click();
  await p.keyboard.press("Escape");
  await expect(p.getByText("3 个分组")).toBeVisible();
  await p.locator("canvas").dblclick({ position: { x: 75, y: 98 } });
  const old = await input(p).inputValue();
  expect(old.length).toBeGreaterThan(2);
  await input(p).fill("分组修改");
  await input(p).press("Enter");
  await saved(p);
  await p.reload();
  expect(await value(p, 98)).toBe("分组修改");
});
test("多条件筛选与倒序", async ({ page: p }) => {
  await p.getByText("筛选", { exact: true }).click();
  await p.getByLabel("多条件筛选").click();
  await p.getByText("添加条件").click();
  await p.getByLabel("条件值 1").fill("表");
  await p.getByText("添加条件").click();
  await p.getByLabel("条件字段 2").click();
  await p.getByRole("option", { name: "状态", exact: true }).click();
  await p.getByLabel("条件值 2").fill("已完成");
  await p.keyboard.press("Escape");
  await expect(p.getByText("共 1 条记录")).toBeVisible();
  await p.getByLabel("多条件排序").click();
  await p.getByText("添加排序").click();
  await p.getByLabel("排序方向").click();
  await p.getByRole("option", { name: "降序" }).click();
  await p.keyboard.press("Escape");
  await saved(p);
  await p.reload();
  await expect(p.getByText("共 1 条记录")).toBeVisible();
});
test("新增多选、数字和复选框，统计随值变化", async ({ page: p }) => {
  const grid = p.locator("canvas");
  const position = { x: (await grid.boundingBox())!.width - 75, y: 56 };
  for (const name of ["多选", "数字", "复选框"]) {
    await p.getByLabel("新增字段").click();
    await p.getByLabel("字段名称").fill("自定义" + name);
    await p.getByLabel("字段类型").click();
    await p.getByRole("option", { name, exact: true }).click();
    if (name === "多选") await p.getByLabel("多选选项").fill("开发，设计");
    await p.getByText("创建字段").click();
    await saved(p);
    if (name === "数字") {
      await grid.dblclick({ position });
      const number = p.getByRole("textbox", { name: "自定义数字" });
      await number.fill("12");
      await number.press("Enter");
      await expect(p.getByText(/合计 12/)).toBeVisible();
    } else if (name === "多选") {
      await grid.click({ position });
      const dialog = p.getByRole("dialog");
      await dialog.getByRole("button", { name: "开发", exact: true }).click();
      await dialog.getByRole("button", { name: "设计", exact: true }).click();
      await p.getByText("共 8 条记录", { exact: true }).click();
      await saved(p);
      await grid.click({ position });
      await expect(
        dialog.getByRole("button", { name: "设计", exact: true }),
      ).toHaveAttribute("aria-pressed", "true");
      await dialog.getByRole("button", { name: "设计", exact: true }).click();
      await p.keyboard.press("Escape");
      await grid.click({ position });
      await expect(
        dialog.getByRole("button", { name: "设计", exact: true }),
      ).toHaveAttribute("aria-pressed", "true");
      await p.keyboard.press("Escape");
    } else {
      await grid.click({ position });
      await expect(p.getByText(/已勾选 1/)).toBeVisible();
    }
  }
});
test("看板拖动、月历和画册共用记录并记住布局", async ({ page: p }) => {
  async function create(current: string, name: string) {
    await expect(
      p.getByRole("button", { name: current, exact: true }),
    ).toBeVisible();
    await p.getByRole("button", { name: "新建视图", exact: true }).click();
    await p.getByLabel("视图名称").fill(name);
    await p.getByLabel("视图布局").click();
    await p.getByRole("option", { name, exact: true }).click();
    await p.getByText("创建视图", { exact: true }).click();
    await saved(p);
  }
  await create("默认视图", "看板");
  const empty = p.locator('[data-lane=""]');
  await expect(empty).toHaveCount(1);
  await p.getByLabel("隐藏没有记录的分组").check();
  await expect(empty).toHaveCount(0);
  const card = p.getByText("完成多维表视图切换交互", { exact: true });
  const lane = p.locator('[data-lane="进行中"]');
  await card.dragTo(lane);
  await expect(lane).toContainText("完成多维表");
  await saved(p);
  await p.reload();
  await expect(p.getByLabel("隐藏没有记录的分组")).toBeChecked();
  await expect(lane).toContainText("完成多维表");
  await p.clock.setFixedTime(new Date("2025-05-12T12:00:00"));
  await create("看板", "月历");
  await expect(p.locator(".month-view canvas").first()).toBeVisible();
  await card.dragTo(p.locator('[data-lane="2025-05-13"]'));
  await expect(p.locator('[data-lane="2025-05-13"]')).toContainText(
    "完成多维表",
  );
  await saved(p);
  await create("月历", "画册");
  await expect(card.locator("..")).toContainText("2025-05-13");
  await expect(card.locator("..")).toContainText("进行中");
  await expect(
    p.getByRole("button", { name: "画册", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await p.getByText("默认视图", { exact: true }).click();
  await expect(p.locator(".vgrid canvas")).toBeVisible();
});
test("跨表关联、查找、公式和附件在重载后可读", async ({ page: p }) => {
  const grid = p.locator("canvas");
  const position = { x: (await grid.boundingBox())!.width - 75, y: 56 };
  for (const name of ["跨表关联", "查找引用", "公式", "附件"]) {
    await p.getByLabel("新增字段").click();
    await p.getByLabel("字段名称").fill("自定义" + name);
    await p.getByLabel("字段类型").click();
    await p.getByRole("option", { name, exact: true }).click();
    if (name === "公式")
      await p.getByLabel("公式表达式").fill('CONCAT({任务},"!")');
    await p.getByText("创建字段").click();
    await saved(p);
    if (name === "跨表关联") {
      await grid.click({ position });
      await p.getByRole("button", { name: /优化编辑器大纲/ }).click();
      await p.getByText("保存关联").click();
      await saved(p);
    }
    if (name === "附件") {
      await grid.click({ position });
      await p.getByLabel("上传表格附件").setInputFiles({
        name: "proof.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("ok"),
      });
      await expect(p.getByLabel("上传表格附件")).toHaveCount(0);
      await saved(p);
    }
  }
  await p.reload();
  await p.getByLabel("第 1 行操作").click();
  await p.getByText("打开详情").click();
  await expect(
    p.getByText("优化编辑器大纲快捷键响应", { exact: true }),
  ).toBeVisible();
  await expect(
    p.getByText("完成多维表视图切换交互!", { exact: true }),
  ).toBeVisible();
  await p.getByText("proof.txt").click();
  await expect(p.locator("a[download='proof.txt']")).toBeVisible();
});
test("系统剪贴板复制矩形选区为可重用 TSV", async ({
  page: p,
  context,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "系统剪贴板授权仅用于 Chromium");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const box = (await p.locator("canvas").boundingBox())!;
  await p.mouse.move(box.x + 86, box.y + 56);
  await p.mouse.down();
  await p.mouse.move(box.x + box.width * 0.43, box.y + 98, { steps: 12 });
  await p.mouse.up();
  await p.keyboard.press("Control+c");
  await expect
    .poll(() => p.evaluate(() => navigator.clipboard.readText()))
    .toContain("完成多维表视图切换交互\t已完成");
  expect(await p.evaluate(() => navigator.clipboard.readText())).toContain(
    "优化编辑器大纲快捷键响应\t进行中",
  );
});
test("中文输入法组合时回车不提交未完成的内容", async ({
  page: p,
  context,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "输入法协议使用 Chromium CDP");
  const session = await context.newCDPSession(p);
  await p.locator("canvas").dblclick({ position: { x: 85, y: 55 } });
  const field = input(p);
  await field.fill("");
  await session.send("Input.imeSetComposition", {
    text: "zhong",
    selectionStart: 5,
    selectionEnd: 5,
  });
  await field.dispatchEvent("keydown", {
    key: "Enter",
    isComposing: true,
    bubbles: true,
  });
  await expect(field).toBeVisible();
  await session.send("Input.insertText", { text: "中文输入" });
  await field.press("Enter");
  await saved(p);
  await p.reload();
  expect(await value(p)).toBe("中文输入");
});

test("六列空表宽屏铺满，窄屏横向滚动条固定在统计上方", async ({ page: p }) => {
  await p.emulateMedia({ colorScheme: "dark" });
  await p.setViewportSize({ width: 1900, height: 820 });
  await p.getByLabel("新建类型").click();
  await p.getByText("新建表格").click();
  await expect(p.getByText("暂无记录")).toBeVisible();
  await emptyGrid(p);
  for (const name of ["股票代码", "股票名称", "最新价", "涨跌幅", "成交量"]) {
    await p.getByLabel("新增字段").click();
    await p.getByLabel("字段名称").fill(name);
    await p.getByRole("button", { name: "创建字段", exact: true }).click();
    await saved(p);
  }
  await p.reload();
  const grid = p.locator(".vgrid canvas");
  const openLast = async () => {
    const width = (await grid.boundingBox())!.width;
    await grid.click({ position: { x: width - 50, y: 18 } });
    await expect(p.getByLabel("字段名称")).toHaveValue("成交量");
    await p.keyboard.press("Escape");
  };
  await expect(grid).toBeVisible();
  await openLast();
  await p.setViewportSize({ width: 1070, height: 800 });
  await expect
    .poll(async () => (await grid.boundingBox())!.width)
    .toBeLessThan(800);
  await emptyGrid(p);
  await grid.hover({ position: { x: 40, y: 18 } });
  await p.mouse.wheel(2000, 0);
  const rail = p.locator(".grid-horizontal");
  await expect.poll(() => rail.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  const summary = await p.locator(".grid-summary").boundingBox();
  await expect.poll(() => rail.evaluate(el => el.getBoundingClientRect().bottom)).toBe(summary!.y);
  await openLast();
});
test("Ctrl+F 定位网格单元格，保持当前记录集", async ({ page: p }) => {
  await p.locator(".vgrid canvas").click({ position: { x: 70, y: 55 } });
  await expect(p.getByText("切换到列表", { exact: true })).toHaveCount(0);
  await p.keyboard.press("Control+f");
  const find = p.getByLabel("查找表格", { exact: true });
  await expect(find).toBeFocused();
  await find.fill("已完成");
  const bar = p.getByRole("search");
  await expect(bar).toContainText("1/3");
  await expect(find).toBeFocused();
  await find.press("Shift+Enter");
  await expect(bar).toContainText("3/3");
  await find.press("Enter");
  await expect(bar).toContainText("1/3");
  await expect(p.getByText("共 8 条记录")).toBeVisible();
  await find.press("Escape");
  await expect(find).toHaveCount(0);
});

test("双侧冻结保留中间列，隐藏后收缩，重载恢复，点击边界解除", async ({
  page: p,
}) => {
  const open = () => p.getByText("视图设置", { exact: true }).click();
  const left = p.getByLabel("冻结至任务", { exact: true });
  const right = p.getByLabel("从右冻结到截止日期", { exact: true });
  await open();
  await left.click();
  await right.click();
  await expect(right).toHaveAttribute("aria-pressed", "true");
  await expect(p.getByLabel("从右冻结到状态")).toBeDisabled();
  await p.getByLabel("隐藏优先级").click();
  await expect(p.getByLabel("从右冻结到优先级")).toBeDisabled();
  await p.keyboard.press("Escape");
  await saved(p);
  await p.reload();
  await open();
  await expect(left).toHaveAttribute("aria-pressed", "true");
  await expect(right).toHaveAttribute("aria-pressed", "true");
  await p.getByLabel("显示优先级").click();
  if (process.env.FREEZE_SHOT)
    await p
      .getByLabel("视图设置", { exact: true })
      .screenshot({ path: "/tmp/freeze-ui.png" });
  await right.click();
  await expect(right).toHaveAttribute("aria-pressed", "false");
  await expect(left).toHaveAttribute("aria-pressed", "true");
});
test("自适应行高、列分组与查找共用可见行坐标", async ({ page: p }) => {
  const button = (name: string) => p.getByRole("button", { name, exact: true });
  const row = (n: number) => p.getByLabel("第 " + n + " 行操作");
  const canvas = p.locator(".vgrid canvas");
  await canvas.dblclick({ position: { x: 75, y: 55 } });
  const long = "交付计划与里程碑".repeat(12);
  await input(p).fill(long);
  await input(p).press("Enter");
  await p.getByText("视图设置", { exact: true }).click();
  await p.getByRole("combobox", { name: "行高", exact: true }).click();
  await p.getByRole("option", { name: "自适应内容" }).click();
  await p.keyboard.press("Escape");
  await expect
    .poll(async () => (await row(1).boundingBox())?.height)
    .toBeGreaterThan(60);
  await button("视图样式").click();
  await p.getByPlaceholder("分组名称").fill("概览");
  for (const label of ["任务", "状态"]) await button(label).last().click();
  await button("创建列分组").click();
  await saved(p);
  await p.reload();
  await expect(canvas).toBeVisible();
  // The viewport may be scrolling to restore its position after reload.
  // Read both rectangles in one frame and target the middle of each cell.
  const position = (index: number) =>
    row(index).evaluate((el) => {
      const rect = el.getBoundingClientRect();
      const top = el
        .closest(".canvas-sheet")!
        .querySelector("canvas")!
        .getBoundingClientRect().top;
      return { top: rect.top - top, center: rect.top - top + rect.height / 2 };
    });
  await expect.poll(async () => (await position(1)).top).toBeCloseTo(72, 0);
  await expect(p.locator(".grid-summary")).toBeInViewport();
  expect(await value(p, (await position(2)).center)).toContain("优化编辑器");
  expect(await value(p, (await position(1)).center)).toBe(long);
  await p.keyboard.press("Control+f");
  await p.getByLabel("查找表格", { exact: true }).fill("里程碑");
  await expect(p.getByRole("search")).toContainText("1/1");
  if (process.env.LIVE_SHOTS) await p.screenshot({ path: "/tmp/height.png" });
});

test("拖动行高跟随记录，重载并恢复默认行高", async ({ page: p }) => {
  const canvas = p.locator(".vgrid canvas");
  const first = p.getByLabel("第 1 行操作");
  const box = (await canvas.boundingBox())!;
  const cell = (await first.boundingBox())!;
  const y = cell.y + cell.height - 1;
  await p.mouse.move(box.x + 95, y);
  await p.mouse.down();
  await p.mouse.move(box.x + 95, y + 50, { steps: 10 });
  // Wait for VTable to publish the new geometry, then check the rendered
  // bounds immediately. Polling the rendered height would hide a CSS lag.
  await expect
    .poll(() => first.evaluate((n) => parseFloat(n.style.height)))
    .toBeGreaterThan(86);
  const lag = await first.evaluate((n) => {
    const next = n.nextElementSibling as HTMLElement;
    return [
      Math.abs((n as HTMLElement).offsetHeight - parseFloat(n.style.height)),
      Math.abs(next.offsetTop - parseFloat(next.style.top)),
    ];
  });
  expect(Math.max(...lag)).toBeLessThan(1);
  if (process.env.LIVE_SHOTS) await p.screenshot({ path: "/tmp/sizing.png" });
  await p.mouse.up();
  const height = async (n: number) =>
    (await p.getByLabel("第 " + n + " 行操作").boundingBox())?.height;
  await expect.poll(() => height(1)).toBeGreaterThan(80);
  await saved(p);
  await p.reload();
  await expect(canvas).toBeVisible();
  await expect.poll(() => height(1)).toBeGreaterThan(80);
  await first.dragTo(p.getByLabel("第 3 行操作"));
  await expect.poll(() => height(1)).toBe(42);
  await expect.poll(() => height(3)).toBeGreaterThan(80);
  await p.getByText("视图设置", { exact: true }).click();
  await p.getByRole("button", { name: "恢复默认行高" }).click();
  await expect.poll(() => height(3)).toBe(42);
});

test("长文本原地换行、取消和重载", async ({ page: p }) => {
  const canvas = p.locator(".vgrid canvas");
  await canvas.click({ position: { x: 75, y: 16 } });
  await p.getByLabel("字段用途").click();
  await p.getByRole("option", { name: "长文本", exact: true }).click();
  await p.getByRole("button", { name: "保存", exact: true }).click();
  await saved(p);
  const open = () => canvas.dblclick({ position: { x: 75, y: 55 } });
  await open();
  const field = p.locator('.vgrid textarea[aria-label="任务"]');
  await field.fill("第一行");
  await field.press("Shift+Enter");
  await field.pressSequentially("second");
  await expect(field).toHaveValue("第一行\nsecond");
  if (process.env.LIVE_SHOTS)
    await p.screenshot({ path: "/tmp/multiline.png" });
  await field.press("Enter");
  await expect(field).toHaveCount(0);
  await saved(p);
  await p.reload();
  await open();
  await expect(field).toHaveValue("第一行\nsecond");
  await field.fill("取消");
  await field.press("Escape");
  await open();
  await expect(field).toHaveValue("第一行\nsecond");
});

test("填充柄允许复制或智能续编，整批撤销", async ({ page: p }) => {
  const canvas = p.locator(".vgrid canvas");
  await canvas.dblclick({ position: { x: 75, y: 55 } });
  await input(p).fill("任务009");
  await input(p).press("Enter");
  await saved(p);
  const drag = async () => {
    await canvas.click({ position: { x: 80, y: 55 } });
    const rect = (await canvas.boundingBox())!;
    const x = rect.x + Math.round(rect.width * 0.36) - 1,
      y = rect.y + 77;
    await p.mouse.move(x, y);
    await p.mouse.down();
    await p.mouse.move(x, y + 84, { steps: 12 });
    await p.mouse.up();
  };
  await drag();
  if (process.env.LIVE_SHOTS) await p.screenshot({ path: "/tmp/fillopts.png" });
  await p.getByRole("menuitem", { name: "填充序列" }).click({ timeout: 4500 });
  await expect(p.getByRole("menu", { name: "填充选区" })).toBeHidden();
  await saved(p);
  await expect.poll(() => value(p, 140)).toBe("任务011");
  await p.getByLabel("撤销", { exact: true }).click();
  await saved(p);
  expect(await value(p, 98)).not.toBe("任务010");
  expect(await value(p, 55)).toBe("任务009");
  await p.reload();
  await expect(canvas).toBeVisible();
  await drag();
  await p.getByRole("menuitem", { name: "复制单元格" }).click();
  await saved(p);
  expect(await value(p, 140)).toBe("任务009");
});

test("官方序列规则处理日期、向上、负步长和补零编号", async ({ page: p }) => {
  const result = await p.evaluate(async () => {
    const moduleUrl = "/src/fill-series.ts";
    const { fillSeries } = await import(moduleUrl);
    return [
      fillSeries({ type: "number" }, ["0.000001", "0.000003"], 1, false),
      fillSeries({ type: "number" }, ["3", "5"], 2, true),
      fillSeries({ type: "number" }, ["8", "5"], 2, false),
      fillSeries({ type: "date" }, ["2024-02-28"], 2, false),
      fillSeries({ type: "text" }, ["餐厅009", "餐厅011"], 2, false),
    ];
  });
  expect(result).toEqual([
    ["0.000005"],
    ["-1", "1"],
    ["2", "-1"],
    ["2024-02-29", "2024-03-01"],
    ["餐厅013", "餐厅015"],
  ]);
});

test("选项搜索和日期校验保留取消与持久化", async ({ page: p }) => {
  const canvas = p.locator(".vgrid canvas");
  const click = async (at: number) =>
    canvas.click({
      position: {
        x: Math.round((await canvas.boundingBox())!.width * at),
        y: 55,
      },
    });
  await click(0.44);
  const find = p.getByRole("combobox", { name: "查找或创建选项" });
  await find.fill("进行");
  await p.getByRole("option", { name: "进行中", exact: true }).click();
  await saved(p);
  await click(0.7);
  const input = p.getByPlaceholder("YYYY-MM-DD");
  await input.fill("2026-02-30");
  await input.press("Enter");
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await input.press("Escape");
  await click(0.7);
  await expect(input).toHaveValue("2025-05-12");
  await input.fill("2026-03-01");
  await input.press("Enter");
  await saved(p);
  await p.reload();
  await expect(canvas).toBeVisible();
  await click(0.7);
  await expect(input).toHaveValue("2026-03-01");
  await input.press("Escape");
  await click(0.44);
  await expect(
    p.getByRole("option", { name: "进行中", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
});
test("筛选空结果与恢复数据", async ({ page: p }) => {
  await p.getByLabel("搜索任务").click();
  const input = p.getByPlaceholder("搜索任务");
  await input.fill("NO_MATCH__EMPTY");
  await emptyGrid(p, "没有符合条件的记录");
  await input.clear();
  await expect(p.locator(".grid-summary")).toContainText(/共\s*8\s*条记录/);
  await expect(p.getByText("没有符合条件的记录")).toHaveCount(0);
});

test("右键框选行可取消、批量删除和撤销，选区外仅操作单行", async ({
  page: p,
}) => {
  const canvas = p.locator(".vgrid canvas").first();
  const { x, y } = (await canvas.boundingBox())!;
  async function select() {
    await p.mouse.move(x + 110, y + 180);
    await p.mouse.down();
    await p.mouse.move(x + 55, y + 98, { steps: 12 });
    await p.mouse.up();
    await p.mouse.click(x + 80, y + 140, { button: "right" });
  }
  const remove = p.getByRole("menuitem", { name: "删除选中的 3 行" });
  await select();
  await expect(remove).toBeVisible();
  p.once("dialog", (d) => d.dismiss());
  await remove.click();
  await expect(p.getByText("共 8 条记录")).toBeVisible();
  await select();
  p.once("dialog", (d) => d.accept());
  await remove.click();
  await expect(p.getByText("共 5 条记录")).toBeVisible();
  await saved(p);
  await p.getByRole("button", { name: "撤销", exact: true }).click();
  await expect(p.getByText("共 8 条记录")).toBeVisible();
  await select();
  await p.keyboard.press("Escape");
  await p.mouse.click(x + 80, y + 55, { button: "right" });
  await expect(
    p.getByRole("menuitem", { name: "删除行", exact: true }),
  ).toBeVisible();
});
test("表头升降序以当前列为主，刷新保留并可独立取消", async ({ page: p }) => {
  async function sort(x: number, name: string) {
    await p.locator(".vgrid canvas").first().click({ position: { x, y: 18 }, button: "right" });
    await p.getByRole("menuitem", { name, exact: true }).click();
    await saved(p);
  }
  const first = await value(p);
  await sort(500, "降序");
  expect(await value(p)).not.toBe(first);
  await sort(500, "升序");
  expect(await value(p)).toBe(first);
  await sort(50, "降序");
  await p.reload();
  await p.getByLabel("多条件排序").click();
  await expect(p.getByLabel("条件字段 1")).toContainText("任务");
  await expect(p.getByLabel("条件字段 2")).toContainText("优先级");
  await expect(p.getByLabel("排序方向")).toContainText(["降序", "升序"]);
  await p.keyboard.press("Escape");
  await sort(50, "取消此列排序");
  await p.getByLabel("多条件排序").click();
  await expect(p.getByLabel("条件字段 1")).toContainText("优先级");
  await expect(p.getByLabel("排序方向")).toHaveCount(1);
});
