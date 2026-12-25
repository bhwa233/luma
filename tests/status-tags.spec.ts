import { test, expect } from "@playwright/test";
import {
  appendOptions,
  groupAt,
  isStatus,
  type Field,
} from "../packages/contracts/src/index";
import { publicField } from "../apps/worker/src/public-page";

test("状态追加选项和公开投影只带可见项分组", () => {
  const f: Field = {
    id: "phase",
    type: "choice",
    title: "进度",
    options: ["隐藏", "交付"],
    colors: ["#123456", "#aaaaaa"],
    optionIds: ["secret", "shipped"],
    statusGroups: ["doing", "done"],
  };
  const next = appendOptions(f, ["进行中"]);
  expect(groupAt(next, 2)).toBe("doing");
  expect(next.statusGroups).toEqual(["doing", "done", "doing"]);
  expect(publicField(next, ["交付"])).toEqual({
    id: "phase",
    title: "进度",
    type: "choice",
    options: ["交付"],
    colors: ["#aaaaaa"],
    statusGroups: ["done"],
  });
  expect(isStatus({ ...f, statusGroups: false })).toBe(false);
});

for (const colorScheme of ["dark", "light"] as const)
  test(colorScheme + " 状态和单选互转保留原值及配色", async ({ page: p }) => {
    await p.emulateMedia({ colorScheme });
    await p.setViewportSize({ width: 1450, height: 810 });
    await p.goto("/#plan");
    const c = p.locator(".vgrid canvas");
    const click = async (y: number) =>
      c.click({
        position: { x: Math.round((await c.boundingBox())!.width * 0.56), y },
      });
    const selected = p.locator(
      ".choice-entry[aria-selected=true] .option-value",
    );
    const save = async () => {
      await p.getByRole("button", { name: "保存", exact: true }).click();
      await expect(p.getByRole("status")).toHaveAttribute("aria-busy", "false");
      await p.reload();
      await expect(c).toBeVisible();
    };
    const change = async (name: string) => {
      await click(14);
      await p.getByLabel("字段类型").click();
      await p.getByRole("option", { name, exact: true }).click();
    };
    await expect(c).toBeVisible();
    await click(56);
    await expect(selected).toHaveText("P0");
    await expect(selected).toHaveCSS("border-radius", "4px");
    const original = await selected.evaluate((n) =>
      n.style.getPropertyValue("--option-color"),
    );
    await p.keyboard.press("Escape");
    await change("状态");
    await p.getByLabel("状态分组 1").click();
    await p.getByRole("option", { name: "已完成", exact: true }).click();
    await save();
    await click(56);
    await expect(selected).toHaveText("P0");
    await expect(selected).toHaveCSS("border-radius", "999px");
    expect(
      await selected.evaluate((n) =>
        n.style.getPropertyValue("--option-color"),
      ),
    ).toBe(original);
    await expect(
      p.locator(".choice-sheet").getByText("已完成", { exact: true }),
    ).toBeVisible();
    await p.keyboard.press("Escape");
    await change("单选");
    await save();
    await click(56);
    await expect(selected).toHaveText("P0");
    await expect(selected).toHaveCSS("border-radius", "4px");
  });

test("手机新建状态字段预设三个阶段并可设置默认值", async ({ page: p }) => {
  await p.setViewportSize({ width: 375, height: 812 });
  await p.goto("/#plan");
  await p.getByLabel("新增字段").click();
  await p.getByLabel("字段名称").fill("发布阶段");
  await p.getByLabel("字段类型").click();
  await p.getByRole("option", { name: "状态", exact: true }).click();
  for (const [i, value] of ["未开始", "进行中", "已完成"].entries()) {
    await expect(p.getByLabel("状态分组 " + (i + 1))).toContainText(value);
  }
  await p.getByLabel("默认值", { exact: true }).click();
  await p.getByRole("button", { name: "进行中", exact: true }).click();
  await expect(
    p
      .getByLabel("默认值", { exact: true })
      .locator(".option-value[data-status]"),
  ).toHaveText("进行中");
  expect(
    await p
      .locator(".option-row")
      .evaluateAll((rows) => rows.every((r) => r.scrollWidth <= r.clientWidth)),
  ).toBeTruthy();
  await p.getByRole("button", { name: "创建字段", exact: true }).click();
  await expect(p.locator(".field-panel")).toHaveCount(0);
});
