import { test, expect } from "@playwright/test";
import {
  hierarchy,
  setParent,
  treeStats,
  selectRows,
  removeRows,
  type Row,
} from "../packages/contracts/src/index";

test("叶节点汇总、筛选祖先、层级环路与批量删除", () => {
  const rows: Row[] = [
    { id: "a", cells: { n: "80" } },
    { id: "b", parentId: "a", cells: { n: "50" } },
    { id: "c", parentId: "b", cells: { n: "10" } },
    { id: "d", parentId: "a", cells: { n: "20" } },
    { id: "e", cells: { n: "60" } },
  ];
  expect(treeStats(rows, "n").get("a")).toMatchObject({
    descendants: 3,
    value: 30,
  });
  expect(treeStats(rows, "n", true).get("a")?.value).toBe(15);
  const view = { id: "v", title: "T", sort: false, filter: "", tree: true };
  const project = (query: string, collapsed?: Set<string>) =>
    selectRows(
      rows,
      [{ id: "n", title: "Amount", type: "number" }],
      view,
      (r) => r.cells.n,
      query,
      "zh-CN",
      collapsed,
    ).map((r) => r.id);
  expect(project("10")).toEqual(["a", "b", "c"]);
  expect(project("", new Set(["b"]))).toEqual(["a", "b", "d", "e"]);
  expect(() => setParent(rows, "a", "c")).toThrow(/Circular/);
  expect(() => setParent(rows, "d", "unknown")).toThrow(/Unknown/);
  expect(removeRows(rows, new Set(["b"]))[1].parentId).toBe("a");
  expect(removeRows(rows, new Set(["a", "b"]))[0].parentId).toBeUndefined();
  expect(hierarchy(setParent(rows, "b", "e")).depth.get("c")).toBe(2);
});

test("在表格中缩进、展开、拖动、创建子记录，刷新后保留层级", async ({
  page: p,
}) => {
  const row = (n: number) =>
    p.getByLabel("第 " + n + " 行操作", { exact: true });
  const action = async (n: number, label: string) => {
    await row(n).click();
    await p.getByRole("menuitem", { name: label, exact: true }).click();
  };
  const saved = () =>
    expect(p.getByRole("status", { includeHidden: true })).toHaveText(
      "已保存到本地",
    );
  await p.goto("/#plan");
  await p.getByLabel("视图样式", { exact: true }).click();
  await p.getByRole("switch", { name: "树形记录" }).click();
  await p.keyboard.press("Escape");
  await action(2, "缩进为子记录");
  await saved();
  await p.reload();
  const collapse = p.getByRole("button", { name: "折叠子记录 · 第 1 行" });
  await collapse.click();
  await expect(row(8)).toHaveCount(0);
  await p.getByRole("button", { name: "展开子记录 · 第 1 行" }).click();
  await expect(row(8)).toBeVisible();
  await action(2, "提升一级");
  await expect(collapse).toHaveCount(0);
  await row(3).dragTo(row(1));
  await expect(collapse).toBeVisible();
  await action(1, "新建子记录");
  await expect(p.getByLabel("父记录", { exact: true }).first()).toBeVisible();
  await saved();
  await p.keyboard.press("Escape");
  await collapse.click();
  await expect(row(8)).toHaveCount(0);
  await p.getByRole("button", { name: "展开全部记录" }).click();
  await expect(row(9)).toBeVisible();
});

test("手动行高随树形子记录折叠及展开", async ({ page: p }) => {
  await p.goto("/#plan");
  const canvas = p.locator(".vgrid canvas");
  const row = (n: number) =>
    p.getByLabel("第 " + n + " 行操作", { exact: true });
  await p.getByLabel("视图样式", { exact: true }).click();
  await p.getByRole("switch", { name: "树形记录" }).click();
  await p.keyboard.press("Escape");
  await row(2).click();
  await p.getByRole("menuitem", { name: "缩进为子记录", exact: true }).click();
  const box = (await canvas.boundingBox())!;
  const y = box.y + 119;
  await p.mouse.move(box.x + 64, y);
  await p.mouse.down();
  await p.mouse.move(box.x + 64, y + 50, { steps: 10 });
  await p.mouse.up();
  const height = async () => (await row(2).boundingBox())?.height;
  await expect.poll(height).toBeGreaterThan(85);
  await p.getByRole("button", { name: "折叠子记录 · 第 1 行" }).click();
  await expect.poll(height).toBe(42);
  await p.getByRole("button", { name: "展开子记录 · 第 1 行" }).click();
  await expect.poll(height).toBeGreaterThan(85);
});
