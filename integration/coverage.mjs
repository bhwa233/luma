import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import { readFileSync } from "node:fs";
const base = process.env.LUMA_TEST_URL;
if (!base?.startsWith("http://127.0.0.1:") || !process.env.LUMA_TEST_STATE)
  throw Error("Use pnpm test:coverage");
let cookie = "",
  token = "";
async function request(path, data) {
  const r = await fetch(base + path, {
    method: data ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Origin: base,
      ...(token
        ? { Authorization: "Bearer " + token }
        : { "X-Luma": "1", Cookie: cookie }),
    },
    body: data && JSON.stringify(data),
  });
  if (path === "/api/register")
    cookie = r.headers
      .getSetCookie()
      .map((x) => x.split(";")[0])
      .join("; ");
  const result = await r.json();
  return { status: r.status, result };
}
async function access(level, scopes = []) {
  token = "";
  const { status, result } = await request("/api/tokens", {
    level,
    scopes,
  });
  assert.equal(status, 200);
  token = result.key;
  assert.ok(token);
}
assert.equal(
  (
    await request("/api/register", {
      email: "test@example.org",
      password: process.env.LUMA_TEST_KEY,
      name: "Test",
    })
  ).status,
  200,
);
const sessionTurn = {
  id: uuid(),
  thread: uuid(),
  at: Date.now(),
  mode: "Agent",
  question: "test",
  answer: "ready",
  outcome: "answer",
  status: "done",
  model: "test",
  sources: [],
};
assert.equal(
  (await request("/api/ai/session", { action: "save", turn: sessionTurn }))
    .status,
  200,
);
assert.deepEqual(
  (await request("/api/ai/session", { action: "list" })).result.turns,
  [sessionTurn],
);
await request("/api/ai/session", { action: "clear" });
assert.deepEqual(
  (await request("/api/ai/session", { action: "list" })).result.turns,
  [],
);
console.log("Agent sessions and clear verified");
// Exercise the durable path without invoking a paid model.
const planId = uuid();
const start = await request("/api/ai/plan", {
  action: "start",
  id: planId,
  prompt: "test",
  provider: "missing",
  model: "test",
});
assert.equal(start.status, 200);
let plan;
for (let poll = 0; poll < 40; poll++) {
  plan = (await request("/api/ai/plan", { action: "status", id: planId }))
    .result;
  if (plan.status === "complete") break;
  await new Promise((resolve) => setTimeout(resolve, 250));
}
assert.equal(plan.output?.error, "model");
console.log("Background planning provider failure handled");
await access("read");
async function rpc(method, params) {
  const { result } = await request("/mcp", {
    jsonrpc: "2.0",
    id: 1,
    method,
    params,
  });
  assert.ok(result.result, result.error?.message);
  return result.result;
}
const catalog = (await request("/api/v1")).result.operations;
const tools = (await rpc("tools/list", {})).tools;
const keyBeforeAI = token;
token = "";
assert.deepEqual((await request("/api/ai/tools")).result.operations, catalog);
assert.equal(
  (
    await request("/api/ai/tools/transform_page", {
      mode: "Ask",
      scope: "edit",
      confirmed: true,
      args: {},
    })
  ).status,
  403,
);
assert.equal(
  (
    await request("/api/ai/tools/create_note", {
      mode: "Agent",
      scope: "edit",
      confirmed: false,
      args: {},
    })
  ).status,
  403,
);
assert.equal(
  (
    await request("/api/ai/tools/purge_resource", {
      mode: "Agent",
      scope: "purge",
      confirmed: true,
      args: {},
    })
  ).status,
  403,
);
assert.equal(
  (
    await request("/api/ai/tools/purge_resource", {
      mode: "Agent",
      scope: "edit",
      confirmed: true,
      confirmName: "purge_resource",
      args: {},
    })
  ).status,
  403,
);
assert.deepEqual(
  (
    await request("/api/ai/tools/create_note", {
      preview: true,
      args: { title: "incomplete" },
    })
  ).result,
  { valid: false },
);
token = keyBeforeAI;
const labels = readFileSync("packages/contracts/src/operationNames.ts", "utf8");
const names = [...labels.matchAll(/^\s+(\w+):/gm)].map((m) => m[1]).sort();
assert.deepEqual(tools.map((x) => x.name).sort(), names);
assert.deepEqual(catalog.map((x) => x.name).sort(), names);
for (const { name, description, inputSchema, scope } of catalog) {
  const tool = tools.find((t) => t.name === name);
  assert.equal(tool.description, description + " [" + scope + "]", name);
  assert.deepEqual(
    Object.keys(tool.inputSchema.properties).sort(),
    Object.keys(inputSchema.properties).sort(),
    name,
  );
  assert.deepEqual(
    (tool.inputSchema.required ?? []).sort(),
    (inputSchema.required ?? []).sort(),
    name,
  );
}
console.log(
  "HTTP/MCP catalog, permission, parameters and labels",
  names.length,
);
async function both(name, args = {}, status = 200) {
  const http = await request("/api/v1/" + name, args);
  assert.equal(http.status, status, name + " " + (http.result.error ?? ""));
  const mcp = await rpc("tools/call", { name, arguments: args });
  assert.equal(
    !!mcp.isError,
    status !== 200,
    name + " " + mcp.content[0]?.text.slice(0, 100),
  );
  if (status === 200)
    assert.deepEqual(JSON.parse(mcp.content[0].text), http.result, name);
  return http.result;
}
// No valid operation accepts this extra key. Verify fail-closed dispatch for
// every name, including calls that would require publishing or purging.
for (const name of names) {
  await both(name, { unexpectedCoverageParameter: true }, 400);
}
console.log(
  "Strict input rejection verified via both endpoints for",
  names.length,
  "operations",
);
const write = (r, props = {}) => ({
  id: r.id,
  expectedRevision: r.revision,
  mutationId: uuid(),
  ...props,
});
await both("ensure_default_board", { mutationId: uuid() }, 403);
await both("ensure_note_map", { mutationId: uuid() }, 403);
const md = {
  title: "Markdown",
  format: "markdown",
  data: "## Plan\n\n**Cost**\n\n| App | Price |\n|---|---|\n| [Luma](https://luma.bhwa233.com) | $3 |\n\n1. A\n   - B\n\n> *Quote*",
  mutationId: uuid(),
};
await both("import_resource", md, 403);
await access("edit");
{
  const page = await both("import_resource", md);
  const { doc } = await both("read_resource", { id: page.id });
  assert.deepEqual(doc.content.map(b => b.type), [
    "heading", "paragraph", "table", "orderedList", "blockquote",
  ]);
  const [, cost, table, list, quote] = doc.content;
  assert.equal(cost.content[0].marks[0].type, "bold");
  assert.equal(table.content[0].content[0].type, "tableHeader");
  const cell = table.content[1].content[0];
  assert.equal(cell.type, "tableCell");
  assert.equal(cell.content[0].content[0].marks[0].attrs.href, "https://luma.bhwa233.com");
  assert.equal(list.content[0].content[1].type, "bulletList");
  assert.equal(quote.content[0].content[0].marks[0].type, "italic");
  const plain = await both("replace_note", write(page, { text: "**literal**" }));
  assert.equal((await both("read_resource", { id: page.id })).doc.content[0].content[0].text, "**literal**");
  const rich = { format: "markdown", text: md.data };
  await both("replace_note", write(page, rich), 409);
  await both("replace_note", write(plain, rich));
  const replaced = (await both("read_resource", { id: page.id })).doc;
  const oldIds = new Set(doc.content.map(b => b.attrs.block_id));
  for (const [i, b] of replaced.content.entries()) {
    assert.ok(b.attrs.block_id && !oldIds.has(b.attrs.block_id));
    assert.deepEqual(b, { ...doc.content[i], attrs: { ...doc.content[i].attrs, block_id: b.attrs.block_id } });
  }
  assert.equal(replaced.content.length, doc.content.length);
}
{
 const page=await both("create_note",{title:"Linked",text:"Test",mutationId:uuid()})
 const table=await both("create_table",{title:"Source",mutationId:uuid()})
 const first=await both("embed_table",write(page,{tableId:table.id}))
 const swap=write(first,{tableId:table.id,replaceBlockId:first.blockId})
 const second=await both("embed_table",swap)
 assert.equal(first.blockId,second.blockId)
 assert.deepEqual(await both("embed_table",swap),second)
 const config={mode:"off",rules:[]}
 const saved=await both("set_page_style",write(second,{style:{linkage:config}}))
 const read=await both("read_resource",{id:page.id})
 assert.equal(read.doc.content.filter(n=>n.type==="resourceEmbed").length,1)
 assert.deepEqual(read.pageStyle.linkage,config)
 await both("set_page_style",write(saved,{style:{linkage:{mode:"custom",rules:[]}}}),400)
 const locked=await both("set_page_style",write(saved,{style:{locked:true}}))
 await both("set_page_style",write(locked,{style:{linkage:{mode:"auto",rules:[]}}}),400)
}
{
  const targets = [];
  for (const kind of ["folder","table","note"]) {
    const page = await both("create_"+kind,{title:"Icon "+kind,mutationId:uuid(),...(kind==="note"?{text:"Icon"}:{})});
    const icon="lucide:green:Rocket";
    const args=write(page,{style:{icon}});
    const saved=await both("set_page_style",args);
    assert.equal(saved.pageStyle.icon,icon);
    assert.deepEqual(await both("set_page_style",args),saved);
    assert.equal((await both("read_resource",{id:page.id})).pageStyle.icon,icon);
    if (kind!=="note") await both("set_page_style",write(saved,{style:{fullWidth:true}}),400);
    const reset=await both("set_page_style",write(saved,{style:{icon:""}}));
    assert.equal(reset.pageStyle.icon,"");
    targets.push({ id: page.id, expectedRevision: reset.revision });
  }
  const icons = targets.map(({id},i)=>({id,icon:["🌲","📊","lucide:blue:Rocket"][i]}));
  const batch = {targets,patch:{icons},mutationId:uuid()};
  await both("batch_resources",{...batch,targets:targets.map((t,i)=>({...t,expectedRevision:t.expectedRevision+Number(i===2)})),mutationId:uuid()},409);
  const saved=await both("batch_resources",batch);
  assert.deepEqual(await both("batch_resources",batch),saved);
  for(const {id,icon} of icons) assert.equal((await both("read_resource",{id})).pageStyle.icon,icon);
}
const home = await both("ensure_default_board", { mutationId: uuid() });
assert.equal(home.id, "luma-default-board");
assert.deepEqual(
  home,
  await both("ensure_default_board", { mutationId: uuid() }),
);
const original = await both("query_board");
const add = {
  op: "add",
  tile: { id: "sample", title: "Sample", type: "text", w: 4, h: 3 },
  index: 0,
};
const changed = await both("edit_board_tiles", write(home, { edits: [add] }));
assert.equal(changed.board.tiles[0].id, "sample");
await both("edit_board_tiles", write(home, { edits: [add] }), 409);
const update = {
  op: "update",
  tileId: "sample",
  patch: { title: "Edited" },
  index: 1,
};
const remove = { op: "delete", tileId: "sample" };
await both("edit_board_tiles", write(changed, { edits: [update, add] }), 400);
assert.deepEqual((await both("query_board")).board, changed.board);
const moved = await both(
  "edit_board_tiles",
  write(changed, { edits: [update] }),
);
assert.equal(moved.board.tiles[1].title, "Edited");
const copy = await both("duplicate_board", {
  sourceId: home.id,
  expectedRevision: moved.revision,
  title: "Copy",
  mutationId: uuid(),
});
assert.deepEqual(
  (await both("query_board", { id: copy.id })).board,
  moved.board,
);
const removed = await both(
  "edit_board_tiles",
  write(moved, { edits: [remove] }),
);
let reset = await both("reset_board_layout", write(removed));
assert.equal(reset.board.tiles.length, original.board.tiles.length);
const canvas = {
  version: 1,
  positions: [{ id: copy.id, x: 50, y: 75 }],
  collapsed: [],
  annotations: [
    {
      id: "sample-remark",
      type: "text",
      x: 10,
      y: 20,
      width: 120,
      height: 20,
      text: "Personal remark",
      boundElements: [],
    },
  ],
};
const sceneOwner = await both("ensure_note_map", { mutationId: uuid() });
const folderOwner = await both("create_folder", {
  title: "Map scope",
  mutationId: uuid(),
});
const scopedScene = await both("ensure_note_map", {
  folderId: folderOwner.id,
  mutationId: uuid(),
});
assert.notEqual(scopedScene.id, sceneOwner.id);
await both("ensure_note_map", { folderId: copy.id, mutationId: uuid() }, 400);
await both(
  "set_page_style",
  write(scopedScene, { style: { noteMap: { ...canvas, positions: [] } } }),
);
assert.equal(
  (await both("list_blocks", { id: sceneOwner.id })).revision,
  sceneOwner.revision,
);
const mapWrite = write(sceneOwner, { style: { noteMap: canvas } });
const noteMapSaved = await both("set_page_style", mapWrite);
assert.deepEqual(noteMapSaved.pageStyle.noteMap, canvas);
assert.deepEqual(
  (await both("list_blocks", { id: sceneOwner.id })).pageStyle.noteMap,
  canvas,
);
assert.deepEqual(await both("set_page_style", mapWrite), noteMapSaved);
await both(
  "set_page_style",
  write(sceneOwner, { style: { noteMap: canvas } }),
  409,
);
await both("set_page_style", write(copy, { style: { noteMap: canvas } }), 400);
await both(
  "set_page_style",
  write(noteMapSaved, {
    style: {
      noteMap: {
        ...canvas,
        annotations: [{ ...canvas.annotations[0], type: "iframe" }],
      },
    },
  }),
  400,
);
assert.equal((await both("query_board")).revision, reset.revision);

