import { expect, test } from "@playwright/test";
test("最近打开按访问顺序去重，支持只读打开和多维表格，折叠状态跨刷新保留", async ({
  page: p,
}) => {
  await p.goto("/#intro");
  const recent = p.getByRole("region", { name: "最近打开" });
  const heading = recent.getByRole("button", { name: "最近打开" });
  const titles = recent.locator(".recent-link > span");
  const nav = p.getByRole("navigation", { name: "目录" });
  await expect(titles).toHaveText(["产品设计原则"]);
  await p.getByLabel("标题", { exact: true }).fill("产品规范");
  await expect(titles).toHaveText(["产品规范"]);
  await nav.getByText("用户访谈", { exact: true }).click();
  await expect(p.getByLabel("标题", { exact: true })).toHaveValue("用户访谈");
  await expect(titles).toHaveText(["用户访谈", "产品规范"]);
  await nav.getByText("迭代计划", { exact: true }).click();
  await expect(titles).toHaveText(["迭代计划", "用户访谈", "产品规范"]);
  await recent.getByText("用户访谈").click();
  await expect(titles).toHaveText(["用户访谈", "迭代计划", "产品规范"]);
  await recent.getByText("产品规范").click();
  await expect(p.getByLabel("标题", { exact: true })).toHaveValue("产品规范");
  await p.getByLabel("收藏当前页面").click();
  await expect(p.locator("main").getByRole("status")).toHaveAttribute("aria-busy", "false");
  await expect(titles).toHaveText(["产品规范", "用户访谈", "迭代计划"]);
  await heading.click();
  await p.reload();
  await expect(heading).toHaveAttribute("aria-expanded", "false");
  await heading.click();
  await expect(titles).toHaveText(["产品规范", "用户访谈", "迭代计划"]);
  await nav.getByText("用户访谈", { exact: true }).click({ button: "right" });
  await p.getByRole("menuitem", { name: "移到回收站" }).click();
  await expect(titles).toHaveText(["产品规范", "迭代计划"]);
});

test("最近打开只保留五篇，启动预览与加载后的目录一致", async ({ page: p }) => {
  await p.goto("/#intro");
  const titles = p.locator("aside .recent-link > span");
  for (let i = 1; i <= 6; i++) {
    await p.getByRole("button", { name: "新建", exact: true }).click();
    await p.getByLabel("标题", { exact: true }).fill("会议 " + i);
    await expect(titles.first()).toHaveText("会议 " + i);
    await expect(p.getByRole("status")).toHaveAttribute("aria-busy", "false");
  }
  const expected = ["会议 6", "会议 5", "会议 4", "会议 3", "会议 2"];
  await expect(p.locator(".recent-notes button:not(.recent-link)")).toHaveCount(
    1,
  );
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
  await expect(p.locator(".recent-notes button:not(.recent-link)")).toHaveCount(
    1,
  );
});

test("旧访问顺序不伪造时间，跨标签页打开后编辑旧页不置顶", async ({
  page,
  context,
}) => {
  await page.goto("/#/desk");
  await expect(page.locator(".wb")).toBeVisible();
  await page.evaluate(() => {
    localStorage.setItem("board-recent", JSON.stringify(["plan", "intro"]));
  });
  await page.goto("/#intro");
  const section = page.getByRole("region", { name: "最近打开" });
  const titles = section.locator(".recent-link > span");
  await expect(titles).toHaveText(["产品设计原则", "迭代计划"]);
  await expect(section.locator("time")).toHaveCount(1);
  const other = await context.newPage();
  await other.goto("/#interview");
  await expect(titles).toHaveText(["用户访谈", "产品设计原则", "迭代计划"]);
  await page.getByLabel("标题", { exact: true }).fill("改名但不置顶");
  await expect(page.getByRole("status")).toHaveText("已保存到本地");
  await expect(titles).toHaveText(["用户访谈", "改名但不置顶", "迭代计划"]);
});

test("最近打开和侧栏收藏不展开目录，手动定位和搜索仍可展开", async ({
  page,
}) => {
  await page.goto("/#intro");
  const nav = page.getByRole("navigation", { name: "目录" });
  const work = nav.getByTitle("工作项目");
  const recent = page.getByRole("region", { name: "最近打开" });
  const favorites = page.getByRole("region", { name: "收藏列表" });
  const star = favorites.getByTitle("产品设计原则");
  await page.getByLabel("收藏当前页面").click();
  await expect(star).toBeVisible();
  await nav.getByTitle("迭代计划").click();
  await expect(page.locator(".vgrid canvas").first()).toBeVisible();
  await page.getByRole("button", { name: "全部收起", exact: true }).click();
  await star.click();
  await expect(star).toHaveAttribute("aria-current", "page");
  await expect(recent.locator(".recent-link").first()).toHaveAccessibleName(
    "产品设计原则",
  );
  await expect(work).toHaveAttribute("aria-expanded", "false");
  await recent.getByTitle("产品设计原则").click();
  await expect(work).toHaveAttribute("aria-expanded", "false");
  await recent.getByTitle("迭代计划").click();
  await expect(page).toHaveURL(/#plan$/);
  await expect(work).toHaveAttribute("aria-expanded", "false");
  await page.getByLabel("定位当前笔记", { exact: true }).click();
  await expect(nav.getByTitle("迭代计划")).toHaveAttribute(
    "aria-current",
    "page",
  );
  await page.getByRole("button", { name: "全部收起", exact: true }).click();
  await page.keyboard.press("Control+k");
  const search = page.getByRole("combobox", { name: "搜索" });
  await search.fill("产品设计原则");
  await expect(page.getByRole("option", { selected: true })).toContainText(
    "产品设计原则",
  );
  await search.press("Enter");
  await expect(nav.getByTitle("产品设计原则")).toHaveAttribute(
    "aria-current",
    "page",
  );
});

test("侧栏切换笔记时目录选中项在屏幕外也不抢滚动位置", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 340 });
  await page.goto("/#intro");
  const nav = page.getByRole("navigation", { name: "目录" });
  const recent = page.getByRole("region", { name: "最近打开" });
  await nav.getByTitle("用户访谈").click();
  await expect(recent.getByTitle("用户访谈")).toBeVisible();
  const scroll = page.locator(".sidebar-pages");
  await scroll.evaluate((node) => (node.scrollTop = 20));
  await expect(nav.getByTitle("产品设计原则")).not.toBeInViewport();
  await recent.getByTitle("产品设计原则").click();
  await expect(nav.getByTitle("产品设计原则")).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(recent.locator(".recent-link").first()).toHaveAccessibleName(
    "产品设计原则",
  );
  await expect(scroll).toHaveJSProperty("scrollTop", 20);
  await page.keyboard.press("Control+Shift+l");
  await expect(nav.getByTitle("产品设计原则")).toBeInViewport();
});
