import { offline } from "./offline.mjs";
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
  await runCloud();
} finally {
  await browser.close();
}
async function runCloud() {
  await offline(browser, base);
  const contexts = [];
  async function authenticate(p, password, remember = true) {
    const opened = p.waitForEvent("popup");
    await p.getByText("登录同步", { exact: true }).click();
    const account = await opened;
    await account.getByText("已有 Luma 密码？使用密码登录").click();
    await account.getByLabel("邮箱地址").fill("admin@example.org");
    await account.getByLabel("原 Luma 密码").fill(password);
    if (!remember) await account.getByText("记住登录状态").click();
    await account.getByRole("button", { name: "登录", exact: true }).click();
  }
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
    await p.goto(base + "/#intro");
    if (replace) {
      await p.getByLabel("标题", { exact: true }).fill("第二台设备的本地内容");
      await expect(p.getByRole("status")).toHaveText("已保存到本地");
    }
    if (!replace) {
      await p.getByLabel("标题", { exact: true }).fill("第一台设备的本地内容");
      await expect(p.getByRole("status")).toHaveText("已保存到本地");
    }
    await p.getByLabel("切换工作区").click();
    await p.getByText("个人设置").click();
    if (!replace) {
      await p.getByText("创建管理员账号", { exact: true }).click();
      await p.getByLabel("昵称").fill("Luma");
      await p.getByLabel("确认密码", { exact: true }).fill(key);
      await p.getByLabel("邮箱", { exact: true }).fill("admin@example.org");
      await p.getByLabel("密码", { exact: true }).fill(key);
      await p.getByRole("button", { name: "创建账号并同步" }).click();
      await p.getByText("上传本地内容", {exact:true}).click();
      await p.getByText("确认上传").click();
    } else {
      await authenticate(p, key);
    }
    if (replace === "merge") {
      await p.getByText("合并，冲突时保留副本").click();
      await p.getByText("确认合并").click();
    } else if (replace === "separate") {
      await p.getByText("打开云端，保留本地").click();
    } else if (replace) {
      await p.getByText("使用云端工作区", { exact: true }).click();
      await p.getByText("确认使用云端工作区").click();
    }
    await expect(p.locator('[role="status"][aria-busy="false"]')).toHaveText(
      "已同步",
      {
        timeout: 12000,
      },
    );
    return p;
  }
  const unauthorized = await fetch(base + "/api/pull");
  expect(unauthorized.status).toBe(401);
  const one = await login(false);
  console.log("first upload confirmed");
  if (process.env.LUMA_ASSET_LIMIT) {
    const { createHash } = await import("node:crypto");
    const all = createHash("sha256").update('"');
    const parts = [];
    const count = 200 * 1024 * 1024;
    for (let start = 0; start < count; start += 3 * 1024 * 1024) {
      const data = Buffer.alloc(
        Math.min(count - start, 3 * 1024 * 1024),
        parts.length,
      ).toString("base64");
      all.update(data);
      const id = createHash("sha256")
        .update(JSON.stringify(data))
        .digest("hex");
      const r = await one.request.put(base + "/api/asset-parts/" + id, {
        headers: { "X-Luma": "1" },
        data: { data },
      });
      expect(r.ok()).toBe(true);
      parts.push(id);
      if (parts.length % 20 === 0) console.log("staged", parts.length);
    }
    const assetId = all.update('"').digest("hex");
    const start = Date.now();
    const r = await one.request.post(base + "/api/asset-complete", {
      headers: { "X-Luma": "1" },
      data: {
        assetId,
        parts,
        type: "application/octet-stream",
        name: "200MiB.bin",
      },
    });
    expect(r.ok()).toBe(true);
    console.log("complete", parts.length, "parts in", Date.now() - start, "ms");
    const dl = createHash("sha256").update('"');
    for (const [index, id] of parts.entries()) {
      const req = await one.request.get(
        base + "/api/assets/" + assetId + "/parts/" + index,
      );
      const { data } = await req.json();
      dl.update(data);
      expect(
        createHash("sha256").update(JSON.stringify(data)).digest("hex"),
      ).toBe(id);
      await req.dispose();
    }
    expect(dl.update('"').digest("hex")).toBe(assetId);
    console.log("200 MiB full round trip verified");
    return;
  }
  if (!process.env.LUMA_OPS_ONLY)
    await (await import("./share.mjs")).shares(browser, base, one);
  const two = await login(true);
  console.log("second browser connected");
  if (process.env.LUMA_OPS_ONLY) {
    await one.getByLabel("切换工作区").click();
    await one.getByText("个人设置", { exact: true }).click();
    await one.getByRole("button", { name: "外观", exact: true }).click();
    const updated = one.waitForResponse(
      (r) =>
        r.url().endsWith("/api/appearance") &&
        r.request().method() === "PUT" &&
        r.ok(),
    );
    await one.getByLabel("玫瑰粉", { exact: true }).click();
    await updated;
    await one.keyboard.press("Escape");
    await two.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect
      .poll(() =>
        two.evaluate(() =>
          document.documentElement.style.getPropertyValue("--brand"),
        ),
      )
      .toBe("#EC4899");
    console.log("Accent preference synchronized across two browser profiles");
  }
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
  if (process.env.LUMA_OPS_ONLY)
    return (await import("./operations.mjs")).operations(one, base, api);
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
  const readKey = (await (await api("tokens")).json()).key;
  let token = (await (await api("tokens", "POST", { level: "edit" })).json())
    .key;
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
  await expect(
    two
      .getByRole("navigation", { name: "目录" })
      .getByText("MCP 测试", { exact: true }),
  ).toHaveCount(1, {
    timeout: 7000,
  });
  await expect(
    two
      .getByRole("region", { name: "最近编辑" })
      .getByText("MCP 测试", { exact: true }),
  ).toHaveCount(1);
  const tool = async (name, args) =>
    (await (await mcp("tools/call", { name, arguments: args })).json()).result;
  const note = "mcp-" + mutationId;
  const append = {
    id: note,
    mutationId: randomUUID(),
    expectedRevision: 0,
    text: "private-value-do-not-log",
  };
  token = readKey;
  expect((await tool("append_note", append)).isError).toBeTruthy();
  token = (await (await api("tokens", "POST", { edit: true })).json()).key;
  expect((await tool("append_note", append)).isError).toBeFalsy();
  expect(
    (await tool("append_note", { ...append, mutationId: randomUUID() }))
      .isError,
  ).toBeTruthy();
  expect((await tool("read_resource", { id: note })).content[0].text).toContain(
    append.text,
  );
  expect((await tool("read_resource", { id: "missing" })).isError).toBeTruthy();
  await tool("create_note", {});
  await tool("not_a_tool", {});
  const records = JSON.parse(
    (await tool("list_records", { id: "plan", limit: 2 })).content[0].text,
  );
  expect(records.rows).toHaveLength(2);
  const insert = {
    id: "plan",
    mutationId: randomUUID(),
    cells: { task: "首页设计", status: "待处理", due: "2026-12-24" },
    expectedRevision: records.revision,
  };
  const inserted = JSON.parse(
    (await tool("create_record", insert)).content[0].text,
  );
  expect(inserted.recordId).toBe("mcp-" + insert.mutationId);
  const update = {
    ...insert,
    recordId: inserted.recordId,
    expectedRevision: inserted.revision,
    mutationId: randomUUID(),
    cells: { task: "首页设计与评审", status: "进行中", due: "2026-12-26" },
  };
  expect((await tool("update_record", update)).isError).toBeFalsy();
  expect((await tool("update_record", update)).isError).toBeFalsy();
  expect(
    (await tool("update_record", { ...update, cells: { task: "different" } }))
      .isError,
  ).toBeTruthy();
  await api("tokens", "DELETE");
  expect((await mcp("tools/list", {})).status).toBe(401);
  const activity = await (await one.request.get(base + "/api/activity")).json();
  const events = activity.items;
  expect(events).toHaveLength(16);
  expect(events[0].outcome).toBe("denied");
  expect(events.filter((r) => r.outcome === "replay")).toHaveLength(2);
  expect(
    events.filter((r) => r.outcome === "failed").length,
  ).toBeGreaterThanOrEqual(5);
  expect(
    events.some(
      (r) =>
        r.outcome === "success" &&
        r.resource === note &&
        r.tool === "read_resource",
    ),
  ).toBeTruthy();
  expect(JSON.stringify(activity)).not.toContain(token);
  expect(JSON.stringify(activity)).not.toContain(append.text);
  expect((await fetch(base + "/api/activity")).status).toBe(401);
  await one.getByRole("button", { name: "AI 变更记录" }).click();
  const feed = one.getByLabel("变更时间线");
  await expect(feed.getByRole("button", { name: /追加笔记/ })).toHaveCount(1);
  await expect(feed.getByRole("button", { name: /读取资源/ })).toHaveCount(0);
  await feed.getByRole("button", { name: /追加笔记/ }).click();
  await expect(one.getByRole("article", { name: "变更详情" })).toContainText(
    append.text,
  );
  await one.goBack();
  await one.evaluate(() => (location.hash = "/audit"));
  await one.getByPlaceholder("搜索工具、标识或资源 ID").fill(append.mutationId);
  const rail = one.getByLabel("操作明细");
  await expect(rail.getByRole("button", { name: /追加笔记/ })).toHaveCount(2);
  await expect(one.getByRole("table", { name: "变更详情" })).toContainText(
    append.text,
  );
  await one.getByPlaceholder("搜索工具、标识或资源 ID").fill(update.mutationId);
  await rail.getByRole("button", { name: /更新记录.*成功/ }).click();
  const diff = one.getByRole("table", { name: "变更详情" });
  await expect(diff.locator("del")).toHaveText([
    "首页设计",
    "待处理",
    "2026-12-24",
  ]);
  await expect(diff.locator("ins")).toHaveText([
    "首页设计与评审",
    "进行中",
    "2026-12-26",
  ]);
  if (process.env.LUMA_AUDIT_SCREEN) {
    await one.mouse.move(1, 1);
    await one.getByPlaceholder("搜索工具、标识或资源 ID").fill("");
    await expect(
      rail.getByRole("button", { name: /读取资源/ }).first(),
    ).toBeVisible();
    await expect(diff.locator("ins")).toHaveCount(3);
    await one.screenshot({
      path: process.env.LUMA_AUDIT_SCREEN,
      animations: "disabled",
    });
    await one
      .getByPlaceholder("搜索工具、标识或资源 ID")
      .fill(update.mutationId);
    await expect(rail.getByRole("button")).toHaveCount(3);
  }
  const planLink = await api("shares/plan", "POST", {
    revision: inserted.revision + 1,
    rows: [inserted.recordId],
    fields: ["task", "note"],
  });
  const shared = await (
    await fetch(base + "/s/" + (await planLink.json()).slug)
  ).text();
  expect(shared).toContain("首页设计与评审");
  expect(shared).not.toContain("2026-12-26");
  expect(shared).not.toContain("关联笔记");
  expect(shared.match(/<tr>/g)).toHaveLength(2);
  await api("shares/plan", "DELETE");
  await rail.getByRole("button", { name: /更新记录.*失败/ }).click();
  await expect(one.getByText("此次请求未产生新版本")).toBeVisible();
  await one.goBack();
  await expect(title(one)).toHaveValue("工作区同步测试");
  console.log(
    "MCP audit, auth, idempotent writes, privacy and revocation confirmed",
  );
  await contexts[1].setOffline(true);
  await expect(two.locator(".account-trigger")).toContainText("已登录");
  await expect(two.locator(".account-line")).toContainText("离线 · 待同步");
  await title(two).fill("离线编辑");
  await expect(two.getByRole("status")).toHaveText(/重试/, { timeout: 5000 });
  await two.reload();
  await expect(title(two)).toHaveValue("离线编辑");
  await expect(two.getByRole("status")).toHaveText(/重试/, { timeout: 5000 });
  await contexts[1].setOffline(false);
  await expect(title(one)).toHaveValue("离线编辑", { timeout: 8000 });
  await expect(two.locator(".account-line")).toContainText("在线 · 已同步");
  await two.getByLabel("切换工作区").click();
  await expect(two.locator(".account-details time")).toBeVisible();
  await two.getByRole("menuitem", { name: "立即同步" }).click();
  console.log("offline retry confirmed");
  await contexts[1].setOffline(true);
  await title(two).fill("分支B");
  await expect(two.getByRole("status")).toHaveText(/重试/, { timeout: 5000 });
  await title(one).fill("分支A");
  await expect(one.locator('[role="status"][aria-busy="false"]')).toHaveText(
    "已同步",
    { timeout: 5000 },
  );
  await contexts[1].setOffline(false);
  await expect(
    two
      .getByRole("navigation", { name: "目录" })
      .getByText("分支B（冲突副本）", { exact: true }),
  ).toBeVisible({ timeout: 10000 });
  await expect(title(two)).toHaveValue("分支A");
  await expect(
    one
      .getByRole("navigation", { name: "目录" })
      .getByText("分支B（冲突副本）", { exact: true }),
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
  let puts = 0;
  await one.route("**/api/asset-parts/*", async (route) => {
    if (route.request().method() === "PUT" && ++puts === 2)
      return route.abort();
    await route.continue();
  });
  const bytes = Buffer.alloc(3 * 1024 * 1024 + 25, 70);
  await one.getByLabel("选择附件").setInputFiles({
    name: "parts.bin",
    mimeType: "application/octet-stream",
    buffer: bytes,
  });
  const file = two.getByRole("link", { name: "parts.bin" });
  await expect(file).toBeVisible({ timeout: 25000 });
  const result = await file.evaluate(async (el) =>
    Array.from(
      new Uint8Array(await (await fetch(el.href)).arrayBuffer()).slice(-4),
    ),
  );
  expect(result).toEqual([70, 70, 70, 70]);
  expect(puts).toBe(3);
  await one.unroute("**/api/asset-parts/*");
  console.log("chunked upload retry and download confirmed");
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
  await expect(one.locator('[role="status"][aria-busy="false"]')).toHaveText(
    "已同步",
    { timeout: 5000 },
  );
  await contexts[1].setOffline(false);
  await expect(two.locator('[role="status"][aria-busy="false"]')).toHaveText(
    "已同步",
    { timeout: 7000 },
  );
  await expect(async () => {
    await grid.dblclick({ position: { x: 88, y: 56 } });
    const cell = one.getByRole("textbox", { name: "任务", exact: true });
    await expect(cell).toBeVisible({ timeout: 1000 });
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
  await expect(one.locator('[role="status"][aria-busy="false"]')).toHaveText(
    "已同步",
    { timeout: 5000 },
  );
  await contexts[1].setOffline(false);
  await expect(two.getByRole("status")).toHaveText(/冲突/, { timeout: 8000 });
  console.log("same cell conflict rejected");
  await two.getByLabel("切换工作区").click();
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
  await one.getByLabel("切换工作区").click();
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
  await recovery.getByLabel("切换工作区").click();
  await recovery.getByText("个人设置").click();
  await recovery
    .getByRole("button", { name: "存储与备份", exact: true })
    .click();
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

  await one.keyboard.press("Escape");
  await one
    .getByRole("navigation")
    .getByText("迭代计划", { exact: true })
    .click();
  await one.getByRole("button", { name: "自动化", exact: true }).click();
  await one.getByText("新建规则").click();
  await one.getByPlaceholder("规则名称").fill("自动评审");
  await one.getByPlaceholder("等于，留空不限").fill("开始评审");
  await one.getByLabel("写入值").fill("已完成");
  await one.getByRole("button", { name: "保存规则" }).click();
  await expect(one.getByText("自动评审")).toBeVisible();
  await one.keyboard.press("Escape");
  await expect(one.locator('[role="status"][aria-busy="false"]')).toHaveText(
    "已同步",
    { timeout: 8000 },
  );
  token = (await (await api("tokens", "POST", { edit: true })).json()).key;
  const mapTool = async (name, args) => {
    const res = await tool(name, args);
    expect(
      res.isError,
      name + " " + res.content[0].text.slice(0, 70),
    ).toBeFalsy();
    return JSON.parse(res.content[0].text);
  };
  const found = await mapTool("search_places", { query: "湖滨" });
  expect(found.places[0]).toMatchObject({
    name: "湖滨",
    lat: 30.26,
    lng: 120.16,
    osm: "N123",
  });
  const mapSource = await mapTool("list_maps", { id: note });
  const mapWrite = {
    id: note,
    expectedRevision: mapSource.revision,
    mutationId: randomUUID(),
    title: "路线",
  };
  const editKey = token;
  token = (await (await api("tokens")).json()).key;
  expect((await tool("create_map", mapWrite)).isError).toBeTruthy();
  token = editKey;
  const createdMap = await mapTool("create_map", mapWrite);
  const point = {
    id: note,
    mapId: createdMap.mapId,
    expectedRevision: createdMap.revision,
    mutationId: randomUUID(),
    place: { ...found.places[0], note: "private map note" },
  };
  const placed = await mapTool("add_place", point);
  expect(await mapTool("add_place", point)).toEqual(placed);
  expect(
    (await tool("add_place", { ...point, mutationId: randomUUID() })).isError,
  ).toBeTruthy();
  expect(
    (
      await tool("add_place", {
        ...point,
        mutationId: randomUUID(),
        expectedRevision: placed.revision,
        place: { ...point.place, lat: 91 },
      })
    ).isError,
  ).toBeTruthy();
  const pin = { id: note, mapId: createdMap.mapId, placeId: placed.placeId };
  const moved = await mapTool("update_place", {
    ...pin,
    expectedRevision: placed.revision,
    mutationId: randomUUID(),
    changes: { name: "新湖滨", lat: 30.28, lng: 120.18 },
  });
  const updatedMap = await mapTool("list_maps", { id: note });
  expect(updatedMap.maps[0].places).toEqual([
    {
      ...point.place,
      osm: undefined,
      id: placed.placeId,
      name: "新湖滨",
      lat: 30.28,
      lng: 120.18,
    },
  ]);
  const logs = await (
    await one.request.get(base + "/api/activity?tool=update_place")
  ).json();
  expect(JSON.stringify(logs)).not.toContain("private map note");
  const pinDiff = await (
    await one.request.get(base + "/api/activity/" + logs.items[0].seq)
  ).json();
  expect(pinDiff.changes[0].before).toContain("30.26");
  expect(pinDiff.changes[0].after).toContain("新湖滨");
  await mapTool("delete_place", {
    ...pin,
    expectedRevision: moved.revision,
    mutationId: randomUUID(),
  });
  expect((await mapTool("list_maps", { id: note })).maps[0].places).toEqual([]);
  expect(tools.result.tools.map((t) => t.name)).toContain("search_places");
  console.log(
    "MCP map permissions, create/edit/delete, retries, conflicts and audit verified",
  );
  await one.getByRole("button", { name: "自动化", exact: true }).click();
  await one.getByRole("button", { name: "工作流", exact: true }).click();
  await one.getByText("新建工作流").click();
  await one.getByLabel("工作流名称").fill("投递测试");
  await one
    .getByRole("navigation", { name: "工作流步骤" })
    .getByText("更新当前记录")
    .click();
  await one.getByLabel("动作类型").click();
  await one.getByRole("option", { name: "发送 Webhook" }).click();
  await one.getByLabel("动作值").fill("test");
  await one.getByText("模拟执行").click();
  await one.getByText("确认发布").click();
  await one.getByRole("button", { name: "手动运行", exact: true }).click();
  await one.keyboard.press("Escape");
  await expect(one.locator('[role="status"][aria-busy="false"]')).toHaveText(
    "已同步",
    { timeout: 8000 },
  );
  await expect
    .poll(
      async () =>
        JSON.parse(
          (await tool("list_workflows", { id: "plan" })).content[0].text,
        ).runs[0]?.deliveries[0]?.status,
      { timeout: 10000 },
    )
    .toBe("unconfigured");
  const state = JSON.parse(
    (await tool("list_records", { id: "plan", limit: 1 })).content[0].text,
  );
  const formula = JSON.parse(
    (
      await tool("preview_formula", {
        id: "plan",
        formula: 'CONCAT({task},"!")',
      })
    ).content[0].text,
  );
  expect(formula.samples[0]).toMatch(/!$/);
  const definition = {
    name: "AI 归档草稿",
    trigger: "manual",
    actions: [{ kind: "set", field: "task", value: "待确认" }],
  };
  const sim = JSON.parse(
    (await tool("simulate_workflow", { id: "plan", definition })).content[0]
      .text,
  );
  expect(sim.changes[0].after).toBe("待确认");
  const request = {
    id: "plan",
    expectedRevision: state.revision,
    mutationId: randomUUID(),
    definition,
  };
  expect((await tool("draft_workflow", request)).isError).toBeFalsy();
  expect((await tool("draft_workflow", request)).isError).toBeFalsy();
  const data = JSON.parse(
    (await tool("list_workflows", { id: "plan" })).content[0].text,
  );
  expect(data.workflows).toHaveLength(2);
  expect(data.workflows[1].enabled).toBe(false);
  const proposal = {
    id: "plan",
    expectedRevision: data.revision,
    mutationId: randomUUID(),
    title: "AI 计算",
    formula: "LEN({task})",
  };
  expect((await tool("draft_formula", proposal)).isError).toBeFalsy();
  const proposed = JSON.parse(
    (await tool("list_workflows", { id: "plan" })).content[0].text,
  );
  expect(proposed.formulaDrafts[0].formula).toBe(proposal.formula);
  state.revision = proposed.revision;
  const auto = {
    id: "plan",
    recordId: inserted.recordId,
    expectedRevision: state.revision,
    mutationId: randomUUID(),
    cells: { task: "开始评审" },
  };
  expect((await tool("update_record", auto)).isError).toBeFalsy();
  await api("tokens", "DELETE");
  await one.evaluate(() => (location.hash = "/audit"));
  await one.getByPlaceholder("搜索工具、标识或资源 ID").fill(auto.mutationId);
  await expect(diff).toContainText("自动化 · 自动评审");
  await expect(diff.locator("ins")).toHaveText(["开始评审", "已完成"]);
  if (process.env.LUMA_RULE_SCREEN) {
    await one.getByPlaceholder("搜索工具、标识或资源 ID").fill("");
    await expect(
      rail.getByRole("button", { name: /读取资源/ }).first(),
    ).toBeVisible();
    await expect(diff).toContainText("自动化 · 自动评审");
    await one.mouse.move(1, 1);
    await one.screenshot({
      path: process.env.LUMA_RULE_SCREEN,
      animations: "disabled",
    });
  }
  console.log("MCP change and rule output in the same diff");
  await one.goBack();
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
  const merged = await login("merge");
  const entries = (await (await merged.request.get(base + "/api/pull")).json())
    .events;
  const copiedNote = entries.find(
    (e) =>
      e.resourceId.startsWith("copy-") &&
      e.snapshot?.kind === "note" &&
      e.snapshot.title === "产品设计原则",
  );
  const table = entries.find(
    (e) => e.resourceId.startsWith("copy-") && e.snapshot?.kind === "table",
  );
  expect(table.snapshot.rows[0].cells.note).toBe(copiedNote.resourceId);
  expect(
    entries.filter((e) => e.resourceId === copiedNote.resourceId).length,
  ).toBeGreaterThan(1);
  const independent = await login("separate");
  await independent.getByLabel("切换工作区").click();
  await independent.getByText("退出并切换到本地工作区").click();
  await independent
    .getByRole("dialog")
    .last()
    .getByText("退出并切换到本地工作区")
    .click();
  await expect(title(independent)).toHaveValue("第二台设备的本地内容");
  await merged.getByLabel("切换工作区").click();
  await merged.getByText("个人设置").click();
  await merged.getByText("退出其他设备").click();
  await expect(two.getByRole("status")).toHaveText("请重新登录");
  await expect(two.locator(".account-trigger")).toContainText("登录失效");
  const managed = merged.context().waitForEvent("page");
  await merged.getByText("管理账号").click();
  const manager = await managed;
  await manager.locator("nav").getByText("登录与安全").click();
  await manager.getByText("修改密码").click();
  await manager.getByLabel("当前密码", { exact: true }).fill(key);
  await manager.getByLabel("新密码", { exact: true }).fill(key + "new");
  await manager.getByLabel("确认密码", { exact: true }).fill(key + "new");
  await manager.getByText("确认修改").click();
  await manager.getByText("密码已修改，其他设备已退出登录").waitFor();
  await manager.close();
  await merged.keyboard.press("Escape");
  await expect(merged.locator('[role="status"][aria-busy="false"]')).toHaveText(
    "已同步",
  );
  await merged.getByLabel("切换工作区").click();
  await merged.getByText("个人设置").click();
  await merged.getByText("退出登录").click();
  await merged.getByText("确认退出").click();
  await expect(merged.getByRole("status")).toHaveText("已保存到本地");
  await title(merged).fill("退出后编辑");
  await expect(merged.getByRole("status")).toHaveText("已保存到本地");
  await merged.getByLabel("切换工作区").click();
  await authenticate(merged, key + "new", false);
  await expect(merged.locator('[role="status"][aria-busy="false"]')).toHaveText(
    "已同步",
    {
      timeout: 9000,
    },
  );
  await expect(title(merged)).not.toHaveValue("退出后编辑");
  const session = (await merged.context().cookies()).find((c) =>
    c.name.includes("session_token"),
  );
  expect(session.httpOnly).toBe(true);
  expect(session.expires).toBe(-1);
  await merged.getByLabel("切换工作区").click();
  await merged.getByText("个人设置").click();
  await merged.getByText("清除本机数据", { exact: true }).click();
  await merged.getByText("确认清除本机数据").click();
  await expect(title(merged)).toHaveValue("退出后编辑");
  expect(
    await merged.evaluate(async () =>
      (await indexedDB.databases()).some((d) =>
        d.name.startsWith("luma:personal:"),
      ),
    ),
  ).toBe(false);
  console.log(
    "Merge history, references, independent local space, revoke, change password and clear confirmed",
  );
}
