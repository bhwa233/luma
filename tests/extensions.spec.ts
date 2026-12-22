import { test, expect } from "@playwright/test";
test("受限链式公式、时区与关联汇总", async ({ page }) => {
  await page.goto("/");
  const results = await page.evaluate(async () => {
    const path = "/src/derived.ts";
    const { evaluate, validFormula, calculate } = await import(path);
    const expressions = [
      'LIST(1,2,3).filter(current>1).map(current*2).join("-")',
      'REGEX_EXTRACT("A23","[0-9]+")',
      'REGEX_REPLACE("a1b2","[0-9]","!")',
      'TIMEZONE("2026-01-01T18:00:00Z","Asia/Shanghai")',
      'DATE_PARSE("2026/02/03","yyyy/MM/dd")',
      'SLICE("👋abc",1,3)',
      "SWITCH(2,1,1/0,2,4,0)",
      'COALESCE("",0,1/0)',
    ];
    const t = {
      id: "a",
      kind: "table",
      fields: [
        { id: "link", type: "relation", targetTable: "b" },
        {
          id: "sum",
          type: "formula",
          formula: 'ROLLUP({link},"amount","sum")',
        },
      ],
      rows: [{ id: "r", cells: { link: '["x","y"]' } }],
    };
    const b = {
      id: "b",
      kind: "table",
      fields: [{ id: "amount", type: "number" }],
      rows: [
        { id: "x", cells: { amount: "2" } },
        { id: "y", cells: { amount: "4" } },
        { id: "z", cells: { amount: "9" } },
      ],
    };
    return [
      expressions.map((x) => validFormula(x) && evaluate(x, () => 0)),
      validFormula('LIST(1).constructor("x")'),
      calculate(t, [b])[0].cells.sum,
    ];
  });
  expect(results).toEqual([
    ["4-6", "23", "a!b!", "2026-01-02T02:00:00", "2026-02-03", "ab", 4, 0],
    false,
    "6",
  ]);
});
test("记录备注、条件格式、列分组与只读视图重载", async ({ page: p }) => {
  await p.goto("/#plan");
  const button = (name: string) => p.getByRole("button", { name, exact: true });
  const saved = () =>
    expect(p.getByRole("status")).toHaveAttribute("aria-busy", "false");
  await p.getByLabel("第 1 行操作").click();
  await p.getByText("打开详情").click();
  await p.getByPlaceholder("添加备注").fill("仅此记录");
  await button("保存备注").click();
  await expect(p.getByText("仅此记录")).toBeVisible();
  await p.keyboard.press("Escape");
  await button("视图样式").click();
  await button("添加规则").click();
  await expect(button("删除规则")).toBeVisible();
  await p.getByPlaceholder("分组名称").fill("概览");
  await p.getByRole("button", { name: "状态", exact: true }).last().click();
  await button("创建列分组").click();
  await button("概览 (1)").click();
  await p.getByRole("switch", { name: "只读视图" }).click();
  await saved();
  await p.reload();
  await expect(button("新增行")).toBeDisabled();
  await button("视图样式").click();
  await p.getByRole("switch", { name: "只读视图" }).click();
  await expect(button("概览 (1)")).toBeVisible();
});

test("图片与 PDF 可切换、搜索和从附件面板打开", async ({
  page: p,
  context,
}) => {
  test.setTimeout(30000);
  const doc = await context.newPage();
  await doc.setContent(
    "<p>Luma page one</p><p style='break-before:page'>Searchable</p>",
  );
  const pdf = await doc.pdf();
  await doc.close();
  await p.goto("/");
  await p.getByRole("button", { name: "新建", exact: true }).click();
  await p.locator(".tiptap").click();
  await p.getByLabel("选择附件").setInputFiles([
    {
      name: "a.png",
      mimeType: "image/png",
      buffer: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
        "base64",
      ),
    },
    { name: "b.pdf", mimeType: "application/pdf", buffer: pdf },
  ]);
  await p.getByRole("link", { name: "a.png" }).click();
  await expect(p.getByRole("dialog").getByRole("img")).toBeVisible();
  await p.keyboard.press("ArrowRight");
  const dialog = p.getByRole("dialog");
  await expect(dialog).toContainText("1 / 2");
  await dialog.getByPlaceholder("搜索 PDF").fill("Searchable");
  await dialog.getByText("查找下一个").click();
  await expect(dialog.locator("canvas")).toBeVisible();
  await expect(dialog.getByTestId("pdf-page")).toHaveText("2 / 2");
  await p.keyboard.press("Escape");
  await p.getByLabel("切换工作区").click();
  await p.getByText("个人设置", { exact: true }).click();
  await p.getByRole("button", { name: "附件管理", exact: true }).click();
  await expect(p.getByRole("button", { name: "b.pdf" })).toBeVisible();
  await p.getByRole("button", { name: "未引用", exact: true }).click();
  await expect(p.getByRole("button", { name: "b.pdf" })).toHaveCount(0);
});
test("评分字段通过详情编辑并恢复", async ({ page: p }) => {
  await p.goto("/#plan");
  await p.getByLabel("新增字段").click();
  await p.getByLabel("字段名称").fill("喜爱度");
  await p.getByLabel("字段类型").click();
  await p.getByRole("option", { name: "数字", exact: true }).click();
  await p.getByLabel("数字格式").click();
  await p.getByRole("option", { name: "评分 · 爱心" }).click();
  await p.getByRole("button", { name: "创建字段" }).click();
  await p.getByLabel("第 1 行操作").click();
  await p.getByText("打开详情").click();
  await p
    .getByRole("dialog")
    .getByText("未填写", { exact: true })
    .last()
    .click();
  await p.getByRole("button", { name: "4", exact: true }).click();
  await expect(p.getByText("♥♥♥♥♡")).toBeVisible();
  await expect(p.getByRole("status", { includeHidden: true })).toHaveAttribute(
    "aria-busy",
    "false",
  );
  await p.reload();
  await p.getByLabel("第 1 行操作").click();
  await p.getByText("打开详情").click();
  await expect(p.getByText("♥♥♥♥♡")).toBeVisible();
});
