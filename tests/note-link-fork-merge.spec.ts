import { expect, test } from "@playwright/test";
import {
  entry,
  noteConnections,
  replay,
  type Resource,
} from "../packages/contracts/src/index";
import { mergeHistory } from "../apps/web/src/merge";
import type { Backup } from "../packages/repository/src/index";

type Note = Extract<Resource, { kind: "note" }>;
const note = (id: string, title: string): Note => ({
  id,
  title,
  kind: "note",
  parent: null,
  revision: 0,
  doc: {
    type: "doc",
    content: [
      {
        type: "paragraph",
        attrs: { block_id: "target-block" },
        content: [{ type: "text", text: title }],
      },
    ],
  },
});

test("分叉合并重映射正文链接、手工关系和嵌入，保留块定位", () => {
  const b = note("b", "Local B");
  const a = note("a", "Local A");
  a.doc.content = [
    {
      type: "paragraph",
      attrs: { block_id: "source-block" },
      content: [
        {
          type: "text",
          text: "local link",
          marks: [
            {
              type: "noteLink",
              attrs: { target: b.id, targetBlock: "target-block" },
            },
          ],
        },
        {
          type: "text",
          text: "preserved external",
          marks: [{ type: "noteLink", attrs: { target: "outside" } }],
        },
      ],
    },
    { type: "resourceEmbed", attrs: { target: b.id, block_id: "embed-block" } },
  ];
  a.noteRelations = [b.id, "outside"];
  const original = structuredClone(a);
  const local: Backup = {
    assets: [],
    format: "luma-1",
    createdAt: "",
    resources: [a, b],
    history: [entry(a), entry(b)],
    annotations: [],
    heads: [],
    checksum: "",
  };
  const cloudB = note("b", "Unrelated cloud B");
  const result = mergeHistory(local, [entry(cloudB)]);
  const [copyA, copyB] = result.events.map((e) => e.snapshot as Note);
  expect(copyA.id).not.toBe(a.id);
  expect(copyB.id).not.toBe(b.id);
  const items = [cloudB, copyA, copyB];
  const outgoing = noteConnections(items, copyA.id).outgoing;
  expect(outgoing.find((e) => e.kind === "embed")?.target).toBe(copyB.id);
  expect(outgoing.find((e) => e.kind === "link" && e.targetBlock)?.target).toBe(
    copyB.id,
  );
  expect(
    outgoing.find((e) => e.kind === "link" && e.targetBlock)?.targetBlock,
  ).toBe("target-block");
  expect(copyA.noteRelations).toEqual([copyB.id, "outside"]);
  expect(
    outgoing.some((e) => e.kind === "link" && e.target === "outside"),
  ).toBe(true);
  const incoming = noteConnections(items, copyB.id).incoming;
  expect(incoming.map((e) => e.kind).sort()).toEqual([
    "embed",
    "link",
    "manual",
  ]);
  expect(noteConnections(items, cloudB.id).incoming).toEqual([]);
  expect(a).toEqual(original);
});

test("非分叉合并保留原笔记身份和块链接", () => {
  const b = note("b", "B");
  const a = note("a", "A");
  a.noteRelations = [b.id];
  a.doc.content![0].content![0].marks = [
    { type: "noteLink", attrs: { target: b.id, targetBlock: "target-block" } },
  ];
  const history = [entry(a), entry(b)];
  const local: Backup = {
    assets: [],
    format: "luma-1",
    createdAt: "",
    resources: [a, b],
    history,
    annotations: [],
    heads: [],
    checksum: "",
  };
  const result = mergeHistory(local, [history[1]]);
  expect(result.events).toEqual([history[0]]);
  expect(result.events[0].snapshot).toEqual(a);
});

test("分叉历史重放后新增链接仍命中本地副本", () => {
  const b = note("b", "Local B");
  const a = note("a", "Local A");
  const revised = structuredClone(a);
  revised.revision = 1;
  revised.noteRelations = [b.id];
  revised.doc.content![0].content![0].marks = [
    { type: "noteLink", attrs: { target: b.id, targetBlock: "target-block" } },
  ];
  const head = entry(a);
  const history = [head, entry(b), entry(revised, a, head)];
  const local: Backup = {
    assets: [],
    format: "luma-1",
    createdAt: "",
    resources: [revised, b],
    history,
    annotations: [],
    heads: [],
    checksum: "",
  };
  const cloudB = note("b", "Unrelated cloud B");
  const { events } = mergeHistory(local, [entry(cloudB)]);
  const copyAId = events[0].resourceId;
  const copyB = events[1].snapshot as Note;
  const copyALog = events.filter((e) => e.resourceId === copyAId);
  expect(copyALog).toHaveLength(2);
  expect((replay(copyALog, 0, true) as Note).noteRelations).toBeUndefined();
  const latest = replay(copyALog, 1, true) as Note;
  expect(latest.noteRelations).toEqual([copyB.id]);
  expect(
    noteConnections([latest, copyB, cloudB], copyB.id).incoming,
  ).toHaveLength(2);
  expect(noteConnections([latest, copyB, cloudB], cloudB.id).incoming).toEqual(
    [],
  );
});