const project = await both("create_board", {
  title: "Project",
  template: "project",
  mutationId: uuid(),
});
assert.ok((await both("query_board", { id: project.id })).board.tiles.length);
const checklist = await both("create_note", {
  title: "Checklist",
  text: "- [ ] A\n- [x] B",
  mutationId: uuid(),
});
const conversion = write(checklist, { format: "table" });
const converted = await both("transform_page", conversion);
const sheetCopy = await both("read_resource", { id: converted.pageId });
assert.equal(sheetCopy.rows.length, 2);
assert.equal(sheetCopy.rows[1].cells.done, "1");
const userToken = token;
token = "";
const runAI = (name, args, scope = "read", mode = "Ask") =>
  request("/api/ai/tools/" + name, { mode, scope, args, confirmed: true });
assert.deepEqual(
  (await runAI("read_resource", { id: converted.pageId })).result,
  sheetCopy,
);
assert.deepEqual(
  (await runAI("transform_page", conversion, "edit", "Agent")).result,
  converted,
);
assert.equal(
  (await runAI("transform_page", conversion, "edit", "Plan")).status,
  403,
);
const copied = await runAI(
  "transform_page",
  write(sheetCopy, { format: "note" }),
  "edit",
  "Agent",
);
assert.equal(copied.status, 200);
token = userToken;
assert.equal(
  (await both("read_resource", { id: copied.result.pageId })).kind,
  "note",
);
const note = await both("create_note", {
  title: "Replace",
  text: "Word word\nWORD",
  mutationId: uuid(),
});
const search = { query: "word", replacement: "New" };
assert.equal(
  (await both("preview_note_replace", { id: note.id, ...search })).changed,
  3,
);
const once = await both(
  "replace_note_text",
  write(note, { ...search, occurrence: 2 }),
);
assert.equal(once.changed, 1);
const all = await both("replace_note_text", write(once, search));
assert.equal(all.changed, 2);
await both("replace_note_text", write(once, search), 409);
assert.equal(
  (await both("preview_note_replace", { id: note.id, ...search })).total,
  0,
);
await access("manage");
{
  await access("manage", ["share"]);
  const r = await both("create_note", {
    title: "Link test",
    text: "Original",
    mutationId: uuid(),
  });
  const create = (options) =>
    both(
      "manage_public_link",
      write(r, {
        operation: {
          op: "create",
          options: {
            name: "Example",
            expires: null,
            snapshot: false,
            ...options,
          },
        },
      }),
    );
  const a = await create({ mode: "read", snapshot: true });
  const b = await create({ mode: "edit", password: "test-pass" });
  const url = ({ slug }) => base + "/api/public/links/g-" + slug;
  const headers = {
    "X-Link-Password": "test-pass",
    "Content-Type": "application/json",
    "X-Luma": "1",
  };
  assert.equal((await (await fetch(url(b))).json()).locked, true);
  const page = await (await fetch(url(b), { headers })).json();
  assert.equal(page.blocks[0].text, "Original");
  const edit = {
    mutationId: uuid(),
    expectedRevision: r.revision,
    change: { texts: ["Changed"], append: "More" },
  };
  const update = (l, body) =>
    fetch(url(l), { method: "POST", headers, body: JSON.stringify(body) });
  assert.equal((await update(a, edit)).ok, false);
  assert.equal((await update(b, edit)).ok, true);
  assert.equal((await update(b, edit)).ok, true);
  assert.equal((await update(b, { ...edit, mutationId: uuid() })).ok, false);
  assert.equal((await (await fetch(url(a))).json()).blocks[0].text, "Original");
  assert.equal(
    (await (await fetch(url(b), { headers })).json()).blocks[0].text,
    "Changed",
  );
  const { links } = await both("list_public_links", { id: r.id });
  assert.equal(links.length, 2);
  assert(!JSON.stringify(links).includes("test-pass"));
  await both(
    "revoke_public_links",
    {
      mutationId: uuid(),
      targets: links.map(({ slug, version }, i) => ({
        slug,
        version: version + i,
      })),
    },
    400,
  );
  assert.equal((await fetch(url(links[0]))).ok, true);
  await both("revoke_public_links", {
    mutationId: uuid(),
    targets: links.map(({ slug, version }) => ({ slug, version })),
  });
  assert.equal((await fetch(url(a))).ok, false);
  const table = await both("create_table", {
    title: "Guests",
    fields: [{ id: "city", title: "City", type: "text" }],
    mutationId: uuid(),
  });
  const row = await both(
    "create_record",
    write(table, { cells: { city: "Boston" } }),
  );
  const manage = (r, operation) =>
    both("manage_public_link", write(r, { operation }));
  const catalog = await both("create_table", {
    title: "Catalog",
    fields: [
      { id: "label", title: "Label", type: "text" },
      { id: "alias", title: "Alias", type: "multi", options: ["光模块"] },
      { id: "members", title: "Members", type: "multi", options: ["A","B"] },
      { id: "private", title: "Internal", type: "text" },
    ],
    mutationId: uuid(),
  });
  const topic = await both("create_record", write(catalog, {
    cells: { label: "CPO", alias: "光模块", members: "A，B", private: "secret" },
  }));
  const published = await both("set_live_table", write(topic, {
    version: 0,
    config: { mode: "read", api: "map", key: "label", aliases: "alias", value: "members" },
  }));
  const readGroups = async query => (await fetch(base + "/api/public/links/" + published.reader + query)).json();
  assert.deepEqual(await readGroups(""), { CPO: ["A","B"], 光模块: ["A","B"] });
  assert.deepEqual(await readGroups("?format=groups&tag=光模块"), [
    { key: "CPO", aliases: ["光模块"], value: ["A","B"] },
  ]);
  assert.deepEqual(await readGroups("?format=groups&stock=Z"), []);
  const short = await manage(row, {
    op: "create",
    options: {
      name: "Short",
      mode: "read",
      snapshot: false,
      expires: Date.now() + 1500,
    },
  });
  await new Promise((resolve) => setTimeout(resolve, 1550));
  assert.equal((await fetch(url(short))).ok, false);
  await manage(row, {
    op: "update",
    target: { slug: short.slug, version: 1 },
    options: { name: "Renewed", mode: "read", snapshot: false, expires: null },
  });
  assert.equal((await fetch(url(short))).ok, true);
  const link = await manage(row, {
    op: "create",
    options: {
      name: "Cities",
      mode: "edit",
      view: "default",
      snapshot: false,
      expires: null,
    },
  });
  const target = { slug: link.slug, version: 1 };
  await manage(row, { op: "pause", target });
  assert.equal((await fetch(url(link))).ok, false);
  await manage(row, { op: "resume", target: { ...target, version: 2 } });
  const next = await manage(row, {
    op: "rotate",
    target: { ...target, version: 3 },
  });
  assert.equal((await fetch(url(link))).ok, false);
  const data = await (await fetch(url(next))).json();
  assert.equal(data.rows[0].cells.city, "Boston");
  const change = (change) =>
    update(next, {
      mutationId: uuid(),
      expectedRevision: data.revision,
      change,
    });
  assert.equal(
    (await change({ op: "field", title: "No", type: "text" })).ok,
    false,
  );
  assert.equal(
    (
      await change({
        op: "save",
        row: data.rows[0].id,
        cells: { city: "Paris" },
      })
    ).ok,
    true,
  );
  assert.equal(
    (await (await fetch(url(next))).json()).rows[0].cells.city,
    "Paris",
  );
  await access("manage");
  console.log(
    "Independent note links, password, conflicts, snapshot and revoke passed",
  );
}
await both("trash_resource", write(reset), 400);
assert.equal((await both("query_board")).revision, reset.revision);
const controls = await both("create_table", {
  title: "Cell controls",
  fields: [
    { type: "text", id: "trend", title: "Trend", sparkline: true },
    { type: "text", id: "label", title: "Name" },
    { type: "number", id: "pct", title: "Progress", display: "progress" },
  ],
  mutationId: uuid(),
});
const toggle = {
  type: "check",
  id: "ready",
  title: "Ready",
  checkDisplay: "switch",
};
const controlsCreated = await both(
  "create_field",
  write(controls, { field: toggle }),
);
const controlFields = (await both("list_fields", { id: controls.id })).fields;
assert.equal(controlFields.find((f) => f.id === "trend").sparkline, true);
await both(
  "update_field",
  write(controlsCreated, { field: { ...toggle, sparkline: true } }),
  400,
);
await both(
  "update_field",
  write(controlsCreated, {
    field: {
      type: "text",
      id: "trend",
      title: "Trend",
      sparkline: true,
      multiline: true,
    },
  }),
  400,
);
assert.equal(
  controlFields.find((f) => f.id === "ready").checkDisplay,
  "switch",
);
assert.equal(controlFields.find((f) => f.id === "pct").display, "progress");
await both(
  "update_field",
  write(controlsCreated, { field: { ...toggle, checkDisplay: "bad" } }),
  400,
);
await both(
  "update_field",
  write(controlsCreated, { field: { ...toggle, type: "text" } }),
  400,
);
const withRadio = await both(
  "update_field",
  write(controlsCreated, { field: { ...toggle, checkDisplay: "radio" } }),
);
await both(
  "update_field",
  write(withRadio, {
    field: { type: "text", id: "trend", title: "Trend", sparkline: false },
  }),
);
assert.equal(
  (await both("list_fields", { id: controls.id })).fields.find(
    (f) => f.id === "trend",
  ).sparkline,
  false,
);
assert.equal(
  (await both("list_fields", { id: controls.id })).fields.find(
    (f) => f.id === "ready",
  ).checkDisplay,
  "radio",
);
const bulk = await both("create_table", {
  title: "Selection",
  mutationId: uuid(),
  fields: ["name", "one", "two"].map((id) => ({ id, type: "text", title: id })),
});
const seededRows = await both(
  "batch_records",
  write(bulk, {
    changes: ["a", "b"].map((recordId) => ({
      op: "insert",
      recordId,
      cells: { name: recordId, one: "x", two: "y" },
    })),
  }),
);
const dupRows = await both(
  "duplicate_records",
  write(seededRows, { recordIds: ["a", "b"] }),
);
assert.deepEqual(Object.values(dupRows.copySources), ["a", "b"]);
const pair = { viewId: "default", fieldIds: ["one", "two"] };
await both(
  "duplicate_fields",
  write(dupRows, { ...pair, fieldIds: ["one", "missing"] }),
  400,
);
const dupFields = await both("duplicate_fields", write(dupRows, pair));
assert.equal(dupFields.fieldIds.length, 2);
const copiedSheet = await both("read_resource", { id: bulk.id });
assert.equal(copiedSheet.rows.length, 4);
assert.ok(
  copiedSheet.rows.every((r) => r.cells[dupFields.fieldIds[1]] === "y"),
);
await both(
  "delete_fields",
  write(dupFields, { ...pair, fieldIds: ["one", "name"] }),
  400,
);
await both(
  "delete_fields",
  write(dupFields, { ...pair, fieldIds: ["one", "one"] }),
  400,
);
await both("delete_fields", write(dupRows, pair), 409);
await both("delete_fields", write(dupFields, pair));
const shrunk = await both("read_resource", { id: bulk.id });
assert.equal(shrunk.fields.length, 3);
assert.ok(shrunk.rows.every((r) => !("one" in r.cells) && !("two" in r.cells)));
const sheet = await both("create_table", {
  title: "Widths",
  fields: [
    { id: "city", title: "城市", type: "text" },
    { id: "other", title: "备注", type: "text" },
  ],
  mutationId: uuid(),
});
const row = await both(
  "create_record",
  write(sheet, { cells: { city: "一条非常长的餐厅地址用于测试" } }),
);
const fit = await both(
  "fit_columns",
  write(row, { viewId: "default", fieldIds: ["city"] }),
);
assert.ok(fit.widths.city > 100 && !fit.widths.other);
const fitted = await both("fit_columns", write(fit, { viewId: "default" }));
assert.equal(Object.keys(fitted.widths).length, 2);
assert.deepEqual(
  (await both("list_views", { id: sheet.id })).views[0].widths,
  fitted.widths,
);
console.log(
  "Persistent home, atomic board operations, note replace and column fitting verified",
);

