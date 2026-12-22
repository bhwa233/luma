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
  n = await rest(
    "update_resource",
    change(n, { favorite: true, parent: folder.id }),
  );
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
  expect(
    (await rest("download_attachment", { id: a.id, assetId: a.assetId })).name,
  ).toBe("text.txt");
  await tool("remove_attachment", change(a, { assetId: a.assetId }), true);
  const hash = (s) =>
    createHash("sha256").update(JSON.stringify(s)).digest("hex");
  const chunks = ["SGVs", "bG8="];
  for (const data of chunks) {
    const input = change(a, { data, partId: hash(data) });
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
  await rest("create_field", change(t, { field }), 403);
  token = await make("manage");
  n = await tool("remove_attachment", change(n, { assetId: a.assetId }));
  let table = await tool("create_field", change(t, { field }));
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
  await rest(
    "update_field",
    change(table, { field: { ...tags, defaultValue: "missing" } }),
    400,
  );
  table = await tool(
    "update_field",
    change(table, { field: { ...tags, defaultValue: "y，x" } }),
  );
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
  const configured = await rest("list_views", { id: t.id });
  expect(await tool("list_views", { id: t.id })).toEqual(configured);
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
  const targets = pair.map(({ id, revision }) => ({
    id,
    expectedRevision: revision,
  }));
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
  token = await make("manage", ["publish", "share", "purge"]);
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
  n = await tool("run_workflow", change(n, fid));
  expect(
    JSON.stringify((await rest("read_resource", { id: target.id })).doc),
  ).toContain("triggered");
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
  n = await rest("trash_resource", change(n));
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
