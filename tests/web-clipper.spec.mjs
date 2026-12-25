import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { capturePage } from "../extensions/web-clipper/capture.js";
import {
  serviceOrigin,
  hostPermission,
  upsertDraft,
  retryAllowed,
} from "../extensions/web-clipper/state.js";
import {
  normalizeClipUrl,
  webClipInput,
  webClipSourceSchema,
  applyWebClip,
  clipTextHash,
  validHome,
} from "../packages/contracts/src/index.ts";

const directory = resolve("extensions/web-clipper");
const token = "luma_aaaaaaaaaaaaaaaaaaaaaa";
const sample = (suffix = "one", text = "第一个选区") => ({
  title: "城市漫步 " + suffix,
  url: "https://example.org/" + suffix + "?utm_source=test#fragment",
  site: "example.org",
  capturedAt: "2026-12-25T06:00:00.000Z",
  selection: text,
  article: "正文首段\n正文末段",
  truncated: { selection: false, article: false },
});
const data = {
  items: [
    {
      id: "folder-1",
      kind: "folder",
      title: "我的文件夹",
      path: "根目录",
      revision: 2,
    },
    {
      id: "note-1",
      kind: "note",
      title: "我的笔记",
      path: "我的文件夹",
      revision: 4,
    },
  ],
  tags: [{ id: "nt-test", name: "研究" }],
  offset: 0,
  more: false,
  clipper: true,
  expiresAt: Date.now() + 86400000,
};

test("剪藏契约：安全 URL、来源、原位追加、保留元数据和收件箱", async () => {
  expect(
    normalizeClipUrl("HTTPS://EXAMPLE.ORG:443/a?z=2&utm_medium=s&a=1#x"),
  ).toBe("https://example.org/a?a=1&z=2");
  expect(normalizeClipUrl("https://example.org/a?q=1&q=2")).not.toBe(
    normalizeClipUrl("https://example.org/a?q=2&q=1"),
  );
  expect(() => normalizeClipUrl("file:///tmp/private")).toThrow();
  const input = {
    title: "Title",
    url: "https://example.org/?utm_source=x#x",
    capturedAt: "2026-12-25T06:00:00.000Z",
    mode: "selection",
    text: "<script>plain text</script>\nA",
    mutationId: crypto.randomUUID(),
  };
  expect(
    webClipInput.safeParse({
      ...input,
      url: "https://user:password@example.org",
    }).success,
  ).toBe(false);
  const created = applyWebClip(webClipInput.parse(input), undefined, {
    fields: [],
    views: [],
  });
  expect(created.webClips[0].contentHash).toBe(clipTextHash(input.text));
  expect(created.reminders[0].title).toContain("网页剪藏");
  expect(created.doc.content[1].content[0].text).toBe(
    "<script>plain text</script>",
  );
  expect(
    webClipSourceSchema.safeParse({ ...created.webClips[0], url: "invalid" })
      .success,
  ).toBe(false);
  expect(validHome({ ...created, id: "luma-default-board" })).toBe(false);
  expect(
    validHome({ ...created, detailOf: { table: "table1", row: "row1" } }),
  ).toBe(false);
  const appended = applyWebClip(
    webClipInput.parse({
      ...input,
      url: "https://example.org/another",
      mutationId: crypto.randomUUID(),
      target: { kind: "note", id: created.id, expectedRevision: 0 },
    }),
    created,
    { fields: [], views: [] },
  );
  expect(appended.id).toBe(created.id);
  expect(appended.revision).toBe(1);
  expect(appended.webClips).toHaveLength(2);
  expect(appended.reminders).toHaveLength(1);
  expect(() =>
    applyWebClip(
      webClipInput.parse({
        ...input,
        target: { kind: "note", id: created.id, expectedRevision: 1 },
      }),
      created,
      { fields: [], views: [] },
    ),
  ).toThrow();
  expect(serviceOrigin("https://my-luma.example.org/")).toBe(
    "https://my-luma.example.org",
  );
  expect(hostPermission("http://127.0.0.1:5214")).toBe("http://127.0.0.1/*");
  for (const bad of [
    "http://example.org",
    "https://example.org/private",
    "https://a:b@example.org",
    "javascript:alert(1)",
  ])
    expect(() => serviceOrigin(bad)).toThrow();
  const d = { payload: { mutationId: "x" }, connectionId: "a" };
  expect(upsertDraft([d], { ...d, state: "queued" })).toHaveLength(1);
  expect(retryAllowed(d, { id: "b" })).toBe(false);
  expect(retryAllowed({ ...d, connectionId: null }, { id: "b" })).toBe(true);
  const manifest = JSON.parse(
    await readFile(resolve(directory, "manifest.json"), "utf8"),
  );
  expect(manifest.manifest_version).toBe(3);
  expect(manifest.permissions.sort()).toEqual([
    "activeTab",
    "scripting",
    "storage",
  ]);
  expect(manifest.host_permissions).toBeUndefined();
  expect(manifest.content_scripts).toBeUndefined();
});
test("真实浏览器提取选区和正文，不读取隐藏内容、脚本或表单", async ({
  page,
}) => {
  await page.setContent(
    '<title>Sample</title><nav>navigation private</nav><main><article><h1>Title</h1><p id="pick">可选正文选区</p><p>第二段</p><p hidden>秘密隐藏</p><div style="display:none">hidden style</div><form><input value="private-password"><p>form text</p></form><script type="text/plain">script-secret</script><aside>sidebar</aside></article></main>',
  );
  await page.evaluate(() => {
    const range = document.createRange();
    range.selectNodeContents(document.querySelector("#pick"));
    const s = getSelection();
    s.removeAllRanges();
    s.addRange(range);
  });
  const result = await page.evaluate(capturePage);
  expect(result.selection).toBe("可选正文选区");
  expect(result.article).toContain("Title");
  expect(result.article).toContain("第二段");
  expect(result.article).not.toMatch(
    /秘密隐藏|private-password|navigation private|hidden style|script-secret|form text|sidebar/,
  );
});

