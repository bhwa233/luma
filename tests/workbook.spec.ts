import { expect, test } from "@playwright/test";
import { writeWorkbook, readWorkbook } from "../apps/web/src/workbook-file";
import { readFile } from "node:fs/promises";
test("工作簿拒绝非法坐标，保留公式与尺寸", () => {
  const sheet = {
    sheetKey: "one",
    sheetTitle: "Data",
    data: [[3, 4]],
    formulas: { B1: "=A1+1" },
    columnWidthConfig: [{ key: 1, width: 145 }],
  };
  expect(readWorkbook(writeWorkbook([sheet]))[0]).toMatchObject(sheet);
  expect(() => writeWorkbook([sheet, sheet])).toThrow();
  expect(() =>
    writeWorkbook([{ ...sheet, formulas: { ZZZ3: "=1" } }]),
  ).toThrow();
});
test("本地工作簿新建、保存、多表和退出", async ({ page: p }) => {
  const errors: string[] = [];
  p.on("pageerror", (e) => {
    errors.push(e.message);
  });
  await p.goto("/#plan");
  await p.getByLabel("导入导出").click();
  await p.getByText("在电子表格中打开副本").click();
  const root = p
    .frameLocator("iframe.workbook")
    .locator(".vtable-sheet-container");
  await expect(root).toBeVisible({ timeout: 8000 });
  const save = async () => {
    const dl = p.waitForEvent("download", { timeout: 4000 });
    await p.getByLabel("保存工作簿").click();
    const file = await dl;
    return readWorkbook(await readFile(await file.path(), "utf8"));
  };
  const first = root.locator("canvas:visible").first();
  const initial = await save();
  expect(initial[0].data![0]).toContain("状态");
  await first.click({ position: { x: 66, y: 48 }, button: "right" });
  await p
    .frameLocator("iframe.workbook")
    .getByText("启用首行表头", { exact: true })
    .click({ timeout: 2500 });
  const promoted = await save();
  expect(promoted[0].columns?.[0].title).toBe(
    (initial[0].data![0] as string[])[0],
  );
  expect(promoted[0].showHeader).toBe(true);
  await first.click({ position: { x: 66, y: 48 }, button: "right" });
  await p
    .frameLocator("iframe.workbook")
    .getByText("设置筛选器", { exact: true })
    .click({ timeout: 2500 });
  expect((await save())[0].columns?.[0].filter).toBe(true);
  await root.locator(".vtable-sheet-add-button").click();
  const formula = root.locator(".vtable-sheet-formula-input");
  await root
    .locator("canvas:visible")
    .first()
    .click({ position: { x: 70, y: 54 } });
  await formula.fill("=2+3");
  await formula.press("Enter");
  await p.getByRole("button", { name: "关闭", exact: true }).last().click();
  await p.getByRole("button", { name: "取消", exact: true }).click();
  const next = await save();
  expect(next).toHaveLength(2);
  expect(Object.values(next[1].formulas ?? {}).join("")).toContain("2+3");
  await p.getByLabel("选择工作簿").setInputFiles({
    name: "测试.luma-sheet.json",
    mimeType: "application/json",
    buffer: Buffer.from(writeWorkbook(next)),
  });
  await expect(p.getByRole("heading", { name: "测试" })).toBeVisible();
  const reopened = await save();
  expect(reopened[0].columns?.[0].filter).toBe(true);
  expect(reopened[1].formulas).toEqual(next[1].formulas);
  expect(reopened[0].columns?.[0].title).toBe(promoted[0].columns?.[0].title);
  await p.getByRole("button", { name: "关闭", exact: true }).last().click();
  await expect(p.locator("iframe.workbook")).toHaveCount(0);
  expect(errors).toEqual([]);
});
test("窄屏跨表公式和布局往返、无效文件保护和历史", async ({ page: p }) => {
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto("/#plan");
  await p.getByLabel("导入导出").click();
  await p.getByText("在电子表格中打开副本").click();
  await expect(
    p.frameLocator("iframe.workbook").locator(".vtable-sheet-container"),
  ).toBeVisible();
  await p.emulateMedia({ colorScheme: "dark" });
  await p.setViewportSize({ width: 375, height: 740 });
  const input = p.getByLabel("选择工作簿");
  const file = (text: string) => ({
    name: "跨表.luma-sheet.json",
    mimeType: "application/json",
    buffer: Buffer.from(text),
  });
  await input.setInputFiles(file("not-json"));
  await expect(p.getByText("工作簿格式或大小不受支持")).toBeVisible();
  const book = writeWorkbook([
    {
      sheetKey: "sheet1",
      sheetTitle: "Prices",
      data: [[21]],
      columnWidthConfig: [{ key: 1, width: 153 }],
    },
    {
      sheetKey: "sheet2",
      sheetTitle: "Totals",
      active: true,
      data: [[null]],
      formulas: { A1: "=Prices!A1*2" },
    },
  ]);
  await input.setInputFiles(file(book));
  await expect(p.getByRole("heading", { name: "跨表" })).toBeVisible();
  const root = p
    .frameLocator("iframe.workbook")
    .locator(".vtable-sheet-container");
  await expect(root).toHaveCount(1);
  await expect(p.getByLabel("保存工作簿")).toBeInViewport();
  await root.locator(".vtable-sheet-tab").filter({ hasText: "Prices" }).click();
  await root.locator(".vtable-sheet-tab").filter({ hasText: "Totals" }).click();

  const button = root.locator(".vtable-sheet-add-button");
  await button.click();
  await root.locator('button[title="撤销"]').click();
  await root.locator('button[title="重做"]').click();
  await root.locator('button[title="撤销"]').click();
  const dl = p.waitForEvent("download", { timeout: 4000 });
  await p.getByLabel("保存工作簿").click();
  const saved = readWorkbook(await readFile(await (await dl).path(), "utf8"));
  expect(saved).toHaveLength(2);
  expect(String((saved[1].data?.[0] as unknown[])?.[0])).toEqual("42");
  expect(saved[1].formulas?.A1).toBe("=Prices!A1*2");
  expect(saved[0].columnWidthConfig).toContainEqual({ key: 1, width: 153 });
  expect(errors).toEqual([]);
});
