import {directories} from "./directory.mjs";
import { expect } from "@playwright/test";
import { createHash, randomUUID as uuid } from "node:crypto";

export async function operations(one, base, api) {
  const make = async (level, scopes = []) =>
    (await (await api("tokens", "POST", { level, scopes })).json()).key;
  let token = await make("read");
  const request = async (path, data) =>
    fetch(base + path, {
      method: data ? "POST" : "GET",
      headers: {
        Authorization: "Bearer " + token,
        Accept: "application/json, text/event-stream",
        "Content-Type": "application/json",
      },
      body: data && JSON.stringify(data),
    });
  const rpc = async (method, params) =>
    (
      await (
        await request("/mcp", { jsonrpc: "2.0", id: 1, method, params })
      ).json()
    ).result;
  const rest = async (name, args = {}, status = 200) => {
    const r = await request("/api/v1/" + name, args);
    const value = await r.json();
    expect(r.status, name + " " + (value.error ?? "")).toBe(status);
    return value;
  };
  const tool = async (name, args = {}, error = false) => {
    const result = await rpc("tools/call", { name, arguments: args });
    expect(
      !!result?.isError,
      name + " " + result?.content?.[0].text.slice(0, 50),
    ).toBe(error);
    if (!error) return JSON.parse(result.content[0].text);
  };
  expect(await rest("list_http_connections")).toEqual(
    await tool("list_http_connections"),
  );
  const httpTest = { connection: "bhwa-stock", params: { symbol: "bad" } };
  await rest("preview_http_request", httpTest, 403);
  await tool("preview_http_request", httpTest, true);
  expect(await rest("list_automations")).toEqual(
    await tool("list_automations"),
  );
  const prefs = await (
    await api("ai/settings", "POST", { action: "status" })
  ).json();
  expect(prefs).toMatchObject({ provider: "cloudflare", used: 0, limit: 50 });
  expect(JSON.stringify(prefs)).not.toContain("key");
  const suggestion = { prompt: "Test", mutationId: uuid() };
  await rest("ai_suggest", suggestion, 403);
  await tool("ai_suggest", suggestion, true);
  const catalog = await (await request("/api/v1")).json();
  expect(catalog.operations.map((o) => o.name).sort()).toEqual(
    (await rpc("tools/list", {})).tools.map((t) => t.name).sort(),
  );
  console.log("MCP and API catalog", catalog.operations.length);
  token=await make("manage",["share"]); await directories(base,rest,tool); token=await make("read");
  const right = () => ({ mutationId: uuid() });
  const operationGroupId = uuid();
  const noteInput = {
    operationGroupId,
    title: "API note",
    text: "initial",
    ...right(),
  };
  await rest("create_note", noteInput, 403);
  await tool("create_note", noteInput, true);
  expect(
    (
      await api("tokens", "POST", { level: "read", scopes: ["share"] })
    ).status(),
  ).toBe(400);
  token = await make("edit");
  const note = await rest("create_note", noteInput);
  expect(await tool("create_note", noteInput)).toEqual(note);
  const feed = await rest("list_activity", {
    changesOnly: true,
    tool: "create_note",
  });
  expect(feed).toEqual(
    await tool("list_activity", { changesOnly: true, tool: "create_note" }),
  );
  expect(feed.items).toHaveLength(1);
  expect(feed.items[0]).toMatchObject({
    operation_group_id: operationGroupId,
    resource: note.id,
  });
  expect(
    (
      await tool("list_activity", {
        changesOnly: true,
        before: feed.items[0].seq,
      })
    ).items,
  ).toHaveLength(0);
  const created = await rest("list_recent_notes", { limit: 1 });
  expect(created[0].id).toBe(note.id);
  expect(await tool("list_recent_notes", { limit: 1 })).toEqual(created);
  const change = (r, data = {}) => ({
    ...right(),
    id: r.id,
    expectedRevision: r.revision,
    ...data,
  });
  let n = await tool(
    "insert_block",
    change(note, { operationGroupId, text: "search-me", type: "heading" }),
  );
  expect((await rest("search_resources", { query: "search-me" }))[0].id).toBe(
    n.id,
  );
  const group = await tool("list_activity", { changesOnly: true });
  expect(group.items.map((r) => r.operation_group_id)).toEqual([
    operationGroupId,
    operationGroupId,
  ]);
  expect(group.items.map((r) => r.tool)).toEqual([
    "insert_block",
    "create_note",
  ]);
  n = await rest(
    "update_block",
    change(n, { blockId: n.blockId, text: "updated" }),
  );
  n = await tool("delete_block", change(n, { blockId: n.blockId }));
  const folder = await rest("create_folder", { ...right(), title: "folder" });
  const moveNote = change(n, { favorite: true, parent: folder.id });
  n = await rest("update_resource", moveNote);
  expect(await tool("update_resource", moveNote)).toEqual(n);
  const noChange = change(n, { favorite: true });
  n = await rest("update_resource", noChange);
  const edits = await rest("list_activity", {
    changesOnly: true,
    tool: "update_resource",
  });
  expect(edits.items.some((r) => r.mutation_id === noChange.mutationId)).toBe(
    false,
  );
  expect(
    (await tool("list_activity", { tool: "update_resource" })).some(
      (r) => r.mutation_id === noChange.mutationId,
    ),
  ).toBe(true);
  const a = await rest(
    "upload_attachment",
    change(n, { name: "text.txt", data: "data:text/plain;base64,SGk=" }),
  );
  expect((await tool("list_attachments", { id: a.id }))[0].id).toBe(a.assetId);
  const assetSearch = { query: "text.txt", within: a.id, area: "attachment" };
  expect((await rest("search_resources", assetSearch))[0].hits[0].area).toBe(
    "attachment",
  );
  expect(await tool("search_resources", assetSearch)).toEqual(
    await rest("search_resources", assetSearch),
  );
  expect(
    (await rest("download_attachment", { id: a.id, assetId: a.assetId })).name,
  ).toBe("text.txt");
  await tool("remove_attachment", change(a, { assetId: a.assetId }), true);
  const hash = (s) =>
    createHash("sha256").update(JSON.stringify(s)).digest("hex");
  const chunks = ["SGVs", "bG8="];
  const sentParts=[];
  for (const data of chunks) {
    const input = change(a, { data, partId: hash(data) });sentParts.push(input);
    expect(await tool("upload_attachment_part", input)).toEqual(
      await rest("upload_attachment_part", input),
    );
  }
  const parts = chunks.map(hash),
    assetId = hash(chunks.join(""));
  const input = change(a, {
    parts,
    name: "hello.txt",
    type: "text/plain",
    assetId,
  });
  n = await rest("complete_attachment", input);
 expect(await tool("upload_attachment_part",sentParts[0])).toEqual({partId:parts[0]});
  expect(await tool("complete_attachment", input)).toEqual(n);
  expect(
    (await tool("download_attachment", { id: a.id, assetId })).parts,
  ).toEqual(parts);
  expect(
    (await rest("download_attachment", { id: a.id, assetId, part: 1 })).data,
  ).toBe(chunks[1]);

  const inventory = await rest("attachment_inventory");
  expect(await tool("attachment_inventory")).toEqual(inventory);
  expect(inventory.rows.find((r) => r.id === assetId)).toMatchObject({
    size: 5,
    refs: [{ id: a.id }],
  });
  const t = await rest("create_table", { ...right(), title: "API table" });
  const expandPaste = {
    kind: "paste", matrix: [["A","abc"],["B","def"]],
    transpose:false,skipEmpty:false,headers:false,append:true,expandColumns:true,
  };
  const deniedExpand=change(t,{operation:expandPaste,recordIds:[],fieldIds:["task"]});
  await rest("edit_range",deniedExpand,403);
  await tool("edit_range",deniedExpand,true);
  const simulation = {
    id: t.id,
    definition: {
      name: "Quotes",
      trigger: "daily",
      interval: 60,
      actions: [
        {
          kind: "http",
          value: "",
          external: {
            connection: "prices",
            inputs: [{ key: "symbol", field: "task" }],
            outputs: [{ path: "$.price", field: "task" }],
          },
        },
      ],
    },
  };
  const preview = await rest("simulate_workflow", simulation);
  expect(preview.error).toBeUndefined();
  expect((await tool("simulate_workflow", simulation)).changes).toEqual(
    preview.changes,
  );
  const field = {
    id: "select",
    title: "Choices",
    type: "choice",
    options: ["alpha", "beta"],
  };
  const layout = {
    columns: 2,
    mode: "side",
    hideEmpty: true,
    fields: [
      { id: "task", section: "", pinned: true, related: false },
      { id: "status", section: "Progress", pinned: false, related: false },
    ],
    collapsed: ["Progress"],
  };
  await rest("set_detail_layout", change(t, { layout }), 403);
  await rest("create_field", change(t, { field }), 403);
  token = await make("manage");
  n = await tool("remove_attachment", change(n, { assetId: a.assetId }));
  let table = await tool("create_field", change(t, { field }));
  {
    let test = await rest("create_table", { ...right(), title: "Quick insert" });
    const insert=change(test,{changes:[
      {op:"insert", recordId:"bottom",cells:{task:"bottom"}},
      {op:"insert", beforeRecordId:"bottom", recordId:"top",cells:{task:"top"}},
    ]});
    test=await tool("batch_records",insert);
    expect(await rest("batch_records",insert)).toEqual(test);
    expect((await rest("list_records",{id:test.id})).rows.map(r=>r.id)).toEqual(["top","bottom"]);
    const position={viewId:"default",beforeFieldId:"task"};
    const added=change(test,{field:{id:"qty",type:"number",title:"字段 1"},position});
    test=await rest("create_field",added);
    expect(await tool("create_field",added)).toEqual(test);
    expect((await tool("list_views",{id:test.id})).views[0].order.slice(0,2)).toEqual(["qty","task"]);
    const scope={recordIds:["bottom"],fieldIds:["task"],operation:expandPaste};
    const preview={id:test.id,...scope};
    const plan=await rest("preview_range",preview);
    expect(await tool("preview_range",preview)).toEqual(plan);
    expect(plan.addedFields).toEqual(["字段 2"]);
    expect(plan.added).toBe(1);
    await rest("edit_range",change(test,{...scope,fieldIds:["qty"]}),400);
    const edit=change(test,scope);
    const updated=await tool("edit_range",edit);
    expect(await rest("edit_range",edit)).toEqual(updated);
    const items=(await tool("list_records",{id:test.id})).rows;
    const columns=(await rest("list_fields",{id:test.id})).fields;
    const extra=columns.find(f=>f.title==="字段 2").id;
    expect(items.map(r=>r.cells[extra])).toEqual([undefined,"abc","def"]);
    expect(columns.filter(f=>f.title==="字段 2")).toHaveLength(1);
  }
  {
    let grid = await rest("create_table", { ...right(), title: "Ranges" });
    const to = await tool("create_table", { ...right(), title: "Destination" });
    const recordIds = ["r1", "r2"];
    grid = await tool(
      "batch_records",
      change(grid, {
        changes: recordIds.map((recordId) => ({
          op: "insert",
          recordId,
          cells: { task: "A" },
        })),
      }),
    );
    for (const operation of [
      { kind: "set", values: { task: "Label" } },
      {
        kind: "replace",
        find: "Label",
        replacement: "Beta",
        matchCase: false,
        exact: true,
      },
      {
        kind: "paste",
        matrix: [["Task A"], ["Task B"]],
        transpose: false,
        skipEmpty: false,
        headers: false,
        append: false,
      },
      { kind: "sequence", start: "ID009", step: 1 },
    ]) {
      const args = { recordIds, fieldIds: ["task"], operation };
      const preview = { id: grid.id, ...args };
      const plan = await tool("preview_range", preview);
      expect(plan.count).toBe(2);
      expect(await rest("preview_range", preview)).toEqual(plan);
      const write = change(grid, args);
      grid = await rest("edit_range", write);
      expect(await tool("edit_range", write)).toEqual(grid);
    }
    const findCell = { query: "ID009", within: grid.id, area: "cell" };
    expect((await rest("search_resources", findCell))[0].hits[0]).toEqual({
      area: "cell",
      fieldId: "task",
      recordId: recordIds[0],
    });
    expect(
      await tool("search_resources", { ...findCell, area: "title" }),
    ).toEqual([]);
    const copy = { id: grid.id, recordIds, fieldIds: ["task"], format: "csv" };
    expect((await rest("copy_range", copy)).text).toBe("ID009\r\nID010");
    expect(await tool("copy_range", copy)).toEqual(
      await rest("copy_range", copy),
    );
    const move = {
      id: grid.id,
      destination: to.id,
      recordIds,
      mapping: { task: "task" },
    };
    const preview = await rest("preview_record_transfer", move);
    expect(await tool("preview_record_transfer", move)).toEqual(preview);
    await rest(
      "transfer_records",
      change(grid, { ...move, token: "stale" }),
      409,
    );
    const commit = change(grid, { ...move, token: preview.token });
    grid = await tool("transfer_records", commit);
    expect(await rest("transfer_records", commit)).toEqual(grid);
    expect((await rest("copy_range", { ...copy, id: to.id })).text).toBe(
      "ID009\r\nID010",
    );
    const gone = await tool("list_removed", { id: grid.id });
    const recover = change(grid, {
      targets: gone.items.map(({ key, id, event }) => ({ key, id, event })),
    });
    expect(recover.targets).toHaveLength(2);
    expect(await rest("restore_removed_batch", recover)).toEqual(
      await tool("restore_removed_batch", recover),
    );
    expect((await rest("copy_range", copy)).text).toBe("ID009\r\nID010");
  }
  {
    let sheet = await rest("create_table", { ...right(), title: "Reporting" });
    sheet = await tool(
      "batch_records",
      change(sheet, {
        changes: ["2026-02-02", "2026-02-12", "2026-03-20"].map((due, i) => ({
          op: "insert",
          recordId: "item" + i,
          cells: { due, task: "Task " + i },
        })),
      }),
    );
    const view = {
      id: "stats",
      title: "Monthly",
      layout: "dashboard",
      charts: [
        {
          id: "volume",
          title: "Tasks",
          type: "column",
          group: "due",
          bucket: "month",
          aggregate: "count",
        },
        {
          id: "matrix",
          title: "Monthly tasks",
          type: "pivot",
          group: "due",
          bucket: "month",
          split: "task",
          aggregate: "distinct",
          value: "task",
          limit: 1,
        },
        {
          id: "bars",
          title: "Monthly comparison",
          type: "pivotChart",
          group: "due",
          bucket: "month",
          split: "task",
          aggregate: "distinct",
          value: "task",
          limit: 1,
        },
      ],
    };
    const args = change(sheet, { view });
    sheet = await tool("create_view", args);
    expect(await rest("create_view", args)).toEqual(sheet);
    const request = { id: sheet.id, viewId: "stats", chartId: "volume" };
    const result = await rest("query_chart", request);
    expect(await tool("query_chart", request)).toEqual(result);
    expect(result.data.map((g) => g.value)).toEqual([2, 1]);
    const pivot = { ...request, chartId: "matrix" };
    const matrix = await rest("query_chart", pivot);
    expect(await tool("query_chart", pivot)).toEqual(matrix);
    expect(matrix.total).toBe(3);
    expect(matrix.data.map((g) => g.value)).toEqual([2]);
    expect(matrix.series.map((s) => s.value)).toEqual([1, 1, 1]);
    expect(matrix.data[0].series[0].ids).toEqual(["item0"]);
    const bars = { ...request, chartId: "bars" };
    const barResult = await rest("query_chart", bars);
    expect(barResult).toEqual({ ...matrix, chart: view.charts[2] });
    expect(await tool("query_chart", bars)).toEqual(barResult);
    const filtered = {
      ...request,
      filters: [{ field: "due", bucket: "month", label: "2026-02" }],
    };
    expect((await tool("query_chart", filtered)).data[0].ids).toEqual([
      "item0",
      "item1",
    ]);
    expect((await rest("query_chart", filtered)).total).toBe(2);
    const month = change(sheet, {
      view: { id: "month", title: "Calendar", layout: "calendar", layoutField: "due" },
    });
    sheet = await tool("create_view", month);
    expect(await rest("create_view", month)).toEqual(sheet);
    for (const due of ["2026-03-08", "", "2026-02-02"]) {
      const move = change(sheet, { recordId: "item0", cells: { due } });
      sheet = await rest("update_record", move);
      expect(await tool("update_record", move)).toEqual(sheet);
      const records = await tool("list_records", { id: sheet.id });
      expect(records.rows.find((r) => r.id === "item0").cells.due ?? "").toBe(due);
    }
    const gantt = {
      id: "roadmap",
      title: "Roadmap",
      layout: "gantt",
      schedule: { endField: "due", holidays: ["2026-03-23"] },
    };
    sheet = await rest("create_view", change(sheet, { view: gantt }));
    const task = {
      id: "item1",
      predecessors: ["item2"],
      progress: 40,
      milestone: true,
      start: "2026-02-12",
      end: "2026-02-12",
    };
    const edit = change(sheet, { viewId: "roadmap", task });
    sheet = await tool("schedule_task", edit);
    expect(await rest("schedule_task", edit)).toEqual(sheet);
    const query = { id: sheet.id, viewId: "roadmap" };
    const state = await rest("query_schedule", query);
    expect(await tool("query_schedule", query)).toEqual(state);
    expect(state.tasks[1]).toMatchObject({
      id: "item1",
      end: "2026-03-24",
      progress: 40,
    });
    await tool(
      "schedule_task",
      change(sheet, {
        viewId: "roadmap",
        task: { ...task, id: "item2", predecessors: ["item1"] },
      }),
      true,
    );
    expect(await rest("query_schedule", query)).toEqual(state);
    const refresh = change(sheet, { viewId: "roadmap" });
    expect(await rest("reschedule_tasks", refresh)).toEqual(
      await tool("reschedule_tasks", refresh),
    );
  }
  {
    const args = change(table, { layout });
    table = await tool("set_detail_layout", args);
    expect(await rest("set_detail_layout", args)).toEqual(table);
    const query = { id: table.id };
    const result = await rest("list_fields", query);
    expect(await tool("list_fields", query)).toEqual(result);
    expect(result.detailLayout.fields.slice(0, 2)).toEqual(layout.fields);
    expect(result.detailLayout.mode).toBe("side");
  }
  {
    let doc = await tool("create_note", {
      ...right(),
      title: "Columns",
      text: "One\nTwo\nThree",
    });
    const ids = (await rest("list_blocks", { id: doc.id })).blocks.map(
      (b) => b.blockId,
    );
    for (const operation of [
      "columns",
      "unstack",
      "bottom",
      "top",
      "duplicate",
      "delete",
    ]) {
      const input = change(doc, {
        operation,
        blockIds: operation === "unstack" ? [doc.blockIds[0]] : ids.slice(0, 2),
      });
      doc = await rest("batch_blocks", input);
      expect(await tool("batch_blocks", input)).toEqual(doc);
    }
    const result = (await tool("list_blocks", { id: doc.id })).blocks;
    expect(result.map((b) => b.node.content[0].text)).toEqual([
      "One",
      "Two",
      "Three",
    ]);
    expect(result[0].blockId).not.toEqual(ids[0]);
  }
  {
    const note = await rest("create_note", {
      ...right(),
      title: "Images",
      text: "",
    });
    const uploaded = await tool(
      "upload_attachment",
      change(note, { name: "first.png", data: "data:image/png;base64,SGk=" }),
    );
    const blockId = (await rest("list_blocks", { id: note.id })).blocks.at(
      -1,
    ).blockId;
    const style = { caption: "Example", width: 40, align: "right" };
    const config = change(uploaded, { blockId, style });
    const styled = await rest("set_image_style", config);
    expect(await tool("set_image_style", config)).toEqual(styled);
    const replace = change(styled, {
      name: "next.png",
      data: "data:image/png;base64,SGVsbG8=",
      replaceBlockId: blockId,
    });
    const updated = await tool("upload_attachment", replace);
    expect(await rest("upload_attachment", replace)).toEqual(updated);
    const repair = change(updated, {
      name: replace.name,
      data: replace.data,
      repairAssetId: updated.assetId,
    });
    await rest(
      "upload_attachment",
      { ...repair, data: "data:image/png;base64,SGk=" },
      400,
    );
    expect(await tool("upload_attachment", repair)).toEqual(
      await rest("upload_attachment", repair),
    );
    const blocks = (await tool("list_blocks", { id: note.id })).blocks;
    expect(blocks).toHaveLength(2);
    expect(blocks.at(-1).node.attrs).toMatchObject({
      block_id: blockId,
      imageStyle: style,
      asset: updated.assetId,
      title: "next.png",
    });
  }
  {
    let parent = await rest("create_note", {
      ...right(),
      title: "Parent",
      text: "Start",
    });
    const style = change(parent, {
      style: { icon: "📙", cover: "forest", fullWidth: true },
    });
    parent = await tool("set_page_style", style);
    expect(await rest("set_page_style", style)).toEqual(parent);
    const blockId = (await rest("list_blocks", { id: parent.id })).blocks[0]
      .blockId;
    const split = change(parent, { blockId });
    parent = await rest("block_to_page", split);
    expect(await tool("block_to_page", split)).toEqual(parent);
    const child = { id: parent.childId, revision: parent.childRevision };
    const sourceBlock = (await tool("list_blocks", { id: child.id })).blocks[0]
      .blockId;
    const ref = change(parent, { sourceBlock, target: child.id, synced: true });
    parent = await tool("insert_block_reference", ref);
    expect(await rest("insert_block_reference", ref)).toEqual(parent);
    const lookup = { id: child.id, blockId: sourceBlock };
    expect((await rest("list_block_references", lookup)).total).toBe(1);
    const changed = await tool(
      "update_block",
      change(child, { blockId: sourceBlock, text: "Revised" }),
    );
    await rest(
      "detach_block_reference",
      change(parent, {
        blockId: parent.blockId,
        sourceRevision: child.revision,
      }),
      409,
    );
    const detach = change(parent, {
      blockId: parent.blockId,
      sourceRevision: changed.revision,
    });
    parent = await rest("detach_block_reference", detach);
    expect(await tool("detach_block_reference", detach)).toEqual(parent);
    expect((await tool("list_block_references", lookup)).total).toBe(0);
    await rest(
      "page_to_blocks",
      change(parent, { childId: child.id, childRevision: child.revision }),
      409,
    );
    const join = change(parent, {
      childId: child.id,
      childRevision: changed.revision,
    });
    expect(await tool("page_to_blocks", join)).toEqual(
      await rest("page_to_blocks", join),
    );
    expect(
      (await rest("list_blocks", { id: parent.id })).blocks.at(-1).node
        .content[0].text,
    ).toBe("Revised");
  }
  {
    const dest = await rest("create_table", { ...right(), title: "Projects" });
    await rest(
      "batch_records",
      change(dest, {
        changes: [
          { op: "insert", recordId: "project", cells: { task: "Luma" } },
        ],
      }),
    );
    let source = await tool("create_table", { ...right(), title: "Tasks" });
    source = await rest(
      "create_field",
      change(source, {
        field: {
          id: "project",
          title: "Project",
          type: "relation",
          targetTable: dest.id,
          candidateLabel: "status",
        },
      }),
    );
    expect(
      (await tool("list_fields", { id: source.id })).fields.find(
        (f) => f.id === "project",
      ).candidateLabel,
    ).toBe("status");
    source = await tool(
      "batch_records",
      change(source, {
        changes: [{ op: "insert", recordId: "job", cells: { task: "Work" } }],
      }),
    );
    const args = {
      fieldId: "project",
      targetRecordId: "project",
      sourceIds: ["job"],
    };
    await rest(
      "set_inverse_links",
      change(source, { ...args, sourceIds: ["job", "missing"] }),
      400,
    );
    const input = change(source, args);
    const linked = await tool("set_inverse_links", input);
    expect(await rest("set_inverse_links", input)).toEqual(linked);
    expect(
      JSON.stringify(
        (await rest("read_record", { id: source.id, recordId: "job" })).row
          .cells.project,
      ),
    ).toContain("project");
    const clear = change(linked, { ...args, sourceIds: [] });
    expect(await rest("set_inverse_links", clear)).toEqual(
      await tool("set_inverse_links", clear),
    );
    expect(
      (await tool("read_record", { id: source.id, recordId: "job" })).row.cells
        .project || "",
    ).toBe("");
    const before = await tool("set_inverse_links", clear);
    const save = change(before, {
      recordId: "job",
      title: "Review",
      dateFields: ["due"],
    });
    const tpl = await tool("save_record_template", save);
    expect(await rest("save_record_template", save)).toEqual(tpl);
    const templateId = tpl.templateId;
    const renamed = await rest(
      "rename_record_template",
      change(tpl, { templateId, title: "Weekly" }),
    );
    const assigned = await tool(
      "default_record_template",
      change(renamed, { templateId }),
    );
    const templates = await rest("list_record_templates", { id: source.id });
    expect(templates).toEqual(
      await tool("list_record_templates", { id: source.id }),
    );
    expect(templates.defaults.table).toBe(templateId);
    expect(templates.templates[0].title).toBe("Weekly");
    const apply = change(assigned, {
      templateId,
      today: "2030-01-02",
      cells: { task: "Specific" },
    });
    const created = await rest("apply_record_template", apply);
    expect(await tool("apply_record_template", apply)).toEqual(created);
    expect(
      (await tool("read_record", { id: source.id, recordId: created.recordId }))
        .row.cells,
    ).toMatchObject({ due: "2030-01-02", task: "Specific" });
    const remove = change(created, { templateId });
    expect(await tool("delete_record_template", remove)).toEqual(
      await rest("delete_record_template", remove),
    );
    expect(
      (await rest("list_record_templates", { id: source.id })).defaults,
    ).toEqual({});
  }
  {
    let tree = await rest("create_table", { ...right(), title: "Tree" });
    tree = await tool(
      "batch_records",
      change(tree, {
        changes: [
          { op: "insert", recordId: "root", cells: { task: "Project" } },
        ],
      }),
    );
    const args = change(tree, { parentId: "root", cells: { task: "Child" } });
    const child = await rest("create_child_record", args);
    expect(await tool("create_child_record", args)).toEqual(child);
    await rest(
      "set_record_parent",
      change(child, { recordId: "root", parentId: child.recordId }),
      400,
    );
    const view = await rest(
      "create_view",
      change(child, { view: { id: "tree", title: "Tree", tree: true } }),
    );
    const query = {
      id: tree.id,
      viewId: "tree",
      conditions: [{ field: "task", op: "is", value: "Child" }],
    };
    const data = await tool("query_records", query);
    expect(data).toEqual(await rest("query_records", query));
    expect(data.rows.map((r) => r.id)).toEqual(["root", child.recordId]);
    expect(data.treeStats.root.descendants).toBe(1);
    const lift = change(view, { recordId: child.recordId, parentId: null });
    const top = await tool("set_record_parent", lift);
    expect(await rest("set_record_parent", lift)).toEqual(top);
    expect((await rest("query_records", query)).total).toBe(1);
    const moved = await rest(
      "set_record_parent",
      change(top, { recordId: child.recordId, parentId: "root" }),
    );
    await tool("delete_record", change(moved, { recordId: "root" }));
    expect(
      (await rest("read_record", { id: tree.id, recordId: child.recordId })).row
        .parentId,
    ).toBeUndefined();
  }
  {
    let constrained = await rest("create_table", {
      ...right(),
      title: "Rules",
    });
    const field = {
      id: "code",
      type: "text",
      title: "Code",
      constraints: { unique: true, required: true, pattern: "[A-Z]{3}" },
    };
    constrained = await tool("create_field", change(constrained, { field }));
    const invalid = change(constrained, {
      changes: [
        { op: "insert", cells: { task: "First", code: "ABC" } },
        { op: "insert", cells: { task: "Second", code: "ABC" } },
      ],
    });
    await rest("batch_records", invalid, 400);
    await tool("batch_records", invalid, true);
    await rest(
      "create_record",
      change(constrained, { cells: { task: "Missing" } }),
      400,
    );
    await rest(
      "create_record",
      change(constrained, { cells: { task: "Invalid", code: "xxx" } }),
      400,
    );
    expect((await tool("list_records", { id: constrained.id })).total).toBe(0);
    constrained = await rest(
      "batch_records",
      change(constrained, {
        changes: [
          { op: "insert", cells: { task: "Repeated", code: "ABC" } },
          { op: "insert", cells: { task: "Repeated", code: "XYZ" } },
        ],
      }),
    );
    const query = { id: constrained.id, fieldId: "task" };
    const groups = await tool("find_duplicate_records", query);
    expect(await rest("find_duplicate_records", query)).toEqual(groups);
    expect(groups.groups[0].ids).toHaveLength(2);
    const [keepId, other] = groups.groups[0].ids;
    const selection = { ...query, keepId, removeIds: [other] };
    const preview = await rest("preview_record_merge", selection);
    expect(await tool("preview_record_merge", selection)).toEqual(preview);
    expect(preview.conflicts).toContain("Code");
    let related = await tool("create_table", {
      ...right(),
      title: "References",
    });
    related = await rest(
      "create_field",
      change(related, {
        field: {
          id: "links",
          title: "Links",
          type: "relation",
          targetTable: constrained.id,
        },
      }),
    );
    related = await rest(
      "batch_records",
      change(related, {
        changes: [{ op: "insert", recordId: "row", cells: { task: "ref" } }],
      }),
    );
    await rest(
      "set_links",
      change(related, {
        recordId: "row",
        fieldId: "links",
        targets: [other, keepId],
      }),
    );
    await rest(
      "merge_records",
      change(constrained, { ...selection, token: preview.token }),
      409,
    );
    const latest = await tool("preview_record_merge", selection);
    expect(latest.related).toContain(related.id);
    const request = change(constrained, { ...selection, token: latest.token });
    expect(await tool("merge_records", request)).toEqual(
      await rest("merge_records", request),
    );
    expect((await rest("list_records", { id: constrained.id })).total).toBe(1);
    expect(
      JSON.parse(
        (await rest("read_record", { id: related.id, recordId: "row" })).row
          .cells.links,
      ),
    ).toEqual([keepId]);
  }
  {
    let grid = await rest("create_table", { ...right(), title: "Color scale" });
    grid = await tool("create_field", change(grid, {
      field: { id: "hours", title: "Hours", type: "number" },
    }));
    const rule = {
      mode: "scale", target: "hours", color: "#3b82f6",
      conditions: [{ field: "hours", op: "filled", value: "" }],
    };
    const view = { id: "scale", title: "Scale", layout: "grid", highlights: [rule] };
    const create = change(grid, { view });
    grid = await rest("create_view", create);
    expect(await tool("create_view", create)).toEqual(grid);
    for (const target of ["task", undefined]) {
      const invalid = change(grid, { view: { ...view, highlights: [{ ...rule, target }] } });
      await rest("update_view", invalid, 400);
      await tool("update_view", invalid, true);
    }
    const update = change(grid, { view: { ...view, highlights: [{ ...rule, color: "#22a65a" }] } });
    const updated = await tool("update_view", update);
    expect(await rest("update_view", update)).toEqual(updated);
    const data = await rest("list_views", { id: grid.id });
    expect(data.views.find((v) => v.id === "scale").highlights).toEqual(update.view.highlights);
    const request = { id: grid.id, viewId: "scale", limit: 1, stats: { hours: "sum" } };
    expect((await tool("query_records", request)).stats).toEqual({ hours: "0" });
    await rest("batch_records", change(updated, {
      changes: ["4", "4", "0", "", "92"].map((hours, i) => ({
        op: "insert", cells: { task: i < 4 ? "include" : "exclude", hours },
      })),
    }));
    for (const [mode, expected] of Object.entries({ sum: "8", count: "3", avg: String(8 / 3), min: "0", max: "4" })) {
      const query = {
        ...request, offset: 1, stats: { hours: mode },
        conditions: [{ field: "task", op: "is", value: "include" }],
      };
      const response = await rest("query_records", query);
      expect(await tool("query_records", query)).toEqual(response);
      expect(response.total).toBe(4);
      expect(response.rows).toHaveLength(1);
      expect(response.stats).toEqual({ hours: expected });
    }
    const invalid = { ...request, stats: { task: "sum" } };
    await rest("query_records", invalid, 400);
    await tool("query_records", invalid, true);
  }
  const tags = {
    id: "tags",
    title: "Tags",
    type: "multi",
    options: ["x", "y"],
    defaultValue: "x,y",
  };
  await tool(
    "create_field",
    change(table, { field: { ...tags, defaultValue: "missing" } }),
    true,
  );
  table = await rest("create_field", change(table, { field: tags }));
  const tagColors = (await tool("list_fields", { id: t.id })).fields.find(f => f.id === "tags").colors;
  expect(new Set(tagColors).size).toBe(2);
  await rest(
    "update_field",
    change(table, { field: { ...tags, defaultValue: "missing" } }),
    400,
  );
  table = await tool(
    "update_field",
    change(table, { field: { ...tags, defaultValue: "y，x" } }),
  );
  expect((await rest("list_fields", { id: t.id })).fields.find(f => f.id === "tags").colors).toEqual(tagColors);
  const bad = change(table, {
    changes: [
      { op: "insert", cells: { task: "rollback" } },
      { op: "delete", recordId: "unknown" },
    ],
  });
  await rest("batch_records", bad, 400);
  expect((await tool("list_records", { id: t.id })).total).toBe(0);
  table = await rest(
    "batch_records",
    change(table, {
      changes: [
        { op: "insert", cells: { task: "B", select: "alpha" } },
        { op: "insert", cells: { task: "A", select: "beta" } },
      ],
    }),
  );
  expect(
    (
      await tool("query_records", {
        id: t.id,
        conditions: [{ field: "select", op: "is", value: "beta" }],
      })
    ).rows[0].cells.task,
  ).toBe("A");
  expect((await tool("list_records", { id: t.id })).rows[0].cells.tags).toBe(
    "y，x",
  );
  expect((await rest("query_records", { id: t.id })).rows[0].cells.tags).toBe(
    "y，x",
  );
  table = await rest(
    "create_view",
    change(table, {
      view: {
        id: "board",
        title: "Board",
        layout: "board",
        layoutField: "select",
      },
    }),
  );
  const view = {
    id: "board",
    title: "Board",
    layout: "board",
    layoutField: "select",
    widths: { task: 320, select: 112 },
    highlights: [
      {
        mode: "text",
        target: "task",
        color: "#22a65a",
        conditions: [{ field: "select", op: "is", value: "beta" }],
      },
    ],
  };
  const style = change(table, { view });
  table = await tool("update_view", style);
  expect(await rest("update_view", style)).toEqual(table);
  {
    const page = await rest("create_note", {
      ...right(),
      title: "Embed",
      text: "before\nafter",
    });
    const args = change(page, { tableId: t.id, viewId: "board", index: 1 });
    await rest("embed_table", { ...args, ...right(), viewId: "missing" }, 400);
    await tool("embed_table", { ...args, ...right(), tableId: page.id }, true);
    const inserted = await tool("embed_table", args);
    expect(await rest("embed_table", args)).toEqual(inserted);
    await rest("embed_table", { ...args, ...right() }, 409);
    const result = await rest("read_resource", { id: page.id });
    expect(result.doc.content).toHaveLength(3);
    expect(result.doc.content[1]).toMatchObject({
      type: "resourceEmbed",
      attrs: { block_id: inserted.blockId, target: t.id, view: "board" },
    });
    expect((await tool("read_resource", { id: t.id })).revision).toBe(
      table.revision,
    );
  }
  const configured = await rest("list_views", { id: t.id });
  expect(await tool("list_views", { id: t.id })).toEqual(configured);
  expect(configured.views.find((v) => v.id === "board").widths).toEqual(view.widths);
  expect(configured.views.find((v) => v.id === "board").highlights).toEqual(
    view.highlights,
  );
  table = await tool("delete_view", change(table, { viewId: "board" }));
  const draft = change(table, { title: "Number", formula: "1+1" });
  table = await rest("draft_formula", draft);
  table = await tool(
    "apply_formula",
    change(table, { draftId: draft.mutationId }),
  );
  const tpl = await rest(
    "save_template",
    change(table, { title: "API template" }),
  );
  expect((await tool("list_templates")).length).toBeGreaterThan(3);
  const copy = await tool("create_from_template", {
    ...right(),
    templateId: tpl.templateId,
    title: "Instance",
  });
  expect((await rest("list_records", { id: copy.id })).total).toBe(0);
  await rest("rename_template", {
    ...right(),
    templateId: tpl.templateId,
    expectedRevision: 0,
    title: "New name",
  });
  await rest("delete_template", {
    ...right(),
    templateId: tpl.templateId,
    expectedRevision: 1,
  });
  const deletedTemplates = await tool("list_deleted_templates");
  expect(deletedTemplates.some((x) => x.id === tpl.templateId)).toBeTruthy();
  const restoreTemplate = {
    ...right(),
    templateId: tpl.templateId,
    expectedRevision: 2,
  };
  expect(await tool("restore_template", restoreTemplate)).toEqual(
    await rest("restore_template", restoreTemplate),
  );
  const removedRow = await rest(
    "batch_records",
    change(copy, {
      changes: [
        { op: "insert", recordId: "testrow", cells: { task: "recover" } },
      ],
    }),
  );
  const remark = change(removedRow, { recordId: "testrow", text: "review" });
  const added = await rest("comment_record", remark);
  expect(await tool("comment_record", remark)).toEqual(added);
  expect(
    (await tool("read_record", { id: copy.id, recordId: "testrow" })).row
      .comments[0].text,
  ).toBe("review");
  const edited = await tool(
    "comment_record",
    change(added, {
      recordId: "testrow",
      commentId: remark.mutationId,
      text: "done",
    }),
  );
  const cleanRow = await rest(
    "comment_record",
    change(edited, {
      recordId: "testrow",
      commentId: remark.mutationId,
      remove: true,
    }),
  );
  const deletedRow = await tool(
    "delete_record",
    change(cleanRow, { recordId: "testrow" }),
  );
  const gone = await tool("list_removed", { id: copy.id });
  expect(gone).toEqual(await rest("list_removed", { id: copy.id }));
  const back = change(deletedRow, {
    key: "rows",
    event: gone.items[0].event,
    itemId: "testrow",
  });
  expect(await rest("restore_removed", back)).toEqual(
    await tool("restore_removed", back),
  );
  expect(
    (await rest("read_record", { id: copy.id, recordId: "testrow" })).row.cells
      .task,
  ).toBe("recover");
  const pair = await Promise.all(
    ["one", "two"].map((title) =>
      rest("create_note", { title, text: "example", ...right() }),
    ),
  );
  let targets = pair.map(({ id, revision }) => ({
    id,
    expectedRevision: revision,
  }));
  for (const patch of [{ parent: folder.id }, { favorite: true }, { favorite: false }]) {
    const request = { ...right(), targets, patch };
    const result = await tool("batch_resources", request);
    expect(await rest("batch_resources", request)).toEqual(result);
    targets = result.items.map(({ id, revision }) => ({ id, expectedRevision: revision }));
  }
  const removePair = { ...right(), targets, patch: { deleted: true } };
  await rest(
    "batch_resources",
    {
      ...removePair,
      ...right(),
      targets: [targets[0], { ...targets[1], expectedRevision: 42 }],
    },
    409,
  );
  expect(await rest("batch_resources", removePair)).toEqual(
    await tool("batch_resources", removePair),
  );
  const batchTrace = (
    await rest("list_activity", { tool: "batch_resources" })
  ).find((r) => r.outcome === "success");
  expect(
    (await tool("activity_detail", { seq: batchTrace.seq })).changes.length,
  ).toBe(2);
  const pre = await rest("preview_trash", { id: pair[0].id });
  expect(pre).toEqual(await tool("preview_trash", { id: pair[0].id }));
  const purge = { ...right(), targets: pre.targets, confirm: "PURGE" };
  await rest("purge_resources", purge, 403);
  await tool("purge_resources", purge, true);
  for (const format of ["csv", "xlsx", "markdown"]) {
    const out = await rest("export_resource", {
      id: format === "markdown" ? n.id : t.id,
      format,
    });
    const imported = await tool("import_resource", {
      ...right(),
      title: format,
      ...out,
    });
    expect((await rest("read_resource", { id: imported.id })).title).toBe(
      format,
    );
  }
  expect((await rest("list_history", { id: n.id })).total).toBe(n.revision + 1);
  expect(
    (await tool("compare_versions", { id: n.id, from: 0, to: 1 })).delta,
  ).toBeTruthy();
  n = await rest("restore_version", change(n, { revision: 0 }));
  await rest("create_share", change(n), 403);
  const target = await rest("create_note", {
    ...right(),
    title: "target",
    text: "",
  });
  const flow = change(n, {
    definition: {
      name: "manual",
      trigger: "manual",
      actions: [{ kind: "append", resource: target.id, value: "triggered" }],
    },
  });
  n = await tool("draft_workflow", flow);
  const fid = { flowId: flow.mutationId };
  await rest("publish_workflow", change(n, fid), 403);
  let repeats = await rest("create_table", { ...right(), title: "Recurring" });
  repeats = await rest(
    "batch_records",
    change(repeats, {
      changes: [{ op: "insert", recordId: "seed", cells: { task: "Daily" } }],
    }),
  );
  repeats = await rest(
    "save_record_template",
    change(repeats, {
      recordId: "seed",
      title: "Morning",
      dateFields: ["due"],
    }),
  );
  const recurrence = {
    templateId: repeats.templateId,
    schedule: { hour: 9, minute: 0, zone: "UTC" },
  };
  await rest("schedule_record_template", change(repeats, recurrence), 403);
  token = await make("manage", ["publish", "share", "purge"]);
  {
    const root=await rest("create_folder",{...right(),title:"Trash parent"});
    const child=await rest("create_folder",{...right(),parent:root.id,title:"Nested"});
    const doc=await rest("create_note",{...right(),title:"Check",text:"Protected"});
    await rest("trash_resource",change(root));
    await tool("update_resource",change(doc,{parent:child.id}),true);
    const raw=await rest("create_table",{...right(),title:"Default embed"});
    const embed=change(doc,{tableId:raw.id,viewId:"default"});
    const embedded=await tool("embed_table",embed);
    expect(await rest("embed_table",embed)).toEqual(embedded);
    expect((await rest("list_activity",{tool:"embed_table"})).length).toBeGreaterThan(0);
    const locked=await rest("set_page_style",change(embedded,{style:{locked:true}}));
    await tool("append_note",change(locked,{text:"Unauthorized"}),true);
    const share=await rest("create_share",change(locked));
    const removed=await rest("trash_resource",change(locked));
    const revoke=change(removed);
    expect(await tool("revoke_share",revoke)).toEqual(await rest("revoke_share",revoke));
    await rest("restore_resource",change(removed));
    expect((await fetch(base+"/s/"+share.slug)).status).toBe(404);
  }
  {
    const due = new Date(Date.now() + 70000);
    recurrence.schedule.hour = due.getUTCHours();
    recurrence.schedule.minute = due.getUTCMinutes();
    const args = change(repeats, recurrence);
    const scheduled = await tool("schedule_record_template", args);
    expect(await rest("schedule_record_template", args)).toEqual(scheduled);
    if (process.env.LUMA_REPEAT_ALARM) {
      await expect
        .poll(
          async () => (await rest("list_records", { id: repeats.id })).total,
          { timeout: 95000, intervals: [1500, 3000] },
        )
        .toBe(2);
      const items = await rest("list_records", { id: repeats.id });
      expect(items.rows.find((r) => r.id !== "seed").cells.due).toBe(
        due.toISOString().slice(0, 10),
      );
      console.log("Recurring template alarm generated its dated record");
    }
    const state = await rest("list_record_templates", { id: repeats.id });
    const stop = change(
      { id: repeats.id, revision: state.revision },
      { templateId: recurrence.templateId, schedule: null },
    );
    const stopped = await rest("schedule_record_template", stop);
    expect(stopped).toEqual(await tool("schedule_record_template", stop));
    await rest(
      "restore_version",
      change(stopped, { revision: scheduled.revision }),
    );
    expect(
      (await tool("list_record_templates", { id: repeats.id })).templates[0]
        .schedule,
    ).toBeUndefined();
  }
  {
    expect(await tool("preview_http_request", httpTest)).toEqual({
      error: "symbol",
    });
    expect(await rest("preview_http_request", httpTest)).toEqual({
      error: "symbol",
    });
    let stocks = await rest("create_table", {
      ...right(),
      title: "Test quotes",
    });
    stocks = await rest(
      "batch_records",
      change(stocks, {
        changes: [{ op: "insert", recordId: "symbol", cells: { task: "AAA" } }],
      }),
    );
    const definition = structuredClone(simulation.definition);
    definition.trigger = "manual";
    delete definition.interval;
    definition.actions[0].external.connection = "missing-" + uuid();
    const draft = change(stocks, { definition });
    stocks = await tool("draft_workflow", draft);
    const flowId = draft.mutationId;
    stocks = await rest("publish_workflow", change(stocks, { flowId }));
    const run = change(stocks, { flowId });
    const queued = await tool("run_workflow", run);
    expect(await rest("run_workflow", run)).toEqual(queued);
    const id = stocks.id;
    await expect
      .poll(async () => (await rest("list_workflows", { id })).runs[0]?.error, {
        timeout: 12000,
      })
      .toBe("external");
    expect((await tool("list_workflows", { id })).runs).toHaveLength(1);
    const automations = await tool("list_automations");
    expect(await rest("list_automations")).toEqual(automations);
    expect(
      automations.find((t) => t.id === id).workflows[0].last,
    ).toMatchObject({ error: "external", failedStep: 1, reason: "connection" });
    expect((await rest("list_records", { id })).rows[0].cells.task).toBe("AAA");
  }
  {
    const files = [
      {
        path: "transfer/Project.md",
        data: Buffer.from("# first").toString("base64"),
      },
    ];
    const preview = await rest("preview_import", { files });
    expect(await tool("preview_import", { files })).toEqual(preview);
    const params = { files, batch: preview.batch, ...right() };
    const batch = await tool("commit_import", params);
    expect(batch.items.length).toBe(2);
    const trace = (await rest("list_activity", { tool: "commit_import" })).find(
      (r) => r.outcome === "success",
    );
    expect(
      (await tool("activity_detail", { seq: trace.seq })).changes.length,
    ).toBeGreaterThanOrEqual(2);
    expect(await rest("commit_import", params)).toEqual(batch);
    expect((await rest("preview_import", { files })).skipped).toBe(2);
    {
      const changed = {
        incremental: true,
        files: [
          {
            path: "transfer/Project.md",
            data: Buffer.from("# updated").toString("base64"),
          },
        ],
      };
      const refresh = await tool("preview_import", changed);
      expect(refresh.items).toHaveLength(1);
      expect(refresh.items[0].id).toBe(batch.items[1].id);
      const update = {
        ...changed,
        token: refresh.token,
        batch: refresh.batch,
        ...right(),
      };
      await rest("commit_import", { ...update, token: "stale" }, 409);
      const updated = await rest("commit_import", update);
      expect(await tool("commit_import", update)).toEqual(updated);
      expect(updated.items[0].revision).toBe(1);
      expect((await rest("preview_import", changed)).items).toHaveLength(0);
      await rest("commit_import", { ...update, ...right() }, 409);
      const linked = {
        files: [
          {
            path: "Data.csv",
            data: Buffer.from("Name,Num\nAlpha,5").toString("base64"),
          },
          {
            path: "Data/Alpha.md",
            data: Buffer.from("find-detail-123").toString("base64"),
          },
        ],
      };
      const info = await rest("preview_import", linked);
      const saved = await tool("commit_import", {
        ...linked,
        batch: info.batch,
        ...right(),
      });
      const search = {
        within: saved.items[0].id,
        query: "find-detail-123",
        area: "detail",
      };
      const hits = await rest("search_resources", search);
      expect(hits[0].hits[0].recordId).toBeTruthy();
      expect(await tool("search_resources", search)).toEqual(hits);
    }
    const exportArgs = { root: batch.items[0].id };
    expect(
      (await tool("export_workspace", exportArgs)).data.startsWith("UEs"),
    ).toBe(true);
    expect(
      (await rest("export_workspace", exportArgs)).data.startsWith("UEs"),
    ).toBe(true);
    const fresh = await rest("create_table", {
      title: "Sign up",
      ...right(),
      fields: [
        { id: "name", title: "Name", type: "text" },
        { id: "status", title: "Status", type: "text" },
      ],
    });
    const sheet = await tool(
      "create_view",
      change(fresh, {
        view: {
          id: "signup",
          title: "Sign up",
          layout: "form",
          form: {
            title: "Join",
            description: "",
            success: "thanks",
            submit: "Go",
            limit: 1,
            fields: [
              {
                id: "name",
                required: true,
                hidden: false,
                hint: "",
                value: "",
              },
              {
                id: "status",
                required: false,
                hidden: true,
                hint: "",
                value: "pending",
              },
            ],
          },
        },
      }),
    );
    const config = { viewId: "signup" };
    const publish = change(sheet, { ...config, state: "published" });
    const link = await rest("set_form_link", publish);
    expect(await tool("set_form_link", publish)).toEqual(link);
    expect((await tool("form_status", { id: sheet.id, ...config })).token).toBe(
      link.token,
    );
    const url = base + "/api/forms/public/" + link.token;
    const { form, version } = await (await fetch(url)).json();
    expect(form.fields.map((f) => f.id)).toEqual(["name"]);
    const guest = await one.context().browser().newPage();
    await guest.goto(base + "/#/respond/" + link.token);
    await expect(guest.getByRole("heading", { name: "Join" })).toBeVisible();
    await expect(guest.getByLabel("Status")).toHaveCount(0);
    await expect(guest.locator("aside")).toHaveCount(0);
    await guest.close();
    const send = (values, request = uuid()) =>
      fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Luma": "1" },
        body: JSON.stringify({ version, request, values }),
      });
    expect((await send({})).status).toBe(400);
    expect((await send({ name: "Alice", status: "approved" })).status).toBe(
      400,
    );
    const mid = uuid();
    for (let i = 0; i < 2; i++)
      expect((await send({ name: "Alice" }, mid)).status).toBe(200);
    expect((await send({ name: "Alice" })).status).toBe(410);
    expect((await fetch(url)).status).toBe(410);
    const entries = await rest("list_records", { id: sheet.id });
    expect(entries.total).toBe(1);
    expect(entries.rows[0].cells.status).toBe("pending");
    await tool(
      "set_form_link",
      change(
        { ...sheet, revision: sheet.revision + 1 },
        { ...config, state: "revoked" },
      ),
    );
    expect((await fetch(url)).status).toBe(404);
    const reopened=await rest("set_form_link",change({...sheet,revision:sheet.revision+1},{...config,state:"published"}));
    expect(reopened.token).not.toBe(link.token);
    expect((await tool("form_status",{id:sheet.id,...config})).total).toBe(0);
    const reminders = { id: sheet.id };
    expect((await tool("list_reminders", reminders)).rows[0].row).toBe(
      entries.rows[0].id,
    );
    const reminder = change(
      { ...sheet, revision: sheet.revision + 1 },
      { patch: { action: "create", due: Date.now() + 360000, title: "Later" } },
    );
    let updated = await rest("change_reminder", reminder);
    expect(await tool("change_reminder", reminder)).toEqual(updated);
    updated = await tool(
      "change_reminder",
      change(updated, { patch: { action: "cancel", id: reminder.mutationId } }),
    );
    expect((await rest("list_reminders", reminders)).total).toBe(1);
    const notifier = change(updated, {
      definition: {
        name: "Notification",
        trigger: "manual",
        actions: [{ kind: "notify", value: "hello" }],
      },
    });
    updated = await rest("draft_workflow", notifier);
    const flowId = notifier.mutationId;
    updated = await tool("publish_workflow", change(updated, { flowId }));
    await rest("run_workflow", change(updated, { flowId }));
    expect(
      (await tool("list_reminders", reminders)).rows.some(
        (r) => r.title === "hello",
      ),
    ).toBe(true);
    const { createRequire } = await import("node:module");
    const { Workbook } = createRequire(
      new URL("../apps/web/package.json", import.meta.url),
    )("exceljs");
    const book = new Workbook();
    book.addWorksheet("Example").addRows([["name"], ["John"]]);
    expect(
      (
        await tool("preview_import", {
          files: [
            {
              path: "Example.xlsx",
              data: Buffer.from(await book.xlsx.writeBuffer()).toString(
                "base64",
              ),
            },
          ],
        })
      ).items.length,
    ).toBe(1);
    expect((await rest("export_workspace")).data.startsWith("UEs")).toBe(true);
  }
  expect(await tool("purge_resources", purge)).toEqual(
    await rest("purge_resources", purge),
  );
  n = await rest("publish_workflow", change(n, fid));
  {
    const invalid = change(n, {
      widget: { kind: "embed", title: "bad", url: "javascript:alert(1)" },
    });
    await rest("write_note_widget", invalid, 400);
    await tool("write_note_widget", invalid, true);
    const widgets = [
      { kind: "date", due: Date.now(), title: "deadline" },
      { kind: "embed", title: "Embed", url: "https://example.org/" },
      { kind: "bookmark", title: "Example", url: "https://example.org/" },
      { kind: "math", latex: "x^2" },
      { kind: "toc" },
      { kind: "button", title: "Run", flow: fid.flowId },
    ];
    for (const widget of widgets) {
      const args = change(n, { widget });
      n = await tool("write_note_widget", args);
      expect(await rest("write_note_widget", args)).toEqual(n);
    }
    const listed = await rest("list_blocks", { id: n.id });
    expect(listed.blocks.slice(-6).map((b) => b.node.attrs.widget)).toEqual(
      widgets,
    );
    const edit = change(n, {
      widget: { ...widgets.at(-1), title: "Execute" },
      blockId: n.blockId,
    });
    n = await rest("write_note_widget", edit);
    expect(await tool("write_note_widget", edit)).toEqual(n);
  }
  n = await tool("run_workflow", change(n, fid));
  expect(
    JSON.stringify((await rest("read_resource", { id: target.id })).doc),
  ).toContain("triggered");
  {
    const owner = await rest("create_note", {
      ...right(),
      title: "Dining",
      text: "Hello",
    });
    const map = await tool("create_map", change(owner, { title: "Food map" }));
    const mapId = map.mapId;
    const cluster = change(map, { mapId, cluster: true });
    const clustered = await rest("set_map_cluster", cluster);
    expect(await tool("set_map_cluster", cluster)).toEqual(clustered);
    const input = change(clustered, {
      mapId,
      places: [
        {
          name: "Noodles",
          lat: 30,
          lng: 120,
          address: "Lake",
          category: "Dinner",
          note: "hidden-note",
        },
        { name: "Rice", lat: 30.0002, lng: 120 },
        ...Array.from({ length: 997 }, (_, i) => ({
          name: "Cafe " + i,
          lat: 31 + i / 1000,
          lng: 121,
        })),
      ],
    });
    const imported = await rest("import_places", input);
    expect(await tool("import_places", input)).toEqual(imported);
    const options = { maps: { [mapId]: { note: false, address: false } } };
    const scope = change(imported, options);
    const shared = await rest("create_share", scope);
    expect(await tool("create_share", scope)).toEqual(shared);
    const url = base + "/s/" + shared.slug;
    const html = await (await fetch(url)).text();
    expect(html).toContain("Noodles");
    expect(html).not.toMatch(/hidden-note|Lake/);
    const guest = await one
      .context()
      .browser()
      .newPage({ viewport: { width: 390, height: 800 }, locale: "zh-CN" });
    await guest.route("https://tile.openstreetmap.org/**", (route) =>
      route.abort(),
    );
    await guest.goto(url);
    await expect(guest.locator(".place-row")).toHaveCount(16);
    await guest.getByText("全屏", { exact: true }).click();
    await guest.getByPlaceholder("搜索地点、地址、备注").fill("noodles");
    await expect(guest.locator(".place-row")).toHaveCount(1);
    await guest.locator(".place-row").click();
    await expect(guest.getByText("复制坐标")).toBeVisible();
    await guest.close();
    const added = await rest(
      "add_place",
      change(imported, { mapId, place: { name: "Cake", lat: 29, lng: 119 } }),
    );
    expect(await (await fetch(url)).text()).toContain("Cake");
    const move = change(added, { mapId });
    const converted = await tool("convert_map", move);
    expect(await rest("convert_map", move)).toEqual(converted);
    const query = { id: converted.tableId, viewId: "map" };
    const view = await rest("query_map", query);
    expect(await tool("query_map", query)).toEqual(view);
    expect(view.total).toBe(1000);
    const home = await rest("create_note", {
      ...right(),
      title: "Dashboard",
      text: "private-body",
    });
    const config = {
      sources: [
        {
          table: query.id,
          title: "name",
          category: "category",
          place: "point",
        },
      ],
      excluded: ["category"],
      tiles: ["map", "list", "recent"].map((type, i) => ({
        id: "tile" + i,
        type,
        title: type,
        w: 12,
        h: 10,
      })),
    };
    const setup = change(home, { style: { board: config } });
    const dashboard = await tool("set_page_style", setup);
    expect(await rest("set_page_style", setup)).toEqual(dashboard);
    const req = { id: home.id, limit: 2 };
    const result = await rest("query_board", req);
    expect(await tool("query_board", req)).toEqual(result);
    expect(result.total).toBe(1000);
    const shareBoard = await rest("create_share", change(dashboard));
    const link = base + "/s/" + shareBoard.slug;
    const markup = await (await fetch(link)).text();
    expect(markup).toContain("Noodles");
    expect(markup).not.toMatch(/private-body|hidden-note|Lake|recent|Dinner/);
    const visitor = await one
      .context()
      .browser()
      .newPage({ viewport: { width: 390, height: 800 } });
    await visitor.route("https://tile.openstreetmap.org/**", (r) => r.abort());
    await visitor.goto(link);
    await expect(visitor.locator(".wb-tile")).toHaveCount(2);
    await expect(visitor.locator(".leaflet-container")).toBeVisible();
    await visitor.close();
    const updated = await rest(
      "set_page_style",
      change(dashboard, { style: { board: { ...config, notes: true } } }),
    );
    expect((await fetch(link)).status).toBe(404);
    await tool("revoke_share", change(updated));

    const grant = await rest(
      "create_share",
      change(
        { id: query.id, revision: view.revision },
        { mapViewId: "map", maps: { map: { note: false } } },
      ),
    );
    const sharedTable = await (await fetch(base + "/s/" + grant.slug)).text();
    expect(sharedTable).toContain("Noodles");
    expect(sharedTable).not.toContain("hidden-note");
    expect(await (await fetch(url)).text()).toContain("Noodles");
    const tableRef = { id: query.id, revision: view.revision };
    const mapFilter = {
      ...view.view,
      id: "dinner",
      title: "Dinner",
      conditions: [{ field: "category", op: "is", value: "Dinner" }],
    };
    const viewArgs = change(tableRef, { view: mapFilter });
    const edited = await rest("create_view", viewArgs);
    expect(await tool("create_view", viewArgs)).toEqual(edited);
    const second = await tool(
      "create_share",
      change(edited, { mapViewId: "dinner" }),
    );
    const page = await (await fetch(base + "/s/" + second.slug)).text();
    expect(page).toContain("Noodles");
    expect(page).not.toContain("Cake");
    expect((await fetch(base + "/s/" + grant.slug)).ok).toBe(true);
    await rest("revoke_share", change(edited, { mapViewId: "dinner" }));
    expect((await fetch(base + "/s/" + second.slug)).status).toBe(404);
    expect((await fetch(base + "/s/" + grant.slug)).ok).toBe(true);
    await tool("revoke_share", change(edited, { mapViewId: "map" }));
    const renewed = await (
      await api("shares/" + owner.id, "POST", {
        revision: converted.revision,
        ...options,
      })
    ).json();
    expect(renewed.slug).toBe(shared.slug);
    const linked = await (await fetch(url)).text();
    expect(linked).toContain("Cake");
    expect(linked).not.toContain("hidden-note");
    await rest("revoke_share", change(converted));
    expect((await fetch(url)).status).toBe(404);
  }
  {
    const doc = await tool("create_note", {
      ...right(),
      title: "Restaurants",
      text: "Visible",
    });
    const create = change(doc);
    const link = await rest("create_share", create);
    expect(await tool("create_share", create)).toEqual(link);
    let source = await tool("create_table", {
      ...right(),
      title: "Restaurants 462",
    });
    source = await rest(
      "batch_records",
      change(source, {
        changes: [
          {
            op: "insert",
            recordId: "one",
            cells: { task: "Blue Cafe", due: "2026-03-04" },
          },
          {
            op: "insert",
            recordId: "two",
            cells: { task: "Filtered Cafe", due: "2026-04-05" },
          },
        ],
      }),
    );
    source = await rest(
      "create_view",
      change(source, {
        view: {
          id: "guest",
          title: "Shared",
          layout: "grid",
          hidden: ["due"],
          conditions: [{ field: "task", op: "contains", value: "Blue" }],
        },
      }),
    );
    const embedded = await tool(
      "embed_table",
      change(doc, { tableId: source.id, viewId: "guest" }),
    );
    const url = base + "/s/" + link.slug;
    const before = await (await fetch(url)).text();
    expect(before).toContain("Blue Cafe");
    expect(before).not.toMatch(
      /Filtered Cafe|2026-03-04|私有引用|Private reference/,
    );
    expect(before).toContain("download&quot;:false");
    await rest(
      "update_record",
      change(source, { recordId: "one", cells: { task: "Blue Bistro" } }),
    );
    const enable = change(embedded, { download: true });
    expect(await tool("create_share", enable)).toEqual(link);
    expect(await rest("create_share", enable)).toEqual(link);
    const after = await (await fetch(url)).text();
    expect(after).toContain("Blue Bistro");
    expect(after).toContain("download&quot;:true");
    const status = await (
      await api("shares/" + doc.id + "?summary=1", "GET")
    ).json();
    expect(status).toMatchObject({
      slug: link.slug,
      download: true,
      summary: [{ count: 1, map: false }],
    });
    await rest("revoke_share", change(embedded));
    expect((await fetch(url)).status).toBe(404);
  }
  const slug = (await tool("create_share", change(n))).slug;
  expect((await fetch(base + "/s/" + slug)).ok).toBeTruthy();
  await rest("revoke_share", change(n));
  expect((await fetch(base + "/s/" + slug)).status).toBe(404);
  n = await rest("trash_resource", change(n));
  expect(
    (await rest("list_recent_notes", { limit: 100 })).some(
      (r) => r.id === n.id,
    ),
  ).toBe(false);
  expect((await tool("list_trash")).some((r) => r.id === n.id)).toBeTruthy();
  n = await rest("restore_resource", change(n));
  const trashNote = change(n);
  n = await tool("trash_resource", trashNote);
  expect(await rest("trash_resource", trashNote)).toEqual(n);
  await rest("purge_resource", change(n, { confirmTitle: "API note" }));
  await rest(
    "restore_resource",
    change({ ...n, revision: n.revision + 1 }),
    409,
  );
  const history = await rest("list_activity", { tool: "insert_block" });
  expect(history[0].method).toBe("tools/call");
  expect(await tool("activity_detail", { seq: history[0].seq })).toBeTruthy();
  await one.getByLabel("切换工作区").click();
  await one.getByText("个人设置").click();
  await one
    .getByRole("button", { name: "MCP 与 API 密钥", exact: true })
    .click();
  for (const label of ["管理", "编辑", "只读"]) {
    await one.getByRole("button", { name: "创建密钥", exact: true }).click();
    await one.getByLabel("密钥名称").fill("Client " + label);
    const control = one.getByRole("group", { name: "密钥权限" });
    await expect(control.getByText("只读")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await control.getByText(label, { exact: true }).click();
    const share = one.getByRole("checkbox", { name: "公开分享与撤销" });
    if (label === "管理") {
      await expect(share).not.toBeChecked();
      await share.click();
      await expect(share).toBeChecked();
    } else await expect(share).toHaveCount(0);
    const pending = one.waitForRequest(
      (req) => req.url().endsWith("/api/tokens") && req.method() === "POST",
    );
    await one.getByRole("button", { name: "创建密钥", exact: true }).click();
    expect((await pending).postDataJSON()).toMatchObject({
      name: "Client " + label,
      level: { 管理: "manage", 编辑: "edit", 只读: "read" }[label],
      scopes: label === "管理" ? ["share"] : [],
    });
    await expect(one.getByLabel("MCP 令牌", { exact: true })).toHaveValue(
      /^luma_/,
    );
    token = await one.getByLabel("MCP 令牌", { exact: true }).inputValue();
    await one.getByRole("button", { name: "立即隐藏" }).click();
    expect(
      (await rest("list_resources")).some((r) => r.id === t.id),
    ).toBeTruthy();
    await tool(
      "create_note",
      { ...right(), title: "Level " + label, text: "" },
      label === "只读",
    );
    await rest("list_shares", {}, label === "管理" ? 200 : 403);
    await tool("publish_workflow", change(target, fid), true);
    await rest(
      "purge_resource",
      change(target, { confirmTitle: "target" }),
      403,
    );
    if (label === "管理") {
      const created = await rest("create_table", {
        ...right(),
        title: "Access test",
      });
      await tool("create_field", change(created, { field }));
    } else await rest("create_field", change(table, { field }), 403);
  }
  await one.keyboard.press("Escape");
  await testKeys(one, api, base);
  const apiChanges = await rest("list_activity", { tool: "batch_records" });
  const success = apiChanges.find(
    (r) => r.outcome === "success" && r.resource === t.id,
  );
  expect(success.method).toBe("api");
  expect(
    (await rest("activity_detail", { seq: success.seq })).changes.length,
  ).toBe(2);
  await api("tokens", "DELETE");
  await rest("list_resources", {}, 401);
  console.log(
    "MCP and API scopes, transactions, files, history, workflows and shares confirmed",
  );
}