await both("create_shortcut", {
  mutationId: uuid(),
  target: note.id,
  title: "Link",
});
await both("read_version", { id: note.id, revision: 0 });
const replaced = await both("replace_note", write(all, { text: "A\nB" }));
const blocks = await both("list_blocks", { id: note.id });
const reordered = await both(
  "move_block",
  write(replaced, { blockId: blocks.blocks[1].blockId, index: 0 }),
);
assert.equal(
  (await both("list_blocks", { id: note.id })).blocks[0].node.content[0].text,
  "B",
);
const itinerary = await both("plan_route", {
  stops: [
    [0, 0],
    [0.000001, 0.000001],
  ],
  mode: "pedestrian",
  consent: true,
});
assert.equal(itinerary.route.seconds, 480);
const road = {
  name: "test",
  id: "road",
  lat: 0,
  lng: 0,
  geometry: itinerary.geometry,
  route: itinerary.route,
};
const analysis = await both("analyze_map", {
  places: [road],
  featureId: "road",
});
assert.ok(analysis.metrics.km > 0);
assert.equal(analysis.collection.features[0].geometry.type, "LineString");
const found = await both("search_places", { query: "湖滨" });
const map = await both("create_map", write(reordered, { title: "Map" }));
const point = await both(
  "add_place",
  write(map, { mapId: map.mapId, place: found.places[0] }),
);
const keys = { mapId: map.mapId, placeId: point.placeId };
const layered = await both(
  "set_map_cluster",
  write(point, {
    mapId: map.mapId,
    cluster: true,
    layers: [{ id: "walks", title: "Walks", color: "#123456" }],
  }),
);
const drawn = await both(
  "update_place",
  write(layered, {
    ...keys,
    changes: { layerId: "walks", geometry: road.geometry },
  }),
);
const stored = (await both("list_maps", { id: note.id })).maps[0];
assert.equal(stored.layers[0].id, "walks");
assert.deepEqual(stored.places[0].geometry, road.geometry);
const updated = await both(
  "update_place",
  write(drawn, { ...keys, changes: { name: "Edited" } }),
);
await both("delete_place", write(updated, keys));
assert.equal(
  (await both("list_maps", { id: note.id })).maps[0].places.length,
  0,
);
const view = await both(
  "create_view",
  write(fitted, {
    view: {
      title: "Custom",
      id: "custom",
      rightFrozenColCount: 1,
      autoRowHeight: true,
      rowHeights: { [row.recordId]: 96 },
      columnGroups: [
        { title: "Details", fields: ["city", "other"], collapsed: false },
      ],
    },
  }),
);
await both(
  "set_table_options",
  write(view, { viewOrder: ["custom", "custom"] }),
  400,
);
const custom = (await both("list_views", { id: sheet.id })).views.find(
  (v) => v.id === "custom",
);
assert.equal(custom.rightFrozenColCount, 1);
assert.equal(custom.autoRowHeight, true);
assert.equal(custom.rowHeights[row.recordId], 96);
for (const invalid of [31, 640.5, 641])
  await both(
    "update_view",
    write(view, {
      view: { ...custom, rowHeights: { [row.recordId]: invalid } },
    }),
    400,
  );
