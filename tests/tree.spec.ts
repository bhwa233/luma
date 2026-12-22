import { test, expect } from "@playwright/test";
test("目录右键重命名、移动、快捷方式与拖动", async ({ page: p }) => {
  await p.goto("/");
  const nav = p.getByRole("navigation", { name: "目录" });
  await nav.getByText("迭代计划", { exact: true }).click({ button: "right" });
  await p.getByRole("menuitem", { name: "重命名" }).click();
  await p.getByLabel("新名称").fill("更新计划");
  await p.getByText("保存", { exact: true }).click();
  await nav.getByText("更新计划", { exact: true }).click({ button: "right" });
  await p.getByRole("menuitem", { name: "移动到" }).click();
  await p.getByRole("dialog").getByText("灵感创作").click();
  await p.getByText("确认移动").click();
  await nav.getByText("更新计划", { exact: true }).click({ button: "right" });
  await p.getByRole("menuitem", { name: "创建快捷方式" }).click();
  await p
    .getByRole("dialog")
    .getByText("创建快捷方式", { exact: true })
    .last()
    .click();
  await expect(nav.getByText("更新计划", { exact: true })).toHaveCount(2);
  await nav.getByText("更新计划", { exact: true }).last().click();
  await expect(p.locator("canvas")).toBeVisible();
  await nav
    .getByText("用户访谈", { exact: true })
    .dragTo(nav.getByText("生活手记", { exact: true }));
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
  await p.reload();
  await nav.getByText("用户访谈", { exact: true }).click();
  await expect(p.locator(".crumb")).toContainText("生活手记");
});
