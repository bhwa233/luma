import { expect } from "@playwright/test";
import { randomUUID as uuid } from "node:crypto";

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
  const catalog = await (await request("/api/v1")).json();
  expect(catalog.operations.map((o) => o.name).sort()).toEqual(
    (await rpc("tools/list", {})).tools.map((t) => t.name).sort(),
  );
  console.log("MCP and API catalog", catalog.operations.length);
  const right = () => ({ mutationId: uuid() });
  const noteInput = { title: "API note", text: "initial", ...right() };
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
    change(note, { text: "search-me", type: "heading" }),
  );
  expect((await rest("search_resources", { query: "search-me" }))[0].id).toBe(
    n.id,
  );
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
  const a = await rest(
    "upload_attachment",
    change(n, { name: "text.txt", data: "data:text/plain;base64,SGk=" }),
  );
  expect((await tool("list_attachments", { id: a.id }))[0].id).toBe(a.assetId);
  expect(
    (await rest("download_attachment", { id: a.id, assetId: a.assetId })).name,
  ).toBe("text.txt");
  await tool("remove_attachment", change(a, { assetId: a.assetId }), true);
  n = a;
  const t = await rest("create_table", { ...right(), title: "API table" });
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
  const deletedRow = await tool(
    "delete_record",
    change(removedRow, { recordId: "testrow" }),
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
  await one.getByRole("button", { name: "远程 MCP", exact: true }).click();
  const control = one.getByLabel("密钥权限");
  await expect(control).toContainText("只读");
  for (const label of ["管理", "编辑", "只读"]) {
    await control.click();
    await one.getByRole("option", { name: label, exact: true }).click();
    await expect(control).toContainText(label);
    const share = one.getByRole("checkbox", { name: "公开分享与撤销" });
    if (label === "管理") {
      await expect(share).not.toBeChecked();
      await share.click();
      await expect(share).toBeChecked();
    } else await expect(share).toHaveCount(0);
    const pending = one.waitForRequest(
      (req) => req.url().endsWith("/api/tokens") && req.method() === "POST",
    );
    await one.getByRole("button", { name: "创建令牌", exact: true }).click();
    expect((await pending).postDataJSON()).toEqual({
      level: { 管理: "manage", 编辑: "edit", 只读: "read" }[label],
      scopes: label === "管理" ? ["share"] : [],
    });
    await expect(one.getByLabel("MCP 令牌", { exact: true })).toHaveValue(
      /^luma_/,
    );
    token = await one.getByLabel("MCP 令牌", { exact: true }).inputValue();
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
