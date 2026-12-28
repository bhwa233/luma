import { test, expect } from "@playwright/test";
import { createServer, get } from "node:http";
import { once } from "node:events";
import { createRequire } from "node:module";
import { resolve } from "node:path";

// Run the actual worker against a tiny in-memory manifest and the dev app.
// No release assets or production account are involved.
test("PWA 下载进度、安装失败、重试和跨标签页激活", async ({
  browser,
  baseURL,
}) => {
  test.skip(!baseURL?.startsWith("http://localhost:"), "local Vite only");
  test.setTimeout(100000);
  const { build } = createRequire(resolve("apps/web/package.json"))("esbuild");
  const worker = (
    await build({
      entryPoints: ["apps/web/src/sw.js"],
      bundle: true,
      write: false,
      format: "iife",
      define: { "process.env.NODE_ENV": '"development"' },
    })
  ).outputFiles[0].text;
  let version = 1,
    fail = false,
    attempts = 0,
    active = 0,
    peak = 0;
  const upstream = new URL(baseURL!);
  try {
    await fetch(upstream);
  } catch {
    upstream.hostname = "[::1]";
  }
  let stale = false,
    shells = 0;
  const server = createServer(async (req, res) => {
    const url = req.url!.split("?")[0];
    res.setHeader("Cache-Control", "no-store");
    if (url === "/sw.js") {
      const entries = [
        "index.html",
        ...Array.from({ length: 12 }, (_, i) => "chunk" + i + ".js"),
      ].map((url) => ({ url, revision: String(version) }));
      res.setHeader("Content-Type", "text/javascript");
      res.end(worker.replace("self.__WB_MANIFEST", JSON.stringify(entries)));
    } else if (url.startsWith("/chunk")) {
      peak = Math.max(peak, ++active);
      await new Promise((r) => setTimeout(r, url === "/chunk11.js" ? 500 : 45));
      active--;
      if (url === "/chunk11.js" && fail) {
        attempts++;
        if (attempts % 2) res.writeHead(503).end();
        else
          res
            .writeHead(200, { "Content-Type": "text/html" })
            .end("<html></html>");
      } else
        res
          .writeHead(200, { "Content-Type": "text/javascript" })
          .end("/* test */");
    } else if (url === "/" || url === "/index.html") {
      if (url === "/index.html" && !fail && version === 3) {
        shells++;
        if (stale) {
          stale = false;
          res
            .writeHead(200, { "Content-Type": "text/html" })
            .end('<script src="/assets/previous.js"></script>');
          return;
        }
      }
      const html = await (await fetch(upstream)).text();
      res.setHeader("Content-Type", "text/html;charset=utf-8");
      res.end(
        html.replace(
          "<head>",
          '<head><meta name="release" content="' + version + '">',
        ),
      );
    } else {
      get(new URL(req.url!, upstream), (response) => {
        res.writeHead(response.statusCode!, response.headers);
        response.pipe(res);
      }).on("error", () => res.writeHead(502).end());
    }
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw Error();
  const ctx = await browser.newContext();
  try {
    const page = await ctx.newPage();
    const host = "http://127.0.0.1:" + address.port;
    await page.goto(host);
    await page.evaluate(async () => {
      await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
    });
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    const other = await ctx.newPage();
    await other.goto(host);
    await expect(other.getByLabel("切换工作区")).toBeVisible({
      timeout: 10000,
    });
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThanOrEqual(6);
    await page.getByLabel("切换工作区").click();
    await page.getByRole("menuitem", { name: /Luma v/ }).click();
    version = 2;
    fail = true;
    const check = page.getByRole("button", { name: "检查更新" });
    await check.click();
    await expect(page.getByText(/正在准备更新.*%/)).toBeVisible({
      timeout: 12000,
    });
    await expect(page.getByText(/更新安装失败/)).toBeVisible({
      timeout: 12000,
    });
    expect(attempts).toBeGreaterThanOrEqual(2);
    fail = false;
    await other.goto(host + "/#intro");
    const pendingNote = other.locator(".tiptap").first();
    await expect(pendingNote).toBeVisible();
    await pendingNote.click();
    await other.keyboard.press("End");
    await other.keyboard.insertText("PWA synthetic local edit before refresh");
    await expect(pendingNote).toContainText(
      "PWA synthetic local edit before refresh",
    );
    version = 3;
    stale = true;
    await check.click();
    await page
      .getByRole("button", { name: "刷新更新", exact: true })
      .click({ timeout: 12000 });
    expect(shells).toBeGreaterThanOrEqual(2);
    const release = "meta[name=release]";
    await expect(page.locator(release)).toHaveAttribute("content", "3", {
      timeout: 12000,
    });
    await expect(other.locator(release)).toHaveAttribute("content", "1");
    // Simulate a long pause with the caret still in the original editor.
    const idle = () =>
      other.evaluate(() => {
        const now = Date.now;
        Date.now = () => now() + 31000;
      });
    await idle();
    await other.waitForTimeout(1300);
    await expect(other.locator(release)).toHaveAttribute("content", "1");
    await pendingNote.blur();
    await expect(other.locator(release)).toHaveAttribute("content", "3");
    await expect(other.locator(".tiptap").first()).toContainText(
      "PWA synthetic local edit before refresh",
    );

    await expect(other.getByLabel("切换工作区")).toBeVisible();
    await expect(page.getByLabel("切换工作区")).toBeVisible();
    const install = async () => {
      version++;
      await page.evaluate(async () => {
        await (await navigator.serviceWorker.ready).update();
      });
      await expect
        .poll(
          () =>
            page.evaluate(
              async () =>
                (await navigator.serviceWorker.getRegistration())?.waiting
                  ?.state,
            ),
          { timeout: 15000 },
        )
        .toBe("installed");
    };
    await install();
    await expect(page.getByText("发现新版本，点击刷新")).toHaveCount(0);
    await page.reload({ waitUntil: "commit" });
    await expect(page.locator(release)).toHaveAttribute("content", "4", {
      timeout: 10000,
    });
    await expect(page.getByLabel("切换工作区")).toBeVisible();
    await install();
    const fresh = await ctx.newPage();
    await fresh.goto(host + "/#intro", { waitUntil: "commit" });
    await expect(fresh.locator(release)).toHaveAttribute("content", "5", {
      timeout: 10000,
    });
    await expect(fresh.getByLabel("切换工作区")).toBeVisible();

    await fresh.evaluate(() => {
      const read = FileReader.prototype.readAsDataURL;
      FileReader.prototype.readAsDataURL = function (blob) {
        window.addEventListener("test-release", () => read.call(this, blob), {
          once: true,
        });
        document.body.dataset.holding = "yes";
      };
    });
    await fresh.getByLabel("选择附件").setInputFiles({
      name: "hold.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("test"),
    });
    await fresh.waitForFunction(() => document.body.dataset.holding);
    await install();
    const simulateIdle = () =>
      fresh.evaluate(() => {
        (document.activeElement as HTMLElement)?.blur();
        const now = Date.now;
        Date.now = () => now() + 31000;
      });
    await simulateIdle();
    await fresh.waitForTimeout(1500);
    await expect(fresh.locator(release)).toHaveAttribute("content", "5");
    await fresh.evaluate(() => window.dispatchEvent(new Event("test-release")));
    await expect(fresh.getByText("hold.txt")).toBeVisible();
    await simulateIdle();
    await expect(fresh.locator(release)).toHaveAttribute("content", "6", {
      timeout: 10000,
    });
    await expect(fresh.getByText("hold.txt")).toBeVisible();
  } finally {
    await ctx.close();
    server.closeAllConnections();
    server.close();
  }
});