test("Chrome popup 实际入口：服务授权、离线草稿跨重启、丢失确认重试及同网址不同选区", async ({
  browser,
}) => {
  test.setTimeout(90000);
  const files = await readdir(directory);
  const server = createServer(async (req, res) => {
    const name = new URL(req.url, "http://localhost").pathname.slice(1);
    if (!files.includes(name)) {
      res.writeHead(404).end();
      return;
    }
    const type = name.endsWith(".js")
      ? "text/javascript"
      : name.endsWith(".css")
        ? "text/css"
        : name.endsWith(".html")
          ? "text/html"
          : "application/json";
    res.writeHead(200, { "Content-Type": type });
    res.end(await readFile(resolve(directory, name)));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const origin = "http://127.0.0.1:" + server.address().port;
  let ctx, page;
  const receipts = new Map();
  const requests = [];
  let online = true,
    failAck = true,
    different = false;
  async function open(state, fixture) {
    const c = await browser.newContext({
      viewport: { width: 390, height: 600 },
      storageState: state,
    });
    await c.addInitScript(
      ({ fixture }) => {
        const storageKey = "clipper-storage";
        const get = () => JSON.parse(localStorage.getItem(storageKey) || "{}");
        window.chrome = {
          storage: {
            local: {
              get: async () => get(),
              set: async (data) =>
                localStorage.setItem(
                  storageKey,
                  JSON.stringify({ ...get(), ...data }),
                ),
              setAccessLevel: async (data) =>
                localStorage.setItem("clipper-level", JSON.stringify(data)),
            },
          },
          permissions: {
            getAll: async () => ({
              origins: JSON.parse(
                localStorage.getItem("clipper-origins") || "[]",
              ),
            }),
            request: async ({ origins }) => {
              localStorage.setItem("clipper-origins", JSON.stringify(origins));
              return true;
            },
            remove: async ({ origins }) => {
              localStorage.setItem(
                "clipper-origins",
                JSON.stringify(
                  JSON.parse(
                    localStorage.getItem("clipper-origins") || "[]",
                  ).filter((o) => !origins.includes(o)),
                ),
              );
              return true;
            },
          },
          tabs: { query: async () => [{ id: 1 }], create: async () => {} },
          scripting: { executeScript: async () => [{ result: fixture }] },
        };
      },
      { fixture },
    );
    const p = await c.newPage();
    await p.route(origin + "/api/v1/list_clip_targets", async (r) => {
      const args = r.request().postDataJSON();
      await r.fulfill({
        json: {
          ...data,
          items: args.kind
            ? data.items.filter((i) => i.kind === args.kind)
            : data.items,
        },
      });
    });
    await p.route(origin + "/api/v1/clip_web_page", async (r) => {
      const body = r.request().postDataJSON();
      requests.push(body);
      if (!online) return r.abort("internetdisconnected");
      if (different && body.target.kind === "inbox")
        return r.fulfill({
          json: {
            id: "original-clip",
            revision: 2,
            duplicate: true,
            conflict: "different-content",
          },
        });
      const result = receipts.get(body.mutationId) ?? {
        id: "mcp-" + body.mutationId,
        revision: 0,
        duplicate: false,
      };
      receipts.set(body.mutationId, result);
      if (failAck) {
        failAck = false;
        return r.abort("failed");
      }
      return r.fulfill({ json: result });
    });
    await p.goto(origin + "/popup.html");
    return [c, p];
  }
  const savedDrafts = () =>
    page.evaluate(
      () => JSON.parse(localStorage.getItem("clipper-storage")).drafts,
    );
  try {
    [ctx, page] = await open(undefined, sample());
    await expect(page.locator("#settingsView")).toBeVisible();
    await page.locator("#origin").fill(origin);
    await page.locator("#token").fill(token);
    await page.locator("#check").click();
    await expect(page.locator("#connectionResult")).toContainText("连接正常");
    if (process.env.LUMA_CLIPPER_SHOTS)
      await page.screenshot({
        path: process.env.LUMA_CLIPPER_SHOTS + "/settings.png",
      });
    await page.locator("#saveSettings").click();
    await expect(page.locator("#clipView")).toBeVisible();
    await expect(page.locator("#preview")).toHaveValue("第一个选区");
    const origins = await page.evaluate(() =>
      JSON.parse(localStorage.getItem("clipper-origins")),
    );
    expect(origins).toEqual(["http://127.0.0.1/*"]);
    expect(
      await page.evaluate(
        () => JSON.parse(localStorage.getItem("clipper-level")).accessLevel,
      ),
    ).toBe("TRUSTED_CONTEXTS");
    await page.locator("#addTag").selectOption("nt-test");
    if (process.env.LUMA_CLIPPER_SHOTS)
      await page.screenshot({
        path: process.env.LUMA_CLIPPER_SHOTS + "/popup-default.png",
      });
    await page.locator("#targetKind").selectOption("folder");
    await expect(
      page.locator("#target option[value='folder-1']"),
    ).toBeAttached();
    await page.locator("#target").selectOption("folder-1");
    if (process.env.LUMA_CLIPPER_SHOTS)
      await page.screenshot({
        path: process.env.LUMA_CLIPPER_SHOTS + "/popup.png",
      });
    await page.locator("#send").click();
    await expect(page.locator("#status")).toContainText("草稿已保留");
    const first = (await savedDrafts())[0];
    expect(first.payload.target).toEqual({
      kind: "folder",
      id: "folder-1",
      expectedRevision: 2,
    });
    expect(first.payload.tagIds).toEqual(["nt-test"]);
    expect(receipts.has(first.payload.mutationId)).toBe(true); // server saved but response was lost
    let state = await ctx.storageState();
    await ctx.close();
    ctx = undefined;

    [ctx, page] = await open(state, sample("two", "第二个选区"));
    await expect(page.locator("#draftCount")).toHaveText("1");
    online = false;
    await page.locator("#send").click();
    await expect(page.locator("#draftCount")).toHaveText("2");
    expect((await savedDrafts()).map((d) => d.payload.title).sort()).toEqual([
      "城市漫步 one",
      "城市漫步 two",
    ]);
    const second = (await savedDrafts()).find((d) =>
      d.payload.title.endsWith("two"),
    );
    state = await ctx.storageState();
    await ctx.close();
    ctx = undefined;

    [ctx, page] = await open(state, sample("three", "第三个选区"));
    await expect(page.locator("#draftCount")).toHaveText("2");
    online = true;
    const draftOne = page
      .locator(".draft-entry")
      .filter({ hasText: "城市漫步 one" });
    await draftOne.getByRole("button", { name: "重试", exact: true }).click();
    await expect(page.locator("#draftCount")).toHaveText("1");
    expect(
      requests.filter((r) => r.mutationId === first.payload.mutationId),
    ).toEqual([first.payload, first.payload]);
    await page
      .locator(".draft-entry")
      .filter({ hasText: "城市漫步 two" })
      .getByRole("button", { name: "重试", exact: true })
      .click();
    await expect(page.locator("#draftSection")).toBeHidden();
    expect(
      requests.filter((r) => r.mutationId === second.payload.mutationId),
    ).toEqual([second.payload, second.payload]);
    expect(receipts.size).toBe(2);
    different = true;
    await page.locator("#send").click();
    await expect(page.locator("#status")).toContainText("本次内容未丢失");
    const conflict = (await savedDrafts())[0];
    expect(conflict.mergeTarget).toEqual({
      kind: "note",
      id: "original-clip",
      expectedRevision: 2,
    });
    page.on("dialog", (d) => d.accept());
    await page.getByRole("button", { name: "追加到原笔记" }).click();
    await expect(page.locator("#draftSection")).toBeHidden();
    expect(requests.at(-1).mutationId).not.toBe(conflict.payload.mutationId);
    expect(requests.at(-1).target).toEqual(conflict.mergeTarget);
  } finally {
    await ctx?.close().catch(() => {});
    await new Promise((r) => server.close(r));
  }
});
