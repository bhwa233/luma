import { parseSources } from "../packages/contracts/src/migration";
import { test, expect } from "@playwright/test";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { readFile } from "node:fs/promises";
const requireWeb = createRequire(resolve("apps/web/package.json"));
const { zipSync, unzipSync } = requireWeb("fflate");
const { Workbook } = requireWeb("exceljs");
test("设置中导入 Notion ZIP、Excel 多表，导出带附件并撤销", async ({
  page: p,
}) => {
  test.setTimeout(30000);
  await p.goto("/");
  await p.getByLabel("切换工作区").click();
  await p.getByText("个人设置").click();
  await p.getByRole("button", { name: "导入与导出", exact: true }).click();
  const dialog = p.getByRole("dialog");
  const input = dialog.getByLabel("选择导入文件");
  const file = Buffer.from(
    zipSync({
      "Notes/A.md": Buffer.from("# Hello\n\n![demo](pic.png)\n\n[Other](B.md)"),
      "Notes/pic.png": Buffer.from("asset"),
      "Notes/B.md": Buffer.from("B"),
      "Notes/Test.csv": Buffer.from("name,age\nBob,12"),
    }),
  );
  const load = () =>
    input.setInputFiles({
      name: "Notion.zip",
      mimeType: "application/zip",
      buffer: file,
    });
  await load();
  await expect(dialog.getByText("Hello", { exact: false })).toBeVisible({
    timeout: 10000,
  });
  await dialog.getByRole("button", { name: "确认导入 · 4" }).click();
  await expect(dialog.getByText("导入完成 · 4")).toBeVisible();
  await load();
  await expect(
    dialog.getByRole("button", { name: "确认导入 · 0" }),
  ).toBeDisabled();
  await dialog.getByText("导出", { exact: true }).click();
  const download = p.waitForEvent("download");
  await dialog.getByText("导出 ZIP").click();
  const archive = await readFile(await (await download).path());
  const files = unzipSync(archive);
  expect(Buffer.from(files["Notes/A.md"]).toString()).toContain(
    "../_assets/pic.png",
  );
  expect(Buffer.from(files["_assets/pic.png"]).toString()).toBe("asset");
  expect(files["Notes/Test.xlsx"]).toBeDefined();
  const restored = await parseSources(
    [{ path: "Luma.zip", bytes: archive }],
    null,
  );
  const sheet = restored.items.find((t) => t.importPath === "Notes/Test.xlsx");
  expect(sheet).toMatchObject({
    kind: "table",
    title: "Test",
    rows: [{ cells: { c0: "Bob", c1: "12" } }],
  });
  expect(restored.assets.some((a) => a.name === "pic.png")).toBe(true);
  expect(restored.warnings).toEqual([]);
  await dialog.getByText("导入", { exact: true }).click();
  const book = new Workbook();
  for (const s of ["Sheet 1", "Sheet 2"])
    book.addWorksheet(s).addRows([["Name"], ["Alice"]]);
  await input.setInputFiles({
    name: "Team.xlsx",
    mimeType: "application/octet-stream",
    buffer: await book.xlsx.writeBuffer(),
  });
  await dialog.getByRole("button", { name: "确认导入 · 3" }).click();
  await dialog.getByText(/撤销上次导入/).click();
  await p.reload();
  await expect(
    p.locator("aside").getByText("Notes", { exact: true }),
  ).toBeVisible();
  await expect(
    p.locator("aside").getByText("Team", { exact: true }),
  ).toHaveCount(0);
});
test("目录和表格附件、非法路径与空工作表", async () => {
  const data = (path: string, s: string) => ({ path, bytes: Buffer.from(s) });
  const plan = await parseSources(
    [
      data("Book/One.md", "![image](a.jpg)"),
      data("Book/Photos.csv", "Photo,Title\na.jpg,One"),
      data("Book/a.jpg", "bytes"),
    ],
    null,
  );
  expect(plan.items).toHaveLength(3);
  expect(plan.assets).toHaveLength(1);
  expect(plan.items[2]).toMatchObject({
    kind: "table",
    fields: [{ type: "attachment" }, { type: "text" }],
  });
  await expect(parseSources([data("../Bad.md", "")], null)).rejects.toThrow();
  const book = new Workbook();
  book.addWorksheet("Empty");
  await expect(
    parseSources(
      [{ path: "Blank.xlsx", bytes: await book.xlsx.writeBuffer() }],
      null,
    ),
  ).rejects.toThrow();
});