assert.equal(custom.columnGroups[0].title, "Details");
await both(
  "update_view",
  write(view, { view: { ...custom, autoRowHeight: "yes" } }),
  400,
);
await both(
  "update_view",
  write(view, { view: { ...custom, rightFrozenColCount: -1 } }),
  400,
);
const unfrozen = await both(
  "update_view",
  write(view, { view: { ...custom, rightFrozenColCount: 0, rowHeights: {} } }),
);
assert.equal(
  (await both("list_views", { id: sheet.id })).views.find(
    (v) => v.id === "custom",
  ).rightFrozenColCount,
  0,
);
assert.deepEqual(
  (await both("list_views", { id: sheet.id })).views.find(
    (v) => v.id === "custom",
  ).rowHeights,
  {},
);
const copiedView = await both(
  "create_view",
  write(unfrozen, { view: { ...custom, id: "copyView", title: "Copy" } }),
);
const renamedView = await both(
  "update_view",
  write(copiedView, { view: { ...custom, id: "copyView", title: "Renamed" } }),
);
assert.equal(
  (await both("list_views", { id: sheet.id })).views.find(
    (v) => v.id === "copyView",
  ).title,
  "Renamed",
);
await both("delete_view", write(renamedView, { viewId: "default" }), 400);
const removedView = await both(
  "delete_view",
  write(renamedView, { viewId: "copyView" }),
);
const prefs = await both(
  "set_table_options",
  write(removedView, {
    viewOrder: ["custom", "default"],
    primary: "other",
    detailMode: "auto",
  }),
);
assert.equal(
  (await both("list_views", { id: sheet.id })).views[0].id,
  "custom",
);
const second = await both(
  "create_record",
  write(prefs, { cells: { other: "hello" } }),
);
const detail = await both(
  "ensure_record_detail",
  write(second, { recordId: second.recordId }),
);
assert.equal(detail.detailId, "detail-" + sheet.id + "-" + second.recordId);
await both("list_blocks", { id: detail.detailId });
const movedRow = await both(
  "move_record",
  write(detail, { recordId: second.recordId, index: 0 }),
);
await both("delete_field", write(movedRow, { fieldId: "other" }), 400);
const removedField = await both(
  "delete_field",
  write(movedRow, { fieldId: "city" }),
);
await both("preview_formula", { id: sheet.id, formula: 'CONCAT({other},"!")' });
const definition = {
  name: "Test",
  trigger: "manual",
  actions: [{ kind: "set", field: "other", value: "Test" }],
};
const draftInput = write(removedField, { definition });
const drafted = await both("draft_workflow", draftInput);
const flowId = draftInput.mutationId;
const draft = await both(
  "update_workflow",
  write(drafted, { flowId, definition: { ...definition, name: "Updated" } }),
);
const rule = {
  name: "Set value",
  enabled: false,
  trigger: "create",
  watch: "other",
  equals: "test",
  target: "other",
  value: "ok",
};
await both("save_rule", write(draft, { rule }), 403);
await access("manage", ["publish"]);
const published = await both("publish_workflow", write(draft, { flowId }));
const disabled = await both(
  "set_workflow_enabled",
  write(published, { flowId, enabled: false }),
);
const cleared = await both("delete_workflow", write(disabled, { flowId }));
const saved = await both("save_rule", write(cleared, { rule }));
const edited = await both(
  "save_rule",
  write(saved, { ruleId: saved.ruleId, rule: { ...rule, name: "New" } }),
);
const enabled = await both(
  "set_rule_enabled",
  write(edited, { ruleId: saved.ruleId, enabled: true }),
);
await both("delete_rule", write(enabled, { ruleId: saved.ruleId }));
console.log(
  "Record details, views, notes, fields, maps, rules and automation verified",
);
const journal = await both("create_table", {
  title: "Journal",
  mutationId: uuid(),
  fields: [
    { id: "name", title: "Name", type: "text" },
    {
      id: "status",
      title: "Status",
      type: "choice",
      options: ["Open", "Done"],
      statusGroups: ["todo", "done"],
    },
    { id: "log", title: "History", type: "text" },
  ],
});
assert.deepEqual(
  (await both("read_resource", { id: journal.id })).fields.find(
    (f) => f.id === "status",
  ).statusGroups,
  ["todo", "done"],
);
const auditRule = {
  ...rule,
  enabled: true,
  trigger: "change",
  watch: "status",
  equals: "",
  target: "log",
  value: "@history",
};
await both(
  "save_rule",
  write(journal, { rule: { ...auditRule, watch: "name" } }),
  400,
);
let ref = await both("save_rule", write(journal, { rule: auditRule }));
for (const [op, cells] of [
  ["insert", { name: "task", status: "Open", log: "existing" }],
  ["update", { status: "Done" }],
  ["update", { status: "Done", name: "renamed" }],
  ["update", { status: "" }],
]) {
  ref = await both(
    "batch_records",
    write(ref, { changes: [{ op, recordId: "task1", cells }] }),
  );
}
const log = (await both("read_resource", { id: journal.id })).rows[0].cells.log;
assert.deepEqual(
  log.replace(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d  /gm, "").split("\n"),
  ["existing", " → Open", "Open → Done", "Done → "],
);
console.log("Choice history verified");
const journalRule = {
  ...auditRule,
  watch: "__journal__",
  value: "{{操作来源}} {{变更字段}} {{变更前的值}} → {{变更后的值}}",
  journal: { fields: ["name", "status"], position: "start" },
};
await both(
  "save_rule",
  write(ref, {
    rule: { ...journalRule, journal: { fields: ["log"], position: "end" } },
  }),
  400,
);
const savedLog = await both("save_rule", write(ref, { rule: journalRule }));
const editName = write(savedLog, {
  changes: [{ op: "update", recordId: "task1", cells: { name: "final" } }],
});
const changedLog = await both("batch_records", editName);
const latest = (await both("read_resource", { id: journal.id })).rows[0].cells
  .log;
