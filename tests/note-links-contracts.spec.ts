import { test, expect } from "@playwright/test";
import {
  noteConnections,
  noteLinkParts,
  noteTargets,
  noteBlockTargets,
  relationshipGraph,
  relatedNoteIds,
  noteLibraryViewSchema,
  setNoteRelation,
  insertNoteLink,
  type Resource,
  type Block,
} from "../packages/contracts/src/index";

const p = (id: string, text: string): Block => ({
  type: "paragraph",
  attrs: { block_id: id },
  content: [{ type: "text", text }],
});
const note = (
  id: string,
  title: string,
  paragraphs: Block[],
  parent: string | null = null,
): Extract<Resource, { kind: "note" }> => ({
  id,
  kind: "note",
  revision: 1,
  parent,
  title,
  doc: { type: "doc", content: paragraphs },
});
test("笔记链接保留稳定 ID、同名路径、别名与不同来源块", () => {
  const folder: Resource = {
    id: "f",
    kind: "folder",
    revision: 1,
    parent: null,
    title: "阅读",
  };
  const a = note("a", "Same", [p("pa", "Original")], folder.id);
  a.noteMetadata = { aliases: ["产品"] };
  const b = note("b", "Same", [p("pb1", "before"), p("pb2", "after")], null);
  const first = insertNoteLink(
    b,
    a,
    { target: "a", targetBlock: "pa" },
    "First",
    "pb1",
  ).note;
  const second = insertNoteLink(
    first,
    a,
    { target: "a" },
    "Second",
    "pb2",
  ).note;
  const items = [a, second, folder];
  expect(noteTargets(items, "产品")[0].path).toBe("阅读");
  expect(
    noteTargets(items, "Same")
      .map((x) => x.note.id)
      .sort(),
  ).toEqual(["a", "b"]);
  expect(noteBlockTargets(a)).toEqual([{ id: "pa", title: "Original" }]);
  expect(
    noteConnections(items, "a").incoming.map((x) => x.sourceBlock),
  ).toEqual(["pb1", "pb2"]);
  expect(noteConnections(items, "a").incoming[0].targetBlock).toBe("pa");
  expect(
    noteConnections(
      [{ ...a, title: "Renamed", parent: null }, second, folder],
      "a",
    ).incoming,
  ).toHaveLength(2);
  expect(() =>
    insertNoteLink(b, a, { target: "a", targetBlock: "missing" }),
  ).toThrow();
});
test("未链接提及忽略代码、链接文本，建议不会写入", () => {
  const target = note("a", "Study", [p("a1", "abc")]);
  const first = note("b", "Source", [
    p("p1", "Study appears"),
    {
      type: "codeBlock",
      attrs: { block_id: "code" },
      content: [{ type: "text", text: "Study" }],
    },
  ]);
  const second = insertNoteLink(first, target, { target: "a" }, "Study").note;
  const original = JSON.stringify(second);
  const result = noteConnections([target, second], "a");
  expect(result.mentions).toHaveLength(1);
  expect(result.mentions[0].blockId).toBe("p1");
  expect(result.incoming).toHaveLength(1);
  expect(JSON.stringify(second)).toBe(original);
});
test("手工语义关系不改变目录，局部图限制跳数和隐藏祖先", () => {
  const folder: Resource = {
    id: "folder",
    kind: "folder",
    revision: 1,
    parent: null,
    title: "Folder",
  };
  const a = note("a", "A", [p("pa", "A")]);
  const b = note("b", "B", [p("pb", "B")], folder.id);
  const c = note("c", "C", [p("pc", "C")]);
  const link = insertNoteLink(a, b, { target: "b" }).note;
  const manual = setNoteRelation(b, c, "c", true);
  expect(manual.parent).toBe(folder.id);
  const notes = [link, manual, c, folder];
  const edges = [...noteLinkParts(link).edges, ...noteLinkParts(manual).edges];
  expect(
    relationshipGraph(notes, "a", edges, 1).nodes.map((n) => n.id),
  ).toEqual(["a", "b"]);
  expect(
    relationshipGraph(notes, "a", edges, 2).nodes.map((n) => n.id),
  ).toEqual(["a", "b", "c"]);
  expect(
    relationshipGraph(notes, "b", edges, 1, "manual").nodes.map((n) => n.id),
  ).toEqual(["b", "c"]);
  expect(
    relationshipGraph(
      [link, manual, c, { ...folder, deleted: true }],
      "a",
      edges,
      2,
    ).nodes.map((n) => n.id),
  ).toEqual(["a"]);
  expect(setNoteRelation(manual, c, "c", false).noteRelations).toEqual([]);
  expect(
    noteConnections([link, manual, c, { ...folder, deleted: true }], "b")
      .incoming,
  ).toEqual([]);
});

test("Note Base 双向直接关联范围按稳定 ID 查询，删除时为空并恢复", () => {
  const a = note("a", "A", [p("a1", "A")]),
    b = note("b", "B", [p("b1", "B")]),
    c = note("c", "C", [p("c1", "C")]);
  const first = insertNoteLink(a, b, { target: "b" }).note,
    second = setNoteRelation(b, c, "c", true);
  const items = [first, second, c];
  const view = noteLibraryViewSchema.parse({
    id: "nv-links",
    title: "Links",
    kind: "note",
    query: "",
    filter: "",
    sort: false,
    linkedTo: "b",
  });
  expect([...relatedNoteIds(items, view.linkedTo!)].sort()).toEqual(["a", "c"]);
  expect(
    [
      ...relatedNoteIds(
        [first, { ...second, title: "Renamed" }, c],
        view.linkedTo!,
      ),
    ].sort(),
  ).toEqual(["a", "c"]);
  expect([
    ...relatedNoteIds([first, { ...second, deleted: true }, c], view.linkedTo!),
  ]).toEqual([]);
});
