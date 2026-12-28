import { test, expect } from "@playwright/test";
test("提醒保存、稍后提醒、已读与归档", async ({ page: p }) => {
  await p.goto("/#interview");
  await p.locator("aside").getByText("收件箱").click();
  const main = p.locator("main");
  await main.getByText("新建提醒").click();
  const dialog = p.getByRole("dialog");
  await dialog.getByPlaceholder("提醒内容").fill("整理采访");
  await dialog.getByLabel("提醒时间").fill("2021-01-01T10:30");
  await dialog.getByText("保存", { exact: true }).click();
  await expect(main.getByText("整理采访")).toBeVisible();
  await main.getByText("全部已读").click();
  await expect(main.getByText("整理采访")).toHaveCount(0);
  await main.getByText("全部", { exact: true }).click();
  await main.getByTitle("归档", { exact: true }).click();
  await expect(main.getByText("整理采访")).toHaveCount(0);
  await p.reload();
  await main.getByText("已归档").click();
  await main.getByTitle("一小时后提醒").click();
  await main.getByText("待提醒").click();
  await main.getByText("整理采访").click();
  await expect(p).toHaveURL(/#interview$/);
});
test("表单设置与预览", async ({ page: p }) => {
  await p.goto("/#plan");
  await p.getByRole("button", { name: "新建视图", exact: true }).click();
  await p.getByLabel("视图名称").fill("报名");
  await p.getByLabel("视图布局").click();
  await p.getByRole("option", { name: "表单", exact: true }).click();
  await p.getByText("创建视图", { exact: true }).click();
  await p.getByText("表单设置", { exact: true }).click();
  const dialog = p.getByRole("dialog");
  await dialog.getByLabel("任务必填").click();
  await dialog.getByPlaceholder("成功提示").fill("已收到");
  await p.keyboard.press("Escape");
  await expect(p.getByText("放弃未保存的更改？")).toBeVisible();
  if (process.env.UX_SHOTS) await p.screenshot({ path: "/tmp/discard.png" });
  await p.getByText("继续编辑", { exact: true }).click();
  await expect(dialog.getByPlaceholder("成功提示")).toHaveValue("已收到");
  await dialog.getByText("保存", { exact: true }).click();
  await dialog.getByText("预览表单").click();
  await expect(dialog.getByLabel("任务", { exact: true })).toHaveAttribute(
    "required",
    "",
  );
  await dialog.getByLabel("任务", { exact: true }).fill("Test");
  await dialog.locator('button[type="submit"]').click();
  await expect(dialog.getByText("已收到")).toBeVisible();
});

test("新建提醒在桌面和窄屏纵排，关联记录和保存按钮均在弹窗内", async ({
  page: p,
}) => {
  await p.goto("/#intro");
  const longTitle = "项目进度与本周待办事项".repeat(6);
  await p.getByLabel("标题", { exact: true }).fill(longTitle);
  await expect(p.getByRole("status")).toHaveAttribute("aria-busy", "false");
  await p.locator("aside").getByText("收件箱", { exact: true }).click();
  await p.getByText("新建提醒", { exact: true }).click();
  const dialog = p.getByRole("dialog");
  await dialog.getByLabel("来源", { exact: true }).click();
  await p.getByRole("option", { name: longTitle }).click();
  await expect(dialog.getByLabel("关联记录")).toHaveCount(0);
  expect(
    await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBeTruthy();
  await dialog.getByLabel("来源", { exact: true }).click();
  await p.getByRole("option", { name: "迭代计划" }).first().click();
  await expect(dialog.getByLabel("关联记录")).toBeVisible();
  for (const width of [1382, 375, 320]) {
    await p.setViewportSize({ width, height: 620 });
    const layout = await dialog.evaluate((el) => {
      const fields = Array.from(
        el.querySelectorAll<HTMLElement>(
          "form input:not([type=hidden]), form button",
        ),
      );
      return {
        fits:
          el.scrollWidth <= el.clientWidth &&
          el.getBoundingClientRect().width <= innerWidth,
        rows:
          fields.length === 5 &&
          fields.every(
            (f, i) =>
              !i ||
              f.getBoundingClientRect().top >=
                fields[i - 1].getBoundingClientRect().bottom,
          ),
        usable: fields.every((f) => f.offsetWidth >= 200),
      };
    });
    expect(layout).toEqual({ fits: true, rows: true, usable: true });
  }
  await dialog.getByPlaceholder("提醒内容").fill("跟进迭代");
  await dialog.getByLabel("提醒时间").fill("2021-01-01T10:30");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(p.locator("main").getByText("跟进迭代")).toBeVisible();
});
