import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";

export async function clipperCases(base, existingCookie) {
  assert.ok(base.startsWith("http://127.0.0.1:"));
  let cookie = existingCookie ?? "";
  let token = "";
  async function request(path, body, extra = {}) {
    const res = await fetch(base + path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Origin: base,
        ...(token
          ? { Authorization: "Bearer " + token }
          : { "X-Luma": "1", Cookie: cookie }),
        ...extra,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (path === "/api/register")
      cookie = res.headers
        .getSetCookie()
        .map((s) => s.split(";")[0])
        .join("; ");
    return {
      status: res.status,
      result: await res.json(),
      headers: res.headers,
    };
  }
  if (!cookie)
    assert.equal(
      (
        await request("/api/register", {
          email: "clipper@example.org",
          password: process.env.LUMA_TEST_KEY,
          name: "Clipper test",
        })
      ).status,
      200,
    );
  async function key(level, props = {}) {
    token = "";
    const res = await request("/api/tokens", { level, ...props });
    assert.equal(res.status, 200);
    token = res.result.key;
    return res.result;
  }
  async function rpc(method, params) {
    const { result } = await request("/mcp", {
      jsonrpc: "2.0",
      id: 1,
      method,
      params,
    });
    return result;
  }
  async function both(name, args = {}, status = 200) {
    const http = await request("/api/v1/" + name, args);
    assert.equal(http.status, status, name + " " + (http.result.error ?? ""));
    const mcp = await rpc("tools/call", { name, arguments: args });
    if (status === 200) {
      assert.ok(
        mcp.result && !mcp.result.isError,
        name + " " + JSON.stringify(mcp),
      );
      assert.deepEqual(
        JSON.parse(mcp.result.content[0].text),
        http.result,
        name,
      );
    } else
      assert.ok(
        mcp.error || mcp.result?.isError,
        name + " unexpectedly allowed",
      );
    return http.result;
  }
  const capture = (p = {}) => ({
    title: "Clipper example",
    url: "https://example.org/clip?a=1&utm_source=x#fragment",
    capturedAt: "2026-12-25T06:00:00.000Z",
    mode: "selection",
    text: "Original selection <script>not executed</script>\nSecond paragraph",
    mutationId: uuid(),
    ...p,
  });
  const write = (r, p = {}) => ({
    id: r.id,
    expectedRevision: r.revision,
    mutationId: uuid(),
    ...p,
  });
  for (const invalid of [
    {},
    { expires: Date.now() + 8 * 86400000 },
    { expires: Date.now() + 86400000, scopes: ["share"] },
  ])
    assert.equal(
      (await request("/api/tokens", { level: "clipper", ...invalid })).status,
      400,
    );
  const read = await key("read");
  assert.equal((await both("list_clip_targets")).clipper, false);
  await both("clip_web_page", capture(), 403);
  const manager = await key("manage", { scopes: ["purge"] });
  const folder = await both("create_folder", {
    title: "Clip folder",
    mutationId: uuid(),
  });
  const note = await both("create_note", {
    title: "Clip target",
    text: "Retain original",
    parent: folder.id,
    mutationId: uuid(),
  });
  const home = await both("ensure_default_board", { mutationId: uuid() });
  const homeState = await both("read_resource", { id: home.id });
  let config = homeState.noteLibraryConfig ??
    homeState.pageStyle?.noteLibrary ?? { fields: [], views: [], tags: [] };
  config = {
    ...config,
    tags: [
      ...(config.tags ?? []),
      { id: "nt-clip-test", name: "Clipper test" },
    ],
  };
  await both("set_note_library", write(homeState, { config }));
  const tokenManager = manager.key;
  const dedicated = await key("clipper", {
    name: "Temporary browser clipper",
    expires: Date.now() + 6 * 86400000,
  });
  const extensionOrigin = "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
  assert.equal(
    (
      await request(
        "/api/v1/list_clip_targets",
        {},
        { Origin: extensionOrigin },
      )
    ).status,
    200,
  );
  const cors = await fetch(base + "/api/v1/clip_web_page", {
    method: "OPTIONS",
    headers: {
      Origin: extensionOrigin,
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "authorization,content-type",
    },
  });
  assert.equal(cors.status, 204);
  assert.equal(
    cors.headers.get("Access-Control-Allow-Origin"),
    extensionOrigin,
  );
  assert.equal(
    (
      await request(
        "/api/v1/list_clip_targets",
        {},
        { Origin: "https://example.org" },
      )
    ).status,
    403,
  );
  const targets = await both("list_clip_targets", { limit: 200 });
  assert.equal(targets.clipper, true);
  assert.equal(targets.expiresAt > Date.now(), true);
  assert.ok(targets.items.some((r) => r.id === note.id && r.kind === "note"));
  assert.ok(targets.tags.some((t) => t.id === "nt-clip-test"));
  assert.ok(
    targets.items.every(
      (r) =>
        !Object.hasOwn(r, "doc") &&
        !Object.hasOwn(r, "noteMetadata") &&
        !Object.hasOwn(r, "webClips"),
    ),
  );
  assert.equal(
    targets.items.some((r) => r.id === home.id),
    false,
  );
  assert.deepEqual(
    (await request("/api/v1")).result.operations.map((r) => r.name).sort(),
    ["clip_web_page", "list_clip_targets"],
  );
  assert.deepEqual(
    (await rpc("tools/list", {})).result.tools.map((r) => r.name).sort(),
    ["clip_web_page", "list_clip_targets"],
  );
  await both("read_resource", { id: note.id }, 403);
  await both(
    "create_note",
    { title: "not allowed", text: "blocked", mutationId: uuid() },
    403,
  );
  assert.ok([401, 403].includes((await request("/api/tokens")).status));
  await both("clip_web_page", capture({ url: "javascript:alert(1)" }), 400);
  await both("clip_web_page", capture({ tagIds: ["nt-missing"] }), 400);
  await both(
    "clip_web_page",
    capture({
      target: {
        kind: "note",
        id: home.id,
        expectedRevision: homeState.revision,
      },
    }),
    400,
  );
  const first = capture({ tagIds: ["nt-clip-test"] });
  const saved = await both("clip_web_page", first);
  assert.equal(saved.duplicate, false);
  assert.deepEqual(await both("clip_web_page", first), saved);
  await both(
    "clip_web_page",
    { ...first, text: "new payload under same mutation ID" },
    409,
  );
  const same = await both(
    "clip_web_page",
    capture({ url: "https://example.org/clip?a=1&fbclid=abc#other" }),
  );
  assert.deepEqual(same, { ...saved, duplicate: true });
  const different = capture({ text: "Another selection" });
  const conflict = await both("clip_web_page", different);
  assert.deepEqual(conflict, {
    ...saved,
    duplicate: true,
    conflict: "different-content",
  });
  assert.deepEqual(await both("clip_web_page", different), conflict);
  const more = capture({
    text: different.text,
    target: {
      kind: "note",
      id: conflict.id,
      expectedRevision: conflict.revision,
    },
  });
  const added = await both("clip_web_page", more);
  assert.equal(added.id, saved.id);
  assert.equal(added.revision, saved.revision + 1);
  assert.equal(added.duplicate, false);
  const folderClip = await both(
    "clip_web_page",
    capture({
      url: "https://example.org/folder",
      target: {
        kind: "folder",
        id: folder.id,
        expectedRevision: folder.revision,
      },
    }),
  );
  await both(
    "clip_web_page",
    capture({
      url: "https://example.org/append-stale",
      target: {
        kind: "note",
        id: note.id,
        expectedRevision: note.revision + 20,
      },
    }),
    409,
  );
  const appended = await both(
    "clip_web_page",
    capture({
      url: "https://example.org/append",
      target: { kind: "note", id: note.id, expectedRevision: note.revision },
    }),
  );
  token = tokenManager;
  assert.equal(
    (
      await request(
        "/api/v1/list_clip_targets",
        {},
        { Origin: extensionOrigin },
      )
    ).status,
    403,
  );
  const stored = await both("read_resource", { id: saved.id });
  assert.equal(stored.webClips.length, 2);
  assert.equal(stored.webClips[0].canonicalUrl, "https://example.org/clip?a=1");
  assert.equal(stored.webClips[0].url, first.url);
  assert.ok(stored.reminders.some((r) => r.title.includes("网页剪藏")));
  assert.ok(stored.noteMetadata.tagIds.includes("nt-clip-test"));
  assert.match(JSON.stringify(stored.doc), /Another selection/);
  assert.match(JSON.stringify(stored.doc), /not executed/);
  assert.equal(
    (await both("read_resource", { id: folderClip.id })).parent,
    folder.id,
  );
  assert.match(
    JSON.stringify((await both("read_resource", { id: appended.id })).doc),
    /Retain original/,
  );
  const renamed = await both(
    "update_resource",
    write(added, { title: "Moved clip", parent: folder.id }),
  );
  assert.deepEqual(
    (await both("read_resource", { id: saved.id })).webClips,
    stored.webClips,
  );
  const movedDuplicate = await both("clip_web_page", capture());
  assert.equal(movedDuplicate.id, saved.id);
  assert.equal(movedDuplicate.duplicate, true);
  const trashed = await both("trash_resource", write(renamed));
  await both("clip_web_page", capture(), 409);
  const restored = await both("restore_resource", write(trashed));
  assert.equal((await both("clip_web_page", capture())).id, saved.id);
  assert.equal(
    (await both("read_resource", { id: restored.id })).webClips.length,
    2,
  );
  token = "";
  assert.equal(
    (
      await request("/api/tokens/" + dedicated.id, {
        action: "permissions",
        revision: 1,
        level: "edit",
        scopes: [],
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await request("/api/tokens/" + dedicated.id, {
        action: "rotate",
        revision: 1,
        expires: null,
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await request("/api/tokens/" + dedicated.id, {
        action: "revoke",
        revision: 1,
      })
    ).status,
    200,
  );
  token = dedicated.key;
  assert.equal((await request("/api/v1/list_clip_targets", {})).status, 401);
  console.log(
    "Web clipper: dedicated 7-day scope, restricted catalog/CORS, MCP+HTTP parity, exact replay, different text conflict/explicit append, folder/note targets, inbox, tags, moved/trashed/restored dedupe and revoke verified",
  );
}

if (process.env.LUMA_CASE === "clipper") {
  await clipperCases(process.env.LUMA_TEST_URL);
}
