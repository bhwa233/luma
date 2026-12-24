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
for (const source of ["最近编辑", "目录"] as const) {
  test(
    source + "的笔记拖到折叠文件夹后自动展开并持久化",
    async ({ page: p }) => {
      await p.goto("/#intro");
      const nav = p.getByRole("navigation", { name: "目录" });
      const recent = p.getByRole("region", { name: "最近编辑" });
      const name = "待归档的笔记";
      await p.getByLabel("标题", { exact: true }).fill(name);
      await expect(recent.getByText(name)).toBeVisible();
      const folder = nav.getByRole("button", { name: /生活手记/ }).first();
      if ((await folder.getAttribute("aria-expanded")) === "true")
        await folder.click();
      await expect(folder).toHaveAttribute("aria-expanded", "false");
      await (source === "最近编辑" ? recent : nav)
        .getByText(name, { exact: true })
        .dragTo(
          folder,
          source === "目录" ? { targetPosition: { x: 40, y: 5 } } : {},
        );
      await expect(p.locator(".crumb")).toContainText("生活手记");
      await expect(folder).toHaveAttribute("aria-expanded", "true");
      await expect(p.getByRole("status")).toHaveText("已保存到本地");
      await p.reload();
      await expect(p.locator(".crumb")).toContainText("生活手记");
      await expect(nav.getByText(name, { exact: true })).toHaveCount(1);
      await expect(recent.getByText(name, { exact: true })).toHaveCount(1);
    },
  );
}

test("悬停展开、取消拖动和防止循环嵌套", async ({ page: p }) => {
  await p.emulateMedia({ colorScheme: "dark" });
  await p.goto("/#intro");
  const nav = p.getByRole("navigation", { name: "目录" });
  const folder = nav.getByRole("button", { name: /生活手记/ }).first();
  if ((await folder.getAttribute("aria-expanded")) === "true")
    await folder.click();
  const source = nav.getByText("用户访谈", { exact: true });
  await source.hover();
  await p.mouse.down();
  const box = (await folder.boundingBox())!;
  const x = box.x + 50,
    y = box.y + box.height / 2;
  await p.mouse.move(x, y, { steps: 8 });
  await p.mouse.move(x + 1, y);
  await expect(nav.locator('[data-drop="inside"]')).toContainText("生活手记");
  await expect(folder).toHaveAttribute("aria-expanded", "true");
  await p.mouse.move(x, Math.ceil(box.y) + 1);
  await expect(nav.locator('[data-drop="before"]')).toContainText("生活手记");
  await p.emulateMedia({ colorScheme: "light" });
  await p.mouse.move(x, y);
  await expect(nav.locator('[data-drop="inside"]')).toContainText("生活手记");
  await p.keyboard.press("Escape");
  await p.mouse.up();
  await expect(nav.locator("[data-drop]")).toHaveCount(0);
  await nav.getByText("工作项目", { exact: true }).dragTo(source);
  await expect(source).toBeVisible();
  await source.click();
  await expect(p.locator(".crumb")).toContainText("工作项目");
});
test("拖到目录标题回到根层，拖到行下沿按同级排序", async ({ page: p }) => {
  await p.goto("/#intro");
  const nav = p.getByRole("navigation", { name: "目录" });
  const source = nav.getByText("用户访谈", { exact: true });
  await source.dragTo(p.locator(".rail-directory-head"));
  await expect(nav.locator(".row").filter({ hasText: "用户访谈" })).toHaveCSS(
    "margin-left",
    "0px",
  );
  const work = nav.getByRole("button", { name: /工作项目/ }).first();
  await source.dragTo(work, {
    targetPosition: { x: 35, y: (await work.boundingBox())!.height - 1 },
  });
  const roots = nav.locator('.row[style*="margin-left: 0px"]');
  await expect(roots.nth(1)).toContainText("用户访谈");
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
  await p.reload();
  await expect(roots.nth(1)).toContainText("用户访谈");
});
test("拖入笔记成为子页，刷新后保留层级", async ({ page: p }) => {
  await p.goto("/#intro");
  const nav = p.getByRole("navigation", { name: "目录" });
  await nav
    .getByText("产品设计原则", { exact: true })
    .dragTo(nav.getByText("用户访谈", { exact: true }));
  await expect(p.locator(".crumb")).toContainText("用户访谈");
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
  await p.reload();
  await expect(p.locator(".crumb")).toContainText("用户访谈");
});
