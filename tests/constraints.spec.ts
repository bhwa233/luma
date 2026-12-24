import { expect, test } from "@playwright/test";
import {
  validationProblem,
  duplicateGroups,
  type SheetResource,
} from "../packages/contracts/src/index";
test("条件必填、范围、长度、格式和空白去重", () => {
  const table: SheetResource = {
    id: "t",
    title: "T",
    kind: "table",
    revision: 0,
    parent: null,
    fields: [
      {
        id: "status",
        type: "choice",
        title: "状态",
        options: ["已完成"],
        optionIds: ["done"],
      },
      {
        id: "code",
        type: "text",
        title: "编号",
        constraints: {
          when: { field: "status", equals: "已完成" },
          minLength: 3,
          maxLength: 5,
          pattern: "[A-Z]+",
          unique: true,
        },
      },
      {
        id: "score",
        type: "number",
        title: "分值",
        constraints: { min: 0, max: 10 },
      },
    ],
    rows: [
      { id: "a", cells: { status: "done", code: "", score: "0" } },
      { id: "b", cells: { code: "" } },
    ],
  };
  const a = table.rows[0].cells,
    b = table.rows[1].cells;
  expect(validationProblem(table)?.reason).toBe("请填写必填项");
  a.code = "AB";
  expect(validationProblem(table)?.reason).toContain("长度");
  a.code = "abc";
  expect(validationProblem(table)?.reason).toContain("正则");
  a.code = "ABC";
  expect(validationProblem(table)).toBeUndefined();
  b.code = "ABC";
  expect(validationProblem(table)?.other).toBe("a");
  expect(duplicateGroups(table, "code")).toEqual([
    { value: "ABC", ids: ["a", "b"] },
  ]);
  b.code = "";
  a.score = "11";
  expect(validationProblem(table)?.reason).toContain("范围");
  a.score = "10";
  expect(validationProblem(table)).toBeUndefined();
});
test("必填和唯一值约束在新建、复制和重载后持续生效", async ({ page: p }) => {
  await p.goto("/#plan");
  const button = (name: string) => p.getByRole("button", { name, exact: true });
  const saved = () =>
    expect(p.getByRole("status", { includeHidden: true })).toHaveText(
      "已保存到本地",
    );
  await p.locator(".vgrid canvas").click({ position: { x: 75, y: 15 } });
  await p.getByText("字段校验", { exact: false }).first().click();
  await p.getByRole("switch", { name: "必填", exact: true }).click();
  await p.getByRole("switch", { name: "唯一值", exact: true }).click();
  await button("保存").click();
  await saved();
  await p.reload();
  await button("新增行").click();
  const dialog = p.getByRole("dialog", { name: "填写新记录" });
  await expect(dialog).toBeVisible();
  await dialog
    .getByLabel("任务", { exact: true })
    .fill("完成多维表视图切换交互");
  await button("创建记录").click();
  await expect(dialog.getByRole("alert")).toContainText("字段值重复");
  await dialog.getByLabel("任务", { exact: true }).fill("验收字段约束");
  await button("创建记录").click();
  await saved();
  await p.getByLabel("第 1 行操作").click();
  await p.getByText("复制行", { exact: true }).click();
  await expect(p.getByRole("alert")).toContainText("字段值重复");
  await p.reload();
  await expect(p.getByText("共 9 条记录")).toBeVisible();
});

test("合并保留多附件、子记录、提醒和嵌入引用，原值不变", async () => {
  const { mergeDuplicates, cellWire, cellText, detailId } =
    await import("../packages/contracts/src/index");
  const file = { type: "attachment" as const, id: "file", title: "附件" };
  const attachment = (k: string) =>
    cellWire(file, JSON.stringify([k.repeat(64), k + ".pdf"]));
  const table: SheetResource = {
    id: "t",
    title: "T",
    parent: null,
    kind: "table",
    revision: 2,
    fields: [{ id: "task", title: "任务", type: "text" }, file],
    rows: [
      { id: "a", cells: { task: "同一任务", file: attachment("a") } },
      { id: "b", cells: { task: "同一任务", file: attachment("b") } },
      { id: "c", parentId: "b", cells: { task: "子任务" } },
    ],
    reminders: [{ id: "n", row: "b", due: 10, title: "跟进" }],
  };
  const result = mergeDuplicates(
    table,
    [
      table,
      {
        id: detailId("t", "b"),
        kind: "note",
        detailOf: { table: "t", row: "b" },
        title: "正文",
        parent: null,
        revision: 0,
        doc: {
          type: "doc",
          content: [
            {
              type: "resourceEmbed",
              attrs: { target: "t", record: "b", block_id: "x" },
            },
          ],
        },
      },
    ],
    { fieldId: "task", keepId: "a", removeIds: ["b"] },
  );
  expect(result.target.rows[1].parentId).toBe("a");
  expect(result.target.reminders![0].row).toBe("a");
  expect(
    JSON.parse(cellText(file, result.target.rows[0].cells.file)),
  ).toHaveLength(4);
  expect(result.related).toContainEqual(
    expect.objectContaining({ id: detailId("t", "b"), deleted: true }),
  );
  expect(result.related[0]).toMatchObject({
    id: detailId("t", "a"),
    doc: { content: [{ attrs: { record: "a" } }] },
  });
  expect(table.rows).toHaveLength(3);
});
test("按字段查重，确认合并后重载", async ({ page: p }) => {
  await p.goto("/#plan");
  await p.getByLabel("第 1 行操作").click();
  await p.getByText("复制行", { exact: true }).click();
  await expect(p.getByText("共 9 条记录")).toBeVisible();
  await p.locator(".vgrid canvas").click({ position: { x: 70, y: 15 } });
  await p.getByText("字段校验", { exact: true }).click();
  await p.getByRole("button", { name: "查找重复值" }).click();
  p.once("dialog", (dialog) => dialog.accept());
  await p.getByRole("button", { name: "合并重复记录" }).click();
  await expect(p.getByText("共 8 条记录")).toBeVisible();
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
  await p.reload();
  await expect(p.getByText("共 8 条记录")).toBeVisible();
});
