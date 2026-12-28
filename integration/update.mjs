import { chromium, expect } from "@playwright/test";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { once } from "node:events";
import { extname } from "node:path";

// Serve two releases of the production bundle. Use the actual Workbox lifecycle.
let release = 1;
const server = createServer(async (req, res) => {
  const path = req.url.split("?")[0];
  const file = path === "/" ? "/index.html" : path;
  if (!/^\/(assets\/)?[\w.-]+$/.test(file)) {
    res.writeHead(404).end();
    return;
  }
  try {
    let body = await readFile(
      new URL("../apps/web/dist" + file, import.meta.url),
    );
    if (file === "/sw.js")
      body = String(body).replace(
        /\{[^{}]*"index\.html"[^{}]*\}/,
        JSON.stringify({ url: "index.html", revision: "release-" + release }),
      );
    if (file === "/index.html")
      body = String(body).replace(
        "<head>",
        '<head><meta name="release" content="' + release + '">',
      );
    res
      .writeHead(200, {
        "cache-control": "no-store",
        "content-type":
          {
            ".js": "text/javascript",
            ".css": "text/css",
            ".html": "text/html; charset=utf-8",
            ".svg": "image/svg+xml",
            ".woff2": "font/woff2",
          }[extname(file)] ?? "application/octet-stream",
      })
      .end(body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(0, "127.0.0.1");
await once(server, "listening");
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
try {
  const ctx = await browser.newContext();
  const url = "http://127.0.0.1:" + server.address().port + "/#interview";
  const page = await ctx.newPage(),
    other = await ctx.newPage();
  const apply = page.getByRole("button", { name: "刷新更新" });
  const version = (p) => p.locator("meta[name=release]");
  for (const p of [page, other]) {
    p.setDefaultTimeout(10000);
    await p.goto(url);
    await p.waitForFunction(() => !!navigator.serviceWorker.controller);
    await expect(p.locator(".tiptap")).toBeVisible();
  }
  release = 2;
  await page.evaluate(async () => {
    await (await navigator.serviceWorker.ready).update();
  });
  await expect
    .poll(
      () =>
        page.evaluate(
          async () =>
            (await navigator.serviceWorker.getRegistration())?.waiting?.state,
        ),
      { timeout: 15000 },
    )
    .toBe("installed");
  await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open("luma");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result,
            store = db
              .transaction("resources", "readwrite")
              .objectStore("resources");
          const start = performance.now();
          function hold() {
            store.get("interview").onsuccess = () => {
              resolve();
              if (
                !document.body.dataset.release &&
                performance.now() - start < 5000
              )
                hold();
              else db.close();
            };
          }
          hold();
        };
      }),
  );
  const title = page.getByLabel("标题", { exact: true });
  await title.fill("更新前的修改");
  await page.getByLabel("切换工作区").click();
  await page.getByRole("menuitem", { name: /Luma v/ }).click();
  await expect(apply).toBeDisabled();
  await page.evaluate(() => (document.body.dataset.release = "1"));
  await apply.click();
  await expect(version(page)).toHaveAttribute("content", "2");
  await expect(title).toHaveValue("更新前的修改");
  await expect(version(other)).toHaveAttribute("content", "1");
  await other.reload({ waitUntil: "commit" });
  await expect(version(other)).toHaveAttribute("content", "2");
  console.log("Update notice, save guard, reload and tab isolation confirmed");
} finally {
  await browser.close();
  server.close();
}
