import { test, expect, type Page } from "@playwright/test";
import {
  editRange,
  copyRange,
  sequence,
  transferRecords,
  detailId,
  type SheetResource,
  type Resource,
} from "../packages/contracts/src/index";
const source: SheetResource = {
  id: "alpha",
  kind: "table",
  title: "A",
  revision: 0,
  parent: null,
  rows: [
    { id: "first", cells: { task: "A.01", due: "2026-03-20" } },
    { id: "next", parentId: "first", cells: { task: "A.02" } },
  ],
};
test("跨表迁移保留父子、附件与独立正文，未映射值保留到正文", () => {
  const target: SheetResource = {
    ...source,
    id: "beta",
    rows: [],
    fields: [{ id: "name", type: "text", title: "Name" }],
  };
  const doc: Resource = {
    id: detailId(source.id, "first"),
    kind: "note",
    title: "",
    parent: null,
    revision: 2,
    detailOf: { table: source.id, row: "first" },
    doc: {
      type: "doc",
      content: [
        {
          type: "resourceEmbed",
          attrs: { asset: "image", block_id: "original" },
        },
      ],
    },
  };
  const args = {
    destination: target.id,
    recordIds: ["first", "next"],
    mapping: { task: "name" },
  };
  const result = transferRecords(source, [source, target, doc], args);
  expect(result.source.rows).toHaveLength(0);
  expect(result.related[0]).toMatchObject({
    rows: [{ id: "first", cells: { name: "A.01" } }, { parentId: "first" }],
  });
  expect(result.related).toContainEqual(
    expect.objectContaining({
      id: doc.id,
      deleted: true,
      revision: doc.revision + 1,
    }),
  );
  const detail = result.related[1];
  expect(detail.id).toBe("detail-beta-first");
  expect(JSON.stringify(detail)).toContain("2026-03-20");
  expect(JSON.stringify(detail)).toContain("image");
  expect(JSON.stringify(detail)).not.toContain("original");
  expect(source.rows).toHaveLength(2);
  expect(
    transferRecords(source, [source, target, { ...doc, revision: 3 }], args)
      .preview.token,
  ).not.toEqual(result.preview.token);
});
test("序列、匹配转义、按表头粘贴、跳过空值和原子校验", () => {
  const fields = [
    { id: "task", type: "text" as const, title: "任务" },
    { id: "due", type: "date" as const, title: "截止日期" },
  ];
  const scope = { recordIds: ["first", "next"], fieldIds: ["task", "due"] };
  const edit = editRange(source.rows, fields, scope, {
    kind: "replace",
    find: ".",
    replacement: "$",
    exact: false,
    matchCase: false,
  });
  expect(edit.rows[1].cells.task).toBe("A$02");
  expect(sequence(fields[0], "PX098", 2, 2)).toBe("PX102");
  expect(sequence(fields[1], "2024-02-28", 1, 1)).toBe("2024-02-29");
  const paste = {
    kind: "paste" as const,
    transpose: true,
    skipEmpty: true,
    append: false,
    headers: true,
    matrix: [
      ["截止日期", "", "2026-04-01"],
      ["任务", "first", "next"],
    ],
  };
  const result = editRange(source.rows, fields, scope, paste);
  expect(copyRange(result.rows, fields, scope, "csv", true)).toBe(
    "任务,截止日期\r\nfirst,2026-03-20\r\nnext,2026-04-01",
  );
  paste.matrix[0][2] = "invalid";
  expect(() => editRange(source.rows, fields, scope, paste)).toThrow();
  expect(source.rows[0].cells.task).toBe("A.01");
});
async function begin(p: Page) {
  await p.goto("/#plan");
  await expect(p.locator(".vgrid canvas")).toBeVisible();
}
const saved = (p: Page) =>
  expect(p.getByRole("status")).toHaveText("已保存到本地");
test("可预览替换和高级粘贴，定位、序列与复制", async ({ page: p }) => {
  await begin(p);
  const tools = p.getByLabel("选区工具", { exact: true });
  const dialog = p.getByRole("dialog");
  await tools.click();
  await dialog.getByLabel("查找内容").fill("交互");
  await dialog.getByLabel("替换为").fill("体验");
  await expect(dialog).toContainText("体验");
  await dialog.getByText("应用修改").click();
  await saved(p);
  await tools.click();
  await dialog.getByText("高级粘贴").click();
  await dialog.getByLabel("按表头匹配").check();
  await dialog.locator("textarea").fill("状态,任务\n待处理,更新交互");
  await dialog.getByText("应用修改").click();
  await saved(p);
  await tools.click();
  await dialog.getByText("序列填充").click();
  await dialog.getByLabel("起始值").fill("序号001");
  await dialog.getByText("应用修改").click();
  await saved(p);
  await p.reload();
  await tools.click();
  await dialog.getByText("复制选项").click();
  await expect(dialog.locator("textarea")).toHaveValue(/序号008/);
  await dialog.getByText("定位记录").click();
  await dialog.getByPlaceholder("输入行号、记录 ID 或内容").fill("序号007");
  await dialog.getByText(/序号007/).click();
  await expect(dialog).toHaveCount(0);
});
test("右键快速筛选仅本次生效", async ({ page: p }) => {
  await begin(p);
  await p
    .locator(".vgrid canvas")
    .click({ button: "right", position: { x: 80, y: 54 } });
  await p.getByText("只看相同值").click();
  await expect(p.getByText(/临时筛选 · 任务/)).toBeVisible();
  await expect(p.getByLabel("第 2 行操作", { exact: true })).toHaveCount(0);
  await p.reload();
  await expect(p.getByLabel("第 2 行操作", { exact: true })).toBeVisible();
});
test("跨表移动记录并从原表批量恢复", async ({ page: p }) => {
  await begin(p);
  await p.getByLabel("新建类型").click();
  await p.getByText("新建表格").click();
  await p.getByLabel("标题", { exact: true }).fill("接收表");
  await saved(p);
  const dest = p.url();
  await begin(p);
  await p.getByLabel("多选记录").click();
  await p.getByLabel("第 1 行操作").click();
  await p.getByLabel("第 2 行操作").click();
  await p.getByText("跨表移动", { exact: true }).click();
  await p.getByText("确认移动").click();
  await saved(p);
  await p.goto(dest);
  await expect(p.getByLabel("第 2 行操作", { exact: true })).toBeVisible();
  await begin(p);
  await p.getByLabel("表格回收站").click();
  await p.getByText("全选", { exact: true }).click();
  await p.getByText("批量恢复 · 2").click();
  await saved(p);
  await p.reload();
  await expect(p.getByLabel("第 8 行操作", { exact: true })).toBeVisible();
});
test("一次修改两个字段后可复制全部结果", async ({ page: p }) => {
  await begin(p);
  const tools = p.getByLabel("选区工具", { exact: true });
  await tools.click();
  const dialog = p.getByRole("dialog");
  await dialog.getByText("多字段修改").click();
  for (const [name, value] of [
    ["任务", "批改样例"],
    ["状态", "已完成"],
  ]) {
    await dialog.getByRole("checkbox", { name, exact: true }).check();
    await dialog.getByRole("textbox", { name, exact: true }).fill(value);
  }
  await dialog.getByText("应用修改").click();
  await saved(p);
  await p.reload();
  await tools.click();
  await dialog.getByText("复制选项").click();
  const data = await dialog.locator("textarea").inputValue();
  expect(data.match(/批改样例\t已完成/g)).toHaveLength(8);
});
