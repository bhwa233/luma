import { test, expect, type Page } from "@playwright/test";
async function saved(p: Page) {
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
}
async function operations(p: Page) {
  return p.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const r = indexedDB.open("luma");
      r.onsuccess = () => resolve(r.result);
    });
    const request = db.transaction("outbox").objectStore("outbox").getAll();
    return new Promise<any[]>((resolve) => {
      request.onsuccess = () => {
        db.close();
        resolve(request.result);
      };
    });
  });
}
test.beforeEach(async ({ page }) => {
  await page.goto("/#intro");
  await saved(page);
});
test("笔记编辑、本地增量和重载", async ({ page: p }) => {
  await p.getByRole("button", { name: "新建", exact: true }).click();
  await p.getByLabel("标题", { exact: true }).fill("第一篇");
  await p.locator(".tiptap").click();
  await p.keyboard.insertText("Luma 笔记");
  await saved(p);
  const changes = await operations(p);
  const doc = changes.find((x) => x.change.op === "document");
  expect(doc.change.steps.length).toBeGreaterThan(0);
  expect(doc.change.doc).toBeUndefined();
  await p.reload();
  await expect(p.locator(".tiptap")).toContainText("Luma 笔记");
  await expect(p.getByLabel("标题", { exact: true })).toHaveValue("第一篇");
});
test("真实 Canvas 编辑、键盘、新行与历史前后值", async ({ page: p }) => {
  await p.getByText("迭代计划", { exact: true }).click();
  const grid = p.locator("canvas");
  await grid.dblclick({ position: { x: 76, y: 54 } });
  const input = p.getByRole("textbox", { name: "任务", exact: true });
  await input.fill("整理版本清单");
  await input.press("Enter");
  await p.keyboard.press("ArrowDown");
  await p.keyboard.press("Enter");
  await expect(input).toHaveValue(/快捷键/);
  await input.press("Escape");
  await p.getByText("新增行").click();
  await input.fill("验收");
  await input.press("Enter");
  await saved(p);
  expect(
    (await operations(p)).find((x) => x.change.op === "cell").change,
  ).toMatchObject({ before: "完成多维表视图切换交互", after: "整理版本清单" });
  await p.reload();
  await grid.dblclick({ position: { x: 76, y: 54 } });
  await expect(input).toHaveValue("整理版本清单");
  await input.press("Escape");
  // The ninth row can be clipped by the viewport and the horizontal scrollbar.
  const last = p.getByLabel("第 9 行操作", { exact: true });
  await grid.hover({ position: { x: 76, y: 200 } });
  await p.mouse.wheel(0, 160);
  await expect(last).toBeInViewport({ ratio: 1 });
  const box = (await last.boundingBox())!;
  await p.mouse.dblclick(
    (await grid.boundingBox())!.x + 76,
    box.y + box.height / 2,
  );
  await expect(input).toHaveValue("验收");
});
test("目录、新建、搜索、收藏和回收站", async ({ page: p }) => {
  await p.getByLabel("新建类型").click();
  await p.getByText("新建文件夹").click();
  await p.getByPlaceholder("文件夹名称").fill("项目 A");
  await p.getByText("创建", { exact: true }).click();
  await p.getByText("项目 A").hover();
  await p
    .getByText("项目 A")
    .locator("../..")
    .getByLabel("在文件夹中新建")
    .click();
  await p.getByText("新建表格").click();
  await p.getByLabel("标题", { exact: true }).fill("测试表");
  await p.getByLabel("收藏当前页面").click();
  await p.keyboard.press("Control+k");
  await p.getByPlaceholder("搜索标题和正文…").fill("测试表");
  await p.getByRole("option", { name: /测试表/ }).click();
  await p.getByLabel("更多").click();
  await p.getByText("移到回收站").click();
  await p.getByRole("button", { name: "回收站", exact: true }).click();
  const trash = p.getByRole("region", { name: "回收站" });
  await trash.locator("canvas").click({ position: { x: 80, y: 58 } });
  const preview = p.getByRole("dialog");
  await expect(preview).toContainText("测试表");
  await preview.getByRole("button", { name: "恢复", exact: true }).click();
  await expect(trash).not.toContainText("测试表");
  await p.locator("aside").getByRole("button", { name: "收藏", exact: true }).click();
  await expect(p.getByRole("region", { name: "收藏", exact: true })).toContainText("测试表");
});
test("双窗口写入冲突不会静默覆盖", async ({ page: p, context }) => {
  const other = await context.newPage();
  await other.goto("/#intro");
  await saved(other);
  await p.getByLabel("标题", { exact: true }).fill("已保存版本");
  await saved(p);
  await other.getByLabel("标题", { exact: true }).fill("冲突版本");
  await expect(other.getByRole("alert")).toContainText("其他窗口");
  await p.reload();
  await expect(p.getByLabel("标题", { exact: true })).toHaveValue("已保存版本");
});
test("深色偏好与窄屏侧栏", async ({ page: p }) => {
  await p.getByLabel("切换工作区").click();
  await p.getByText("个人设置").click();
  await p.getByText("深色").click();
  await p.setViewportSize({ width: 390, height: 810 });
  await p.reload();
  await expect(p.locator("html")).toHaveAttribute("data-theme", "dark");
  await p.getByLabel("展开目录").click();
  await p.getByText("迭代计划", { exact: true }).click();
  await expect(p.locator("aside")).toHaveCount(0);
  await expect(p.locator("canvas")).toBeVisible();
});

