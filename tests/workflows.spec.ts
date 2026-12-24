import { expect, test } from "@playwright/test";
import {
  plan,
  simulate,
  nextDaily,
  publish,
} from "../packages/automation/src/index";
import {
  calculate,
  encodeFormula,
  inspectFormula,
  clock,
  FormulaCache,
} from "../packages/formula/src/index";
import {
  type SheetResource,
  type Definition,
  type Resource,
  validateResources,
  initialFields,
} from "../packages/contracts/src/index";

const sheet: SheetResource = {
  kind: "table",
  id: "source",
  parent: null,
  revision: 0,
  title: "任务",
  fields: initialFields,
  rows: [{ id: "row", cells: { task: "Review", status: "todo" } }],
};
const destination = { ...sheet, id: "target", rows: [] };
const note: Resource = {
  id: "memo",
  title: "日志",
  revision: 0,
  kind: "note",
  parent: null,
  doc: { type: "doc" },
};
const def: Definition = {
  name: "Archive",
  trigger: "enter",
  condition: 'AND({status} == "已完成",ISBLANK({due}))',
  zone: "Asia/Shanghai",
  actions: [
    { kind: "set", field: "due", value: "TODAY()", expression: true },
    {
      kind: "append",
      resource: "memo",
      value: 'CONCAT({task},"!")',
      expression: true,
    },
    {
      kind: "insert",
      resource: "target",
      field: "task",
      value: "{task}",
      expression: true,
    },
    { kind: "note", value: "skipped", when: "false" },
  ],
};
const flow = publish({ id: "flow", enabled: false, version: 0, draft: def });
const updated: SheetResource = {
  ...sheet,
  revision: 1,
  workflows: [flow],
  rows: [{ id: "row", cells: { task: "Review", status: "done" } }],
};
const world = [updated, destination, note];

