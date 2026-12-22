import { test, expect } from "@playwright/test";
test("两张表按记录 ID 联动，重命名、循环及非法公式", async ({ page }) => {
  await page.goto("/");
  const result = await page.evaluate(async () => {
    const path = "/src/derived.ts";
    const { calculate, validFormula } = await import(path);
    const t = {
      id: "one",
      kind: "table",
      fields: [
        { id: "link", type: "relation", targetTable: "two" },
        { id: "qty", type: "lookup", relation: "link", targetField: "stock" },
        { id: "double", type: "formula", formula: "{qty}*2" },
        { id: "loop", type: "formula", formula: "{loop}+1" },
      ],
      rows: [{ id: "record", cells: { link: '["sku"]' } }],
    };
    const other = {
      id: "two",
      kind: "table",
      fields: [
        { id: "name", type: "text" },
        { id: "stock", type: "number", title: "库存" },
      ],
      rows: [{ id: "sku", cells: { name: "键盘", stock: "3" } }],
    };
    const first = calculate(t, [t, other])[0].cells;
    other.fields[1].title = "余量";
    other.rows[0].cells.stock = "7";
    const second = calculate(t, [t, other])[0].cells;
    return {
      first,
      second,
      raw: t.rows[0].cells,
      valid: [
        "IF(1,2,alert(3))",
        "DATE_DIFF(window.x, TODAY())",
        "{qty} * 2",
      ].map(validFormula),
    };
  });
  expect(result.first).toMatchObject({
    link: "键盘",
    qty: "3",
    double: "6",
    loop: "#CYCLE!",
  });
  expect(result.second.double).toBe("14");
  expect(result.raw).toEqual({ link: '["sku"]' });
  expect(result.valid).toEqual([false, false, true]);
});