assert.equal(latest, "API Name renamed → final\n" + log);
const changeLog = write(changedLog, {
  changes: [{ op: "update", recordId: "task1", cells: { name: "next" } }],
});
await rpc("tools/call", { name: "batch_records", arguments: changeLog });
await both("batch_records", changeLog);
assert.equal(
  (await both("read_resource", { id: journal.id })).rows[0].cells.log,
  "MCP Name final → next\n" + latest,
);
console.log("Journal rules, API and MCP attribution verified");
const readStatus = () => both("read_resource", { id: journal.id });
const beforeStatus = await readStatus();
const phase = beforeStatus.fields.find((f) => f.id === "status");
await both(
  "update_field",
  write(beforeStatus, { field: { ...phase, statusGroups: ["todo"] } }),
  400,
);
for (const statusGroups of [false, ["todo", "done"]]) {
  await both(
    "update_field",
    write(await readStatus(), { field: { ...phase, statusGroups } }),
  );
  const afterStatus = await readStatus();
  assert.deepEqual(
    afterStatus.fields.find((f) => f.id === "status"),
    { ...phase, statusGroups },
  );
  assert.deepEqual(afterStatus.rows[0].cells, beforeStatus.rows[0].cells);
}
console.log(
  "Status conversion, validation, label colors and history preserved",
);

