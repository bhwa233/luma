import { test, expect } from "@playwright/test";
import { capturePositions, placeRows } from "../apps/web/src/held-rows";

test("批量跨组和重排保留旧位置，读取新值并排除已删除记录", () => {
  const before = ["a", "b", "c"].map((id) => ({ id, cells: { label: id } }));
  const displayed = before.map(({ id }) => ({ id, __group: "甲" }));
  const after = before.map((row) =>
    row.id === "b" ? row : { id: row.id, cells: { label: row.id + "!" } },
  );
  const held = capturePositions(before, after, displayed, new Map());
  const current = [
    { id: "c", __group: "甲" },
    { id: "b", __group: "甲" },
    { id: "a", __group: "乙" },
  ];
  const placed = placeRows(current, after, held);
  expect(placed.count).toBe(2);
  expect(placed.rows.map((r) => r.id)).toEqual(["a", "b", "c"]);
  expect(placed.rows[0]).toMatchObject({ label: "a!", __group: "甲" });
  expect(
    placeRows(current.slice(0, 2), after.slice(1), held).rows.map((r) => r.id),
  ).not.toContain("a");
});

test("不匹配的新增行保留在末尾，不重复计算因筛选而前移的行", () => {
  const source = ["a", "b", "c"].map((id) => ({ id, cells: { label: id } }));
  const held = capturePositions(
    source.slice(0, 2),
    source,
    [{ id: "b" }],
    new Map(),
  );
  const placed = placeRows([{ id: "b" }], source, held);
  expect(placed.rows.map((r) => r.id)).toEqual(["b", "c"]);
  expect([...placed.hidden]).toEqual(["c"]);
  expect(placed.count).toBe(1);
});
