import { test, expect, type Page } from "@playwright/test";
import { tableHistory } from "../apps/web/src/table-history";
import {
  duplicateRecords,
  removeFields,
  type SheetResource,
} from "../packages/contracts/src/index";
async function select(p: Page, start: number, end: number, header = true) {
  const grid = p.locator(".vgrid canvas").first();
  const { x, y, width } = (await grid.boundingBox())!;
  await p.mouse.move(x + start * width, y + 58);
  await p.mouse.down();
  await p.mouse.move(x + end * width, y + 100, { steps: 15 });
  await p.mouse.up();
  await p.mouse.click(x + end * width, y + (header ? 18 : 90), {
    button: "right",
  });
}
const mi = (p: Page, name: string) =>
  p.getByRole("menuitem", { name, exact: true });
test("批量列复制、删除、取消、撤销以及主字段保护", async ({ page: p }) => {
  await p.goto("/#plan");
  await select(p, 0.1, 0.42);
  await expect(mi(p, "含主字段，无法删除")).toBeDisabled();
  await p.keyboard.press("Escape");
  await select(p, 0.55, 0.42);
  await mi(p, "复制选中的 2 列").click();
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
  await p.getByLabel("撤销", { exact: true }).click();
  await select(p, 0.42, 0.55);
  await mi(p, "删除选中的 2 列").click();
  await expect(p.getByRole("dialog")).toContainText("状态、优先级");
  await p.getByRole("button", { name: "取消", exact: true }).click();
  await select(p, 0.42, 0.55);
  await mi(p, "删除选中的 2 列").click();
  await p.getByText("确认删除字段").click();
  await p.getByText("视图设置", { exact: true }).click();
  await expect(p.getByLabel("删除字段状态")).toHaveCount(0);
  await expect(p.getByLabel("删除字段优先级")).toHaveCount(0);
  await p.keyboard.press("Escape");
  await p.getByLabel("撤销", { exact: true }).click();
  await select(p, 0.42, 0.55);
  await expect(mi(p, "删除选中的 2 列")).toBeVisible();
});
test("框选复制行和跨表移动复用选区", async ({ page: p }) => {
  await p.goto("/#plan");
  await select(p, 0.08, 0.43, false);
  await expect(mi(p, "跨表移动 2 行")).toBeEnabled();
  await mi(p, "复制选中的 2 行").click();
  await expect(p.getByText("共 10 条记录")).toBeVisible();
  await p.getByLabel("撤销", { exact: true }).click();
  await expect(p.getByText("共 8 条记录")).toBeVisible();
});
const sample: SheetResource = {
  kind: "table",
  id: "sheet",
  title: "样本",
  parent: null,
  revision: 0,
  fields: [
    { id: "name", type: "text", title: "名称" },
    {
      id: "status",
      type: "choice",
      title: "状态",
      options: ["进行中", "完成"],
      optionIds: ["opt-old", "opt-new"],
    },
    { id: "private", title: "key", type: "text" },
  ],
  views: [
    {
      id: "default",
      title: "清单",
      filter: "",
      sort: false,
      rowHeights: { row1: 43 },
    },
  ],
  rows: [
    {
      id: "row1",
      cells: { name: "例子", private: "sample-secret", status: "opt-old" },
    },
  ],
};
test("版本对比隐藏密钥、视图配置、选项 ID，插入行不造成伪移动", () => {
  const after = structuredClone(sample);
  after.rows[0].cells = {
    name: "例子",
    private: "other-secret",
    status: "opt-new",
  };
  after.rows.unshift({ id: "other", cells: { name: "新增示例" } });
  after.views![0].rowHeights = { row1: 67 };
  const lines = tableHistory(sample, after, (k) => k).join("\n");
  expect(lines).toContain("进行中 → 完成");
  expect(lines).toContain("行高");
  expect(lines).not.toMatch(/secret|opt-|rowHeights|row1|移到第|[{}]/);
  const old = structuredClone(sample);
  old.fields![0].title = "API Token";
  old.rows[0].cells.name = "example-private";
  expect(
    tableHistory(old, { ...old, rows: [] }, (k) => k).join(""),
  ).not.toContain("example-private");
});
test("字段依赖阻止整批删除，复制树记录保留层级", () => {
  const t = structuredClone(sample);
  t.views![0].group = "status";
  expect(() => removeFields(t, [t], ["private", "status"])).toThrow();
  expect(t.fields).toHaveLength(3);
  const { rows } = duplicateRecords(
    [...t.rows, { id: "child", cells: {}, parentId: "row1" }],
    ["row1", "child"],
  );
  expect(rows[3].parentId).toBe(rows[1].id);
});

test("表格历史与恢复预览使用字段名和选项名称", async ({ page: p }) => {
  await p.goto("/#plan");
  await select(p, 0.42, 0.55);
  await mi(p, "删除选中的 2 列").click();
  await p.getByText("确认删除字段").click();
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
  await p.getByLabel("更多", { exact: true }).click();
  await p.getByText("版本历史", { exact: true }).click();
  await p.getByText("初始版本", { exact: true }).click();
  const dialog = p.getByRole("dialog");
  await expect(dialog).toContainText("进行中");
  await expect(dialog).toContainText("优先级");
  await expect(dialog).not.toContainText('{"id"');
  await p.getByText("预览恢复").click();
  await expect(dialog).toContainText("确认恢复");
  await expect(dialog).not.toContainText('{"id"');
});
