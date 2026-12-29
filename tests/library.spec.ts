import { test, expect } from "@playwright/test";
test("全部笔记共用 Canvas，筛选后打开和返回，收藏批量操作和回收站恢复", async ({
  page: p,
}) => {
  await p.goto("/#/all");
  const list = p.locator(".library");
  await list.getByText("多维表格", { exact: true }).click();
  await list.locator("canvas").click({ position: { x: 65, y: 55 } });
  await expect(p).toHaveURL(/#plan$/);
  await p.goBack();
  await expect(list.getByText("多维表格", { exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await list.getByText("全部", { exact: true }).click();
  await list.getByLabel("全选").click();
  await list.getByRole("button", { name: "收藏", exact: true }).click();
  await p.locator("aside").getByRole("button", { name: "收藏", exact: true }).click();
  await expect(list.getByLabel(/^选择 /)).toHaveCount(3);
  await list.getByLabel("自定义排序").click();
  await list
    .getByLabel("选择 用户访谈")
    .dragTo(list.getByLabel("选择 产品设计原则"));
  await expect(list.getByLabel(/^选择 /).first()).toHaveAccessibleName(
    "选择 用户访谈",
  );
  const favorites = p.getByRole("region", { name: "收藏列表" });
  await expect(favorites.locator(".recent-link").first()).toHaveAccessibleName(
    "用户访谈",
  );
  await p.reload();
  await expect(list.getByLabel(/^选择 /).first()).toHaveAccessibleName(
    "选择 用户访谈",
  );
  await list.getByLabel("全选").click();
  await list.getByLabel("移到回收站").click();
  await p
    .locator("aside")
    .getByRole("button", { name: "回收站", exact: true })
    .click();
  await expect(list.getByLabel(/^选择 /)).toHaveCount(3);
  await list.getByLabel("全选").click();
  await list.getByLabel("恢复", { exact: true }).click();
  await expect(list.getByText("暂无内容")).toBeVisible();
  await p.reload();
  await expect(list.getByText("暂无内容")).toBeVisible();
});
test("表格回收站单项恢复不回滚后续新增行", async ({ page: p }) => {
  await p.goto("/#plan");
  const readRows = () =>
    p.evaluate(
      () =>
        new Promise<string[]>((resolve, reject) => {
          const req = indexedDB.open("luma");
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const db = req.result;
            const row = db
              .transaction("resources")
              .objectStore("resources")
              .get("plan");
            row.onerror = () => {
              db.close();
              reject(row.error);
            };
            row.onsuccess = () => {
              resolve(
                (row.result?.rows ?? []).map((r: { id: string }) => r.id),
              );
              db.close();
            };
          };
        }),
    );
  await expect(p.getByLabel("第 1 行操作")).toBeVisible();
  const original = await readRows();
  await p.getByLabel("第 1 行操作").click();
  await p.getByText("删除行", { exact: true }).click();
  await p.getByLabel("第 1 行操作").click();
  await p.getByText("复制行", { exact: true }).click();
  // Reload after the mutation is durably committed, not while the app is still
  // protecting the optimistic edit as an unsaved draft under a slow executor.
  await expect
    .poll(async () => {
      const rows = await readRows();
      return (
        rows.length === original.length &&
        rows.some((id) => !original.includes(id)) &&
        original.some((id) => !rows.includes(id))
      );
    })
    .toBe(true);
  await p.reload();
  await p.getByLabel("表格回收站").click();
  await p.getByRole("button", { name: "恢复", exact: true }).click();
  await expect(p.getByText("共 9 条记录")).toBeVisible();
  await p.reload();
  await expect(p.getByText("共 9 条记录")).toBeVisible();
});
test("永久删除需确认，取消保留数据，确认后重载仍为空", async ({ page: p }) => {
  await p.goto("/#/all");
  const list = p.locator(".library");
  await list.getByLabel("选择 用户访谈").click();
  await list.getByLabel("移到回收站").click();
  await p
    .locator("aside")
    .getByRole("button", { name: "回收站", exact: true })
    .click();
  await list.getByText("清空回收站").click();
  await expect(p.getByRole("dialog")).toContainText("用户访谈");
  await p.keyboard.press("Escape");
  await list.getByLabel("永久删除 用户访谈").click();
  await p.getByRole("button", { name: "确认永久删除" }).click();
  await expect(list.getByText("暂无内容")).toBeVisible();
  await p.reload();
  await expect(list.getByText("暂无内容")).toBeVisible();
});

test("英文窄屏资源视图保留搜索并使用单列网格", async ({ page: p }) => {
  await p.setViewportSize({ width: 390, height: 780 });
  await p.addInitScript(() => localStorage.setItem("luma-language", "en"));
  await p.goto("/#/all");
  const list = p.locator(".library");
  await expect(list.locator("canvas")).toBeVisible();
  await list.getByRole("button", { name: "Search", exact: true }).click();
  await list.getByPlaceholder("Search").fill("nonexistent-query");
  await expect(list.getByText("Nothing here yet")).toBeVisible();
  await list.getByPlaceholder("Search").fill("");
  await expect(list.getByLabel(/^Select /)).toHaveCount(4);
  expect(await list.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  await list.locator("canvas").click({ position: { x: 64, y: 65 } });
  await expect(p).not.toHaveURL(/#\/all$/);
  await p.goBack();
  await expect(list.locator("canvas")).toBeVisible();
});

test("笔记属性和命名查询视图直接编辑原笔记并保留刷新状态", async ({
  page: p,
}) => {
  await p.goto("/#/all");
  const list = p.locator(".library");
  const manager = list.getByRole("button", { name: "属性管理", exact: true });
  await expect(manager).toBeEnabled({ timeout: 10000 });
  await manager.click();
  await p.getByLabel("属性名称").fill("研究状态");
  await p.getByRole("button", { name: "添加属性", exact: true }).click();
  await expect(p.getByLabel("编辑属性 研究状态")).toBeVisible();
  await p.getByLabel("关闭", { exact: true }).click();
  await list.getByLabel("用户访谈操作").click();
  await p.getByRole("menuitem", { name: "编辑笔记属性" }).click();
  await p.getByLabel("研究状态", { exact: true }).fill("已完成");
  await p.getByRole("button", { name: "保存", exact: true }).click();
  await expect(p.getByRole("dialog")).toHaveCount(0);
  await list.getByRole("button", { name: "搜索", exact: true }).click();
  await list.getByPlaceholder("搜索").fill("已完成");
  await expect(list.getByLabel(/^选择 /)).toHaveCount(1);
  await expect(list.getByLabel("选择 用户访谈")).toBeVisible();
  await list.getByLabel("新建视图", { exact: true }).click();
  await p.getByLabel("视图名称").fill("已完成研究");
  await p.getByRole("button", { name: "保存", exact: true }).click();
  await expect(
    list.getByRole("button", { name: "已完成研究", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await p.reload();
  await list.getByRole("button", { name: "已完成研究", exact: true }).click();
  await expect(list.getByLabel(/^选择 /)).toHaveCount(1);
  await list.getByLabel("用户访谈操作").click();
  await p.getByRole("menuitem", { name: "编辑笔记属性" }).click();
  await p.getByLabel("研究状态", { exact: true }).fill("进行中");
  await p.getByRole("button", { name: "保存", exact: true }).click();
  await expect(list.getByText("暂无内容")).toBeVisible();
  await list.getByRole("button", { name: "默认视图", exact: true }).click();
  // Default view preserves its earlier query. Clear it to check all resources.
  if (await list.getByPlaceholder("搜索").isVisible())
    await list.getByPlaceholder("搜索").fill("");
  await expect(list.getByLabel("选择 用户访谈")).toBeVisible();
  await list.getByLabel("用户访谈操作").click();
  await p.getByRole("menuitem", { name: "编辑笔记属性" }).click();
  await expect(p.getByLabel("研究状态", { exact: true })).toHaveValue("进行中");
  await p.keyboard.press("Escape");
  await p.setViewportSize({ width: 390, height: 780 });
  await list.getByLabel("用户访谈操作").click();
  await p.getByRole("menuitem", { name: "编辑笔记属性" }).click();
  await expect(p.getByRole("dialog")).toBeVisible();
  if (process.env.LUMA_TEST_SCREENSHOTS)
    await p.screenshot({
      path: process.env.LUMA_TEST_SCREENSHOTS + "/mobile-editor.png",
    });
  await p.getByLabel("研究状态", { exact: true }).fill("移动端");
  await p.getByRole("button", { name: "保存", exact: true }).click();
  await expect(p.getByRole("dialog")).toHaveCount(0);
  await p.reload();
  await list.getByLabel("用户访谈操作").click();
  await p.getByRole("menuitem", { name: "编辑笔记属性" }).click();
  await expect(p.getByLabel("研究状态", { exact: true })).toHaveValue("移动端");
});

test("桌面属性单元格浮层、数值与选择型属性和视图维护", async ({ page: p }) => {
  await p.setViewportSize({ width: 1440, height: 900 });
  await p.goto("/#/all");
  const list = p.locator(".library");
  const manager = list.getByRole("button", { name: "属性管理", exact: true });
  await expect(manager).toBeEnabled({ timeout: 12000 });
  await manager.click();
  await p.getByLabel("属性名称").fill("评分");
  await p.getByLabel("属性类型").click();
  await p.getByRole("option", { name: "数字", exact: true }).click();
  await p.getByRole("button", { name: "添加属性", exact: true }).click();
  await expect(p.getByLabel("编辑属性 评分")).toBeVisible();
  await p.getByLabel("关闭", { exact: true }).click();
  const row = await list.getByLabel("选择 用户访谈").boundingBox();
  const canvas = list.locator("canvas");
  const box = await canvas.boundingBox();
  expect(row).toBeTruthy();
  expect(box).toBeTruthy();
  await canvas.click({
    position: { x: 700, y: row!.y + row!.height / 2 - box!.y },
  });
  await expect(p.getByLabel("评分", { exact: true })).toBeVisible();
  if (process.env.LUMA_TEST_SCREENSHOTS)
    await p.screenshot({
      path: process.env.LUMA_TEST_SCREENSHOTS + "/desktop-cell.png",
    });
  await p.getByLabel("评分", { exact: true }).fill("invalid");
  await p.getByRole("button", { name: "保存", exact: true }).click();
  await expect(p.getByRole("alert")).toContainText("属性值无效");
  await p.getByLabel("评分", { exact: true }).fill("4.5");
  await p.getByRole("button", { name: "保存", exact: true }).click();
  await expect(p.getByLabel("评分", { exact: true })).toHaveCount(0);
  await manager.click();
  await p.getByLabel("属性名称").fill("标签");
  await p.getByLabel("属性类型").click();
  await p.getByRole("option", { name: "多选", exact: true }).click();
  await p.getByLabel("属性选项").fill("研究，产品");
  await p.getByRole("button", { name: "添加属性", exact: true }).click();
  await expect(p.getByLabel("编辑属性 标签")).toBeVisible();
  await p.getByLabel("关闭", { exact: true }).click();
  await list.getByLabel("用户访谈操作").click();
  await p.getByRole("menuitem", { name: "编辑笔记属性" }).click();
  await expect(p.getByLabel("评分", { exact: true })).toHaveValue("4.5");
  await p.getByRole("button", { name: "研究", exact: true }).click();
  await p.getByRole("button", { name: "产品", exact: true }).click();
  await p.getByRole("button", { name: "保存", exact: true }).click();
  await list.getByLabel("新建视图", { exact: true }).click();
  await p.getByLabel("视图名称").fill("研究列表");
  await p.getByRole("button", { name: "保存", exact: true }).click();
  await list.getByLabel("研究列表 视图操作").click();
  await p.getByRole("menuitem", { name: "重命名", exact: true }).click();
  await p.getByLabel("视图名称").fill("项目列表");
  await p.getByRole("button", { name: "保存", exact: true }).click();
  await expect(
    list.getByRole("button", { name: "项目列表", exact: true }),
  ).toBeVisible();
  await list.getByLabel("项目列表 视图操作").click();
  await p.getByRole("menuitem", { name: "删除视图", exact: true }).click();
  await p.getByRole("button", { name: "确认删除", exact: true }).click();
  await expect(
    list.getByRole("button", { name: "项目列表", exact: true }),
  ).toHaveCount(0);
  await manager.click();
  await p.getByLabel("删除属性 标签").click();
  await p.getByRole("button", { name: "确认删除", exact: true }).click();
  await expect(p.getByLabel("编辑属性 标签")).toHaveCount(0);
  await p.getByLabel("关闭", { exact: true }).click();
  await list.getByLabel("用户访谈操作").click();
  await p.getByRole("menuitem", { name: "编辑笔记属性" }).click();
  await expect(p.getByLabel("评分", { exact: true })).toHaveValue("4.5");
  await expect(
    p.getByRole("button", { name: "研究", exact: true }),
  ).toHaveCount(0);
});

test("层级标签、原笔记属性、别名检索及画册列表保持同源", async ({
  page: p,
}) => {
  test.setTimeout(120000);
  p.setDefaultTimeout(10000);
  p.setDefaultNavigationTimeout(60000);
  await p.setViewportSize({ width: 1440, height: 900 });
  await p.goto("/#/all");
  const list = p.locator(".library");
  const sidebar = p.locator('aside section[aria-label="标签"]');
  await expect(sidebar.getByLabel("管理标签")).toBeEnabled();
  await sidebar.getByLabel("管理标签").click();
  const dialog = p.getByRole("dialog");
  await dialog.getByLabel("标签名称").fill("阅读");
  await dialog.getByRole("button", { name: "创建标签", exact: true }).click();
  await expect(dialog.getByLabel("编辑标签 阅读")).toBeVisible();
  await expect(dialog.getByLabel("标签名称")).toBeEnabled();
  await dialog.getByLabel("标签名称").fill("产品");
  await dialog.getByLabel("上级标签").click();
  await p.getByRole("option", { name: "阅读", exact: true }).click();
  await dialog.getByRole("button", { name: "创建标签", exact: true }).click();
  await expect(dialog.getByLabel("编辑标签 产品")).toBeVisible();
  await expect(dialog.getByLabel("标签名称")).toBeEnabled();
  await dialog.getByLabel("标签名称").fill("研究");
  await dialog.getByRole("button", { name: "创建标签", exact: true }).click();
  await expect(dialog.getByLabel("编辑标签 研究")).toBeVisible();
  await dialog.getByLabel("关闭标签管理").click();
  await expect(dialog).toHaveCount(0);
  await p.goto("/#intro");
  await expect(p.locator(".tiptap").first()).toBeVisible();
  const original = (await p.locator(".tiptap").first().textContent()) ?? "";
  await p.getByRole("button", { name: "编辑属性", exact: true }).click();
  await dialog.getByLabel("别名", { exact: true }).fill("Unique Product Alias");
  await dialog.getByRole("button", { name: "阅读/产品", exact: true }).click();
  await dialog.getByRole("button", { name: "研究", exact: true }).click();
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(p.locator(".tiptap").first()).toHaveText(original);
  const props = p.getByRole("region", { name: "笔记属性" });
  if (
    (await props
      .getByRole("button", { name: "笔记属性", exact: true })
      .getAttribute("aria-expanded")) === "false"
  )
    await props.getByRole("button", { name: "笔记属性", exact: true }).click();
  await expect(p.getByRole("region", { name: "笔记属性" })).toContainText(
    "Unique Product Alias",
  );
  const persisted = async () =>
    p.evaluate(
      () =>
        new Promise<any>((resolve, reject) => {
          const req = indexedDB.open("luma");
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction(["resources", "directory"]);
            const r = tx.objectStore("resources").get("intro"),
              d = tx.objectStore("directory").get("intro");
            tx.oncomplete = () => {
              db.close();
              resolve({ resource: r.result, directory: d.result });
            };
          };
        }),
    );
  await expect
    .poll(async () => (await persisted()).resource.noteMetadata?.aliases)
    .toEqual(["Unique Product Alias"]);
  const first = await persisted();
  expect(first.resource.pageStyle?.noteProperties).toBeUndefined();
  expect(first.directory.noteMetadata.tagIds).toHaveLength(2);
  await p.keyboard.press("Control+k");
  await p.getByRole("combobox", { name: "搜索" }).fill("Unique Product Alias");
  await expect(p.getByRole("option", { selected: true })).toContainText(
    "产品设计原则",
  );
  await p.keyboard.press("Escape");

  await sidebar.getByRole("button", { name: /阅读.*1/ }).click();
  await expect(list.getByLabel("选择 产品设计原则")).toBeVisible();
  await expect(list.getByLabel(/^选择 /)).toHaveCount(1);
  await list.getByRole("button", { name: "画册", exact: true }).click();
  await expect(list.getByLabel("笔记画册")).toContainText("产品设计原则");
  await expect(list.getByLabel("笔记画册")).toContainText("阅读/产品");
  if (process.env.LUMA_TEST_SCREENSHOTS)
    await p.screenshot({
      path: process.env.LUMA_TEST_SCREENSHOTS + "/base-gallery.png",
    });
  await list.getByRole("button", { name: "列表", exact: true }).click();
  await expect(list.getByLabel("笔记列表")).toContainText(
    "Unique Product Alias",
  );
  await list.getByLabel("新建视图", { exact: true }).click();
  await p.getByLabel("视图名称").fill("我的阅读");
  await p.getByRole("button", { name: "保存", exact: true }).click();
  await sidebar.getByLabel("管理标签").click();
  await dialog.getByLabel("编辑标签 产品").click();
  await dialog.getByLabel("标签名称").fill("产品设计");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(dialog.getByLabel("编辑标签 产品设计")).toBeVisible();
  await dialog.getByLabel("编辑标签 研究").click();
  await dialog.getByRole("button", { name: "合并标签", exact: true }).click();
  await dialog.getByLabel("合并目标").click();
  await p.getByRole("option", { name: "阅读/产品设计", exact: true }).click();
  await dialog.getByRole("button", { name: "确认合并", exact: true }).click();
  await expect(dialog.getByLabel("编辑标签 研究")).toHaveCount(0);
  await dialog.getByLabel("关闭标签管理").click();
  await expect(dialog).toHaveCount(0);
  expect((await persisted()).resource.revision).toBe(first.resource.revision);
  await p.reload();
  await list.getByRole("button", { name: "我的阅读", exact: true }).click();
  await expect(list.getByLabel("笔记列表")).toContainText("阅读/产品设计");
  await expect(list.getByLabel("笔记列表").locator("article")).toHaveCount(1);
  await p.setViewportSize({ width: 390, height: 780 });
  await expect(list.getByLabel("笔记列表")).toBeVisible();
  if (process.env.LUMA_TEST_SCREENSHOTS)
    await p.screenshot({
      path: process.env.LUMA_TEST_SCREENSHOTS + "/base-mobile-list.png",
    });
  await p.goto("/#intro");
  await p.getByRole("button", { name: "编辑属性", exact: true }).click();
  await expect(dialog.getByLabel("别名", { exact: true })).toHaveValue(
    "Unique Product Alias",
  );
  if (process.env.LUMA_TEST_SCREENSHOTS)
    await p.screenshot({
      path: process.env.LUMA_TEST_SCREENSHOTS + "/metadata-mobile.png",
    });
  await p.keyboard.press("Escape");
  await expect(p.locator(".tiptap").first()).toHaveText(original);
});

test("侧栏收藏同步开关、记住折叠状态并打开原页和全部收藏", async ({ page }) => {
  await page.goto("/#intro");
  const favorites = page.getByRole("region", { name: "收藏列表" });
  const star = page.getByLabel("收藏当前页面");
  await expect(star).toBeVisible();
  await expect(favorites).toHaveCount(0);
  await star.click();
  const note = favorites.getByRole("button", { name: "产品设计原则" });
  await expect(note).toHaveAttribute("aria-current", "page");
  await favorites.getByLabel("收起收藏").click();
  await expect(note).toBeHidden();
  await expect(page.locator("main").getByRole("status")).toHaveAttribute(
    "aria-busy",
    "false",
  );
  await page.reload();
  await favorites.getByLabel("展开收藏").click();
  await favorites.getByLabel("查看全部收藏").click();
  await expect(page).toHaveURL(/#\/favorites$/);
  await note.click();
  await expect(page).toHaveURL(/#intro$/);
  await star.click();
  await expect(favorites).toHaveCount(0);
});

test("侧栏收藏拖拽仅修改收藏顺序，全部收藏跟随并跨刷新保留", async ({
  page,
}) => {
  await page.goto("/#/all");
  const list = page.locator(".library");
  await list.getByLabel("全选").click();
  await list.getByRole("button", { name: "收藏", exact: true }).click();
  const section = page.getByRole("region", { name: "收藏列表" });
  const rows = section.locator(".recent-link");
  await expect(rows).toHaveCount(3);
  await expect(page.locator("main").getByRole("status")).toHaveAttribute(
    "aria-busy",
    "false",
  );
  const nav = page.getByRole("navigation", { name: "目录" });
  const before = await nav.innerText();
  const [a, b, c] = await rows.allTextContents();
  async function drag(from: number, to: number) {
    const target = rows.nth(to);
    const rect = (await target.boundingBox())!;
    await rows.nth(from).hover();
    await page.mouse.down();
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2, {
      steps: 8,
    });
    await expect(target).toHaveAttribute(
      "data-drop",
      from < to ? "after" : "before",
    );
    await page.mouse.up();
  }
  await rows.last().hover();
  await page.mouse.down();
  await rows.first().hover({ force: true });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(rows).toHaveText([a, b, c]);
  await drag(2, 0);
  await expect(rows).toHaveText([c, a, b]);
  await expect(page).toHaveURL(/#\/all$/);
  await expect(nav).toHaveText(before, { useInnerText: true });
  await section.getByLabel("查看全部收藏").click();
  await expect(list.getByLabel(/^选择 /).first()).toHaveAccessibleName(
    "选择 " + c,
  );
  await drag(0, 2);
  await expect(rows).toHaveText([a, b, c]);
  await expect(list.getByLabel(/^选择 /).first()).toHaveAccessibleName(
    "选择 " + a,
  );
  await page.reload();
  await expect(rows).toHaveText([a, b, c]);
  await expect(list.getByLabel(/^选择 /).first()).toHaveAccessibleName(
    "选择 " + a,
  );
});
