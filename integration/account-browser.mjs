import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
const {
  LUMA_TEST_URL: local,
  LUMA_TEST_KEY: password,
  LUMA_TEST_STATE: state,
} = process.env;
if (!local?.startsWith("http://127.0.0.1:") || !state)
  throw Error("local only");
const base = local.replace("127.0.0.1", "localhost");
import { createRequire } from "node:module";
import { resolve } from "node:path";
const root = resolve("apps/account");
const { createServer } = await import(
  createRequire(root + "/package.json").resolve("vite")
);
const vite = await createServer({
  root,
  cacheDir: state + "/vite",
  server: { hmr: false, port: 0, host: "127.0.0.1" },
});
await vite.listen();
const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome-stable",
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(12000);
  page.on("pageerror", (e) => console.error(e.message.slice(0, 180)));
  page.on("console", (m) => {
    if (m.type() === "error") console.error(m.text().slice(0, 170));
  });
  page.on("response", (r) => {
    if (r.status() >= 400) console.error(r.status(), new URL(r.url()).pathname);
  });
  await page.route(base + "/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/api/")) return route.continue();
    const r = await route.fetch({
      url: vite.resolvedUrls.local[0].slice(0, -1) + url.pathname + url.search,
    });
    await route.fulfill({ response: r });
  });
  const email = "example@example.org";
  const headers = { "x-luma": "1" };
  await page.goto(base + "/account.html");
  await page.getByText("登录 Luma Account").waitFor();
  const theme = async (label) => {
    await page.getByRole("button", { name: /切换主题/ }).click();
    await page.getByRole("menuitemradio", { name: label }).click();
    await page.getByRole("menu").waitFor({ state: "hidden" });
  };
  const scheme = (expected) =>
    page.waitForFunction(
      (value) =>
        getComputedStyle(document.documentElement).colorScheme === value,
      expected,
    );
  await page.emulateMedia({ colorScheme: "dark" });
  await scheme("dark");
  await theme("浅色");
  await scheme("light");
  await page.reload();
  await scheme("light");
  await page.emulateMedia({ colorScheme: "light" });
  await theme("深色");
  await scheme("dark");
  await page.reload();
  await scheme("dark");
  await page.getByLabel("邮箱地址").fill(email);
  await page.getByRole("button", { name: "获取验证码" }).click();
  console.log("invitation", await page.getByRole("alert").innerText());
  await page.getByText(/首次注册需要有效/).waitFor();
  assert.equal(
    (
      await page.request.post(base + "/api/register", {
        data: { name: "林夕", email, password },
        headers,
      })
    ).status(),
    200,
  );
  const { sid } = await page.request
    .post(base + "/api/identity/status", { data: {}, headers })
    .then((r) => r.json());
  assert.match(sid, /^[a-zA-Z0-9_-]+$/);
  execFileSync(
    process.execPath,
    [
      "node_modules/wrangler/bin/wrangler.js",
      "d1",
      "execute",
      "DB",
      "--local",
      "--persist-to",
      state,
      "--command",
      `UPDATE user SET emailVerified=1; INSERT INTO identity_proof(sid,email_until) VALUES('${sid}',${Date.now() + 300000})`,
    ],
    { cwd: "apps/worker", stdio: "pipe" },
  );
  await page.reload();
  const nav = async (name) => {
    if (
      page.viewportSize().width <= 760 &&
      !(await page.locator("nav").isVisible())
    )
      await page.getByLabel("切换导航").click();
    await page.locator("nav").getByText(name, { exact: true }).click();
  };
  await nav("登录与安全");
  await page.getByText("设置身份验证器").waitFor();
  await page.screenshot({ path: "/tmp/account-wide.png", fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "/tmp/account-mobile.png", fullPage: true });
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  await scheme("dark");
  await theme("跟随系统");
  await scheme("light");
  await page.emulateMedia({ colorScheme: "dark" });
  await scheme("dark");
  console.log("Theme override, persistence and live system changes passed");
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  await page.getByText("添加通行密钥").click();
  await page.getByText("移除", { exact: true }).waitFor();
  await nav("用户管理");
  await page.getByText("管理员", { exact: true }).waitFor();
  await nav("退出登录");
  await page.getByText("使用通行密钥").click();
  await page.getByText("欢迎回来", { exact: false }).waitFor();
  console.log(
    "Chrome Stable login, invitation gate, responsive settings, users and WebAuthn passed",
  );
} finally {
  await browser.close();
  await vite.close();
}
