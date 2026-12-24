import { test, expect } from "@playwright/test";
import {
  assignOptionColors,
  optionColor,
  optionAllocator,
  type Field,
} from "../packages/contracts/src";
import { appendOption } from "../apps/web/src/optionColors";
test("手工颜色、重复色及历史十色循环保留，按 ID 重命名和重排", () => {
  const old: Field = {
    id: "city",
    type: "choice",
    title: "城市",
    options: Array.from({ length: 23 }, (_, i) => "选项" + i),
    colors: ["#ab1234", "#ab1234"],
  };
  const next = appendOption(old, "武汉");
  expect(next.colors!.slice(0, -1)).toEqual(
    old.options!.map((_, i) => optionColor(old, i)),
  );
  expect(next.colors![12]).toBe("#22a65a");
  const reordered: Field = {
    id: "city",
    type: "choice",
    title: "城市",
    optionIds: [next.optionIds![12], next.optionIds![0]],
    options: ["重命名", "新名"],
  };
  assignOptionColors(reordered, next);
  expect(reordered.colors).toEqual(["#22a65a", "#ab1234"]);
});
test("新选项语义色、独立字段和大分类避重", () => {
  const f: Field = {
    id: "a",
    type: "multi",
    title: "进度",
    options: ["其他", "已打点", "失败", "进行中", "未打点", "P1"],
  };
  assignOptionColors(f);
  expect(f.colors!.slice(1)).toEqual([
    "#22a65a",
    "#ef5350",
    "#3b82f6",
    "#909399",
    "#f59e0b",
  ]);
  const a = optionAllocator("city", []),
    b = optionAllocator("district", []);
  const colors = Array.from({ length: 500 }, (_, i) => a("类别" + i));
  expect(colors[0]).not.toEqual(b("类别0"));
  expect(new Set(colors).size).toBe(500);
  expect(colors.every((c) => /^#[a-f0-9]{6}$/.test(c))).toBe(true);
});
test("CSV 追加选项自动配色，旧选项和新增颜色重载后保留", async ({
  page: p,
}) => {
  await p.goto("/#plan");
  await p.getByLabel("导入导出").click();
  await p
    .getByLabel("导入预览")
    .setInputFiles({
      name: "迭代.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("任务,状态\n检查,失败\n资料,归档"),
    });
  await p.getByRole("button", { name: "导入 · 2 条记录" }).click();
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
  await p.reload();
  const c = p.locator(".vgrid canvas");
  await expect(c).toBeVisible();
  await c.click({
    position: { x: (await c.boundingBox())!.width * 0.42, y: 55 },
  });
  const dot = (name: string) =>
    p
      .getByRole("option", { name, exact: true })
      .locator("span[aria-hidden=true]")
      .first();
  await expect(dot("失败")).toHaveCSS("background-color", "rgb(239, 83, 80)");
  await expect(dot("待处理")).toHaveCSS(
    "background-color",
    "rgb(245, 158, 11)",
  );
  await expect(dot("归档")).toBeVisible();
});
