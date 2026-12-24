import { test, expect } from "@playwright/test";
import {
  incomingIds,
  replaceIncoming,
  type SheetResource,
} from "../packages/contracts/src/index";
test("反向修改保留其他关联，单选改派须确认，失败不写入", () => {
  const source: SheetResource = {
    kind: "table",
    id: "source",
    parent: null,
    title: "Tasks",
    revision: 0,
    fields: [
      { id: "link", type: "relation", title: "Owner", targetTable: "source" },
    ],
    rows: [
      { id: "a", cells: { link: '["b"]' } },
      { id: "b", cells: {} },
      { id: "c", cells: {} },
    ],
  };
  const field = source.fields![0];
  const set = (s: SheetResource, list: string[], allow = false) =>
    replaceIncoming(s, "link", s, "c", list, allow);
  const linked = set(source, ["a", "b"]);
  expect(incomingIds(linked, field, "c")).toEqual(["a", "b"]);
  expect(incomingIds(set(linked, []), field, "b")).toEqual(["a"]);
  expect(() => set(source, ["a", "missing"])).toThrow();
  expect(incomingIds(source, field, "c")).toEqual([]);
  field.single = true;
  expect(() => set(source, ["a"])).toThrow("Reassignment required");
  expect(incomingIds(set(source, ["a"], true), field, "b")).toEqual([]);
});
test("详情中从反向字段编辑并重载", async ({ page }) => {
  await page.goto("/#plan");
  await expect(page.locator("canvas").first()).toBeVisible();
  await page.evaluate(
    async (path) => {
      const { LocalRepository } = await import(path);
      const db = new LocalRepository();
      const t = (await db.load([])).find(
        (r: { id: string }) => r.id === "plan",
      );
      t.revision++;
      t.views = [
        ...(t.views ?? [
          { id: "default", title: "默认", filter: "", sort: false },
        ]),
        {
          id: "limited",
          title: "大纲",
          filter: "",
          sort: false,
          conditions: [{ field: "task", op: "contains", value: "大纲" }],
        },
      ];
      t.fields.push(
        {
          id: "forward",
          type: "relation",
          title: "所属",
          candidateView: "limited",
          candidateLabel: "status",
          targetTable: "plan",
        },
        {
          id: "inverse",
          type: "relation",
          title: "下属",
          targetTable: "plan",
          inverse: "forward",
        },
      );
      await db.commit(t, { op: "command", label: "准备关联字段" });
      await db.close();
    },
    "/@fs" + process.cwd() + "/packages/repository/src/index.ts",
  );
  async function open() {
    await page.reload();
    await page.getByLabel("第 1 行操作", { exact: true }).click();
    await page.getByText("打开详情", { exact: true }).click();
  }
  await open();
  await page.getByRole("button", { name: "关联记录 · 0" }).last().click();
  await page.getByRole("button", { name: "优化编辑器大纲快捷键响应" }).click();
  await page.getByText("保存关联", { exact: true }).click();
  await expect(
    page.getByRole("button", { name: "关联记录 · 1" }),
  ).toBeVisible();
  await expect(page.getByRole("status", { includeHidden: true })).toHaveText(
    "已保存到本地",
  );
  await open();
  await expect(
    page.getByRole("button", { name: "关联记录 · 1" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "关联记录 · 0" }).click();
  await expect(
    page.getByRole("button", { name: /优化编辑器大纲快捷键响应/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /接入本地离线缓存/ }),
  ).toHaveCount(0);
  await page.getByPlaceholder("搜索关联记录").press("Escape");
  await page.getByRole("button", { name: "关联记录 · 1" }).click();
  await page.getByPlaceholder("搜索关联记录").fill("取消创建测试");
  await page.getByRole("button", { name: /立即新建并选中/ }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "关联记录 · 1" }).click();
  await expect(page.getByRole("button", { name: /取消创建测试/ })).toHaveCount(
    0,
  );
  await page.getByPlaceholder("搜索关联记录").fill("全新任务");
  await page.getByRole("button", { name: /立即新建并选中/ }).click();
  await page.getByText("保存关联", { exact: true }).click();
  await expect(
    page.getByRole("button", { name: "关联记录 · 2" }),
  ).toBeVisible();
  await expect(page.getByRole("status", { includeHidden: true })).toHaveText(
    "已保存到本地",
  );
  await open();
  await expect(
    page.getByRole("button", { name: "关联记录 · 2" }),
  ).toBeVisible();
  await page.getByText("详情布局", { exact: true }).click();
  await page.getByLabel("下属 关联表格").check();
  await page.getByText("保存布局").click();
  const related = page.getByRole("table", { name: "下属 关联表格" });
  await expect(related.locator("tbody tr")).toHaveCount(2);
  await related.getByText("全新任务").click();
  await expect(page.getByRole("heading", { name: "全新任务" })).toBeVisible();
});
