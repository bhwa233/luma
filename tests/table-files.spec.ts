import { expect, test, type Page } from "@playwright/test";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { readFile } from "node:fs/promises";
const requireWeb = createRequire(resolve("apps/web/package.json"));
const { Workbook } = requireWeb("exceljs");
const Papa = requireWeb("papaparse");

test.beforeEach(async ({ page: p }) => {
  await p.goto("/#plan");
  await expect(p.locator(".vgrid canvas")).toBeVisible({ timeout: 18000 });
});
async function file(p: Page, format: "CSV" | "Excel", full = false) {
  const result = p.waitForEvent("download");
  await p
    .getByRole("button", { name: format, exact: true })
    .nth(Number(full))
    .click();
  const item = await result;
  expect(item.suggestedFilename()).toMatch(
    format === "CSV" ? /\.csv$/ : /\.xlsx$/,
  );
  return readFile(await item.path());
}
async function workbook(data: Buffer) {
  const book = new Workbook();
  await book.xlsx.load(data);
  expect(book.worksheets.map((s: { name: string }) => s.name)).toEqual([
    "Luma",
  ]);
  return book.worksheets[0];
}
async function load(p: Page, rows: unknown[][]) {
  const book = new Workbook();
  book.addWorksheet("数据").addRows(rows);
  book.addWorksheet("其他").addRows([["私有"], ["保密"]]);
  await p.getByLabel("导入预览").setInputFiles({
    name: "样例.xlsx",
    mimeType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: Buffer.from(await book.xlsx.writeBuffer()),
  });
}
function csv(data: Buffer) {
  const s = data.toString("utf8");
  expect(s.charCodeAt(0)).toBe(0xfeff);
  const result = Papa.parse(s, { delimiter: "," });
  expect(result.errors).toEqual([]);
  return result.data as string[][];
}
test("筛选后只导出可见记录，Excel 保留列宽，整表仍导出全部", async ({
  page: p,
}) => {
  test.setTimeout(40000);
  await p.emulateMedia({ colorScheme: "dark" });
  await p.getByText("视图设置", { exact: true }).click();
  await p.getByLabel("隐藏优先级").click();
  await p.keyboard.press("Escape");
  await p.getByText("筛选", { exact: true }).click();
  await p.getByLabel("多条件筛选").click();
  await p.getByText("添加条件").click();
  await p.getByLabel("条件值 1").fill("多维表视图");
  await p.keyboard.press("Escape");
  await expect(p.getByText("共 1 条记录")).toBeVisible();
  await p.getByLabel("导入导出").click();
  const current = csv(await file(p, "CSV"));
  expect(current).toHaveLength(2);
  expect(current[0]).toHaveLength(4);
  expect(current[0]).not.toContain("优先级");
  expect(current[1][0]).toContain("多维表视图");
  expect(current[1]).toContain("2025-05-12");
  const visible = await workbook(await file(p, "Excel"));
  expect(visible.getColumn(1).width).toBeGreaterThan(10);
  expect(visible.rowCount).toBe(2);
  expect(visible.getRow(2).values.slice(1)).toEqual(current[1]);
  const all = csv(await file(p, "CSV", true));
  expect(all).toHaveLength(9);
  expect(all[0]).toContain("优先级");
  expect((await workbook(await file(p, "Excel", true))).rowCount).toBe(9);
});
test("导入保留中文、日期、稀疏空值与多行引号，阻止电子表格公式执行", async ({
  page: p,
}) => {
  test.setTimeout(35000);
  await p.getByLabel("导入导出").click();
  const note = '文本,"说明"\n跨行';
  await load(p, [
    ["货品", "日期", "说明"],
    ["=2+3", new Date("2026-04-05"), note],
    ["广州", null, "结尾"],
  ]);
  await p.getByRole("button", { name: "导入 · 2 条记录" }).click();
  await expect(p.getByLabel("标题", { exact: true })).toHaveValue("样例");
  await p.getByLabel("导入导出").click();
  const data = csv(await file(p, "CSV"));
  expect(data).toEqual([
    ["货品", "日期", "说明"],
    ["'=2+3", "2026-04-05", note],
    ["广州", "", "结尾"],
  ]);
  const sheet = await workbook(await file(p, "Excel"));
  expect(sheet.getCell("A2").value).toBe("=2+3");
  expect(sheet.getCell("A2").formula).toBeUndefined();
  expect(sheet.getCell("C2").value).toBe(note);
});
test("空白、同名或缺失末列的 Excel 表头不能绕过验证", async ({ page: p }) => {
  await p.getByLabel("导入导出").click();
  for (const header of [
    ["品名", "品名"],
    ["品名", null],
    ["品名", null, "价格"],
  ]) {
    await load(p, [
      header,
      ["中文", "重复", ...(header.length === 3 ? [4] : [])],
    ]);
    await expect(p.getByRole("alert")).toHaveText("表头或数据无效");
    await expect(p.getByRole("button", { name: /导入 ·/ })).toHaveCount(0);
  }
});
test("Excel 末列无数据时重复标题仍会拒绝", async ({ page: p }) => {
  await p.getByLabel("导入导出").click();
  await load(p, [
    ["店铺", "城市", "城市"],
    ["一号", "武汉"],
  ]);
  await expect(p.getByRole("alert")).toHaveText("表头或数据无效");
  await expect(p.getByRole("button", { name: /导入 ·/ })).toHaveCount(0);
});
test("复制多行文本和相邻列后粘贴不拆分单元格", async ({ page: p, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const c = p.locator(".vgrid canvas");
  await c.click({ position: { x: 75, y: 16 } });
  await p.getByLabel("字段用途").click();
  await p.getByRole("option", { name: "长文本", exact: true }).click();
  await p.getByRole("button", { name: "保存", exact: true }).click();
  await c.dblclick({ position: { x: 75, y: 55 } });
  const field = p.locator('.vgrid textarea[aria-label="任务"]');
  const text = '第一行\t"提醒"\n第二行';
  await field.fill(text);
  await field.press("Enter");
  await expect(field).toHaveCount(0);
  const box = (await c.boundingBox())!;
  await p.mouse.move(box.x + 75, box.y + 55);
  await p.mouse.down();
  await p.mouse.move(box.x + box.width * 0.43, box.y + 98, { steps: 12 });
  await p.mouse.up();
  await p.keyboard.press("Control+c");
  await expect
    .poll(() => p.evaluate(() => navigator.clipboard.readText()))
    .toContain('""提醒""');
  const data = await p.evaluate(() => navigator.clipboard.readText());
  expect(Papa.parse(data, { delimiter: "\t" }).data).toEqual([
    [text, "已完成"],
    ["优化编辑器大纲快捷键响应", "进行中"],
  ]);
  await c.click({ position: { x: 75, y: 141 } });
  await p.keyboard.press("Control+v");
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
  await p.reload();
  await c.dblclick({ position: { x: 75, y: 141 } });
  await expect(field).toHaveValue(text);
});
