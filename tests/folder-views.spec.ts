import { test, expect as check, type Page } from "@playwright/test";
import { mapId } from "../packages/contracts/src/index";
const expect = check.configure({ timeout: 15000 });
test.setTimeout(90000);
async function stored(p: Page, folder: string | null) {
  return p.evaluate(
    (id) =>
      new Promise<any>((resolve, reject) => {
        const req = indexedDB.open("luma");
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const r = db
            .transaction("resources")
            .objectStore("resources")
            .get(id);
          r.onsuccess = () => {
            resolve(r.result ?? null);
            db.close();
          };
        };
      }),
    mapId(folder),
  );
}
test("文件夹三视图、子白板和移动端导航", async ({ page: p }) => {
  await p.setViewportSize({ width: 1440, height: 900 });
  await p.goto("/#intro");
  const tree = p.getByRole("navigation", { name: "目录" });
  const work = tree.getByTitle("工作项目", { exact: true });
  await work.click();
  await expect(p.locator(".folder-items.list strong")).toHaveText(["Luma"]);
  await p.locator(".folder-tabs").getByText("卡片").click();
  await p.locator(".folder-items button").first().click();
  await expect(p.locator(".folder-items.list strong")).toHaveCount(3);
  await p.locator(".folder-tabs").getByText("卡片").click();
  await p.reload();
  await expect(p.locator(".folder-items.cards strong")).toHaveCount(3);
  await work.hover();
  await tree.getByRole("button", { name: "工作项目 在白板中打开" }).click();
  await expect(p.locator(".note-map-card")).toHaveCount(2);
  expect(await stored(p, "work")).toBeNull();
  const luma = p.locator('[data-resource-id="luma"]');
  await expect(luma).toBeVisible();
  const box = (await luma.boundingBox())!;
  await p.mouse.dblclick(box.x + 30, box.y + 20);
  await expect(p).toHaveURL(/folder\/luma\/board/);
  await expect(p.locator(".note-map-card")).toHaveCount(4);
  await p.locator(".breadcrumb-path").getByText("工作项目").click();
  await expect(p).toHaveURL(/folder\/work\/board/);
  await p.setViewportSize({ width: 390, height: 844 });
  await p.emulateMedia({ colorScheme: "dark" });
  await p.reload();
  await expect(p.locator(".excalidraw.theme--dark")).toBeVisible();
  await p.locator(".folder-tabs").getByText("卡片").click();
  await p.locator(".folder-more").click();
  await p.getByRole("menuitem", { name: "在白板中打开" }).click();
  await expect(p.locator(".note-map-card")).toHaveCount(2);
  expect(
    await p.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});
test("白板首次事务失败后可重试，独立版本不串到其他文件夹", async ({
  page: p,
}) => {
  await p.goto("/#/folder/work/board");
  await expect(p.locator(".note-map-card")).toHaveCount(2);
  await p.evaluate(() => {
    const original = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (...args) {
      if (
        args[1] === "readwrite" &&
        Array.isArray(args[0]) &&
        args[0].includes("history")
      ) {
        IDBDatabase.prototype.transaction = original;
        throw new DOMException("test quota", "QuotaExceededError");
      }
      return original.apply(this, args);
    };
  });
  await p.getByLabel("定位节点…").fill("Luma");
  await p.getByRole("option", { name: "Luma", exact: true }).click();
  await p
    .getByRole("button", { name: "展开分支", exact: true })
    .first()
    .click();
  await p.getByText("笔记地图未保存，请重试").click();
  await expect.poll(async () => (await stored(p, "work"))?.revision).toBe(0);
  expect(await stored(p, null)).toBeNull();
  expect(await stored(p, "luma")).toBeNull();
  await p.reload();
  await expect(p.locator(".note-map-card")).toHaveCount(5);
});
test("超限文本暂停编辑，刷新仍可导出并回退", async ({ page: p }) => {
  await p.setViewportSize({ width: 1440, height: 900 });
  await p.goto("/#/folder/ideas/board");
  await expect(p.locator(".note-map-card")).toHaveCount(1);
  await p.mouse.click(1200, 660);
  await p.keyboard.press("t");
  await p.mouse.click(1150, 600);
  await expect(p.locator(".excalidraw-wysiwyg")).toBeVisible();
  // Wait longer than the 500 ms write debounce before typing: opening an
  // empty text editor is not a scene change and must not create a resource.
  await p.waitForTimeout(750);
  expect(await stored(p, "ideas")).toBeNull();
  await p.keyboard.insertText("x".repeat(20001));
  await p.keyboard.press("Escape");
  await expect(p.getByText("笔记地图超过保存容量")).toBeVisible();
  await p.reload();
  const dl = p.waitForEvent("download");
  await p.getByText("导出草稿").click();
  const file = await dl;
  const raw = JSON.parse(
    await (
      await import("node:fs/promises")
    ).readFile(await file.path(), "utf8"),
  );
  expect(raw.annotations[0].text.length).toBeGreaterThan(20000);
  p.once("dialog", (d) => d.accept());
  await p.getByText("回退超限内容").click();
  await expect(p.getByText("导出草稿")).toHaveCount(0);
  expect(await stored(p, "ideas")).toBeNull();
});

test("侧栏双击文件夹名称展开，重复双击保持展开，箭头仍可收起", async ({ page }) => {
  await page.goto("/");
  const tree = page.getByRole("navigation", { name: "目录" });
  const work = tree.getByTitle("工作项目", { exact: true });
  const child = tree.getByTitle("Luma", { exact: true });
  const collapse = tree.getByRole("button", { name: "收起工作项目", exact: true });
  await collapse.click();
  await work.click();
  await expect(child).toHaveCount(0);
  await work.dblclick();
  await expect(child).toBeVisible();
  await work.dblclick();
  await expect(work).toHaveAttribute("aria-expanded", "true");
  await collapse.click();
  await expect(child).toHaveCount(0);
});
