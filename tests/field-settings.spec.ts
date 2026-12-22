import { test, expect } from "@playwright/test";

test("多选默认值随选项改名、重排、删除和新记录保存", async ({ page: p }) => {
  await p.setViewportSize({ width: 1620, height: 900 });
  await p.goto("/#plan");
  const canvas = p.locator(".vgrid canvas");
  const ready = () =>
    expect(p.getByRole("status")).toHaveAttribute("aria-busy", "false");
  const button = (name: string) => p.getByRole("button", { name, exact: true });
  await p.getByLabel("新增字段").click();
  await p.getByLabel("字段名称").fill("职责");
  await p.getByLabel("字段类型").click();
  await p.getByLabel("搜索类型").fill("多选");
  await p.getByRole("option", { name: "多选", exact: true }).click();
  await p.getByLabel("多选选项").fill("开发，设计，测试");
  const trigger = p.getByLabel("默认值", { exact: true });
  await trigger.click();
  await button("开发").click();
  await button("设计").click();
  await button("测试").click();
  await p.keyboard.press("Escape");
  await p.getByLabel("多选选项 2").fill("产品");
  await p.getByLabel("移动选项 2").press("ArrowUp");
  await p.getByLabel("选项颜色 3").click();
  await button("删除选项").click();
  await expect(trigger).toHaveText("默认值产品开发");
  await button("添加字段说明").click();
  await p.getByLabel("字段说明").fill("跨团队协作");
  await button("创建字段").click();
  await ready();
  const x = (await canvas.boundingBox())!.width - 75;
  await canvas.click({ position: { x, y: 15 } });
  await expect(trigger).toHaveText("默认值产品开发");
  await expect(p.getByLabel("字段说明")).toHaveValue("跨团队协作");
  await button("取消").click();
  await button("新增行").click();
  await ready();
  await p.reload();
  await canvas.hover();
  await p.mouse.wheel(1800, 0);
  await expect(p.getByText("9 条记录", { exact: false })).toBeVisible();
  await canvas.click({ position: { x, y: 36 + 8 * 40 + 20 } });
  await expect(button("产品")).toHaveAttribute("aria-pressed", "true");
  await expect(button("开发")).toHaveAttribute("aria-pressed", "true");
});
test("手机底部字段面板能选择日期默认值、切换用途和取消", async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto("/#plan");
  await p.getByLabel("新增字段").click();
  const panel = p.locator(".field-panel");
  await expect(panel).toBeVisible();
  await expect
    .poll(async () => {
      const b = (await panel.boundingBox())!;
      return Math.round(b.y + b.height);
    })
    .toBe(844);
  await p.getByLabel("字段类型").click();
  await p.getByRole("option", { name: "日期", exact: true }).click();
  await p.getByLabel("默认值").click();
  await p.getByRole("button", { name: "今天", exact: true }).click();
  await expect(p.getByLabel("默认值")).toContainText("今天");
  await p.getByLabel("字段类型").click();
  await p.getByRole("option", { name: "数字", exact: true }).click();
  await p.getByLabel("字段用途").click();
  await p.getByRole("option", { name: "自动编号", exact: true }).click();
  await expect(p.getByLabel("默认值")).toHaveCount(0);
  await expect(p.getByText("新记录自动生成编号")).toBeVisible();
  await p.getByRole("button", { name: "取消", exact: true }).click();
  await expect(panel).toBeHidden();
});
