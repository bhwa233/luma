import { chromium, expect } from "@playwright/test";

import { randomUUID } from "node:crypto";
const base = process.env.LUMA_TEST_URL;
const key = process.env.LUMA_TEST_KEY;
if (!base?.startsWith("http://127.0.0.1:") || !key)
  throw Error("run integration/run.mjs");
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
try {
  const contexts = [];
  async function login(replace) {
    const ctx = await browser.newContext();
    contexts.push(ctx);
    const p = await ctx.newPage();
    p.setDefaultTimeout(7000);
    p.on("pageerror", (e) => console.error(e.message));
    p.on("response", (r) => {
      if (r.status() >= 400 && r.url().includes("/api/"))
        console.log(
          "API response",
          r.status(),
          new URL(r.url()).pathname.split("/")[2],
        );
    });
    await p.goto(base);
    await p.getByText("个人设置").click();
    await p.getByRole("button", { name: "云同步", exact: true }).click();
    await p.getByLabel("工作区密钥").fill(key);
    await p.getByText("登录并连接").click();
    if (replace) await p.getByText("确认使用云端工作区").click();
    await expect(p.getByRole("status")).toHaveText("已同步", {
      timeout: 12000,
    });
    return p;
  }
  const unauthorized = await fetch(base + "/api/pull");
  expect(unauthorized.status).toBe(401);
  const one = await login(false);
  console.log("first upload confirmed");
  const two = await login(true);
  console.log("second browser connected");
  const title = (p) => p.getByLabel("标题", { exact: true });
  await title(one).fill("工作区同步测试");
  await expect(title(two)).toHaveValue("工作区同步测试", { timeout: 9000 });
  console.log("live sync confirmed");
  const api = async (path, method = "POST", data = {}) =>
    one.request.fetch(base + "/api/" + path, {
      method,
      headers: { "X-Luma": "1" },
      data,
    });
  const slug = (await (await api("shares/intro")).json()).slug;
  expect(slug).toBeTruthy();
  const published = await fetch(base + "/s/" + slug);
  expect(published.status).toBe(200);
  const publicBody = await published.text();
  expect(publicBody).toContain("工作区同步测试");
  expect(publicBody).toContain("<h2>减少切换</h2>");
  expect(publicBody).toContain("<strong>保持上下文连续</strong>");
  expect(publicBody).toContain("☑");
  expect(
    await (await fetch(base + "/s/" + slug + "?lang=en")).text(),
  ).toContain("Read-only");
  await api("shares/intro", "DELETE");
  expect((await fetch(base + "/s/" + slug)).status).toBe(404);
  console.log("read-only share and revocation confirmed");
  const token = (await (await api("tokens")).json()).key;
  const mcp = (method, params) =>
    fetch(base + "/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: "Bearer " + token,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
  const tools = await (await mcp("tools/list", {})).json();
  expect(tools.result.tools.map((t) => t.name)).toContain("create_note");
  const mutationId = randomUUID();
  for (let n = 0; n < 2; n++) {
    const r = await (
      await mcp("tools/call", {
        name: "create_note",
        arguments: { title: "MCP 测试", text: "hello", mutationId },
      })
    ).json();
    expect(r.result.isError).toBeFalsy();
  }
  await expect(two.getByText("MCP 测试", { exact: true })).toHaveCount(1, {
    timeout: 7000,
  });
  await api("tokens", "DELETE");
  expect((await mcp("tools/list", {})).status).toBe(401);
  console.log("MCP auth, idempotent mutation and revocation confirmed");
  await contexts[1].setOffline(true);
  await title(two).fill("离线编辑");
  await expect(two.getByRole("status")).toHaveText(/重试/, { timeout: 5000 });
  await contexts[1].setOffline(false);
  await expect(title(one)).toHaveValue("离线编辑", { timeout: 8000 });
  console.log("offline retry confirmed");
  await contexts[1].setOffline(true);
  await title(two).fill("分支B");
  await expect(two.getByRole("status")).toHaveText(/重试/, { timeout: 5000 });
  await title(one).fill("分支A");
  await expect(one.getByRole("status")).toHaveText("已同步", { timeout: 5000 });
  await contexts[1].setOffline(false);
  await expect(two.getByText("分支B（冲突副本）", { exact: true })).toBeVisible(
    { timeout: 10000 },
  );
  await expect(title(two)).toHaveValue("分支A");
  await expect(
    one.getByText("分支B（冲突副本）", { exact: true }),
  ).toBeVisible();
  console.log("conflict copy preserved");
  await one.getByLabel("选择附件").setInputFiles({
    name: "example.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("local-test"),
  });
  await expect(two.getByText("example.txt", { exact: true })).toBeVisible({
    timeout: 7500,
  });
  console.log("attachment round trip confirmed");
  for (const p of [one, two])
    await p
      .getByRole("navigation")
      .getByText("迭代计划", { exact: true })
      .click();
  await expect(two.locator("canvas")).toBeVisible();
  async function task(p, text) {
    await p.locator("canvas").dblclick({ position: { x: 88, y: 56 } });
    const input = p.getByRole("textbox", { name: "任务", exact: true });
    await input.fill(text);
    await input.press("Enter");
  }
  await contexts[1].setOffline(true);
  await task(two, "设备乙");
  await expect(two.getByRole("status")).toHaveText(/重试/, { timeout: 6000 });
  const grid = one.locator("canvas");
  const pos = { x: (await grid.boundingBox()).width * 0.43, y: 55 };
  await grid.click({ position: pos });
  await one.getByRole("option", { name: "进行中" }).click();
  await expect(one.getByRole("status")).toHaveText("已同步", { timeout: 5000 });
  await contexts[1].setOffline(false);
  await expect(two.getByRole("status")).toHaveText("已同步", { timeout: 7000 });
  await expect(async () => {
    await grid.dblclick({ position: { x: 88, y: 56 } });
    const cell = one.getByRole("textbox", { name: "任务", exact: true });
    const v = await cell.inputValue();
    await cell.press("Escape");
    expect(v).toBe("设备乙");
  }).toPass({ timeout: 6000 });
  await two.locator("canvas").click({ position: pos });
  await expect(two.getByRole("option", { name: "进行中" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await two.keyboard.press("Escape");
  console.log("concurrent edits in distinct fields merged");
  await contexts[1].setOffline(true);
  await task(two, "冲突乙");
  await expect(two.getByRole("status")).toHaveText(/重试/, { timeout: 6000 });
  await task(one, "冲突甲");
  await expect(one.getByRole("status")).toHaveText("已同步", { timeout: 5000 });
  await contexts[1].setOffline(false);
  await expect(two.getByRole("status")).toHaveText(/冲突/, { timeout: 8000 });
  console.log("same cell conflict rejected");
  await two.getByText("个人设置").click();
  await two.getByRole("button", { name: "云同步", exact: true }).click();
  await two.getByText("保留两份并继续同步").click();
  await expect(two.getByText(/已同步 · 0/)).toBeVisible({ timeout: 10000 });
  await two.keyboard.press("Escape");
  await expect(
    one.getByRole("navigation").getByText("迭代计划（冲突副本）"),
  ).toBeVisible({ timeout: 10000 });
  const log = await one.request.get(base + "/api/history/plan");
  expect((await log.json()).events.length).toBeGreaterThan(1);
  expect((await api("archive")).status()).toBe(200);
  await one.getByText("个人设置").click();
  await one.getByRole("button", { name: "云同步", exact: true }).click();
  await one.getByText("查看云端归档").click();
  const download = one.waitForEvent("download");
  await one
    .getByText(/下载归档/)
    .first()
    .click();
  const path = await (await download).path();
  const recovery = await browser.newPage();
  await recovery.goto(base);
  await recovery.getByText("个人设置").click();
  await recovery.getByText("存储与备份").click();
  await recovery.getByLabel("导入备份文件").setInputFiles(path);
  await expect(recovery.getByText(/校验通过/)).toBeVisible();
  await recovery.getByText("确认导入").click();
  await expect(
    recovery.getByRole("navigation").getByText("迭代计划（冲突副本）"),
  ).toBeVisible();
  await recovery
    .getByRole("navigation")
    .getByText("迭代计划（冲突副本）")
    .click();
  await recovery.locator("canvas").dblclick({ position: { x: 88, y: 56 } });
  await expect(
    recovery.getByRole("textbox", { name: "任务", exact: true }),
  ).toHaveValue("冲突乙");
  console.log(
    "archived segments verified, recovered conflict copy in a clean browser",
  );

  const closed = one.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const ws = new WebSocket(
          location.origin.replace("http", "ws") + "/api/socket",
        );
        ws.onopen = () => (document.body.dataset.sessionReady = "1");
        ws.onclose = (e) => resolve(e.code);
        setTimeout(() => reject(Error("Session socket still open")), 7000);
      }),
  );
  await one.locator("body[data-session-ready]").waitFor();
  expect((await api("logout")).status()).toBe(200);
  expect(await closed).toBe(4001);

  expect((await api("archive")).status()).toBe(401);
  console.log("archive and logout confirmed");
} finally {
  await browser.close();
}
