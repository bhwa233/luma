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
  await rest("set_directory", {
    ...publish,
    config: null,
    version: 4,
    expectedRevision: 4,
    mutationId: uuid(),
  });
  expect((await fetch(url(link.reader))).ok).toBe(false);
  expect((await post(link.slug, data)).ok).toBe(false);
  if (process.env.STOCK_FIXTURE) {
    const payload = JSON.parse(readFileSync(process.env.STOCK_FIXTURE, "utf8"));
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
  }
  console.log(
    "Directory links, aliases, approvals, undo and revocation verified",
  );
}
