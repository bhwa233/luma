import { chromium, expect } from "@playwright/test";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

// Exercise the current sources against the isolated Worker, even when the
// local public assets predate the change. Never point at a user's workspace.
export async function boardSync(base, both) {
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
    proxy: { "/api": { target: base, ws: true } },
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
  } finally {
    await browser?.close();
    if (usePreview)
      await new Promise((resolve) => server.httpServer.close(resolve));
    else await server.close();
  }
}
