import { pickOption } from "./pick-option";
import { test, expect, type Page } from "@playwright/test";
import {
  changeSchedule,
  scheduleRows,
  calendar,
  dayNumber,
  isoDay,
  type SheetResource,
  type Schedule,
  type TableView,
} from "../packages/contracts/src/index";
test("工作日历跨周末与调休、父任务汇总、循环依赖回滚", () => {
  const s: Schedule = {
    startField: "start",
    endField: "end",
    progressField: "done",
    holidays: ["2026-05-04"],
    workdays: ["2026-05-02"],
    tasks: [
      { id: "b", predecessors: ["a"] },
      { id: "c", predecessors: ["b"], milestone: true },
    ],
  };
  const v: TableView = {
    layout: "gantt",
    id: "v",
    title: "Roadmap",
    schedule: s,
    filter: "",
    sort: false,
  };
  const table: SheetResource = {
    kind: "table",
    id: "tasks",
    revision: 0,
    title: "Tasks",
    parent: null,
    fields: [
      { id: "start", title: "Start", type: "date" },
      { id: "end", title: "End", type: "date" },
      { id: "done", title: "Progress", type: "number" },
    ],
    views: [v],
    rows: [
      { id: "root", cells: {} },
      {
        id: "a",
        parentId: "root",
        cells: { start: "2026-05-01", end: "2026-05-01", done: "100" },
      },
      {
        id: "b",
        parentId: "root",
        cells: { start: "2026-04-29", end: "2026-04-30", done: "25" },
      },
      { id: "c", cells: { start: "2026-04-29", end: "2026-04-29" } },
    ],
  };
  const result = changeSchedule(table, v, s);
  expect(result.changed).toEqual(["b", "c"]);
  const tasks = scheduleRows(
    result.table.rows,
    result.table.views![0].schedule!,
  );
  expect(tasks[1].progress).toBe(100);
  expect(tasks[2]).toMatchObject({ start: "2026-05-02", end: "2026-05-05" });
  expect(tasks[3]).toMatchObject({
    start: "2026-05-06",
    end: "2026-05-06",
    milestone: true,
  });
  expect(tasks[0]).toMatchObject({
    start: "2026-05-01",
    end: "2026-05-05",
    progress: 50,
  });
  expect(() =>
    changeSchedule(table, v, s, {
      id: "a",
      predecessors: ["c"],
      start: "2026-05-01",
      end: "2026-05-01",
    }),
  ).toThrow("循环");
  expect(table.rows[2].cells.end).toBe("2026-04-30");
  const cal = calendar(s);
  for (let i = 0; i < 60; i++) {
    const from = cal.next(dayNumber("2026-04-01") + i);
    for (const n of [1, 2, 5, 7, 52, 300]) {
      const end = cal.finish(from, n);
      expect(cal.work(end)).toBeTruthy();
      expect(cal.duration(from, end)).toBe(n);
    }
  }
  expect(isoDay(dayNumber("2026-01-01") - 1)).toBe("2025-12-31");
});
async function create(p: Page, name: string) {
  await p.goto("/#plan");
  await p.getByRole("button", { name: "新建视图", exact: true }).click();
  await p.getByLabel("视图名称").fill("项目排期");
  await p.getByLabel("视图布局").click();
  await p.getByRole("option", { name, exact: true }).click();
  await p.getByText("创建视图", { exact: true }).click();
  await expect(p.locator("[data-task]")).toHaveCount(8);
}
test("甘特图依赖顺延、里程碑、日历和缩放重载", async ({ page: p }) => {
  await create(p, "甘特图");
  await p.getByText("排期设置", { exact: true }).click();
  await p.getByLabel("节假日").fill("2025-05-19");
  await p.getByText("保存排期设置").click();
  const first = p.getByLabel("安排任务 完成多维表视图切换交互");
  await first.click();
  await p.getByLabel("里程碑").check();
  await p.getByLabel("进度 (%)").fill("40");
  await p
    .getByRole("dialog")
    .getByRole("checkbox", { name: "优化编辑器大纲快捷键响应" })
    .check();
  await p.getByText("保存任务").click();
  await expect(first).toHaveText("40%");
  await expect(p.locator("[data-dependencies] > path")).toHaveCount(1);
  expect(
    await p
      .locator("[data-dependencies]")
      .evaluate((el) => el.getBoundingClientRect().width),
  ).toBeGreaterThan(100);
  await expect(p.locator("[data-task]").first()).toHaveAttribute(
    "aria-label",
    /2025-05-20 2025-05-20/,
  );
  await pickOption(p.getByLabel("时间缩放"), "month");
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
  await p.reload();
  await expect(p.getByLabel("时间缩放")).toContainText("月");
  await expect(p.locator("[data-dependencies] > path")).toHaveCount(1);
  expect(
    await p
      .locator("[data-dependencies]")
      .evaluate((el) => el.getBoundingClientRect().width),
  ).toBeGreaterThan(100);
  await expect(first).toHaveText("40%");
  await p.getByLabel("安排任务 优化编辑器大纲快捷键响应").click();
  await p
    .getByRole("dialog")
    .getByRole("checkbox", { name: "完成多维表视图切换交互" })
    .check();
  await p.getByText("保存任务").click();
  await expect(p.getByRole("alert")).toContainText("循环");
});
test("时间线拖动后写回日期，边缘缩放调整工期", async ({ page: p }) => {
  await create(p, "时间线");
  const bar = p.locator("[data-task]").first();
  async function drag(selector: string, delta: number) {
    const box = (await (selector ? bar.locator(selector) : bar).boundingBox())!;
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2;
    await p.mouse.move(x, y);
    await p.mouse.down();
    await p.mouse.move(x + delta, y, { steps: 6 });
    await p.mouse.up();
  }
  await drag("", 84);
  await expect(bar).toHaveAttribute("aria-label", /2025-05-14 2025-05-14/);
  await drag("[data-edge=end]", 84);
  await expect(bar).toHaveAttribute("aria-label", /2025-05-14 2025-05-16/);
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
  await p.reload();
  await expect(bar).toHaveAttribute("aria-label", /2025-05-14 2025-05-16/);
});