async function testKeys(one, api, base) {
  const session = async (path, method = "GET", body) =>
    one.request.fetch(base + "/api/" + path, {
      method,
      headers: { "X-Luma": "1" },
      data: body,
    });
  const list = async () => (await (await session("tokens")).json()).items;
  const create = await (
    await api("tokens", "POST", { level: "edit", name: "Temporary" })
  ).json();
  const id = create.id,
    path = "tokens/" + id;
  const request = async (action, revision, extra = {}) =>
    api(path, "POST", { action, revision, ...extra });
  const access = async (key) =>
    (
      await fetch(base + "/api/v1/list_resources", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + key,
          "Content-Type": "application/json",
        },
        body: "{}",
      })
    ).status;
  expect(await access(create.key)).toBe(200);
  const row = (await list()).find((x) => x.id === id);
  expect(row.lastUsed).toBeTruthy();
  expect(Object.keys(row)).not.toEqual(expect.arrayContaining(["hash"]));
  expect(row.sealed).toBeUndefined();
  expect(row.key).toBeUndefined();
  expect((await request("reveal", 1)).status()).toBe(428);
  expect((await request("delete", 1)).status()).toBe(409);
  expect(
    (await api("tokens/verify", "POST", { password: "nope" })).status(),
  ).toBe(403);
  await one.getByLabel("切换工作区").click();
  await one.getByText("个人设置", { exact: true }).click();
  await one
    .getByRole("button", { name: "MCP 与 API 密钥", exact: true })
    .click();
  await one.getByLabel("查看密钥 · Temporary").click();
  await one
    .getByLabel("账号密码", { exact: true })
    .fill(process.env.LUMA_TEST_KEY);
  await one.getByRole("button", { name: "验证", exact: true }).click();
  const shown = one.getByLabel("MCP 令牌", { exact: true });
  await expect(shown).toBeVisible();
  expect((await shown.inputValue()) === create.key).toBe(true);
  await expect(shown).toHaveCount(0, { timeout: 18000 });
  await one.getByLabel("查看密钥 · Temporary").click();
  await expect(shown).toBeVisible();
  await one.getByText("立即隐藏").click();
  await expect(shown).toHaveCount(0);
  await one.setViewportSize({ width: 390, height: 844 });
  const panel = one.locator(".key-panel");
  await expect(panel).toBeVisible();
  expect(
    await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  ).toBe(true);
  const filtered = one.waitForRequest(
    (req) =>
      req.url().includes("/api/activity?") &&
      new URL(req.url()).searchParams.get("client") === row.client,
  );
  await one.getByLabel("密钥操作 · Temporary").click();
  await one.getByRole("menuitem", { name: "查看操作记录" }).click();
  await filtered;
  await one.setViewportSize({ width: 1280, height: 800 });
  expect((await request("copy", 1)).status()).toBe(200);
  expect((await request("rename", 1, { name: "Demo" })).status()).toBe(200);
  expect((await request("rename", 1, { name: "Stale" })).status()).toBe(409);
  expect((await request("permissions", 2, { level: "read" })).status()).toBe(
    200,
  );
  const rotated = await (await request("rotate", 3, { expires: null })).json();
  expect(await access(create.key)).toBe(401);
  expect(await access(rotated.key)).toBe(200);
  expect((await request("revoke", 4)).status()).toBe(200);
  expect(await access(rotated.key)).toBe(401);
  expect((await request("reveal", 5)).status()).toBe(409);
  expect((await request("delete", 5)).status()).toBe(200);
  expect((await list()).some((x) => x.id === id)).toBe(false);
  expect(
    (
      await fetch(base + "/api/tokens", {
        headers: { Authorization: "Bearer " + create.key },
      })
    ).status,
  ).toBe(401);
  const exp = await (
    await api("tokens", "POST", { expires: Date.now() + 400 })
  ).json();
  await new Promise((r) => setTimeout(r, 550));
  expect(await access(exp.key)).toBe(401);
  const style = await (await session("appearance")).json();
  const payload = { ...style, mode: "dark", accent: "#123456" };
  expect((await session("appearance", "PUT", payload)).status()).toBe(200);
  expect((await session("appearance", "PUT", payload)).status()).toBe(409);
  expect((await (await session("appearance")).json()).accent).toBe("#123456");
  console.log(
    "Key reauthentication, rotation, activity, expiry, deletion and appearance verified",
  );
}