// A catalog view is a query over real notes, not a second table.
const catalogHome = await both("ensure_default_board", { mutationId: uuid() });
const propertyNote = await both("create_note", {
  title: "Property sample",
  text: "Original content",
  mutationId: uuid(),
});
const otherPropertyNote = await both("create_note", {
  title: "Other property sample",
  text: "Other content",
  mutationId: uuid(),
});
const catalogConfig = {
  fields: [
    {
      id: "np-status",
      title: "Status",
      type: "choice",
      options: ["Open", "Done"],
    },
    { id: "np-score", title: "Score", type: "number", defaultValue: 2 },
    {
      id: "np-tags",
      title: "Tags",
      type: "multi",
      options: ["Research", "Book"],
    },
    { id: "np-date", title: "Date", type: "date" },
    { id: "np-check", title: "Archived", type: "check" },
    { id: "np-list", title: "List", type: "list" },
    { id: "np-ref", title: "Reference", type: "reference" },
  ],
  tags: [
    { id: "nt-reading", name: "Reading" },
    { id: "nt-product", name: "Product", parentId: "nt-reading" },
    { id: "nt-research", name: "Research" },
  ],
  views: [
    {
      id: "nv-open",
      title: "Open notes",
      kind: "note",
      query: "",
      filter: "",
      sort: false,
      conditions: [{ field: "np-status", op: "is", value: "Open" }],
      sorts: [{ field: "np-score", desc: true }],
    },
  ],
};
await access("read");
await both(
  "set_note_library",
  write(catalogHome, { config: catalogConfig }),
  403,
);
await both(
  "set_note_properties",
  write(propertyNote, { properties: { "np-status": "Open" } }),
  403,
);
await both(
  "set_note_metadata",
  write(propertyNote, { metadata: { tagIds: ["nt-reading"] } }),
  403,
);
await access("edit");
const catalogSaved = await both(
  "set_note_library",
  write(catalogHome, { config: catalogConfig }),
);
const beforeSceneCatalog = await both("query_note_library", { limit: 200 });
const anotherFolder = await both("create_folder", {
  title: "Catalog hidden scene",
  mutationId: uuid(),
});
const anotherScene = await both("ensure_note_map", {
  folderId: anotherFolder.id,
  mutationId: uuid(),
});
const afterSceneCatalog = await both("query_note_library", { limit: 200 });
assert.equal(afterSceneCatalog.total, beforeSceneCatalog.total);
assert.equal(
  afterSceneCatalog.rows.some((r) =>
    [sceneOwner.id, scopedScene.id, anotherScene.id].includes(r.id),
  ),
  false,
);
for (const scene of [sceneOwner, scopedScene, anotherScene]) {
  const snapshot = await both("list_blocks", { id: scene.id });
  const ref = { id: scene.id, revision: snapshot.revision };
  await both(
    "set_note_properties",
    write(ref, { properties: { "np-status": "Open" } }),
    400,
  );
  await both("set_note_library", write(ref, { config: catalogConfig }), 400);
  assert.deepEqual(await both("list_blocks", { id: scene.id }), snapshot);
}

await both(
  "set_note_properties",
  write(propertyNote, { properties: { "np-status": "Unknown" } }),
  400,
);
await both(
  "set_note_properties",
  write(propertyNote, { properties: { "np-date": "2026-02-30" } }),
  400,
);
await both(
  "set_note_properties",
  write(propertyNote, { properties: { "np-score": "Infinity" } }),
  400,
);
const propertyEdited = await both(
  "set_note_properties",
  write(propertyNote, {
    properties: {
      "np-status": "Open",
      "np-score": "4.5",
      "np-tags": "Research,Book",
      "np-date": "2026-12-25",
      "np-check": "false",
    },
  }),
);
await both(
  "set_note_properties",
  write(propertyNote, { properties: { "np-score": "2" } }),
  409,
);
await both(
  "set_note_properties",
  write(otherPropertyNote, {
    properties: { "np-status": "Open", "np-score": "7" },
  }),
);
const propertyQuery = await both("query_note_library", { viewId: "nv-open" });
assert.deepEqual(
  propertyQuery.rows.map((r) => r.id),
  [otherPropertyNote.id, propertyNote.id],
);
assert.equal(propertyQuery.rows[1].cells["np-tags"], "Research，Book");
const originalNote = await both("read_resource", { id: propertyNote.id });
assert.equal(originalNote.doc.content[0].content[0].text, "Original content");
assert.equal(originalNote.noteMetadata.properties["np-score"], 4.5);
assert.equal(originalNote.noteMetadata.properties["np-check"], false);
assert.equal(originalNote.pageStyle?.noteProperties, undefined);
await both(
  "set_note_metadata",
  write(propertyEdited, { metadata: { tagIds: ["nt-does-not-exist"] } }),
  400,
);
await both(
  "set_note_metadata",
  write(propertyEdited, {
    metadata: { properties: { "np-ref": sceneOwner.id } },
  }),
  400,
);
const propertyMeta = await both(
  "set_note_metadata",
  write(propertyEdited, {
    metadata: {
      tagIds: ["nt-product", "nt-research"],
      aliases: ["Unique Alias"],
      properties: { "np-list": ["one", "two"], "np-ref": otherPropertyNote.id },
    },
  }),
);
const byTag = await both("query_note_library", { tagId: "nt-reading" });
assert.equal(byTag.total, 1);
assert.equal(byTag.rows[0].id, propertyNote.id);
assert.deepEqual(byTag.rows[0].metadata.tagIds, ["nt-product", "nt-research"]);
assert.deepEqual(byTag.rows[0].metadata.properties["np-list"], ["one", "two"]);
assert.equal(byTag.rows[0].metadata.properties["np-ref"], otherPropertyNote.id);
assert.equal(
  (await both("query_note_library", { query: "Unique Alias" })).rows[0].id,
  propertyNote.id,
);
const renamed = {
  ...catalogConfig,
  tags: catalogConfig.tags.map((t) =>
    t.id === "nt-product" ? { ...t, name: "Product Design" } : t,
  ),
};
const renamedSaved = await both(
  "set_note_library",
  write(catalogSaved, { config: renamed }),
);
assert.equal(
  (await both("query_note_library", { tagId: "nt-product" })).rows[0].id,
  propertyNote.id,
);
assert.equal(
  (await both("read_resource", { id: propertyNote.id })).revision,
  propertyMeta.revision,
);
const merged = {
  ...renamed,
  tags: renamed.tags.map((t) =>
    t.id === "nt-research" ? { ...t, mergedInto: "nt-product" } : t,
  ),
};
const mergedSaved = await both(
  "set_note_library",
  write(renamedSaved, { config: merged }),
);
assert.equal(
  (await both("query_note_library", { tagId: "nt-research" })).total,
  1,
);
assert.equal(
  (await both("read_resource", { id: propertyNote.id })).revision,
  propertyMeta.revision,
);
await both(
  "set_note_properties",
  write(propertyMeta, { properties: { "np-status": "Done" } }),
);
assert.deepEqual(
  (await both("query_note_library", { viewId: "nv-open" })).rows.map(
    (r) => r.id,
  ),
  [otherPropertyNote.id],
);
const trimmed = { ...merged, views: [] };
await both("set_note_library", write(mergedSaved, { config: trimmed }));
assert.equal((await both("query_note_library", {})).config.views.length, 0);
const withDefault = await both("create_note", {
  title: "Default value sample",
  text: "Default",
  mutationId: uuid(),
});
assert.equal(
  (await both("read_resource", { id: withDefault.id })).noteMetadata.properties[
    "np-score"
  ],
  2,
);

