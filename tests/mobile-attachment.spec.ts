import { test, expect } from "@playwright/test";

test.use({
  isMobile: true,
  hasTouch: true,
  viewport: { width: 390, height: 820 },
});

test("手机粘贴文件时上一轮同步刚结束，仍立即上传并在恢复前台后补拉", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "luma-profile",
      JSON.stringify({
        userId: "mobile",
        name: "Test",
        email: "test@example.org",
      }),
    );
  });
  await page.routeWebSocket("**/api/socket", () => {});
  let pulls = 0,
    uploads = 0,
    pushed = false;
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const assets: string[] = [];
  await page.route("**/api/**", async (r) => {
    const req = r.request(),
      path = new URL(req.url()).pathname;
    if (path === "/api/pull" && ++pulls === 1) await gate;
    if (path.startsWith("/api/assets/") && req.method() === "PUT") {
      uploads++;
      assets.push(req.postDataJSON().id);
    }
    if (path === "/api/push" && assets.length)
      pushed = req.postDataJSON().assets.includes(assets[0]);
    await r.fulfill({
      json: { seq: 1, latest: 1, events: [], assets, marks: [] },
    });
  });
  await page.goto("/#intro");
  const editor = page.locator(".tiptap").first();
  await expect(editor).toBeVisible();
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const req = indexedDB.open("luma:personal:mobile");
      req.onsuccess = () => resolve(req.result);
    });
    const tx = db.transaction("control", "readwrite");
    tx.objectStore("control").put("1", "since");
    await new Promise<void>((resolve) => (tx.oncomplete = () => resolve()));
    db.close();
    localStorage.cloud = "mobile";
  });
  await page.reload();
  await expect(editor).toBeVisible();
  await expect.poll(() => pulls).toBe(1);
  await page.evaluate(() =>
    window.addEventListener(
      "luma-sync",
      () => (sessionStorage.pasted = "yes"),
      { once: true },
    ),
  );
  await editor.evaluate((el) => {
    const data = new DataTransfer();
    data.items.add(
      new File(["clipboard"], "mobile.txt", { type: "text/plain" }),
    );
    el.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await page.waitForFunction(() => sessionStorage.pasted === "yes");
  release();
  await expect.poll(() => uploads, { timeout: 4000 }).toBe(1);
  await expect.poll(() => pushed).toBeTruthy();
  await expect(page.locator("header [role=status]").first()).toHaveText(
    "已同步",
  );
  const before = pulls;
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange")),
  );
  await expect.poll(() => pulls).toBeGreaterThan(before);
});
