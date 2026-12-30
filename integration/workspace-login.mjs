import { chromium, expect } from "@playwright/test";
import { createRequire } from "node:module";
import { resolve } from "node:path";
const base = process.env.LUMA_TEST_URL;
const key = process.env.LUMA_TEST_KEY;
if (
  !base?.startsWith("http://127.0.0.1:") ||
  !process.env.LUMA_TEST_STATE ||
  !key
)
  throw Error("local only");
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/google-chrome-stable",
});
const servers = [];
async function vite(name) {
  const root = resolve("apps/" + name);
  const { createServer } = await import(
    createRequire(root + "/package.json").resolve("vite")
  );
  const server = await createServer({
    root,
    cacheDir: process.env.LUMA_TEST_STATE + "/" + name,
    server: { hmr: false, port: 0, host: "127.0.0.1" },
  });
  servers.push(server);
  await server.listen();
  return server.resolvedUrls.local[0].slice(0, -1);
}
try {
  const web = await vite("web"),
    account = await vite("account");
  const ctx = await browser.newContext();
  const email = "tester@example.org";
  const headers = { "X-Luma": "1", Origin: base };
  const register = await ctx.request.post(base + "/api/register", {
    headers,
    data: { email, name: "Tester", password: key },
  });
  expect(register.ok()).toBeTruthy();
  await ctx.clearCookies();
  await ctx.route(base + "/**", async (route) => {
    const req = route.request(),
      u = new URL(req.url());
    if (u.pathname.startsWith("/api/")) return route.continue();
    const auth = u.pathname === "/account";
    const root =
      auth ||
      (new URL(req.frame().url() || base).pathname === "/account" &&
        !req.isNavigationRequest())
        ? account
        : web;
    const response = await route.fetch({
      url: root + (auth ? "/account.html" : u.pathname) + u.search,
    });
    await route.fulfill({ response });
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(18000);
  ctx.on("page", (p) =>
    p.on("pageerror", (e) => console.error(e.message.slice(0, 120))),
  );
  await page.goto(base + "/#intro");
  const title = page.getByLabel("标题", { exact: true });
  await title.fill("local only");
  await expect(page.getByRole("status")).toHaveText("已保存到本地");
  const popup = page.waitForEvent("popup");
  await page.getByLabel("切换工作区").click();
  await page.getByText("登录同步", { exact: true }).click();
  const login = await popup;
  await login.getByText("已有 Luma 密码？使用密码登录").click();
  await login.getByLabel("邮箱地址").fill(email);
  await login.getByLabel("原 Luma 密码").fill(key);
  await login.getByRole("button", { name: "登录", exact: true }).click();
  await page.getByText("上传本地内容", { exact: true }).waitFor();
  const pull = async () =>
    (await ctx.request.get(base + "/api/pull?since=0", { headers })).json();
  expect((await pull()).latest).toBe(0);
  await page.getByText("打开云端，保留本地").click();
  await expect(page.getByRole("status")).toHaveText("已同步", {
    timeout: 18000,
  });
  const data = await pull();
  expect(data.latest).toBeGreaterThan(0);
  expect(JSON.stringify(data)).not.toContain("local only");
  console.log("Empty cloud and explicit separate passed");
  await page.getByLabel("切换工作区").click();
  await page.getByText("退出并切换到本地工作区").click();
  await page
    .getByRole("dialog")
    .last()
    .getByText("退出并切换到本地工作区")
    .click();
  await expect(title).toHaveValue("local only", { timeout: 12000 });
  console.log("Local workspace restored");
  await page.setViewportSize({ width: 390, height: 820 });
  await page.getByLabel("展开目录", { exact: true }).click();
  await page.getByLabel("切换工作区").click();
  await page.getByText("登录同步", { exact: true }).click();
  await page.getByText("已有 Luma 密码？使用密码登录").click();
  await page.getByLabel("邮箱地址").fill(email);
  await page.getByLabel("原 Luma 密码").fill(key);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await page.waitForFunction(() => !!localStorage.cloud);
  await page.setViewportSize({ width: 1320, height: 820 });
  await expect(page.getByRole("status")).toHaveText("已同步", {
    timeout: 18000,
  });
  expect(JSON.stringify(await pull())).not.toContain("local only");
  console.log("Mobile same-account return passed");
  await ctx.clearCookies();
  await page.evaluate(() => window.dispatchEvent(new Event("luma-sync")));
  await expect(page.getByRole("status")).toHaveText("请重新登录");
  await page.setViewportSize({ width: 1320, height: 820 });
  await page.getByLabel("切换工作区").click();
  const again = page.waitForEvent("popup");
  await page.getByRole("menuitem", { name: "重新登录" }).click();
  const relogin = await again;
  await expect(relogin.getByLabel("邮箱地址")).toHaveValue(email);
  await relogin.getByText("已有 Luma 密码？使用密码登录").click();
  await relogin.getByLabel("原 Luma 密码").fill(key);
  await relogin.getByRole("button", { name: "登录", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("已同步", {
    timeout: 18000,
  });
  console.log("Expired session resumed");
  await page.getByLabel("切换工作区").click();
  await page.getByText("个人设置", { exact: true }).click();
  const settings = page.locator("#setting-account");
  await expect(settings.getByText("已同步")).toBeVisible();
  await expect(settings.getByText("清除本机数据")).toHaveCount(0);
  await page.getByText("清除本机数据", { exact: true }).click();
  await page.getByText("确认清除本机数据").click();
  await expect(title).toHaveValue("local only", { timeout: 15000 });
  console.log("Account storage cleared without deleting local work");
  const auth = await ctx.request.post(base + "/api/login", {
    headers,
    data: { email, password: key },
  });
  expect(auth.ok()).toBeTruthy();
  await page.getByLabel("切换工作区").click();
  await page.getByText("登录同步", { exact: true }).click();
  await page.getByText("合并，冲突时保留副本").click();
  await page.getByText("确认合并").click();
  await expect(page.getByRole("status")).toHaveText("已同步", {
    timeout: 18000,
  });
  expect(JSON.stringify(await pull())).toContain("local only");
  console.log("Existing session and explicit merge passed");
  await page.getByLabel("切换工作区").click();
  await page.getByText("个人设置", { exact: true }).click();
  const opened = ctx.waitForEvent("page");
  await page.getByText("管理账号", { exact: true }).click();
  const manager = await opened;
  await manager.locator("nav").getByText("登录与安全").click();
  await manager.getByText("修改密码").click();
  await manager.getByLabel("当前密码", { exact: true }).fill(key);
  await manager.getByLabel("新密码", { exact: true }).fill(key + "new");
  await manager.getByLabel("确认密码", { exact: true }).fill(key + "new");
  await manager.getByText("确认修改").click();
  await manager.getByText("密码已修改，其他设备已退出登录").waitFor();
  console.log("Account center password change passed");
} finally {
  await browser.close();
  await Promise.all(servers.map((s) => s.close()));
}
