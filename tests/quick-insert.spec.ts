import { test, expect, type Page } from "@playwright/test";
import { publicLinkHtml } from "../apps/worker/src/public-link-html";
const grid = (p: Page) => p.locator(".vgrid canvas").first();
async function insert(p: Page, edge: string, x = 75, y = 55) {
  const axis = edge.split("-")[0];
  await grid(p).hover({ position: { x, y } });
  const dot = p.locator('[data-insert-edge="' + edge + '"]');
  await expect(dot).toBeVisible();
  const box = (await dot.boundingBox())!;
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const icon = p.locator('[data-insert-axis="' + axis + '"]');
  await expect(icon).toBeVisible();
  await icon.click();
}
async function paste(p: Page, text: string, x = 70) {
  if (
    !(await grid(p).evaluate((el) =>
      el.parentElement?.contains(document.activeElement),
    ))
  )
    await grid(p).click({ position: { x, y: 55 } });
  await grid(p).evaluate((el, s) => {
    const data = new DataTransfer();
    data.setData("text/plain", s);
    el.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
  }, text);
}
async function setup(p: Page) {
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto("/#plan");
  await p.getByLabel("导入导出").click();
  await p.getByLabel("导入预览").setInputFiles({
    name: "列测试.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("事项,工时\n任务甲,2\n任务乙,8"),
  });
  await p.getByRole("button", { name: "导入 · 2 条记录" }).click();
  await expect(p.getByLabel("标题", { exact: true })).toHaveValue("列测试");
  return errors;
}
async function saved(p: Page) {
  await expect(p.getByRole("status")).toHaveAttribute("aria-busy", "false");
}
test("快速插入行和列按可见位置保存和重载", async ({ page: p }) => {
  const errors = await setup(p);
  await insert(p, "row-after");
  const input = p.getByRole("textbox", { name: "事项", exact: true });
  await input.fill("中间");
  await input.press("Enter");
  await saved(p);
  await expect(p.locator(".grid-summary")).toContainText(/共\s*3/);
  await insert(p, "column-after", 74, 18);
  await p.getByLabel("字段名称").fill("新列");
  await p.getByRole("button", { name: "创建字段", exact: true }).click();
  await saved(p);
  await p.reload();
  await grid(p).dblclick({ position: { x: 70, y: 98 } });
  await expect(input).toHaveValue("中间");
  await input.press("Escape");
  const width = (await grid(p).boundingBox())!.width;
  await grid(p).click({ position: { x: width / 2, y: 18 } });
  await expect(p.getByLabel("字段名称")).toHaveValue("新列");
  expect(errors).toEqual([]);
});
test("扩列粘贴取消、校验、提交和撤销", async ({ page: p }) => {
  const errors = await setup(p);
  const t = "一\t1\tA\n二\t2\tB\n三\t3\tC";
  await paste(p, t);
  const dialog = p.getByRole("dialog");
  await expect(dialog).toContainText("新增 1 个文本字段和 1 条记录");
  await dialog.getByText("取消").click();
  await expect(p.locator(".grid-summary")).toContainText(/共\s*2/);
  await paste(p, "错误\tNaN\t1");
  await expect(p.getByText(/格式不正确，未写入任何值/)).toBeVisible();
  await paste(p, t);
  await dialog.getByText("扩展并粘贴", { exact: true }).click();
  await expect(p.locator(".grid-summary")).toContainText(/共\s*3/);
  await saved(p);
  const width = (await grid(p).boundingBox())!.width;
  await grid(p).dblclick({ position: { x: width - 75, y: 141 } });
  const cell = p.getByRole("textbox", { name: "字段 1", exact: true });
  await expect(cell).toHaveValue("C");
  await cell.press("Escape");
  await p.getByLabel("撤销", { exact: true }).click();
  await expect(p.locator(".grid-summary")).toContainText(/共\s*2/);
  await p.getByLabel("重做", { exact: true }).click();
  await saved(p);
  await p.reload();
  await expect(p.locator(".grid-summary")).toContainText(/共\s*3/);
  await grid(p).dblclick({ position: { x: width - 75, y: 141 } });
  await expect(cell).toHaveValue("C");
  expect(errors).toEqual([]);
});
import {
  applyLive,
  livePage,
  liveMutation,
} from "../apps/worker/src/live-table";
for (const mode of ["read", "edit", "full"] as const)
  test("共享表格插入权限 " + mode, async ({ page: p }) => {
    const config = { mode, api: "off" as const };
    let table: Parameters<typeof livePage>[0] = {
      id: "shared",
      parent: null,
      kind: "table",
      title: "共享",
      revision: 1,
      fields: [
        { id: "a", type: "text", title: "名称" },
        { id: "b", type: "text", title: "区域" },
      ],
      rows: ["甲", "乙"].map((a, i) => ({
        id: "r" + i,
        cells: { a, b: "北京" },
      })),
      views: [{ id: "v", title: "首页", filter: "", sort: false }],
    };
    const data = () => livePage(table, config);
    await p.route("**/s/links/example", (r) =>
      r.fulfill({ contentType: "text/html", body: publicLinkHtml(data()) }),
    );
    await p.route("**/api/public/links/example", (r) => {
      if (r.request().method() === "POST") {
        const m = liveMutation.parse(r.request().postDataJSON());
        expect(m.expectedRevision).toBe(table.revision);
        const next = structuredClone(table);
        applyLive(next, config, m.change);
        table = next;
        return r.fulfill({ json: { revision: table.revision } });
      }
      return r.fulfill({ json: data() });
    });
    await p.goto("/s/links/example");
    await grid(p).hover({ position: { x: 70, y: 55 } });
    if (mode === "read") {
      await expect(p.locator("[data-insert-edge]")).toHaveCount(0);
      expect(() =>
        applyLive(table, config, { op: "save", cells: { a: "越权" } }),
      ).toThrow();
      return;
    }
    if (mode === "edit") {
      await insert(p, "row-after");
      const input = p.getByRole("textbox", { name: "名称", exact: true });
      await input.fill("中间");
      await input.press("Enter");
      await expect
        .poll(() => data().rows.map((r) => r.cells.a))
        .toEqual(["甲", "中间", "乙"]);
      await p.reload();
      await expect(p.locator(".grid-summary")).toContainText(/共\s*3/);
      await expect(p.locator('[data-insert-axis="column"]')).toHaveCount(0);
      await paste(p, "甲\t乙\t丙");
      await expect(p.getByText("扩展列需要字段管理权限")).toBeVisible();
      expect(() =>
        applyLive(table, config, { op: "field", title: "越权", type: "text" }),
      ).toThrow();
    } else {
      await insert(p, "column-after", 70, 18);
      await p.getByLabel("字段名称").fill("新列");
      await p.getByRole("button", { name: "创建字段", exact: true }).click();
      await expect.poll(() => table.revision).toBe(2);
      expect(table.views![0].order).toEqual(["a", table.fields![2].id, "b"]);
      await p.reload();
      await paste(p, "甲\t1\t北京\tA\n乙\t2\t上海\tB\n丙\t3\t郑州\tC");
      await p
        .getByRole("dialog")
        .getByText("扩展并粘贴", { exact: true })
        .click();
      await expect.poll(() => table.revision).toBe(3);
      expect(data().rows[2].cells[table.fields![3].id]).toBe("C");
      expect(data().rows[2].cells.b).toBe("郑州");
    }
  });
test("窄屏大范围粘贴可见确认和取消", async ({ page: p }) => {
  await setup(p);
  await p.setViewportSize({ width: 375, height: 720 });
  await paste(p, Array.from({ length: 100 }, () => "1").join("\t"));
  const dialog = p.getByRole("dialog");
  await expect(dialog).toContainText("新增 98 个文本字段");
  await expect(dialog.getByText("扩展并粘贴", { exact: true })).toBeInViewport({
    ratio: 1,
  });
  await dialog.getByText("取消").click();
  await expect(dialog).toBeHidden();
});