console.log(
  "Note catalog attributes, saved filters, permissions, stale revisions and original content verified",
);

// Stable inline note references, per-paragraph backlinks and private relationship projection.
await access("edit");
const linkFolder = await both("create_folder", { title: "Links folder", mutationId: uuid() });
const linkTarget = await both("create_note", { title: "Unique Link Target", text: "Target paragraph", parent: linkFolder.id, mutationId: uuid() });
const linkTargetBlocks = await both("list_blocks", { id: linkTarget.id });
const targetBlock = linkTargetBlocks.blocks[0].blockId;
const linkSource = await both("create_note", { title: "Link source", text: "First context\nSecond context\nUnique Link Target is an unlinked mention", mutationId: uuid() });
const sourceBlocks = (await both("list_blocks", { id: linkSource.id })).blocks;
const thirdNote = await both("create_note", { title: "Second-hop private note", text: "Unpublished private backlink context 9263", mutationId: uuid() });
await access("read");
await both("insert_note_link", write(linkSource, { target: linkTarget.id }), 403);
await both("set_note_relation", write(linkTarget, { target: thirdNote.id, linked: true }), 403);
assert.equal((await both("query_note_links", { id: linkTarget.id, direction: "mentions" })).total, 1);
await access("edit");
await both("insert_note_link", write(linkSource, { target: linkTarget.id, targetBlock: "missing-block" }), 400);
await both("insert_note_link", write(linkSource, { target: sceneOwner.id }), 400);
const sceneRevision = (await both("list_blocks", { id: sceneOwner.id })).revision;
await both("set_note_relation", write({ id: sceneOwner.id, revision: sceneRevision }, { target: linkTarget.id, linked: true }), 400);
const firstLink = await both("insert_note_link", write(linkSource, { target: linkTarget.id, sourceBlock: sourceBlocks[0].blockId, targetBlock, label: "Reference one" }));
const secondLink = await both("insert_note_link", write(firstLink, { target: linkTarget.id, sourceBlock: sourceBlocks[1].blockId, label: "Reference two" }));
await both("insert_note_link", write(linkSource, { target: linkTarget.id }), 409);
const incomingLinks = await both("query_note_links", { id: linkTarget.id, direction: "incoming" });
assert.equal(incomingLinks.total, 2);
assert.deepEqual(incomingLinks.rows.map((r) => r.sourceBlock), sourceBlocks.slice(0, 2).map((b) => b.blockId));
assert.equal(incomingLinks.rows[0].targetBlock, targetBlock);
assert.equal(incomingLinks.rows[0].context.includes("First context"), true);
assert.equal((await both("query_note_links", { id: linkSource.id, direction: "outgoing", limit: 1, offset: 1 })).rows[0].text, "Reference two");
const relation = await both("set_note_relation", write(linkTarget, { target: thirdNote.id, linked: true }));
assert.deepEqual((await both("read_resource", { id: linkTarget.id })).noteRelations, [thirdNote.id]);
assert.equal((await both("read_resource", { id: linkTarget.id })).parent, linkFolder.id);
const graphOne = await both("query_note_relationships", { id: linkSource.id, hops: 1 });
assert.equal(graphOne.nodes.some((n) => n.id === thirdNote.id), false);
const graphTwo = await both("query_note_relationships", { id: linkSource.id, hops: 2 });
assert.equal(graphTwo.nodes.some((n) => n.id === thirdNote.id && n.depth === 2), true);
assert.equal((await both("query_note_relationships", { id: linkTarget.id, source: "manual" })).nodes.length, 2);
assert.deepEqual((await both("query_note_library", { linkedTo: linkTarget.id })).rows.map((r) => r.id).sort(), [linkSource.id, thirdNote.id].sort());
const oldLinkedConfig = await both("query_note_library", {});
const linkedView = {id: "nv-linked", title:"Linked notes", kind:"note", query:"", filter:"", sort:false, linkedTo:linkTarget.id};
const linkedViewSaved = await both("set_note_library", write({ id: catalogHome.id, revision: oldLinkedConfig.revision }, {config:{...oldLinkedConfig.config, views:[...oldLinkedConfig.config.views, linkedView]}}));
assert.deepEqual((await both("query_note_library", { viewId: linkedView.id })).rows.map((r) => r.id).sort(), [linkSource.id, thirdNote.id].sort());

