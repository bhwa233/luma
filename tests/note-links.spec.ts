import { test, expect } from "@playwright/test";

test("笔记链接浮层、原文反链、未链接提及与局部地图", async ({ page }) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#intro");
  const editor = page.locator(".tiptap").first();
  await expect(editor).toBeVisible();
  await editor.press("Control+End");
  await editor.press("Enter");
  await page.keyboard.insertText("[[用户");
  const picker = page.getByTestId("wiki-picker");
  await expect(picker).toBeVisible();
  if (process.env.LUMA_V2_CAPTURE)
    await page.screenshot({ path: "/tmp/luma-v2-desktop-picker.png" });
  await expect(picker.getByRole("option", { name: /用户访谈/ })).toBeVisible();
  await picker.getByRole("option", { name: /用户访谈/ }).click();
  const link = editor.locator("a[data-luma-note-link]");
  await expect(link).toHaveText("用户访谈");
  await expect(link).toHaveAttribute("data-luma-note-link", "interview");
  await expect(
    page.getByRole("status", { includeHidden: true }),
  ).toHaveAttribute("aria-busy", "false");
  await page.reload();
  await expect(page.locator(".tiptap a[data-luma-note-link]")).toHaveAttribute(
    "data-luma-note-link",
    "interview",
  );
  await page.locator(".tiptap a[data-luma-note-link]").click();
  await expect(page).toHaveURL(/#interview/);
  const targetEditor = page.locator(".tiptap").first();
  await targetEditor.click();
  await page.keyboard.insertText("用户访谈目标正文块");
  await expect(targetEditor).toContainText("用户访谈目标正文块");
  await expect(
    page.getByRole("status", { includeHidden: true }),
  ).toHaveAttribute("aria-busy", "false");
  await page.getByRole("button", { name: "笔记关系", exact: true }).click();
  const panel = page.getByRole("region", { name: "笔记关系" });
  await expect(panel.getByRole("tab", { name: /反链/ })).toContainText("2");
  await expect(
    panel.getByRole("button", { name: /产品设计原则/ }),
  ).toBeVisible();
  if (process.env.LUMA_V2_CAPTURE)
    await page.screenshot({ path: "/tmp/luma-v2-desktop-backlinks.png" });
  await panel.getByRole("button", { name: /产品设计原则/ }).click();
  await expect(page).toHaveURL(/#intro\/block\//);
  const editor2 = page.locator(".tiptap").first();
  await editor2.press("Control+End");
  await editor2.press("Enter");
  await page.keyboard.insertText("[[用户");
  await picker.getByRole("button", { name: /选择内容块.*用户访谈/ }).click();
  await expect(
    picker.getByRole("listbox", { name: "选择内容块" }),
  ).toBeVisible();
  await picker.getByRole("option").first().click();
  await expect(editor2.locator("a[data-luma-note-block]")).toHaveCount(1);
  await expect(
    page.getByRole("status", { includeHidden: true }),
  ).toHaveAttribute("aria-busy", "false");
  await page.getByRole("button", { name: "笔记关系", exact: true }).click();
  await panel.getByRole("button", { name: "局部关系图" }).click();
  await expect(page).toHaveURL(/#\/note-map\/relationships\/intro/);
  const graph = page.getByLabel("局部关系图", { exact: true });
  await expect(graph.locator("[data-note-relation-id=intro]")).toBeVisible();
  await expect(
    graph.locator("[data-note-relation-id=interview]"),
  ).toBeVisible();
  if (process.env.LUMA_V2_CAPTURE)
    await page.screenshot({ path: "/tmp/luma-v2-desktop-map.png" });
  await graph.getByRole("button", { name: "添加手工关联" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "选择目标笔记" }).fill("用户访谈");
  await page
    .getByRole("option", { name: /用户访谈/ })
    .click({ timeout: 10000 });
  await dialog.getByRole("button", { name: "确认添加" }).click();
  await expect(dialog).toHaveCount(0);
  await graph.getByRole("button", { name: /选择手工关联/ }).click();
  await graph.getByRole("button", { name: "移除手工关联" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "确认移除" })
    .click();
  await expect(graph.getByRole("button", { name: /选择手工关联/ })).toHaveCount(
    0,
  );
});

test("390px手机链接浮层和局部地图保持可操作", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto("/#intro");
  const editor = page.locator(".tiptap").first();
  await editor.press("Control+End");
  await editor.press("Enter");
  await page.keyboard.insertText("[[用户");
  const picker = page.getByTestId("wiki-picker");
  await expect(picker).toBeVisible();
  if (process.env.LUMA_V2_CAPTURE)
    await page.screenshot({ path: "/tmp/luma-v2-mobile-picker.png" });
  const box = await picker.boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(391);
  await picker.getByRole("option", { name: /用户访谈/ }).click();
  await expect(editor.locator("a[data-luma-note-link]")).toBeVisible();
  await page.getByRole("button", { name: "笔记关系", exact: true }).click();
  await page.getByRole("button", { name: "局部关系图" }).click();
  await expect(page.getByLabel("局部关系图", { exact: true })).toBeVisible();
  await expect(
    page
      .getByRole("combobox", { name: "关系来源" })
      .locator("[data-slot=select-value]"),
  ).toBeVisible();
  await expect(page.getByRole("combobox", { name: "关系来源" })).toContainText(
    "全部来源",
  );
  await expect(
    page.getByRole("combobox", { name: "关系标签筛选" }),
  ).toContainText("全部标签");
  await page.getByRole("button", { name: "两跳" }).click();
  if (process.env.LUMA_V2_CAPTURE)
    await page.screenshot({ path: "/tmp/luma-v2-mobile-map.png" });
  await expect(page.getByRole("button", { name: "两跳" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("Note Base 关联笔记范围与命名视图同源重载", async ({ page }) => {
  test.setTimeout(120000);
  await page.goto("/#intro");
  const editor = page.locator(".tiptap").first();
  await editor.press("Control+End");
  await editor.press("Enter");
  await page.keyboard.insertText("[[用户");
  await page
    .getByTestId("wiki-picker")
    .getByRole("option", { name: /用户访谈/ })
    .click();
  await expect(editor.locator("a[data-luma-note-link]")).toBeVisible();
  await expect
    .poll(async () =>
      page.evaluate(
        () =>
          new Promise<boolean>((resolve, reject) => {
            const req = indexedDB.open("luma");
            req.onerror = () => reject(req.error);
            req.onsuccess = () => {
              const db = req.result,
                tx = db.transaction("resources"),
                q = tx.objectStore("resources").get("intro");
              tx.oncomplete = () => {
                db.close();
                resolve(JSON.stringify(q.result?.doc).includes("noteLink"));
              };
            };
          }),
      ),
    )
    .toBe(true);
  await page.goto("/#/all");
  const library = page.locator(".library");
  await library.getByRole("button", { name: /标签范围/ }).click();
  await page.getByRole("combobox", { name: "关联笔记", exact: true }).click();
  await page.getByRole("option", { name: /用户访谈/ }).click();
  await page.keyboard.press("Escape");
  await expect(library.getByLabel("选择 产品设计原则")).toBeVisible();
  await expect(library.getByLabel(/^选择 /)).toHaveCount(1);
  await library.getByLabel("新建视图", { exact: true }).click();
  await page.getByLabel("视图名称").fill("关联视图");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect
    .poll(async () =>
      page.evaluate(
        () =>
          new Promise<boolean>((resolve, reject) => {
            const req = indexedDB.open("luma");
            req.onerror = () => reject(req.error);
            req.onsuccess = () => {
              const db = req.result,
                tx = db.transaction("resources"),
                q = tx.objectStore("resources").get("luma-default-board");
              tx.oncomplete = () => {
                db.close();
                resolve(
                  !!q.result?.noteLibraryConfig?.views?.some(
                    (v: any) =>
                      v.title === "关联视图" && v.linkedTo === "interview",
                  ),
                );
              };
            };
          }),
      ),
    )
    .toBe(true);
  await page.reload();
  await library.getByRole("button", { name: "关联视图", exact: true }).click();
  await expect(library.getByLabel("选择 产品设计原则")).toBeVisible();
  await expect(library.getByLabel(/^选择 /)).toHaveCount(1);
});