test("VTable 筛选排序后的编辑按原始记录 ID 保存", async ({ page: p }) => {
  await p.getByText("迭代计划", { exact: true }).click();
  const grid = p.locator(".vgrid canvas");
  await p.getByRole("button", { name: "筛选", exact: true }).click();
  await p.getByLabel("按状态筛选").click();
  await p.getByRole("option", { name: "已完成" }).click();
  await p.getByText("排序", { exact: true }).click();
  await grid.dblclick({ position: { x: 75, y: 55 } });
  const input = p.getByRole("textbox", { name: "任务", exact: true });
  await expect(input).toHaveValue("整理第一批内测用户访谈反馈");
  await input.fill("更新访谈");
  await input.press("Enter");
  await saved(p);
  await p.getByLabel("关闭并清除").click();
  await p.getByText("日期升序").click();
  await grid.dblclick({ position: { x: 75, y: 308 } });
  await expect(input).toHaveValue("更新访谈");
  await input.press("Escape");
  await p.getByLabel("搜索任务").click();
  await p.getByPlaceholder("搜索任务").fill("更新访谈");
  await grid.dblclick({ position: { x: 75, y: 55 } });
  await expect(input).toHaveValue("更新访谈");
});
test("VTable 状态、日期和关联笔记保留稳定 ID", async ({ page: p }) => {
  await p.getByText("迭代计划", { exact: true }).click();
  const grid = p.locator(".vgrid canvas");
  await expect(grid).toBeVisible();
  const width = (await grid.boundingBox())!.width;
  await grid.click({ position: { x: width * 0.44, y: 56 } });
  await p.getByRole("option", { name: "进行中" }).click();
  await saved(p);
  await grid.dblclick({ position: { x: width * 0.72, y: 56 } });
  const date = p.getByLabel("截止日期", { exact: true });
  await date.fill("2026-12-22");
  await date.press("Enter");
  await saved(p);
  await grid.click({ position: { x: width * 0.88, y: 56 } });
  await expect(p.getByRole("option", { name: "产品设计原则" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await p.getByRole("option", { name: "用户访谈" }).click();
  await saved(p);
  const changes = (await operations(p))
    .filter((x) => x.resourceId === "plan")
    .map((x) => x.change);
  expect(changes.map((c) => [c.fieldId, c.after])).toEqual([
    ["status", "doing"],
    ["due", "2026-12-22"],
    ["note", "interview"],
  ]);
  await p.reload();
  await grid.click({
    position: { x: width * 0.88, y: 56 },
    modifiers: ["Control"],
  });
  await expect(p.getByLabel("标题", { exact: true })).toHaveValue("用户访谈");
});
test("VTable 新表首次录入和取消修改", async ({ page: p }) => {
  await p.getByLabel("新建类型").click();
  await p.getByText("新建表格").click();
  await expect(p.getByText("暂无记录")).toBeVisible();
  await p.getByText("新增行").click();
  const input = p.getByRole("textbox", { name: "名称", exact: true });
  await input.fill("空表第一行");
  await input.press("Enter");
  await saved(p);
  await p.reload();
  await p.locator(".vgrid canvas").dblclick({ position: { x: 75, y: 55 } });
  await expect(input).toHaveValue("空表第一行");
  await input.fill("取消内容");
  await input.press("Escape");
  await expect(input).toHaveCount(0);
  await p.reload();
  await p.locator(".vgrid canvas").dblclick({ position: { x: 75, y: 55 } });
  await expect(input).toHaveValue("空表第一行");
});
test("字段浮层改名、新增单选并重载", async ({ page: p }) => {
  await p.getByText("迭代计划", { exact: true }).click();
  const grid = p.locator(".vgrid canvas");
  await grid.click({ position: { x: 70, y: 18 } });
  const field = p.getByLabel("字段名称");
  await expect(field).toHaveValue("任务");
  const box = (await grid.boundingBox())!;
  await expect
    .poll(async () =>
      Math.round(
        (await p.getByRole("dialog", { name: "字段设置" }).boundingBox())!.y -
          box.y,
      ),
    )
    .toBe(40);
  await field.fill("工作项");
  await p.getByRole("button", { name: "保存", exact: true }).click();
  await grid.dblclick({ position: { x: 75, y: 56 } });
  const task = p.getByRole("textbox", { name: "工作项", exact: true });
  await expect(task).toHaveValue("完成多维表视图切换交互");
  await task.press("Escape");
  await p.getByLabel("新增字段").click();
  await field.fill("阶段");
  await p.getByLabel("字段类型").click();
  await p.getByRole("option", { name: "单选" }).click();
  await p.getByLabel("单选选项").fill("设计，开发，验收");
  await p.getByText("创建字段").click();
  await saved(p);
  const width = (await grid.boundingBox())!.width;
  await grid.click({ position: { x: width - 75, y: 55 } });
  await p.getByRole("option", { name: "设计", exact: true }).click();
  await saved(p);
  const changes = (await operations(p))
    .filter((x) => x.resourceId === "plan")
    .map((x) => x.change);
  expect(changes[2]).toMatchObject({
    op: "cell",
    fieldId: changes[1].after.id,
    after: changes[1].after.optionIds[0],
  });
  await p.reload();
  await grid.hover();
  await p.mouse.wheel(900, 0);
  await grid.click({ position: { x: width - 75, y: 55 } });
  await expect(
    p.getByRole("option", { name: "设计", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
});
test("多视图独立保存筛选和排序", async ({ page: p }) => {
  await p.getByText("迭代计划", { exact: true }).click();
  await p.getByRole("button", { name: "新建视图", exact: true }).click();
  await p.getByLabel("视图名称").fill("完成清单");
  await p.getByText("创建视图").click();
  await p.getByText("筛选", { exact: true }).click();
  await p.getByLabel("按状态筛选").click();
  await p.getByRole("option", { name: "已完成" }).click();
  await p.getByText("排序", { exact: true }).click();
  await saved(p);
  await p.reload();
  await expect(p.getByLabel("按状态筛选")).toContainText("已完成");
  await expect(p.getByText("日期升序")).toBeVisible();
  await expect(
    p.getByRole("button", { name: "完成清单", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await p.getByText("默认视图").click();
  await expect(p.getByLabel("按状态筛选")).toHaveCount(0);
  await expect(p.getByText("排序", { exact: true })).toBeVisible();
});
test("键盘打开单选，取消不写入", async ({ page: p }) => {
  await p.getByText("迭代计划", { exact: true }).click();
  await p.locator(".vgrid canvas").click({ position: { x: 75, y: 56 } });
  await p.keyboard.press("ArrowRight");
  await p.keyboard.press("Enter");
  await expect(p.getByRole("option", { name: "已完成" })).toBeVisible();
  await p.keyboard.press("Escape");
  await expect(p.getByRole("listbox")).toHaveCount(0);
  expect(
    (await operations(p)).filter((x) => x.resourceId === "plan"),
  ).toHaveLength(0);
});
test("shadcn 日历校验日期、点选、清空和重载", async ({ page: p }) => {
  await p.getByText("迭代计划", { exact: true }).click();
  const grid = p.locator(".vgrid canvas");
  await expect(grid).toBeVisible();
  const position = { x: (await grid.boundingBox())!.width * 0.72, y: 56 };
  await grid.click({ position });
  const input = p.getByRole("textbox", { name: "截止日期" });
  await input.fill("2025-02-29");
  await input.press("Enter");
  await expect(p.getByRole("alert")).toContainText("有效日期");
  await p.keyboard.press("Escape");
  await grid.click({ position });
  await expect(input).toHaveValue("2025-05-12");
  await p.locator('[data-day="2025/5/18"]').click();
  await saved(p);
  await p.reload();
  await grid.click({ position });
  await expect(input).toHaveValue("2025-05-18");
  await p.getByRole("button", { name: "清空" }).click();
  await saved(p);
  await grid.click({ position });
  await expect(input).toHaveValue("");
  await p.getByRole("button", { name: "今天" }).click();
  await saved(p);
  await grid.click({ position });
  await expect(input).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
});
test("整列类型转换先预警，取消保留原值，确认包含隐藏行", async ({
  page: p,
}) => {
  await p.getByText("迭代计划", { exact: true }).click();
  const grid = p.locator(".vgrid canvas");
  await p.getByText("筛选", { exact: true }).click();
  await p.getByLabel("按状态筛选").click();
  await p.getByRole("option", { name: "已完成" }).click();
  const x = (await grid.boundingBox())!.width * 0.43;
  const edit = async () => {
    await grid.click({ position: { x, y: 15 } });
    await p.getByLabel("字段类型").click();
    await p.getByRole("option", { name: "日期", exact: true }).click();
    await expect(p.getByRole("alert")).toContainText("8 条");
  };
  await edit();
  await p.getByRole("button", { name: "取消", exact: true }).click();
  await expect(p.getByLabel("按状态筛选")).toContainText("已完成");
  await edit();
  await p.getByRole("button", { name: "确认保存" }).click();
  await saved(p);
  const op = (await operations(p)).find((x) => x.change.op === "field");
  expect(op.change.edits).toHaveLength(8);
  expect(op.change.viewChanges[0].after.filter).toBe("");
  await p.reload();
  await grid.click({ position: { x, y: 55 } });
  await expect(p.getByRole("textbox", { name: "状态" })).toHaveValue("");
});
test("状态选项重命名同步记录和已保存的视图筛选", async ({ page: p }) => {
  await p.getByText("迭代计划", { exact: true }).click();
  const grid = p.locator(".vgrid canvas");
  await p.getByText("筛选", { exact: true }).click();
  await p.getByLabel("按状态筛选").click();
  await p.getByRole("option", { name: "已完成" }).click();
  const x = (await grid.boundingBox())!.width * 0.43;
  await grid.click({ position: { x, y: 16 } });
  const option = p.getByRole("textbox", { name: "状态选项 3", exact: true });
  await expect(option).toHaveValue("已完成");
  await option.fill("已交付");
  await p.getByRole("button", { name: "保存", exact: true }).click();
  await saved(p);
  const change = (await operations(p)).find(
    (x) => x.change.op === "field",
  ).change;
  expect(change.edits).toHaveLength(0);
  expect(change.after.optionIds).toEqual(change.before.optionIds);
  await p.reload();
  await expect(p.getByLabel("按状态筛选")).toContainText("已交付");
  await grid.click({ position: { x, y: 55 } });
  await expect(p.getByRole("option", { name: "已交付" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
});

test("搜索中连续改名，改回后减少暂留数，手动刷新才隐藏", async ({
  page: p,
}) => {
  await p.getByText("迭代计划", { exact: true }).click();
  const grid = p.locator(".vgrid canvas").first();
  const input = p.getByRole("textbox", { name: "任务", exact: true });
  async function rename(y: number, value: string) {
    await grid.dblclick({ position: { x: 75, y } });
    await input.fill(value);
    await input.press("Enter");
    await saved(p);
  }
  await rename(55, "暂留甲");
  await rename(91, "暂留乙");
  await p.getByLabel("搜索任务").click();
  await p.getByPlaceholder("搜索任务").fill("暂留");
  await rename(55, "修改甲");
  await rename(91, "修改乙");
  const refresh = p.getByRole("button", { name: /更新视图/ });
  await expect(refresh).toContainText("2");
  await rename(91, "暂留乙");
  await expect(refresh).toContainText("1");
  await refresh.click();
  await expect(refresh).toHaveCount(0);
  await grid.dblclick({ position: { x: 75, y: 55 } });
  await expect(input).toHaveValue("暂留乙");
});

test("已完成改为进行中后可原位改回，清除筛选结束暂留", async ({ page: p }) => {
  await p.getByText("迭代计划", { exact: true }).click();
  await p.getByRole("button", { name: "筛选", exact: true }).click();
  await p.getByLabel("按状态筛选").click();
  await p.getByRole("option", { name: "已完成" }).click();
  const grid = p.locator(".vgrid canvas").first();
  const refresh = p.getByRole("button", { name: /更新视图/ });
  async function status(name: string) {
    await grid.click({
      position: { x: (await grid.boundingBox())!.width * 0.44, y: 56 },
    });
    await p.getByRole("option", { name }).click();
    await saved(p);
  }
  await status("进行中");
  await expect(refresh).toContainText("1");
  await status("已完成");
  await expect(refresh).toHaveCount(0);
  await status("进行中");
  await expect(refresh).toContainText("1");
  await p.getByLabel("关闭并清除").click();
  await expect(refresh).toHaveCount(0);
});

test("按日期排序时修改截止日期，更新视图后才移动", async ({ page: p }) => {
  await p.getByText("迭代计划", { exact: true }).click();
  await p.getByText("排序", { exact: true }).click();
  const grid = p.locator(".vgrid canvas").first();
  const position = { x: (await grid.boundingBox())!.width * 0.72, y: 56 };
  await grid.dblclick({ position });
  const date = p.getByLabel("截止日期", { exact: true });
  await date.fill("2099-12-22");
  await date.press("Enter");
  await saved(p);
  await grid.dblclick({ position });
  await expect(date).toHaveValue("2099-12-22");
  await date.press("Escape");
  await p.getByRole("button", { name: /更新视图/ }).click();
  await grid.dblclick({ position });
  await expect(date).toBeVisible();
  await expect(date).not.toHaveValue("2099-12-22");
});

for (const mode of ["筛选", "搜索", "筛选加搜索", "空结果筛选"]) {
  test(
    mode + "中连续新增不匹配记录，保持可编辑直到更新视图",
    async ({ page: p }) => {
      await p.getByText("迭代计划", { exact: true }).click();
      const empty = mode === "空结果筛选";
      if (mode !== "搜索") {
        await p.getByText("筛选", { exact: true }).click();
        await p.getByLabel("多条件筛选").click();
        await p.getByText("添加条件").click();
        await p
          .getByLabel("条件值 1")
          .fill(empty ? "无匹配的标题" : "多维表视图");
        await p.keyboard.press("Escape");
      }
      if (mode.includes("搜索")) {
        await p.getByLabel("搜索任务").click();
        await p.getByPlaceholder("搜索任务").fill("多维表视图");
      }
      await expect(
        p.getByText(empty ? "共 0 条记录" : "共 1 条记录"),
      ).toBeVisible();
      const refresh = p.getByRole("button", { name: /更新视图/ });
      const input = p.getByRole("textbox", { name: "任务", exact: true });
      for (const i of [1, 2]) {
        await p.getByText("新增行", { exact: true }).click();
        await expect(input).toBeVisible();
        await input.fill("新任务" + i);
        await input.press("Enter");
        await saved(p);
        await expect(refresh).toContainText(String(i));
      }
      const grid = p.locator(".vgrid canvas").first();
      await grid.dblclick({ position: { x: 75, y: empty ? 55 : 91 } });
      await expect(input).toHaveValue("新任务1");
      await input.press("Escape");
      await refresh.click();
      await expect(refresh).toHaveCount(0);
      await expect(
        p.getByText(empty ? "共 0 条记录" : "共 1 条记录"),
      ).toBeVisible();
      await p.getByLabel("关闭并清除").click();
      await expect(p.getByText("共 10 条记录")).toBeVisible();
    },
  );
}
