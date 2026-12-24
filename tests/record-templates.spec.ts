import { test, expect } from "@playwright/test";
import {
  changeRecordTemplates,
  recordFromTemplate,
  templateDetail,
  detailId,
  type SheetResource,
  type Resource,
  resourceSchema,
} from "../packages/contracts/src/index";
test("记录模板保留选项 ID 和嵌入，当前记录引用跟随副本", () => {
  const table: SheetResource = {
    id: "t",
    title: "T",
    parent: null,
    kind: "table",
    revision: 0,
    fields: [
      { id: "title", type: "text", title: "标题" },
      { id: "seq", system: "serial", type: "number", title: "序号" },
      { id: "date", type: "date", title: "日期" },
      {
        id: "priority",
        title: "优先级",
        type: "choice",
        options: ["高"],
        optionIds: ["p"],
      },
    ],
    rows: [{ id: "r", cells: { title: "Meeting", seq: "9", priority: "p" } }],
  };
  const detail: Resource = {
    kind: "note",
    id: detailId("t", "r"),
    detailOf: { table: "t", row: "r" },
    revision: 0,
    title: "",
    parent: null,
    doc: {
      type: "doc",
      content: [
        {
          type: "resourceEmbed",
          attrs: { block_id: "b", target: "t", record: "r" },
        },
      ],
    },
  };
  const saved = changeRecordTemplates(
    table,
    [detail],
    {
      action: "save_record_template",
      recordId: "r",
      title: "Weekly",
      dateFields: ["date"],
    },
    "weekly",
  );
  resourceSchema.parse(saved);
  saved.fields![3].options = ["紧急"];
  expect(
    recordFromTemplate(saved, "weekly", "new", "2027-01-01").cells,
  ).toEqual({ title: "Meeting", priority: "p", date: "2027-01-01" });
  const doc = templateDetail(saved, "weekly", "new")!.doc;
  expect(doc.content![0].attrs!.record).toBe("new");
  expect(doc.content![0].attrs!.block_id).not.toBe("b");
  expect(detail.doc.content![0].attrs!.record).toBe("r");
});
test("保存记录模板、按视图默认创建，修改副本不影响原正文", async ({
  page: p,
}) => {
  const button = (name: string) => p.getByRole("button", { name, exact: true });
  const saved = () =>
    expect(p.getByRole("status", { includeHidden: true })).toHaveText(
      "已保存到本地",
    );
  const open = async () => {
    await p.getByLabel("第 1 行操作", { exact: true }).click();
    await p.getByText("打开详情", { exact: true }).click();
  };
  await p.goto("/#plan");
  await open();
  await p.locator(".tiptap").click();
  await p.keyboard.insertText("周会正文");
  await saved();
  await button("存为记录模板").click();
  await p.getByPlaceholder("模板名称").fill("周会");
  await p.getByLabel("截止日期 · 使用新建当天").check();
  await button("保存模板").click();
  await saved();
  await p.keyboard.press("Escape");
  await button("记录模板").click();
  await button("管理记录模板 · 周会").click();
  await p.getByLabel("当前视图默认").check();
  await saved();
  await p.reload();
  await button("新增行").click();
  await expect(p.locator(".tiptap")).toHaveText("周会正文");
  await p.locator(".tiptap").click();
  await p.keyboard.press("Control+End");
  await p.keyboard.insertText("修改");
  await saved();
  await p.reload();
  await open();
  await expect(p.locator(".tiptap")).toHaveText("周会正文");
  await p.keyboard.press("Escape");
  await p.getByLabel("第 9 行操作", { exact: true }).click();
  await p.getByText("打开详情", { exact: true }).click();
  await expect(p.locator(".tiptap")).toHaveText("周会正文修改");
});

test("模板按本地时区重复，短月跳过并拒绝矛盾的规则", async () => {
  const { recordScheduleSchema } =
    await import("../packages/contracts/src/index");
  const { nextScheduled } = await import("../packages/automation/src/index");
  const rule = { hour: 9, minute: 30, zone: "Asia/Shanghai" };
  const start = Date.parse("2027-01-31T02:00:00Z");
  expect(
    new Date(nextScheduled({ ...rule, monthday: 31 }, start)).toISOString(),
  ).toBe("2027-03-31T01:30:00.000Z");
  expect(
    new Date(nextScheduled({ ...rule, weekday: 1 }, start)).toISOString(),
  ).toBe("2027-02-01T01:30:00.000Z");
  expect(
    recordScheduleSchema.safeParse({ ...rule, weekday: 1, monthday: 1 })
      .success,
  ).toBeFalsy();
  expect(
    recordScheduleSchema.safeParse({ ...rule, zone: "bad-zone" }).success,
  ).toBeFalsy();
});

test("工作区分叉重映射模板笔记和表格嵌入，关闭原计划", async () => {
  const { mergeHistory } = await import("../apps/web/src/merge");
  const { entry } = await import("../packages/contracts/src/index");
  const source: SheetResource = {
    id: "t",
    kind: "table",
    title: "Table",
    revision: 0,
    parent: null,
    rows: [],
    mapOrigin: { note: "n", block: "m" },
    recordTemplates: [
      {
        id: "weekly",
        sourceTable: "t",
        sourceId: "r",
        dateFields: [],
        title: "Review",
        cells: { note: "n" },
        types: { note: "note" },
        schedule: { hour: 10, minute: 0, zone: "UTC" },
        doc: {
          type: "doc",
          content: [
            { type: "resourceEmbed", attrs: { target: "t", record: "r" } },
          ],
        },
      },
    ],
  };
  const note: Resource = {
    id: "n",
    kind: "note",
    title: "N",
    parent: null,
    revision: 0,
    pageStyle: {
      board: {
        sources: [{ table: "t" }],
        tiles: [
          { id: "tile", type: "note", title: "N", w: 1, h: 1, target: "n" },
        ],
      },
    },
    doc: { type: "doc" },
  };
  const result = mergeHistory(
    {
      assets: [],
      format: "luma-1",
      createdAt: "",
      resources: [source, note],
      history: [entry(source), entry(note)],
      annotations: [],
      heads: [],
      checksum: "",
    },
    [entry({ ...source, title: "Cloud" })],
  );
  const [t, n] = result.events.map((e) => e.snapshot!);
  expect(t.kind).toBe("table");
  if (t.kind !== "table") throw Error();
  expect(t.mapOrigin?.note).toBe(n.id);
  expect(n).toMatchObject({
    pageStyle: {
      board: { sources: [{ table: t.id }], tiles: [{ target: n.id }] },
    },
  });
  const tpl = t.recordTemplates![0];
  expect(tpl.cells.note).toBe(n.id);
  expect(tpl.schedule).toBeUndefined();
  expect(tpl.sourceTable).toBe(t.id);
  expect(tpl.doc!.content![0].attrs!.target).toBe(t.id);
  expect(source.recordTemplates![0].schedule).toBeDefined();
});
