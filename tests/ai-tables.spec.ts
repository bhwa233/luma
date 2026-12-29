import { test, expect } from "@playwright/test";
import {
  applyRules,
  assignRecord,
  readSheet,
  writeSheet,
  type SheetResource,
} from "../packages/contracts/src/index";
test("MCP 与网页规则共用同一事务，序号不会因删除重复", () => {
  const table: SheetResource = {
    kind: "table",
    id: "orders",
    parent: null,
    revision: 0,
    title: "订单",
    fields: [
      { id: "name", type: "text", title: "姓名" },
      { id: "count", type: "number", title: "金额" },
      { id: "seq", type: "number", system: "serial", title: "编号" },
      { id: "date", type: "text", system: "created", title: "创建时间" },
    ],
    rows: [],
    rules: [
      {
        id: "1",
        name: "金额",
        trigger: "create",
        watch: "name",
        equals: "",
        target: "count",
        value: "5",
        enabled: true,
      },
    ],
  };
  const next = structuredClone(table);
  assignRecord(next, "1", { name: "张三" }, true);
  const web = applyRules(table, next, "web", "2026-01-01"),
    mcp = applyRules(table, next, "mcp", "2026-01-01");
  expect(web.rows).toEqual(mcp.rows);
  expect(mcp.rows[0].cells).toMatchObject({
    seq: "1",
    count: "5",
    date: "2026-01-01",
  });
  expect(mcp.runs?.[0].rows).toBe(1);
  const more = { ...mcp, rows: [] };
  assignRecord(more, "2", { name: "李四" }, true);
  expect(applyRules(mcp, more, "web").rows[0].cells.seq).toBe("2");
  const attachments: SheetResource = {
    ...table,
    fields: [{ id: "a", type: "attachment", title: "附件" }],
    rows: [
      {
        id: "f",
        cells: {
          a: JSON.stringify(["a".repeat(64), "A", "b".repeat(64), "B"]),
        },
      },
    ],
  };
  expect(
    readSheet(writeSheet(attachments, { op: "command", label: "file" })[0])
      .rows,
  ).toEqual(attachments.rows);
});
test("网页批量修改、自动化和执行记录", async ({ page: p }) => {
  await p.goto("/#plan");
  await p.getByRole("button", { name: "自动化", exact: true }).click();
  await p.getByText("新建规则").click();
  await p.getByPlaceholder("规则名称").fill("进入评审");
  await p.getByPlaceholder("等于，留空不限").fill("评审");
  await p.getByLabel("写入值").fill("进行中");
  await p.getByRole("button", { name: "保存规则" }).click();
  await expect(p.getByText("进入评审")).toBeVisible();
  await p.keyboard.press("Escape");
  await p.getByLabel("多选记录").click();
  await p.getByLabel("第 1 行操作").click();
  await p.getByLabel("第 2 行操作").click();
  await p.getByPlaceholder("批量写入值").fill("评审");
  await p.getByRole("button", { name: "批量修改" }).click();
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
  await p.reload();
  await p.getByText("自动化", { exact: true }).click();
  await expect(p.getByRole("dialog")).toContainText("2 条记录");
});
test("CSV 自动识别导入新表，Excel 可重新导入", async ({ page: p }) => {
  await p.goto("/#plan");
  await p.getByLabel("导入导出").click();
  await p.getByLabel("导入预览").setInputFiles({
    name: "订单.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("品名,数量\n电脑,3\n手机,6"),
  });
  await p.getByRole("button", { name: "导入 · 2 条记录" }).click();
  await expect(p.getByLabel("标题", { exact: true })).toHaveValue("订单");
  await expect(p.getByText(/合计 9/)).toBeVisible();
  await p.getByLabel("导入导出").click();
  const download = p.waitForEvent("download");
  await p.getByRole("button", { name: "Excel" }).first().click();
  const file = await download;
  await p.getByLabel("导入预览").setInputFiles({
    name: "订单.xlsx",
    mimeType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: await (
      await import("node:fs/promises")
    ).readFile(await file.path()),
  });
  await p.getByRole("button", { name: "导入 · 2 条记录" }).click();
  await expect(p.getByText(/合计 18/)).toBeVisible();
});
test("公式和关联汇总按真实类型计算", async ({ page: p }) => {
  await p.goto("/");
  const result = await p.evaluate(async () => {
    const path = "/src/derived.ts";
    const { previewFormula, aggregate } = await import(path);
    return [
      previewFormula("IFERROR(1/0,5)"),
      previewFormula("ROUND(AVG(1,2),1)"),
      previewFormula('DATE_ADD("2026-01-01", 7)'),
      aggregate(["1", "2", "3"], "sum"),
    ];
  });
  expect(result).toEqual(["5", "1.5", "2026-01-08", "6"]);
});
test("表单录入后列表显示相同记录", async ({ page: p }) => {
  await p.goto("/#plan");
  for (const [current, name] of [
    ["默认视图", "表单"],
    ["表单", "列表"],
  ]) {
    await expect(
      p.getByRole("button", { name: current, exact: true }),
    ).toBeVisible();
    await p.getByRole("button", { name: "新建视图", exact: true }).click();
    await p.getByLabel("视图名称").fill(name);
    await p.getByLabel("视图布局").click();
    await p.getByRole("option", { name, exact: true }).click();
    await p.getByText("创建视图", { exact: true }).click();
    if (name === "表单") {
      await p
        .getByRole("textbox", { name: "任务", exact: true })
        .fill("演示录入");
      await p.getByText("提交记录", { exact: true }).click();
      await expect(p.getByText(/已提交 · 1/)).toBeVisible();
    }
    await expect(p.getByRole("status")).toHaveText("已保存到本地");
  }
  await p.reload();
  await expect(p.getByText("演示录入", { exact: true })).toBeVisible();
});
test("笔记内编辑表格同步至源表", async ({ page: p }) => {
  await p.goto("/");
  await p.getByRole("button", { name: "新建", exact: true }).click();
  await p.getByLabel("标题", { exact: true }).fill("嵌入测试");
  await p.locator(".tiptap").click();
  await p.getByLabel("笔记操作").click();
  await p.getByRole("menuitem", { name: "嵌入资源" }).click();
  await p.getByRole("dialog").getByText("迭代计划", { exact: true }).click();
  await expect(p.locator(".inline-grid-host canvas")).toBeVisible();
  await p.locator(".vgrid canvas").dblclick({ position: { x: 75, y: 55 } });
  const edit = p.getByRole("textbox", { name: "任务", exact: true });
  await edit.fill("从笔记修改");
  await edit.press("Enter");
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
  await p.reload();
  await p.getByRole("button", { name: "紧凑预览" }).click();
  await expect(p.locator(".tiptap table")).toContainText("从笔记修改");
  await p.goto("/#plan");
  await p.locator(".vgrid canvas").dblclick({ position: { x: 75, y: 55 } });
  await expect(edit).toHaveValue("从笔记修改");
});
test("反向关联与查找随源表变动实时更新", async ({ page: p }) => {
  await p.goto("/");
  const out = await p.evaluate(async () => {
    const path = "/src/derived.ts";
    const { calculate } = await import(path);
    const a = {
      kind: "table",
      id: "a",
      fields: [
        { id: "name", type: "text" },
        { id: "rel", type: "relation", targetTable: "b", inverse: "owner" },
        {
          id: "sum",
          type: "lookup",
          relation: "rel",
          targetField: "cost",
          aggregate: "sum",
        },
      ],
      rows: [{ id: "1", cells: { name: "项目" } }],
    };
    const b = {
      kind: "table",
      id: "b",
      fields: [
        { id: "name", type: "text" },
        { id: "owner", type: "relation", targetTable: "a" },
        { id: "cost", type: "number" },
      ],
      rows: [{ id: "2", cells: { name: "任务", owner: '["1"]', cost: "23" } }],
    };
    const first = calculate(a, [b])[0].cells;
    b.rows[0].cells.owner = "";
    return [first, calculate(a, [b])[0].cells];
  });
  expect(out).toMatchObject([
    { rel: "任务", sum: "23" },
    { rel: "", sum: "0" },
  ]);
});
test("右键字段菜单插入列", async ({ page: p }) => {
  await p.goto("/#plan");
  await p
    .locator("canvas")
    .click({ position: { x: 80, y: 16 }, button: "right" });
  await p.getByText("右侧插入字段").click();
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
  await p.reload();
  await p
    .locator("canvas")
    .click({ position: { x: 80, y: 16 }, button: "right" });
  await expect(p.getByText("复制字段")).toBeVisible();
});
test("拖动填充柄复制单元格内容", async ({ page: p }) => {
  await p.goto("/#plan");
  const canvas = p.locator(".vgrid canvas");
  await canvas.click({ position: { x: 80, y: 55 } });
  const rect = (await canvas.boundingBox())!;
  const x = rect.x + Math.round(rect.width * 0.36) - 1,
    y = rect.y + 77;
  await p.mouse.move(x, y);
  await p.mouse.down();
  await p.mouse.move(x, y + 43, { steps: 12 });
  await p.mouse.up();
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
  await p.reload();
  await canvas.dblclick({ position: { x: 75, y: 98 } });
  await expect(
    p.getByRole("textbox", { name: "任务", exact: true }),
  ).toHaveValue("完成多维表视图切换交互");
});

