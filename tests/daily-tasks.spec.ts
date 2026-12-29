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
