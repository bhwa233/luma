import { chromium, expect } from "@playwright/test";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

// Exercise the current sources against the isolated Worker, even when the
// local public assets predate the change. Never point at a user's workspace.
export async function boardSync(base, both, knowledge) {
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base) || !process.env.LUMA_TEST_STATE)
    throw Error("test origin required");
  const root = fileURLToPath(new URL("../apps/web/", import.meta.url));
  const { createServer, preview } = await import(
    createRequire(root + "package.json").resolve("vite")
  );
  const usePreview = process.env.LUMA_TEST_PREVIEW === "1";
  const network = {
    host: "127.0.0.1",
    port: 0,
    proxy: { "/s/": base, "/api": { target: base, ws: true } },
  };
  const options = {
    root,
    cacheDir: process.env.LUMA_TEST_STATE + "/vite",
    logLevel: "error",
    server: network,
    preview: network,
  };
  // Test environments with slow cold Vite compilation can explicitly run a fresh build.
  const server = usePreview
    ? await preview(options)
    : await createServer(options);
  let browser;
  try {
    if (!usePreview) await server.listen();
    const url = server.resolvedUrls.local[0];
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_PATH,
    });
    async function connect() {
      const p = await browser.newPage();
      p.setDefaultTimeout(60000);
      await p.goto(url, { waitUntil: "domcontentloaded", timeout: 90000 });
      await expect(p.locator(".wb-grid")).toBeVisible({ timeout: 60000 });
      await p.getByLabel("切换工作区").click();
      await p.getByText("个人设置", { exact: true }).click();
      await p.getByRole("button", { name: "登录同步", exact: true }).click();
      await p.getByLabel("邮箱").fill("test@example.org");
      await p
        .getByLabel("密码", { exact: true })
        .fill(process.env.LUMA_TEST_KEY);
      await p.getByRole("button", { name: "登录并连接" }).click();
      await expect(p.getByRole("status")).toHaveText("已同步", {
        timeout: 30000,
      });
      await expect(
        p.getByRole("tab", { name: "Project", exact: true }),
      ).toBeVisible();
      return p;
    }
    const a = await connect(),
      b = await connect();
    const before = await both("query_board");
    const name = "Sync " + randomUUID().slice(0, 8);
    const edit = await both("edit_board_tiles", {
      id: "luma-default-board",
      expectedRevision: before.revision,
      mutationId: randomUUID(),
      edits: [
        {
          op: "update",
          tileId: before.board.tiles[0].id,
          patch: { title: name },
        },
      ],
    });
    for (const p of [a, b])
      await expect(p.locator(".wb-head").first()).toContainText(name, {
        timeout: 60000,
      });
    await a.getByRole("button", { name: "编辑布局" }).click();
    await a.getByLabel("操作 " + name).click();
    await a.getByRole("menuitem", { name: "复制" }).click();
    await a.getByRole("button", { name: "完成", exact: true }).click();
    await expect(b.locator(".wb-tile")).toHaveCount(
      edit.board.tiles.length + 1,
      { timeout: 60000 },
    );
    const after = await both("query_board");
    expect(after.revision).toBe(edit.revision + 1);
    expect(after.board.tiles).toHaveLength(edit.board.tiles.length + 1);
    console.log("Two browsers, MCP and HTTP share one persisted home");
    // Only the model is mocked. The signed-in session, schema lookup,
    // approval, registry dispatch, and MCP/HTTP readback are real.
    const title = "Registry " + randomUUID().slice(0, 8);
    const toolPath = "**/api/ai/tools/create_note";
    const modelRequests = [];
    let writes = 0;
    await b.route("**/api/ai/settings", (r) =>
      r.fulfill({
        json: {
          provider: "cloudflare",
          model: "demo",
          limit: 10,
          used: 0,
          bases: [],
          services: [{ id: "cloudflare", available: true, models: ["demo"] }],
        },
      }),
    );
    await b.route(toolPath, (r) => {
      if (
        r.request().method() === "POST" &&
        !r.request().postDataJSON().preview
      )
        writes++;
      return r.continue();
    });
    await b.route("**/api/ai/chat", (r) => {
      const prompt = JSON.parse(r.request().postDataJSON().prompt);
      modelRequests.push(prompt);
      const step = { op: "operation", target: "create_note" };
      if (prompt.operation)
        step.text = JSON.stringify({ title, text: "review" });
      return r.fulfill({
        contentType: "text/event-stream",
        body:
          "data: " +
          JSON.stringify({ text: JSON.stringify({ steps: [step] }) }) +
          '\n\ndata: {"done":true}\n\n',
      });
    });
    await b.getByLabel("打开 AI", { exact: true }).click();
    const panel = b.locator(".ai-panel");
    await panel.locator("textarea").fill("创建笔记 " + title);
    await panel.getByLabel("发送给 AI").click();
    const confirm = panel.getByRole("button", { name: "确认执行 create_note" });
    await expect(confirm).toBeVisible({ timeout: 15000 });
    expect(writes).toBe(0);
    expect(modelRequests[1].operation.name).toBe("create_note");
    await confirm.click();
    await expect(
      panel.getByText("已执行 · create_note", { exact: false }).first(),
    ).toBeVisible({ timeout: 15000 });
    expect(writes).toBe(1);
    const createdId = (await panel.innerText()).match(/mcp-[0-9a-f-]{36}/)?.[0];
    expect((await both("read_resource", { id: createdId })).title).toBe(title);
    console.log("Agent schema discovery, approval and MCP readback verified");
    const created = await both("read_resource", { id: createdId });
    let metadataWrites = 0;
    await b.route("**/api/ai/tools/set_note_metadata", (r) => {
      if (
        r.request().method() === "POST" &&
        !r.request().postDataJSON().preview
      )
        metadataWrites++;
      return r.continue();
    });
    await b.unroute("**/api/ai/chat");
    await b.route("**/api/ai/chat", (r) => {
      const prompt = JSON.parse(r.request().postDataJSON().prompt);
      const step = { op: "operation", target: "set_note_metadata" };
      if (prompt.operation)
        step.text = JSON.stringify({
          id: createdId,
          expectedRevision: created.revision,
          metadata: { aliases: ["Agent verified alias"] },
        });
      return r.fulfill({
        contentType: "text/event-stream",
        body:
          "data: " +
          JSON.stringify({ text: JSON.stringify({ steps: [step] }) }) +
          '\n\ndata: {"done":true}\n\n',
      });
    });
    await panel
      .locator("textarea")
      .fill("设置刚创建笔记的别名 Agent verified alias");
    await panel.getByLabel("发送给 AI").click();
    const approveMetadata = panel.getByRole("button", {
      name: "确认执行 set_note_metadata",
    });
    await expect(approveMetadata).toBeVisible({ timeout: 15000 });
    expect(metadataWrites).toBe(0);
    expect(
      (await both("read_resource", { id: createdId })).noteMetadata?.aliases,
    ).toBeUndefined();
    await approveMetadata.click();
    await expect(
      panel.getByText("已执行 · set_note_metadata", { exact: false }).first(),
    ).toBeVisible({ timeout: 15000 });
    expect(metadataWrites).toBe(1);
    expect(
      (await both("read_resource", { id: createdId })).noteMetadata.aliases,
    ).toEqual(["Agent verified alias"]);
    console.log(
      "Agent note metadata schema, approval, one write and shared readback verified",
    );
    await b.unroute("**/api/ai/chat");
    const grouped = title + " grouped";
    let attempts = 0;
    await b.route("**/api/ai/tools/update_resource", (route) => {
      if (
        route.request().method() === "POST" &&
        !route.request().postDataJSON().preview &&
        ++attempts === 1
      )
        return route.fulfill({ status: 503, json: { error: "temporary" } });
      return route.continue();
    });
    await b.route("**/api/ai/chat", (route) => {
      const prompt = JSON.parse(route.request().postDataJSON().prompt);
      const steps = ["create_note", "update_resource"].map((target, i) => ({
        op: "operation",
        target,
        text: prompt.definitions
          ? JSON.stringify(
              i
                ? {
                    id: "$1.id",
                    expectedRevision: "$1.revision",
                    title: grouped,
                  }
                : { title: grouped + " draft", text: "demo" },
            )
          : undefined,
      }));
      return route.fulfill({
        contentType: "text/event-stream",
        body:
          "data: " +
          JSON.stringify({ text: JSON.stringify({ steps }) }) +
          '\n\ndata: {"done":true}\n\n',
      });
    });
    await panel.locator("textarea").fill("创建笔记并重命名");
    await panel.getByLabel("发送给 AI").click();
    const groupedConfirm = panel.getByRole("button", {
      name: "确认执行",
      exact: true,
    });
    await expect(groupedConfirm).toBeVisible({ timeout: 15000 });
    expect(writes).toBe(1);
    await groupedConfirm.click();
    await panel
      .getByRole("button", { name: "继续执行" })
      .click({ timeout: 15000 });
    await expect(panel.getByText("执行回执 · 已完成")).toBeVisible({
      timeout: 15000,
    });
    expect(writes).toBe(2);
    expect(attempts).toBe(2);
    await panel.getByText("查看变更").last().click();
    const ids = (await panel.innerText()).match(/mcp-[0-9a-f-]{36}/g);
    expect((await both("read_resource", { id: ids.at(-1) })).title).toBe(
      grouped,
    );
    console.log(
      "Agent dependent writes resume without repeating successful steps",
    );
    await panel
      .getByRole("button", { name: "撤销", exact: true })
      .last()
      .click();
    await panel.getByRole("button", { name: "确认移入回收站" }).click();
    await expect(
      panel.getByText("已撤销", { exact: false }).last(),
    ).toBeVisible({ timeout: 15000 });
    console.log("Version-checked group undo verified");
    await b.unroute("**/api/ai/chat");
    const originalChain = [
      [
        "create_table",
        {
          title: "AI demo",
          fields: [{ id: "name", title: "事项", type: "text" }],
        },
      ],
      [
        "create_field",
        {
          id: "$1.id",
          expectedRevision: "$1.revision",
          field: { id: "done", title: "完成", type: "check" },
        },
      ],
      ...["设计", "开发", "验收"].map((name, j) => [
        "create_record",
        {
          id: "$1.id",
          expectedRevision: "$" + (j + 2) + ".revision",
          cells: { name },
        },
      ]),
    ];
    let corrected = false;
    await b.route("**/api/ai/chat", (route) => {
      const prompt = JSON.parse(route.request().postDataJSON().prompt);
      if (prompt.correction?.includes("Sensitive")) corrected = true;
      const chain = corrected
        ? [
            [
              "create_table",
              {
                title: "AI demo",
                fields: [
                  { id: "name", title: "事项", type: "text" },
                  { id: "done", title: "完成", type: "check" },
                ],
              },
            ],
            ...["设计", "开发", "验收"].map((name, j) => [
              "create_record",
              {
                id: "$1.id",
                expectedRevision: "$" + (j + 1) + ".revision",
                cells: { name },
              },
            ]),
            ["read_resource", { id: "$1.id" }],
          ]
        : originalChain;
      const steps = chain.map(([target, args]) => ({
        op: "operation",
        target,
        text: prompt.definitions ? JSON.stringify(args) : undefined,
      }));
      return route.fulfill({
        contentType: "text/event-stream",
        body:
          "data: " +
          JSON.stringify({ text: JSON.stringify({ steps }) }) +
          '\n\ndata: {"done":true}\n\n',
      });
    });
    await panel
      .locator("textarea")
      .fill("新建表格，添加完成列并写入设计、开发、验收三行");
    await panel.getByLabel("发送给 AI").click();
    await expect(groupedConfirm).toBeVisible({ timeout: 15000 });
    const tableResponse = b.waitForResponse(
      (res) =>
        res.url().endsWith("/api/ai/tools/create_table") &&
        res.request().method() === "POST" &&
        !res.request().postDataJSON().preview,
      { timeout: 15000 },
    );
    await groupedConfirm.click();
    const createdTable = await (await tableResponse).json();
    expect(createdTable.id).toBeTruthy();

    await expect(panel.getByText("执行回执 · 已完成").last()).toBeVisible({
      timeout: 15000,
    });
    await panel.getByText("查看变更").last().click();
    expect(corrected).toBe(true);
    await expect(panel).toContainText(createdTable.id);
    const sheet = await both("read_resource", { id: createdTable.id });
    expect(sheet.rows.map((row) => row.cells.name)).toEqual([
      "设计",
      "开发",
      "验收",
    ]);
    expect(sheet.fields.map((f) => f.id)).toEqual(["name", "done"]);
    console.log(
      "Five-step create table, field, three rows verified via MCP and HTTP",
    );
    await both("ensure_note_map", { mutationId: randomUUID() });
    const mapRead = () => both("list_blocks", { id: "luma-global-map" });
    const state = await mapRead();
    const noteMap = state.pageStyle.noteMap ?? {
      version: 1,
      positions: [],
      collapsed: [],
      annotations: [],
    };
    const serverRemark = "Map API " + randomUUID().slice(0, 8);
    const serverWrite = await both("set_page_style", {
      id: "luma-global-map",
      expectedRevision: state.revision,
      mutationId: randomUUID(),
      style: {
        noteMap: {
          ...noteMap,
          annotations: [
            ...noteMap.annotations,
            {
              id: randomUUID(),
              type: "text",
              x: 400,
              y: 500,
              width: 180,
              height: 20,
              text: serverRemark,
              boundElements: [],
            },
          ],
        },
      },
    });
    async function localMap(page) {
      return page.evaluate(
        () =>
          new Promise((resolve, reject) => {
            const profile = JSON.parse(
              localStorage.getItem("luma-profile") || "null",
            );
            if (!profile?.userId) return reject(Error("profile missing"));
            const req = indexedDB.open("luma:personal:" + profile.userId);
            req.onerror = () => reject(req.error);
            req.onsuccess = () => {
              const db = req.result;
              const tx = db.transaction("resources");
              const item = tx.objectStore("resources").get("luma-global-map");
              tx.oncomplete = () => {
                resolve(item.result?.pageStyle?.noteMap);
                db.close();
              };
            };
          }),
      );
    }
    for (const page of [a, b]) {
      await page.setViewportSize({ width: 1440, height: 960 });
      await page.goto(url + "#/note-map");
      await expect(page.getByTestId("note-map-canvas")).toBeVisible({
        timeout: 30000,
      });
      await expect
        .poll(
          async () =>
            (await localMap(page))?.annotations.some(
              (x) => x.text === serverRemark,
            ),
          { timeout: 25000 },
        )
        .toBe(true);
    }
    const afterOpen = await mapRead();
    expect(afterOpen.revision).toBe(serverWrite.revision);
    expect(
      afterOpen.pageStyle.noteMap.annotations.some(
        (x) => x.text === serverRemark,
      ),
    ).toBe(true);
    const webRemark = "Map Browser " + randomUUID().slice(0, 8);
    await a.mouse.click(1380, 870);
    await a.keyboard.press("Escape");
    await a.keyboard.press("t");
    await a.mouse.click(1200, 700);
    await a.keyboard.insertText(webRemark);
    await a.keyboard.press("Escape");
    await expect
      .poll(
        async () =>
          (await localMap(a))?.annotations.some((x) => x.text === webRemark),
        { timeout: 25000 },
      )
      .toBe(true);
    await expect
      .poll(
        async () =>
          (await localMap(b))?.annotations.some((x) => x.text === webRemark),
        { timeout: 30000 },
      )
      .toBe(true);
    expect(
      (await mapRead()).pageStyle.noteMap.annotations.some(
        (x) => x.text === webRemark,
      ),
    ).toBe(true);
    console.log(
      "Note map API and browser edits sync across two independent workspaces",
    );
    const mapBeforeCatalog = await mapRead();
    const catalog = await both("query_note_library");
    const syncView = {
      id: "nv-sync",
      title: "Synced properties",
      kind: "note",
      query: "Property sample",
      filter: "",
      sort: false,
      conditions: [{ field: "np-status", op: "is", value: "Open" }],
    };
    await both("set_note_library", {
      id: "luma-default-board",
      expectedRevision: catalog.revision,
      mutationId: randomUUID(),
      config: { ...catalog.config, views: [syncView] },
    });
    for (const p of [a, b]) {
      await p.goto(url + "#/all");
      const library = p.locator(".library");
      await expect(library.locator("canvas")).toBeVisible({ timeout: 30000 });
      await expect(
        library.getByLabel("选择 笔记地图", { exact: true }),
      ).toHaveCount(0);
      await library
        .getByRole("button", { name: "Synced properties", exact: true })
        .click({ timeout: 16000 });
      await expect(
        library.getByLabel("选择 Other property sample"),
      ).toBeVisible({ timeout: 16000 });
      await expect(library.getByLabel(/^选择 /)).toHaveCount(1);
    }
    await a.locator(".library").getByLabel("Other property sample操作").click();
    await a.getByRole("menuitem", { name: "编辑笔记属性" }).click();
    await a.getByLabel("Status", { exact: true }).click();
    await a.getByRole("option", { name: "Done", exact: true }).click();
    await a.getByRole("button", { name: "保存", exact: true }).click();
    await expect(b.locator(".library").getByText("暂无内容")).toBeVisible({
      timeout: 16000,
    });
    const refreshed = await both("query_note_library", { viewId: "nv-sync" });
    expect(refreshed.total).toBe(0);
    console.log(
      "Two browsers and MCP/HTTP synchronized saved note views and original note properties",
    );
    expect(await mapRead()).toEqual(mapBeforeCatalog);
    // Both signed-in contexts go offline before any canonical daily note exists.
    // Their independent edits must converge to one date + a recoverable conflict
    // copy, or a single canonical note containing both entries.
    for (const page of [a,b]) {
      await page.goto(url + "#/daily");
      await expect(page.locator(".daily-hub")).toBeVisible({timeout:60000});
      await expect(page.getByRole("status")).toHaveText("已同步",{timeout:60000});
    }
    const civilDate=(await a.locator(".daily-header").innerText()).match(/\d{4}-\d{2}-\d{2}/)?.[0];
    expect(civilDate).toBeTruthy();
    expect((await both("query_daily_notes",{from:civilDate,to:civilDate})).total).toBe(0);
    const markerA="Offline daily A "+randomUUID(), markerB="Offline daily B "+randomUUID();
    for (const [page,marker] of [[a,markerA],[b,markerB]]) {
      await page.context().setOffline(true);
      await page.getByRole("textbox",{name:"今日速记",exact:true}).fill(marker);
      await page.getByRole("button",{name:"添加到今日笔记",exact:true}).click();
      await expect(page.locator(".daily-left")).toContainText("已记录");
      await page.getByRole("button",{name:"打开今日笔记",exact:true}).click();
      await expect(page.locator(".tiptap")).toContainText(marker);
      await expect(page.getByRole("status")).toHaveText(/待同步|离线 · 等待重试/, {timeout:60000});
    }
    await b.context().setOffline(false);
    await expect(b.getByRole("status")).toHaveText("已同步", {timeout:60000});
    await expect.poll(async()=>{
      const r=await both("query_daily_notes",{from:civilDate,to:civilDate});
      return r.total;
    },{timeout:60000}).toBe(1);
    await a.context().setOffline(false);
    // HTTP and MCP are separate reads, not an atomic snapshot. Wait for the
    // pending offline edit to finish syncing before asserting endpoint parity.
    await expect(a.getByRole("status")).toHaveText("已同步", {timeout:60000});
    await expect.poll(async()=>{
      const resources=await both("list_resources");
      const ids=resources.filter(r=>r.kind==="note" && (r.id==="luma-daily-"+civilDate||r.title?.includes("冲突副本"))).map(r=>r.id);
      const notes=await Promise.all(ids.map(id=>both("read_resource",{id})));
      const docs=JSON.stringify(notes.map(r=>r.doc));
      return docs.includes(markerA)&&docs.includes(markerB);
    },{timeout:60000}).toBe(true);
    expect((await both("query_daily_notes",{from:civilDate,to:civilDate})).total).toBe(1);
    console.log("Two offline civil-date daily captures preserve both entries and exactly one daily identity");
    if (knowledge) await (await import("./knowledge-loop.mjs")).knowledgeBrowser(url, [a,b], knowledge, expect);

    const transfer = await both("create_note", {
      title: "Clipboard transfer", text: "Attach here", mutationId: randomUUID(),
    });
    await b.setViewportSize({ width: 390, height: 820 });
    // Simulate a suspended phone which missed the WebSocket notification.
    await b.routeWebSocket("**/api/socket", () => {});
    for (const page of [a, b]) {
      await page.goto(url + "#" + transfer.id);
      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(page.locator(".tiptap").first()).toContainText("Attach here", {timeout: 15000});
      await expect(page.getByRole("status", {includeHidden:true}).first()).toHaveText("已同步", {timeout: 15000});
    }
    const size = 3 * 1024 * 1024 + 73;
    await a.locator(".tiptap").first().evaluate((el, size) => {
      const clipboardData = new DataTransfer();
      clipboardData.items.add(new File([new Uint8Array(size).fill(71)], "paste.bin", {type: "application/octet-stream"}));
      el.dispatchEvent(new ClipboardEvent("paste", {clipboardData, bubbles: true, cancelable: true}));
    }, size);
    await expect(a.getByRole("link", {name:"paste.bin"})).toBeVisible({timeout:10000});
    await expect.poll(async () => JSON.stringify(await both("read_resource", {id:transfer.id})), {timeout:20000}).toContain("paste.bin");
    console.log("Desktop clipboard attachment reached Worker");
    await b.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    const attachment = b.getByRole("link", {name:"paste.bin"});
    await expect(attachment).toBeVisible({timeout:8000});
    expect(await attachment.evaluate(async el => {
      const bytes = new Uint8Array(await (await fetch(el.href)).arrayBuffer());
      return [bytes.length, bytes.every(v => v === 71)];
    })).toEqual([size,true]);
    console.log("Mobile foreground recovered missed attachment and verified all bytes");
    const reviewNote = await both("create_note", {
      title: "项目计划",
      text: "Attach here",
      mutationId: randomUUID(),
    });
    await a.goto(url + "#" + reviewNote.id);
    await a.reload({ waitUntil: "domcontentloaded" });

    await expect(a.locator(".tiptap").first()).toContainText("Attach here", {
      timeout: 15000,
    });
    await expect(
      a.getByRole("status", { includeHidden: true }).first(),
    ).toHaveText("已同步", { timeout: 15000 });
    await a.getByRole("button", { name: "分享", exact: true }).click();
    await a.getByText("新建链接", { exact: true }).click();
    await a.getByPlaceholder("链接名称（可选）").fill("Review");
    await a.getByRole("button", { name: "可编辑", exact: true }).click();
    await a.getByRole("switch", { name: "访问密码" }).click();
    await a.getByPlaceholder("至少 6 位密码").fill("guest-test");
    await a.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await a.getByText("创建并复制链接", { exact: true }).click();
    await expect(a.getByLabel("管理 Review")).toBeVisible({ timeout: 10000 });
    const address = await a.evaluate(() => navigator.clipboard.readText());
    expect(address).toContain("/s/links/g-");
    if (process.env.LUMA_LINK_REVIEW) {
      await a.screenshot({ path: "/tmp/link-desktop.png" });
      await a.setViewportSize({ width: 390, height: 844 });
      await a.getByText("新建链接", { exact: true }).click();
      await a.waitForTimeout(300);
      await a.screenshot({ path: "/tmp/link-mobile.png" });
      await a.getByRole("button", { name: "返回", exact: true }).click();
      await a.setViewportSize({ width: 1280, height: 800 });
    }
    async function visitor() {
      const p = await browser.newPage();
      await p.goto(address);
      await p
        .getByPlaceholder("访问密码")
        .fill("guest-test", { timeout: 30000 });
      await p.getByText("确认进入").click();
      await expect(p.getByLabel("正文 1", { exact: true })).toHaveValue(
        "Attach here",
      );
      return p;
    }
    const first = await visitor(),
      second = await visitor();
    await first.getByLabel("正文 1", { exact: true }).fill("Updated");
    await first.getByText("保存修改").click();
    await expect(first.getByRole("status")).toHaveText("已保存");
    await second.getByLabel("正文 1", { exact: true }).fill("My draft");
    await second.getByText("保存修改").click();
    await expect(second.getByRole("status")).toContainText("草稿仍在当前页");
    await expect(second.getByLabel("正文 1", { exact: true })).toHaveValue(
      "My draft",
    );
    if (process.env.LUMA_LINK_REVIEW)
      await second.screenshot({ path: "/tmp/link-guest.png" });
    await a.keyboard.press("Escape");
    await a.getByLabel("切换工作区").click();
    await a.getByText("个人设置", { exact: true }).click();
    await a.getByRole("button", { name: "分享管理", exact: true }).click();
    await expect(a.getByLabel("管理 Review")).toBeVisible();
    if (process.env.LUMA_LINK_REVIEW) {
      await a.waitForTimeout(500);
      await a.screenshot({ path: "/tmp/link-global.png" });
    }
    console.log(
      "Share management, password and two anonymous editors with draft conflict verified",
    );

  } finally {
    await browser?.close();
    if (usePreview)
      await new Promise((resolve) => server.httpServer.close(resolve));
    else await server.close();
  }
}