test("字段右键按鼠标定位，支持键盘切换和打开编辑器", async ({ page: p }) => {
  await p.goto("/#plan");
  const c = p.locator(".vgrid canvas");
  await expect(c).toBeVisible();
  const bounds = (await c.boundingBox())!;
  await c.click({ position: { x: 112, y: 18 }, button: "right" });
  const menu = p.getByRole("menu", { name: "字段操作" });
  await expect(menu).toBeVisible();
  await expect(menu.getByText("任务", { exact: true })).toBeVisible();
  await expect(menu.getByRole("menuitem")).toHaveText([
    "编辑字段",
    "复制字段",
    "左侧插入字段",
    "右侧插入字段",
    "升序",
    "降序",
    "自适应列宽",
    "所有列自适应",
    "设置列宽…",
    "选区工具",
    "按此字段分组",
  ]);
  await expect
    .poll(async () => Math.abs((await menu.boundingBox())!.x - bounds.x - 112))
    .toBeLessThan(2);
  await p.keyboard.press("ArrowDown");
  await expect(menu.getByRole("menuitem", { name: "编辑字段" })).toBeFocused();
  await p.keyboard.press("ArrowDown");
  await expect(menu.getByRole("menuitem", { name: "复制字段" })).toBeFocused();
  await p.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await p.keyboard.press("Shift+F10");
  await expect(menu).toBeVisible();
  await p.keyboard.press("Home");
  await p.keyboard.press("Enter");
  await expect(p.getByLabel("字段名称")).toHaveValue("任务");
  await expect(p.getByLabel("字段名称")).toBeFocused();
});
test("窄屏英文右键菜单避让右边界，切换至记录菜单", async ({ page: p }) => {
  await p.setViewportSize({ width: 390, height: 800 });
  await p.addInitScript(() => localStorage.setItem("luma-language", "en"));
  await p.goto("/#plan");
  const c = p.locator(".vgrid canvas");
  await c.click({ button: "right", position: { x: 274, y: 16 } });
  const menu = p.getByRole("menu");
  await expect(
    menu.getByRole("menuitem", { name: "Edit field" }),
  ).toBeVisible();
  await expect(menu).not.toContainText(/[\u4e00-\u9fff]/);
  const bounds = (await menu.boundingBox())!;
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
  await c.click({ button: "right", position: { x: 50, y: 56 } });
  await expect(
    menu.getByRole("menuitem", { name: "Delete row" }),
  ).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Edit field" })).toHaveCount(
    0,
  );
  await p.keyboard.press("End");
  await expect(
    menu.getByRole("menuitem", { name: "Delete row" }),
  ).toBeFocused();
  await p.mouse.click(12, 90);
  await expect(menu).toBeHidden();
});

