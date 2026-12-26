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
  assert.deepEqual((await both("read_resource", { id: page.id })).doc, doc);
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
await (await import("./board-sync.mjs")).boardSync(base, both);
