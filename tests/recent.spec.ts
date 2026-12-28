import { expect, test } from "@playwright/test";
test("最近编辑只列笔记，按正文和标题变更排序，折叠状态跨刷新保留", async ({
  page: p,
}) => {
  await p.goto("/#intro");
  const recent = p.getByRole("region", { name: "最近编辑" });
  const heading = recent.getByRole("button", { name: "最近编辑" });
  const titles = recent.locator(".recent-link > span");
  const nav = p.getByRole("navigation", { name: "目录" });
  await expect(recent).toContainText("暂无编辑记录");
  await p.getByLabel("标题", { exact: true }).fill("产品规范");
  await expect(titles).toHaveText(["产品规范"]);
  await nav.getByText("用户访谈", { exact: true }).click();
  await expect(p.getByLabel("标题", { exact: true })).toHaveValue("用户访谈");
  await p.locator(".tiptap").first().click();
  await p.keyboard.type("Update");
  await expect(titles).toHaveText(["用户访谈", "产品规范"]);
  await recent.getByText("产品规范").click();
  await expect(p.getByLabel("标题", { exact: true })).toHaveValue("产品规范");
  await p.getByLabel("收藏当前页面").click();
  await expect(p.getByRole("status")).toHaveAttribute("aria-busy", "false");
  await expect(titles).toHaveText(["用户访谈", "产品规范"]);
  await heading.click();
  await p.reload();
  await expect(heading).toHaveAttribute("aria-expanded", "false");
  await heading.click();
  await expect(titles).toHaveText(["用户访谈", "产品规范"]);
  await nav.getByText("用户访谈", { exact: true }).click({ button: "right" });
  await p.getByRole("menuitem", { name: "移到回收站" }).click();
  await expect(titles).toHaveText(["产品规范"]);
});

test("最近编辑只保留五篇，启动预览与加载后的目录一致", async ({ page: p }) => {
  await p.goto("/#intro");
  const titles = p.locator("aside .recent-link > span");
  for (let i = 1; i <= 6; i++) {
    await p.getByRole("button", { name: "新建", exact: true }).click();
    await p.getByLabel("标题", { exact: true }).fill("会议 " + i);
    await expect(titles.first()).toHaveText("会议 " + i);
    await expect(p.getByRole("status")).toHaveAttribute("aria-busy", "false");
  }
  const expected = ["会议 6", "会议 5", "会议 4", "会议 3", "会议 2"];
  await expect(p.locator(".recent-notes button:not(.recent-link)")).toHaveCount(1);
  await expect(titles).toHaveText(expected);
  let resume!: () => void;
  const gate = new Promise<void>((resolve) => {
    resume = resolve;
  });
  await p.route("**/src/main.tsx*", async (route) => {
    await gate;
    await route.continue();
  });
  await p.reload({ waitUntil: "commit" });
  try {
    await expect(p.locator(".boot-tree .recent-link")).toHaveText(expected);
  } finally {
    resume();
  }
  await expect(titles).toHaveText(expected);
  await titles.last().click();
  await p.getByLabel("标题", { exact: true }).fill("会议纪要");
  await expect(titles).toHaveText(["会议纪要", ...expected.slice(0, 4)]);
  await p.setViewportSize({ width: 390, height: 844 });
  await p.getByLabel("展开目录").click();
  await expect(titles).toHaveText(["会议纪要", ...expected.slice(0, 4)]);
  await expect(p.locator(".recent-notes button:not(.recent-link)")).toHaveCount(1);
});
