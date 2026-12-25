import { test, expect } from "@playwright/test";
import {
  dailyConfig,
  dailyId,
  dailyReview,
  ensureDailyNote,
  workspaceDate,
  planQuickCapture,
  filterTasks,
  noteTasks,
  updateNoteTask,
  unifiedTasks,
  updateTableTask,
  homeBoard,
  defaultDailyConfig,
  setDailyConfig,
  validateResources,
  initialFields,
  type Resource,
  type NoteResource,
} from "../packages/contracts/src/index";
const now = new Date("2026-12-24T16:10:00Z");
const heading = "Captured";
function fixture() {
  const folder: Resource = {
    id: "folder",
    revision: 0,
    parent: null,
    title: "Journal",
    kind: "folder",
  };
  const home = homeBoard([folder]);
  const template: NoteResource = {
    id: "template",
    revision: 0,
    parent: folder.id,
    kind: "note",
    title: "Template",
    doc: {
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { block_id: "h", level: 2 },
          content: [{ type: "text", text: heading }],
        },
        {
          type: "heading",
          attrs: { block_id: "n", level: 2 },
          content: [{ type: "text", text: "Next section" }],
        },
        {
          type: "taskList",
          content: [
            {
              type: "taskItem",
              attrs: { block_id: "task", checked: false },
              content: [
                {
                  type: "paragraph",
                  content: [{ type: "text", text: "Prepare review" }],
                },
              ],
            },
          ],
        },
      ],
    },
  };
  const config = {
    ...defaultDailyConfig,
    timezone: "Asia/Shanghai",
    parent: folder.id,
    templateNote: template.id,
    captureHeading: heading,
    capturePattern: "{{date}} {{input}} {{selection}}",
  };
  return [
    setDailyConfig(home, config, [home, folder, template]),
    folder,
    template,
  ];
}
test("跨日时区、唯一日记模板、指定标题速记与重复写入", () => {
  const all = fixture();
  expect(workspaceDate(now, dailyConfig(all).timezone)).toBe("2026-12-25");
  const note = ensureDailyNote(all, "2026-12-25", now);
  expect(note.id).toBe(dailyId("2026-12-25"));
  expect(note.parent).toBe("folder");
  expect(note.dailyDate).toBe("2026-12-25");
  expect(ensureDailyNote([...all, note], "2026-12-25", now)).toBe(note);
  const capture = planQuickCapture(
    [...all, note],
    { mode: "daily", date: "2026-12-25", expectedRevision: 0 },
    { input: "hello {{date}}", selection: "world" },
    "1",
    now,
  );
  expect(capture.item.kind).toBe("note");
  if (capture.item.kind !== "note") throw Error();
  expect(capture.item.doc.content?.[1].content?.[0].text).toBe(
    "2026-12-25 hello {{date}} world",
  );
  expect(capture.item.doc.content?.[2].content?.[0].text).toBe("Next section");
  expect(dailyReview([...all, capture.item])).toHaveLength(1);
  expect(() =>
    ensureDailyNote([...all, { ...note, deleted: true }], "2026-12-25", now),
  ).toThrow();
  expect(() =>
    planQuickCapture(
      [...all, { ...note, revision: 2 }],
      { mode: "daily", expectedRevision: 0, date: "2026-12-25" },
      { input: "x" },
      "2",
      now,
    ),
  ).toThrow();
  validateResources([...all, capture.item]);
});
test("任务来源身份、日期筛选、复发幂等及表格原行回写", () => {
  const all = fixture();
  const note = ensureDailyNote(all, "2026-12-25", now);
  const id = noteTasks(note)[0].taskId;
  const configured = updateNoteTask(
    note,
    id,
    { priority: "P0", due: "2026-01-31", repeat: "monthly" },
    now,
  );
  const completed = updateNoteTask(configured, id, { completed: true }, now);
  expect(noteTasks(completed)).toHaveLength(2);
  expect(
    filterTasks(noteTasks(completed), {
      completed: false,
      priority: "P0",
      dueTo: "2026-02-28",
    })[0].due,
  ).toBe("2026-02-28");
  expect(updateNoteTask(completed, id, { completed: true }, now)).toEqual(
    completed,
  );
  expect(
    noteTasks(
      updateNoteTask(
        updateNoteTask(completed, id, { completed: false }, now),
        id,
        { completed: true },
        now,
      ),
    ),
  ).toHaveLength(2);
  const table: Extract<Resource, { kind: "table" }> = {
    kind: "table",
    id: "table",
    revision: 0,
    title: "Tasks",
    parent: null,
    fields: structuredClone(initialFields),
    rows: [{ id: "row", cells: { task: "Source table task", status: "todo" } }],
  };
  const rows = unifiedTasks([...all, table, completed], dailyConfig(all), {
    sourceKind: "table",
  });
  expect(rows[0].taskId).toBe("row");
  const done = updateTableTask(
    table,
    dailyConfig(all),
    "row",
    { completed: true },
    now,
  );
  expect(done.rows).toHaveLength(1);
  expect(done.rows[0].cells.status).toBe("done");
  expect(
    unifiedTasks([...all, done, completed], dailyConfig(all), {
      sourceKind: "table",
      completed: true,
    }),
  ).toHaveLength(1);
  validateResources([...all, done, completed]);
});
test("日记与统一任务真实 UI：配置时区、速记、元数据、回读、窄屏", async ({
  page: p,
}) => {
  test.setTimeout(120000);
  await p.goto("/#/daily");
  await expect(
    p.getByRole("heading", { name: "日记与任务", exact: true }),
  ).toBeVisible({ timeout: 30000 });
  await p.getByRole("button", { name: "日记与任务设置", exact: true }).click();
  const settings = p.getByRole("dialog");
  await settings.getByLabel("每日时区").click();
  const search = p.getByLabel("搜索 每日时区");
  await search.fill("Asia/Shanghai");
  await p.getByRole("option", { name: "Asia/Shanghai" }).click();
  await settings.getByRole("button", { name: "保存", exact: true }).click();
  await expect(settings).toHaveCount(0);
  await expect(p.locator(".daily-header")).toContainText("Asia/Shanghai");
  const today = await p.locator(".daily-header").innerText();
  const date = today.match(/\d{4}-\d\d-\d\d/)![0];
  await p
    .getByRole("textbox", { name: "今日速记", exact: true })
    .fill("Daily sample unique");
  await p.getByRole("button", { name: "添加到今日笔记", exact: true }).click();
  await expect(p.locator(".daily-left")).toContainText("已记录");
  await p.getByRole("button", { name: "打开今日笔记", exact: true }).click();
  await expect(p.locator(".tiptap")).toContainText("Daily sample unique");
  expect(p.url()).toContain(dailyId(date));
  await p.goto("/#/daily");
  await p.getByRole("button", { name: "快速记录", exact: true }).last().click();
  await p
    .getByRole("dialog")
    .getByRole("tab", { name: "新建笔记", exact: true })
    .click();
  await p
    .getByRole("dialog")
    .getByRole("textbox", { name: "笔记标题" })
    .fill("Quick sample");
  await p
    .getByRole("dialog")
    .getByRole("textbox", { name: "记录内容" })
    .fill("- [ ] Capture content");
  await p
    .getByRole("dialog")
    .getByRole("button", { name: "保存", exact: true })
    .click();
  await expect(p.getByRole("dialog")).toHaveCount(0);
  await p.getByRole("tab", { name: /统一任务/ }).click();
  const task = p.locator(".daily-task").filter({ hasText: "Capture content" });
  await expect(task).toBeVisible();
  const edit = task.getByRole("button", { name: /编辑任务属性/ });
  await edit.click();
  const props = p.getByRole("dialog");
  await props.getByLabel("优先级").click();
  await p.getByRole("option", { name: "P0", exact: true }).click();
  await props.getByRole("button", { name: "保存", exact: true }).click();
  await expect(props).toHaveCount(0);
  await expect(task).toContainText("P0");
  const checkbox = task.getByRole("checkbox");
  const before = await checkbox.getAttribute("aria-checked");
  await checkbox.click();
  await expect(checkbox).toHaveAttribute(
    "aria-checked",
    before === "true" ? "false" : "true",
  );
  await p.reload();
  await p.getByRole("tab", { name: /统一任务/ }).click();
  await p.setViewportSize({ width: 390, height: 780 });
  await expect(p.locator(".daily-right")).toBeVisible();
  expect(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBeTruthy();
  await p.getByRole("button", { name: "打开今日笔记", exact: true }).click();
  await expect(p.locator(".tiptap")).toContainText("Daily sample unique");
});