assert.equal((await both("query_note_relationships", { id: linkTarget.id, source: "body" })).nodes.some((n) => n.id === thirdNote.id), false);
const taggedTarget = await both("set_note_metadata", write(relation, { metadata: { tagIds: ["nt-reading"], aliases: ["Unique Link Target"] } }));
assert.equal((await both("query_note_relationships", { id: linkSource.id, hops: 1, tagId: "nt-reading" })).nodes.length, 2);
const renamedTarget = await both("update_resource", write(taggedTarget, { title: "Renamed note target", parent: null }));
assert.equal((await both("query_note_links", { id: linkTarget.id, direction: "incoming" })).total, 2);
assert.equal((await both("query_note_links", { id: linkTarget.id, direction: "mentions" })).total, 1);
assert.equal((await both("query_note_links", { id: linkSource.id, direction: "outgoing" })).rows[0].targetNote.title, "Renamed note target");
const removedRelation = await both("set_note_relation", write(renamedTarget, { target: thirdNote.id, linked: false }));
assert.equal((await both("query_note_relationships", { id: linkTarget.id, source: "manual" })).nodes.length, 1);
await access("manage");
const movedToTrash = await both("trash_resource", write(removedRelation));
assert.equal((await both("query_note_links", { id: linkSource.id, direction: "outgoing" })).rows[0].targetNote, undefined);
await both("query_note_relationships", { id: linkTarget.id }, 404);
assert.equal((await both("query_note_library", { viewId: linkedView.id })).total, 0);
const restoredTarget = await both("restore_resource", write(movedToTrash));
assert.deepEqual((await both("query_note_library", { viewId: linkedView.id })).rows.map((r) => r.id), [linkSource.id]);
await access("edit");
await both("set_note_library", write(linkedViewSaved, { config: oldLinkedConfig.config }));
assert.equal((await both("query_note_links", { id: linkTarget.id, direction: "incoming" })).total, 2);
const savedToken = token;
token = "";
const sharedNote = await request("/api/shares/" + linkSource.id, { revision: secondLink.revision, download: false });
assert.equal(sharedNote.status, 200);
const publicResponse = await fetch(base + "/s/" + sharedNote.result.slug);
assert.equal(publicResponse.status, 200);
const publicBody = await publicResponse.text();
assert.ok(publicBody.includes("Reference one"));
assert.ok(!publicBody.includes(linkTarget.id));
assert.ok(!publicBody.includes(targetBlock));
assert.ok(!publicBody.includes("Unpublished private backlink context 9263"));
assert.ok(!publicBody.includes("data-luma-note-link"));
token = savedToken;
console.log("Stable note links, distinct backlinks, mention suggestions, local graph, linked Note Base scope, trash/restore and private shares verified");


// Daily notes, quick capture and unified tasks use the same revisioned originals.
const dailyHome = await both("read_resource", { id: "luma-default-board" });
const dailyPrefs = {
  timezone: "Asia/Shanghai",
  parent: null,
  captureHeading: "Capture",
  capturePattern: "{{date}} {{input}}",
  tableTasks: [],
};
await access("read");
await both("set_daily_config", write(dailyHome, { config: dailyPrefs }), 403);
await both(
  "ensure_daily_note",
  { date: "2099-03-14", mutationId: uuid() },
  403,
);
await access("edit");
const collection = {capturedAt:new Date().toISOString(), source:"Pocket",folder:"阅读",memo:"测试备注",starred:false,archived:false,trashed:false};
const savedClip=await both("create_note",{title:"Collected link",text:"https://example.org/collect",mutationId:uuid(),collection});
const originalClip=await both("read_resource",{id:savedClip.id});
assert.deepEqual(originalClip.collection,collection);
const archiveClip=write(originalClip,{collectionText:"edited https://example.org/next",collection:{...collection,archived:true}});
await access("read");
await both("update_resource",archiveClip,403);
await access("edit");
await both("update_resource",archiveClip);
assert.equal((await both("list_resources")).find(r=>r.id===savedClip.id).collection.archived,true);
assert.equal((await both("read_resource",{id:savedClip.id})).collection.original,"https://example.org/collect");
console.log("Collection HTTP/MCP create, read, archive and permissions verified");
await both("set_daily_config", write(dailyHome, { config: dailyPrefs }));
const dailyDate = "2099-03-14";
const dailyFirst = await both("ensure_daily_note", {
  date: dailyDate,
  mutationId: uuid(),
});
assert.equal(dailyFirst.id, "luma-daily-2099-03-14");
assert.deepEqual(
  await both("ensure_daily_note", { date: dailyDate, mutationId: uuid() }),
  dailyFirst,
);
const dailyNotes = await both("query_daily_notes", {
  from: dailyDate,
  to: dailyDate,
});
assert.equal(dailyNotes.total, 1);
assert.equal(dailyNotes.config.timezone, "Asia/Shanghai");
const captureArgs = {
  target: {
    mode: "daily",
    date: dailyDate,
    expectedRevision: dailyFirst.revision,
  },
  variables: { input: "sample captured observation" },
  mutationId: uuid(),
};
const capture = await both("quick_capture", captureArgs);
assert.equal(capture.id, dailyFirst.id);
assert.deepEqual(await both("quick_capture", captureArgs), capture);
await both("quick_capture", { ...captureArgs, mutationId: uuid() }, 409);
const capturedBlocks = await both("list_blocks", { id: capture.id });
assert.equal(
  capturedBlocks.blocks.filter((b) =>
    JSON.stringify(b.node).includes("sample captured observation"),
  ).length,
  1,
);
const sourceNote = await both("create_note", {
  title: "Task source",
  text: "Prepare weekly review",
  mutationId: uuid(),
});
const taskNote = await both(
  "transform_page",
  write(sourceNote, { format: "tasks" }),
);
const taskPage = await both("query_tasks", {
  filter: { sourceId: taskNote.id },
});
assert.equal(taskPage.total, 1);
const taskBlock = taskPage.items[0].taskId;
const editTask = await both(
  "update_task",
  write(taskNote, {
    taskId: taskBlock,
    patch: { priority: "P0", due: "2026-12-31", repeat: "monthly" },
  }),
);
const completeTask = await both(
  "update_task",
  write(editTask, { taskId: taskBlock, patch: { completed: true } }),
);
const repeated = await both("query_tasks", {
  filter: { sourceId: taskNote.id },
});
assert.equal(repeated.total, 2);
assert.equal(repeated.items.find((x) => !x.completed).due, "2027-01-31");
assert.equal(repeated.items.find((x) => x.completed).taskId, taskBlock);
const again = await both(
  "update_task",
  write(completeTask, { taskId: taskBlock, patch: { completed: true } }),
);
assert.equal(
  (await both("query_tasks", { filter: { sourceId: again.id } })).total,
  2,
);
const linkedTaskTable = await both("create_table", {
  title: "Task source table",
  mutationId: uuid(),
});
const newTaskRow = await both(
  "create_record",
  write(linkedTaskTable, {
    cells: { task: "Original record", status: "待处理" },
  }),
);
const linked = await both("query_tasks", {
  filter: { sourceId: linkedTaskTable.id, sourceKind: "table" },
});
assert.equal(linked.total, 1);
assert.equal(linked.items[0].taskId, newTaskRow.recordId);
await both(
  "update_task",
  write(newTaskRow, {
    taskId: newTaskRow.recordId,
    patch: { completed: true },
  }),
);
const completedRows = await both("query_tasks", {
  filter: { sourceId: linkedTaskTable.id, completed: true },
});
assert.equal(completedRows.total, 1);
assert.equal(completedRows.items[0].taskId, newTaskRow.recordId);
console.log(
  "Daily note uniqueness, quick capture retry, typed task recurrence and table writeback verified",
);
await (await import("./web-clipper.mjs")).clipperCases(base, cookie);

await access("edit");
const knowledge = await (await import("./knowledge-loop.mjs")).knowledgeLoop(both);
await (await import("./board-sync.mjs")).boardSync(base, both, knowledge);
