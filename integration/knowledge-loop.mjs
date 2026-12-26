import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";

/** The real shared MCP/HTTP workflow links a captured source, a dated note, and
 * a task without any copied records or rewritten reference IDs. */
export async function knowledgeLoop(both) {
  const write = (r, extra = {}) => ({
    id: r.id,
    expectedRevision: r.revision,
    mutationId: uuid(),
    ...extra,
  });
  const read = (id) => both("read_resource", { id });
  const stamp = "2036-02-11";
  const canonical = "https://example.org/luma-knowledge-loop";
  const clip = await both("clip_web_page", {
    title: "Knowledge loop source",
    url: canonical + "?utm_source=integration",
    capturedAt: new Date().toISOString(),
    mode: "selection",
    text: "An original source passage for the integration test.",
    target: { kind: "inbox" },
    mutationId: uuid(),
  });
  let source = await read(clip.id);
  assert.equal(source.kind, "note");
  assert.equal(source.webClips[0].canonicalUrl, canonical);
  const sourceBlock = source.doc.content.find((b) =>
    b.content?.some(
      (c) => c.text === "An original source passage for the integration test.",
    ),
  )?.attrs?.block_id;
  assert.ok(sourceBlock);
  const day = await both("ensure_daily_note", {
    date: stamp,
    mutationId: uuid(),
  });
  assert.equal(day.id, "luma-daily-" + stamp);
  assert.equal(
    (await both("ensure_daily_note", { date: stamp, mutationId: uuid() })).id,
    day.id,
  );
  let daily = await read(day.id);
  await both("quick_capture", {
    target: { mode: "daily", date: stamp, expectedRevision: daily.revision },
    variables: { input: "- [ ] Review captured knowledge loop source" },
    mutationId: uuid(),
  });
  daily = await read(day.id);
  if (!(await both("query_tasks", { filter: { sourceId: day.id, query: "Review captured knowledge loop source" } })).total) {
    await both("transform_page", write(daily, { format: "tasks" }));
    daily = await read(day.id);
  }
  const linked = await both("insert_note_link", {
    ...write(daily),
    target: source.id,
    targetBlock: sourceBlock,
    label: "Original knowledge loop excerpt",
  });
  const afterLink = await read(day.id);
  const incoming = await both("query_note_links", {
    id: source.id,
    direction: "incoming",
  });
  const edge = incoming.rows.find(
    (row) =>
      row.source === daily.id &&
      row.target === source.id &&
      row.targetBlock === sourceBlock,
  );
  assert.ok(edge, "the original source block is reachable from the daily note");
  assert.ok(edge.sourceBlock);
  if (linked.sourceBlock) assert.equal(edge.sourceBlock, linked.sourceBlock);
  const taskRows = await both("query_tasks", {
    filter: {
      sourceId: day.id,
      query: "Review captured knowledge loop source",
      completed: false,
    },
  });
  assert.equal(taskRows.items.length, 1);
  const task = taskRows.items[0];
  assert.equal(task.sourceId, day.id);
  await both("update_task", {
    ...write(afterLink),
    taskId: task.taskId,
    patch: { priority: "P1", due: stamp, completed: true },
  });
  const done = await both("query_tasks", {
    filter: {
      sourceId: day.id,
      completed: true,
      priority: "P1",
      query: "Review captured knowledge loop source",
    },
  });
  assert.equal(done.items.length, 1);
  assert.equal(done.items[0].taskId, task.taskId);
  // A move/rename of the original clip changes catalog information, not its ID,
  // source URL, source block, or the outgoing reference in the daily note.
  const folder = await both("create_folder", {
    title: "Knowledge loop moved sources",
    mutationId: uuid(),
  });
  await both(
    "update_resource",
    write(source, {
      title: "Renamed knowledge loop source",
      parent: folder.id,
    }),
  );
  source = await read(source.id);
  assert.equal(source.parent, folder.id);
  assert.equal(source.webClips[0].canonicalUrl, canonical);
  const outgoing = await both("query_note_links", {
    id: day.id,
    direction: "outgoing",
  });
  const same = outgoing.rows.find(
    (row) => row.target === source.id && row.sourceBlock === edge.sourceBlock,
  );
  assert.ok(same);
  assert.equal(same.targetBlock, sourceBlock);
  assert.equal(same.targetNote.title, source.title);
  const dayResults = await both("query_daily_notes", {
    from: stamp,
    to: stamp,
  });
  assert.equal(dayResults.items.filter((r) => r.id === day.id).length, 1);
  const catalog = await both("query_note_library", { query: source.title });
  assert.equal(catalog.rows.filter((r) => r.id === source.id).length, 1);
  console.log(
    "Knowledge loop cross-feature integration: clip -> daily note -> stable block reference -> unified task -> source rename/move verified",
  );
  return {
    dailyId: day.id,
    sourceId: source.id,
    linkSourceBlock: edge.sourceBlock,
    targetBlock: sourceBlock,
    taskId: task.taskId,
  };
}

/** Both independent signed-in browsers must navigate the persisted note link
 * to the same original block even after the clipped note is renamed/moved. */
export async function knowledgeBrowser(url, pages, identity, expect) {
  for (const p of pages) {
    await p.goto(url + "#" + identity.dailyId, {
      waitUntil: "domcontentloaded",
    });
    const editor = p.locator(".tiptap").first();
    await expect(editor).toBeVisible({ timeout: 45000 });
    const link = editor.locator("a[data-luma-note-link]", {
      hasText: "Original knowledge loop excerpt",
    });
    await expect(link).toHaveCount(1, { timeout: 30000 });
    await link.click();
    await expect
      .poll(() => new URL(p.url()).hash, { timeout: 25000 })
      .toBe("#" + identity.sourceId + "/block/" + identity.targetBlock);
    await expect(
      p.locator('.tiptap [data-block_id="' + identity.targetBlock + '"]'),
    ).toContainText("An original source passage", { timeout: 25000 });
  }
  for (const p of pages) {
    await p.goto(url + "#/daily", { waitUntil: "domcontentloaded" });
    const hub = p.getByRole("region", { name: "日记与任务" });
    await expect(hub).toBeVisible({ timeout: 45000 });
    await hub
      .getByLabel("搜索任务")
      .fill("Review captured knowledge loop source");
    const row = hub.locator('[data-task-id="' + identity.taskId + '"]');
    await expect(row.getByRole("checkbox")).toHaveAttribute(
      "aria-checked",
      "true",
      { timeout: 30000 },
    );
  }
  const taskSelector = '[data-task-id="' + identity.taskId + '"]';
  const first = pages[0].locator(taskSelector).getByRole("checkbox");
  const second = pages[1].locator(taskSelector).getByRole("checkbox");
  await first.click();
  await expect(first).toHaveAttribute("aria-checked", "false", {
    timeout: 20000,
  });
  await expect(second).toHaveAttribute("aria-checked", "false", {
    timeout: 30000,
  });
  await second.click();
  await expect(first).toHaveAttribute("aria-checked", "true", {
    timeout: 30000,
  });
  console.log(
    "Two independent browsers opened the same stable reference and synchronized the original daily task through the unified view",
  );
}