test("内联表格可从斜杠选择视图、切换、调整高度和打开源表", async ({
  page: p,
}) => {
  await p.goto("/#plan");
  await p.getByRole("button", { name: "新建视图", exact: true }).click();
  await p.getByLabel("视图名称").fill("本周任务");
  await p.getByText("创建视图", { exact: true }).click();
  await p.getByRole("button", { name: "新建", exact: true }).click();
  await p.locator(".tiptap").click();
  await p.keyboard.insertText("/多维表格");
  await p.keyboard.press("Enter");
  const modal = p.getByRole("dialog");
  await modal.getByLabel("搜索多维表格").fill("迭代");
  await modal.getByLabel("选择视图或记录 · 迭代计划").click();
  await modal.getByText("本周任务", { exact: true }).click();
  const switcher = p.getByLabel("切换视图", { exact: true });
  await expect(switcher).toHaveText("本周任务");
  await switcher.click();
  await p.getByRole("menuitem", { name: "默认视图" }).click();
  await expect(switcher).toHaveText("默认视图");
  await p.locator(".inline-grid-host .sort-controls button").first().click();
  await expect(p.getByText("日期升序", { exact: true })).toBeVisible();
  const grip = p.getByRole("separator", { name: "调整表格高度" });
  await grip.press("ArrowUp");
  await expect(p.locator(".inline-grid-host .vgrid")).toHaveCSS(
    "max-height",
    "328px",
  );
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
  await p.reload();
  await expect(switcher).toHaveText("默认视图");
  await expect(p.getByText("日期升序", { exact: true })).toBeVisible();
  await p.getByLabel("打开原表").click();
  await expect(p).toHaveURL(/#plan$/);
  await p.getByRole("button", { name: "默认视图", exact: true }).click();
  await expect(p.locator(".sort-controls button").first()).toHaveAttribute(
    "aria-pressed",
    "false",
  );
});

test("状态历史按北京时间追加，保留原文并解析单选 ID", () => {
  const t: SheetResource = {
    kind: "table",
    id: "todo",
    parent: null,
    title: "待办",
    revision: 0,
    fields: [
      {
        id: "state",
        title: "状态",
        type: "choice",
        options: ["待办", "完成"],
        optionIds: ["a", "b"],
      },
      { id: "log", type: "text", title: "历史" },
    ],
    rows: [{ id: "row", cells: { state: "a", log: "原文\n" } }],
    rules: [
      {
        id: "r",
        name: "状态历史",
        watch: "state",
        trigger: "change",
        target: "log",
        equals: "",
        enabled: true,
        value: "@history",
      },
    ],
  };
  function change(before: SheetResource, state: string) {
    const next = structuredClone(before);
    next.rows[0].cells.state = state;
    return applyRules(before, next, "web", "2026-12-31T16:07:01.123Z");
  }
  const after = change(t, "b");
  expect(after.rows[0].cells.log).toBe(
    "原文\n2027-01-01 00:07:01  待办 → 完成",
  );
  expect(change(after, "b").rows).toEqual(after.rows);
  expect(change(after, "").rows[0].cells.log).toBe(
    after.rows[0].cells.log + "\n2027-01-01 00:07:01  完成 → ",
  );
});
