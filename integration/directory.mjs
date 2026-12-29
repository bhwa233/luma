import { expect } from "@playwright/test";
import { randomUUID as uuid } from "node:crypto";
import { readFileSync } from "node:fs";
export async function directories(base, rest, tool) {
  const input = {
    mutationId: uuid(),
    title: "组合",
    library: "库",
    groups: [
      { label: "A", aliases: ["甲"], items: ["a"] },
      { label: "B", aliases: [], items: ["b", "c"] },
    ],
  };
  const result = await rest("import_directory", input);
  expect(await tool("import_directory", input)).toEqual(result);
  const id = result.id;
  const config = {
    label: "label",
    relation: "stocks",
    aliases: "aliases",
    mode: "edit",
  };
  const publish = {
    id,
    config,
    expectedRevision: 0,
    version: 0,
    mutationId: uuid(),
  };
  const link = await tool("set_directory", publish);
  expect(await rest("set_directory", publish)).toEqual(link);
  const url = (key) => base + "/api/public/links/" + key;
  const read = async (key) => (await fetch(url(key))).json();
  const post = (key, body) =>
    fetch(url(key), {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Luma": "1" },
      body: JSON.stringify(body),
    });
  expect(await read(link.reader + "?tag=甲")).toEqual({ A: ["a"], 甲: ["a"] });
  const row = (await read(link.slug)).rows[0].id;
  const data = {
    actor: "guest",
    row,
    items: ["b"],
    kind: "add",
    mutationId: uuid(),
  };
  expect((await post(link.reader, data)).ok).toBe(false);
  expect((await post(link.slug, { ...data, items: ["x"] })).ok).toBe(false);
  expect((await post(link.slug, data)).ok).toBe(true);
  expect((await post(link.slug, data)).ok).toBe(true);
  expect((await read(link.reader)).甲).toEqual(["a", "b"]);
  expect(
    (
      await post(link.slug, {
        ...data,
        kind: "note",
        text: "说明",
        mutationId: uuid(),
      })
    ).ok,
  ).toBe(true);
  expect((await read(link.slug)).notes.length).toBe(1);
  const proposal = { ...data, kind: "remove", mutationId: uuid() };
  expect((await post(link.slug, proposal)).ok).toBe(true);
  const status = await tool("directory_status", { id });
  expect(status.events[0].state).toBe("pending");
  expect(await rest("directory_status", { id })).toEqual(status);
  for (const [i, decision] of ["approve", "undo"].entries()) {
    const action = {
      id,
      event: proposal.mutationId,
      expectedRevision: i + 1,
      version: i + 1,
      decision,
      mutationId: uuid(),
    };
    const res = await rest("review_directory", action);
    expect(await tool("review_directory", action)).toEqual(res);
    expect((await read(link.reader)).A).toEqual(i ? ["a", "b"] : ["a"]);
  }
  const tag = {
    ...data,
    items: [],
    kind: "note",
    scope: "label",
    text: "题材说明",
    mutationId: uuid(),
  };
  expect((await post(link.slug, tag)).ok).toBe(true);
  const snapshot = await read(link.reader + "?format=rows");
  expect(
    (await read(link.reader + "?format=rows&since=" + snapshot.cursor))
      .unchanged,
  ).toBe(true);
  expect(JSON.stringify(snapshot)).not.toContain("题材说明");
  const newStock = {
    ...data,
    kind: "create",
    items: ["d"],
    mutationId: uuid(),
  };
  expect((await post(link.slug, newStock)).ok).toBe(true);
  expect((await read(link.reader)).A).not.toContain("d");
  await rest("review_directory", {
    id,
    event: newStock.mutationId,
    expectedRevision: 3,
    version: 3,
    decision: "approve",
    mutationId: uuid(),
  });
  expect((await read(link.reader + "?stock=d")).甲).toEqual(["a", "b", "d"]);
  const keep = {
    ...publish,
    config: { ...publish.config, mode: "read", expires: Date.now() + 3600000 },
    keepLink: true,
    version: 4,
    expectedRevision: 4,
    mutationId: uuid(),
  };
  const retained = await tool("set_directory", keep);
  expect(await rest("set_directory", keep)).toEqual(retained);
  expect(retained.slug).toBe(link.slug);
  expect(retained.reader).toBe(link.reader);
  expect(JSON.stringify(await rest("directory_status", { id }))).toContain(
    "题材说明",
  );
  await rest("set_directory", {
    ...publish,
    config: null,
    version: 5,
    expectedRevision: 4,
    mutationId: uuid(),
  });
  expect((await fetch(url(link.reader))).ok).toBe(false);
  expect((await post(link.slug, data)).ok).toBe(false);
  {
    const payload = process.env.STOCK_FIXTURE
      ? JSON.parse(readFileSync(process.env.STOCK_FIXTURE, "utf8"))
      : { ...input, mutationId: uuid() };
    const migrated = await rest("import_directory", payload);
    const live = await rest("set_directory", {
      ...publish,
      id: migrated.id,
      mutationId: uuid(),
    });
    expect(await read(live.reader)).toEqual(
      Object.fromEntries(
        payload.groups.flatMap((g) =>
          [g.label, ...g.aliases].map((k) => [k, g.items]),
        ),
      ),
    );
    console.log("Stock fixture verified", migrated.rows, migrated.items);
    const convert = {
      id: migrated.id,
      expectedRevision: 0,
      version: 1,
      libraryRevision: 0,
      aliasTitle: "昵称",
      mutationId: uuid(),
    };
    const before = await read(live.reader);
    const converted = await rest("flatten_directory", convert);
    expect(await tool("flatten_directory", convert)).toEqual(converted);
    expect(converted.reader).toBe(live.reader);
    expect(converted.slug).toBe(live.slug);
    expect(await read(live.reader)).toEqual(before);
    const shell = await fetch(base + "/s/links/" + live.slug);
    expect(shell.headers.get("cache-control")).toContain("no-store");
    const html = await shell.text();
    expect(html).toContain("/live-grid.js");
    expect(html).toContain('id="live-preview"');
    expect(shell.headers.get("server-timing")).toContain("workspace;dur=");
    expect(html).not.toContain("/share-links.js");
    expect((await fetch(base + "/s/links/" + live.reader)).ok).toBe(false);
    const page = await read(live.slug);
    expect(
      JSON.parse(
        html.split('type="application/json">')[1].split("</script>")[0],
      ),
    ).toEqual(page);
    expect(page.fields.map((f) => f.title)).toEqual(["标签", "昵称", "股票"]);
    const save = {
      expectedRevision: 1,
      mutationId: uuid(),
      change: {
        op: "save",
        cells: { label: "测试", aliases: "别称", stocks: "甲，乙，甲" },
      },
    };
    expect((await post(live.reader, save)).ok).toBe(false);
    expect((await post(live.slug, save)).ok).toBe(true);
    expect((await post(live.slug, save)).ok).toBe(true);
    expect((await post(live.slug, { ...save, mutationId: uuid() })).ok).toBe(
      false,
    );
    expect((await read(live.reader + "?tag=别称")).测试).toEqual(["甲", "乙"]);
    expect(await read(live.reader + "?key=测试")).toEqual(
      await read(live.reader + "?value=乙"),
    );
    const duplicate = {
      expectedRevision: 2,
      mutationId: uuid(),
      change: {
        op: "save",
        cells: { label: page.rows[0].cells.label, stocks: "不应写入" },
      },
    };
    expect((await post(live.slug, duplicate)).ok).toBe(false);
    expect((await read(live.slug)).fields[2].options).not.toContain("不应写入");
    const field = {
      expectedRevision: 2,
      mutationId: uuid(),
      change: { op: "field", title: "备注", type: "text" },
    };
    expect((await post(live.slug, field)).ok).toBe(false);
    const create = {
      id: migrated.id,
      expectedRevision: 2,
      mutationId: uuid(),
      operation: {
        op: "create",
        options: { mode: "read", snapshot: false, name: "测试", expires: null },
      },
    };
    const grant = await rest("manage_public_link", create);
    expect(await tool("manage_public_link", create)).toEqual(grant);
    const grants = await tool("list_public_links", { id: migrated.id });
    expect(await rest("list_public_links", { id: migrated.id })).toEqual(
      grants,
    );
    expect((await read("g-" + grant.slug)).mode).toBe("read");
    expect((await post("g-" + grant.slug, field)).ok).toBe(false);
    const batch = {
      targets: [{ slug: grant.slug, version: 1 }],
      mutationId: uuid(),
    };
    expect(await tool("revoke_public_links", batch)).toEqual(
      await rest("revoke_public_links", batch),
    );
    expect((await fetch(url("g-" + grant.slug))).ok).toBe(false);
    const state = await rest("live_table_status", { id: migrated.id });
    expect(await tool("live_table_status", { id: migrated.id })).toEqual(state);
    const update = {
      id: migrated.id,
      expectedRevision: 2,
      version: state.version,
      config: { mode: "full", api: "records" },
      mutationId: uuid(),
    };
    const full = await tool("set_live_table", update);
    expect(await rest("set_live_table", update)).toEqual(full);
    expect((await post(live.slug, field)).ok).toBe(true);
    expect((await read(live.reader)).at(-1).股票).toEqual(["甲", "乙"]);
    const view = {
      expectedRevision: 3,
      mutationId: uuid(),
      change: { op: "view", title: "公开视图", filter: "测试", sort: true },
    };
    expect((await post(live.slug, view)).ok).toBe(true);
    expect((await read(live.slug)).views.at(-1).filter).toBe("测试");
    const edit = {
      expectedRevision: 4,
      mutationId: uuid(),
      change: {
        op: "save",
        row: page.rows[0].id,
        cells: { label: "名称更新" },
      },
    };
    const createId = uuid();
    const batch = {
      ...edit,
      change: {
        op: "batch",
        changes: [
          edit.change,
          {
            op: "save",
            createId,
            cells: { label: "批量记录", stocks: "乙，甲" },
          },
        ],
      },
    };
    const bad = {
      ...batch,
      mutationId: uuid(),
      change: {
        op: "batch",
        changes: [edit.change, { op: "delete", row: "missing" }],
      },
    };
    expect((await post(live.slug, bad)).ok).toBe(false);
    expect((await read(live.slug)).rows[0].cells.label).toBe(
      page.rows[0].cells.label,
    );
    expect((await post(live.slug, batch)).ok).toBe(true);
    expect((await read(live.slug)).rows.at(-1).id).toBe(createId);
    expect((await read(live.reader)).at(-1).股票).toEqual(["乙", "甲"]);

    const remove = {
      expectedRevision: 5,
      mutationId: uuid(),
      change: {
        op: "batch",
        changes: [
          { op: "delete", row: createId },
          { op: "delete", row: page.rows[0].id },
        ],
      },
    };
    expect((await post(live.slug, remove)).ok).toBe(true);
    expect((await read(live.slug)).rows.length).toEqual(page.rows.length);
    const readOnly = await rest("set_live_table", {
      ...update,
      expectedRevision: 6,
      version: full.version,
      config: { mode: "read", api: "csv" },
      mutationId: uuid(),
    });
    expect(
      (await (await fetch(url(live.reader))).text()).startsWith(
        '"标签","昵称","股票"',
      ),
    ).toBe(true);
    const del = {
      expectedRevision: 6,
      mutationId: uuid(),
      change: { op: "delete", row: page.rows[1].id },
    };
    expect((await post(live.slug, del)).ok).toBe(false);
    await tool("set_live_table", {
      ...update,
      version: readOnly.version,
      expectedRevision: 6,
      mutationId: uuid(),
      config: null,
    });
    expect((await fetch(url(live.reader))).ok).toBe(false);
    expect((await fetch(url(live.slug))).ok).toBe(false);
    console.log(
      "Live tables: single-table conversion, permissions, edits, fields, views, three API formats and revocation verified",
    );
  }
  console.log(
    "Directory links, aliases, approvals, undo and revocation verified",
  );
}