test("公式跨端复用、文本花括号、依赖失效、间接循环和时区", () => {
  const fields = [
    { id: "a", type: "number" as const, title: "数量" },
    { id: "b", type: "formula" as const, title: "计算", formula: "{a} * 10" },
  ];
  expect(encodeFormula('CONCAT("{数量}",{数量})', fields)).toBe(
    'CONCAT("{数量}",{a})',
  );
  expect(inspectFormula("{b}", fields, "a").error).toBe("#CYCLE!");
  expect(inspectFormula("{x}", fields).error).toBe("#REF!");
  const table = { ...sheet, fields, rows: [{ id: "r", cells: { a: "5" } }] };
  const memo = new FormulaCache();
  expect(calculate(table, [], "", undefined, memo)[0].cells.b).toBe("50");
  table.rows[0].cells.a = "7";
  expect(calculate(table, [], "", undefined, memo)[0].cells.b).toBe("70");
  expect(clock(new Date("2026-01-01T18:00Z"), "Asia/Shanghai").today).toBe(
    "2026-01-02",
  );
  expect(
    new Date(
      nextDaily(9, "Asia/Shanghai", Date.parse("2026-01-01T04:00Z")),
    ).toISOString(),
  ).toBe("2026-01-02T01:00:00.000Z");
});
test("条件进入、跨资源动作、模拟不写入和事件去重", () => {
  const input = structuredClone(world);
  expect(simulate(def, updated, world).count).toBe(1);
  const trigger = {
    origin: "web" as const,
    now: "2026-01-01T18:00:00Z",
    event: "one",
  };
  const result = plan(sheet, updated, world, trigger);
  expect(result.runs[0].changes).toHaveLength(3);
  expect(result.item).toMatchObject({
    rows: [{ cells: { due: "2026-01-02" } }],
  });
  expect(result.related).toHaveLength(2);
  expect(result.related[0]).toMatchObject({
    doc: { content: [{ content: [{ text: "Review!" }] }] },
  });
  expect(result.related[1]).toMatchObject({
    rows: [{ cells: { task: "Review" } }],
  });
  validateResources([result.item, ...result.related]);
  expect(plan(updated, result.item, world, trigger).runs).toHaveLength(0);
  expect(plan(updated, updated, world, trigger).runs).toHaveLength(0);
  expect(world).toEqual(input);
});
test("动作失败时整条规则不产生部分写入", () => {
  const bad = {
    ...def,
    actions: [
      ...def.actions,
      { kind: "set" as const, field: "due", value: "1/0", expression: true },
    ],
  };
  const r = plan(
    sheet,
    { ...updated, workflows: [{ ...flow, live: bad }] },
    world,
    { origin: "mcp" },
  );
  expect(r.related).toEqual([]);
  expect(r.runs[0].error).toBe("#DIV/0!");
  expect(r.item).toMatchObject({ rows: updated.rows });
});
test("公式编辑器预览并应用，字段正式保存后可重载", async ({ page: p }) => {
  await p.goto("/#plan");
  await p.getByLabel("新增字段").click();
  await p.getByLabel("字段名称").fill("倒计时");
  await p.getByLabel("字段类型").click();
  await p.getByRole("option", { name: "公式", exact: true }).click();
  await p.getByRole("button", { name: "编辑公式" }).click();
  await expect(p.locator(".cm-content")).toBeVisible();
  await p.locator(".cm-content").click();
  await p.keyboard.insertText("1+2");
  await expect(p.getByText("1 · 3", { exact: true })).toBeVisible();
  await p.getByRole("button", { name: "剩余天数" }).click();
  await expect(p.getByText(/结果预览/)).toBeVisible();
  await p.getByRole("button", { name: "应用公式" }).click();
  await expect(p.getByLabel("公式表达式")).toHaveValue(
    "DATE_DIFF({截止日期}, TODAY())",
  );
  await p.getByText("创建字段").click();
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
  await p.reload();
  await expect(p.locator("canvas")).toBeVisible();
});
test("工作区草稿、模拟、发布、手动执行及历史", async ({ page: p }) => {
  await p.goto("/#plan");
  await p.getByRole("button", { name: "工作区自动化" }).click();
  await p.getByText("新建工作流").click();
  await p.getByLabel("工作流名称").fill("批量归档");
  await p
    .getByRole("navigation", { name: "工作流步骤" })
    .getByText("更新当前记录")
    .click();
  await p.getByLabel("动作值").fill("已归档");
  await expect(p.getByText("确认发布")).toBeDisabled();
  await p.getByText("保存草稿").click();
  await expect(p.getByRole("heading", { name: "批量归档" })).toBeVisible();
  await expect(p.getByRole("status", { includeHidden: true })).toHaveText(
    "已保存到本地",
  );
  await p.reload();
  await p.getByRole("button", { name: "自动化", exact: true }).click();
  await p.getByRole("button", { name: "工作流", exact: true }).click();
  await p.getByText("批量归档", { exact: true }).click();
  await p.getByText("模拟执行").click();
  await expect(p.getByRole("dialog")).toContainText("8 条记录");
  await p.getByText("确认发布").click();
  await p.getByRole("button", { name: "手动运行", exact: true }).click();
  await p.getByText(/批量归档 · 成功/).click();
  await expect(p.getByRole("dialog")).toContainText("→ 已归档");
  await p.keyboard.press("Escape");
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
  await p.reload();
  await p.locator("canvas").dblclick({ position: { x: 76, y: 54 } });
  await expect(
    p.getByRole("textbox", { name: "任务", exact: true }),
  ).toHaveValue("已归档");
});
test("禁止隐式真值，级联须显式开启，删除父目录阻止动作", () => {
  const child = {
    ...note,
    workflows: [
      publish({
        id: "child",
        version: 0,
        enabled: false,
        draft: {
          name: "child",
          trigger: "document",
          actions: [{ kind: "note", value: "回执" }],
        },
      }),
    ],
  };
  const run = (live: Definition) =>
    plan(
      sheet,
      { ...updated, workflows: [{ ...flow, live }] },
      [updated, destination, child],
      { origin: "web" },
    );
  expect(
    simulate({ ...def, cascade: true }, updated, [updated, destination, child])
      .downstream[0].name,
  ).toBe("child");
  const chain = run({ ...def, cascade: true }).runs;
  expect(chain[0].event).toBe(chain[1].event);
  expect(run(def).runs).toHaveLength(1);
  expect(run({ ...def, cascade: true }).runs).toHaveLength(2);
  expect(run({ ...def, condition: '"false"' }).runs[0].error).toBe("#VALUE!");
  const nested = { ...updated, parent: "parent" };
  expect(
    plan(
      sheet,
      nested,
      [
        { ...note, id: "root", deleted: true },
        { ...note, id: "parent", parent: "root" },
        nested,
      ],
      { origin: "web" },
    ).runs,
  ).toEqual([]);
});
test("手动追加到另一篇笔记，刷新后内容持久化", async ({ page: p }) => {
  await p.goto("/#plan");
  await p.getByRole("button", { name: "工作区自动化" }).click();
  await p.getByText("新建工作流").click();
  await p.getByLabel("工作流名称").fill("导出访谈");
  await p
    .getByRole("navigation", { name: "工作流步骤" })
    .getByText("更新当前记录")
    .click();
  await p.getByLabel("动作类型").click();
  await p.getByRole("option", { name: "追加到笔记" }).click();
  await p.getByLabel("目标资源").click();
  await p.getByRole("option", { name: "用户访谈" }).click();
  await p.getByLabel("动作值").fill("测试追加日志");
  await p.getByText("模拟执行").click();
  await p.getByText("确认发布").click();
  await p.getByRole("button", { name: "手动运行", exact: true }).click();
  await p.getByText(/导出访谈 · 成功/).click();
  await p.keyboard.press("Escape");
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
  await p.goto("/#interview");
  await p.reload();
  await expect(
    p.locator(".tiptap p").filter({ hasText: "测试追加日志" }),
  ).toHaveCount(8);
});
test("英文窄屏可以打开工作区模板并模拟", async ({ page: p }) => {
  await p.setViewportSize({ width: 390, height: 810 });
  await p.addInitScript(() => localStorage.setItem("luma-language", "en"));
  await p.goto("/#plan");
  await p.getByLabel("Expand sidebar").click();
  await p.getByRole("button", { name: "Workspace automations" }).click();
  await p.getByRole("button", { name: "Fill date on completion" }).click();
  await p.getByRole("button", { name: "Simulate", exact: true }).click();
  await expect(
    p.getByRole("button", { name: "Confirm and publish" }),
  ).toBeEnabled();
  expect(
    await p
      .getByRole("dialog")
      .evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
});

test("按时区、日期提前天数和星期触发，通知仅关联匹配记录", () => {
  const trigger = publish({
    id: "notify",
    enabled: false,
    version: 0,
    draft: {
      name: "Daily",
      trigger: "daily",
      dateField: "due",
      offsetDays: -1,
      weekday: 1,
      zone: "Asia/Shanghai",
      actions: [{ kind: "remind", value: "Tomorrow", delay: 30 }],
    },
  });
  const source = {
    ...sheet,
    workflows: [trigger],
    rows: [
      { id: "tomorrow", cells: { due: "2026-01-06" } },
      { id: "next", cells: { due: "2026-01-07" } },
    ],
  };
  const run = (now: string) =>
    plan(source, { ...source, revision: 1 }, [source], {
      origin: "daily",
      flow: "notify",
      now,
    });
  const result = run("2026-01-04T17:00:00Z");
  expect(result.item.reminders).toMatchObject([
    { row: "tomorrow", due: Date.parse("2026-01-04T17:30:00Z") },
  ]);
  expect(run("2026-01-05T17:00:00Z").item.reminders).toBeUndefined();
});

test("按钮只运行当前行的手动工作流", () => {
  const manual = publish({
    id: "action",
    enabled: false,
    version: 0,
    draft: {
      ...def,
      trigger: "manual",
      condition: "",
      actions: [{ kind: "set", field: "task", value: "processed" }],
    },
  });
  const source = {
    ...sheet,
    workflows: [manual],
    rows: [...sheet.rows, { id: "second", cells: { task: "Other" } }],
  };
  const result = plan(source, source, [source], {
    origin: "manual",
    flow: "action",
    recordId: "second",
  });
  expect(
    result.item.kind === "table" && result.item.rows.map((r) => r.cells.task),
  ).toEqual(["Review", "processed"]);
});

test("按分钟跳过周末、夏令时缺口和同日重复时间", async () => {
  const { nextScheduled } = await import("../packages/automation/src");
  const def: Definition = {
    name: "行情",
    trigger: "daily",
    weekdaysOnly: true,
    zone: "Asia/Shanghai",
    hour: 15,
    minute: 37,
    actions: [{ kind: "note", value: "ok" }],
  };
  const fri = Date.parse("2026-01-02T07:37Z");
  expect(nextScheduled(def, fri)).toBe(Date.parse("2026-01-05T07:37Z"));
  expect(
    nextDaily(2, "America/New_York", Date.parse("2026-03-08T05:00Z"), 30),
  ).toBe(Date.parse("2026-03-09T06:30Z"));
  const fall = Date.parse("2026-11-01T05:30Z");
  expect(
    nextScheduled(
      {
        ...def,
        weekdaysOnly: false,
        zone: "America/New_York",
        hour: 1,
        minute: 30,
      },
      fall,
      fall,
    ),
  ).toBe(Date.parse("2026-11-02T06:30Z"));
});

test("步骤切换保留草稿，移动和删除跟随选中动作，编辑使模拟失效", async ({
  page: p,
}) => {
  await p.goto("/#plan");
  await p.getByRole("button", { name: "工作区自动化" }).click();
  await p.getByText("新建工作流").click();
  await p.getByLabel("工作流名称").fill("分步验证");
  const steps = p.getByRole("navigation", { name: "工作流步骤" });
  const nodes = steps.locator(".flow-node");
  await nodes.nth(1).click();
  const value = p.getByLabel("动作值");
  await value.fill("第一步");
  await steps.getByText("添加动作").click();
  await value.fill("第二步");
  await p.getByLabel("上移", { exact: true }).click();
  await expect(nodes.nth(1)).toHaveAttribute("aria-current", "step");
  await expect(value).toHaveValue("第二步");
  await p.getByLabel("移除动作").click();
  await expect(value).toHaveValue("第一步");
  await p.getByText("模拟执行").click();
  const publish = p.getByText("确认发布");
  await expect(publish).toBeEnabled();
  await expect(publish).toBeInViewport();
  await nodes.nth(1).click();
  await expect(value).toHaveValue("第一步");
  await value.fill("改动");
  await expect(publish).toBeDisabled();
  await expect(steps.getByText("模拟结果")).toHaveCount(0);
});
test("公式字段补全只保留一个右括号", async ({ page: p }) => {
  await p.goto("/#plan");
  await p.getByLabel("新增字段").click();
  await p.getByLabel("字段名称").fill("预览");
  await p.getByLabel("字段类型").click();
  await p.getByRole("option", { name: "公式", exact: true }).click();
  await p.getByRole("button", { name: "编辑公式" }).click();
  const editor = p.locator(".cm-content");
  await editor.click();
  await p.keyboard.press("Shift+BracketLeft");
  await expect(p.locator(".cm-tooltip-autocomplete")).toBeVisible();
  // CodeMirror ignores acceptance during the initial interaction delay.
  await p.waitForTimeout(120);
  await p.keyboard.press("Enter");
  await expect(editor).toHaveText(/^\{[^{}]+\}$/);
});
