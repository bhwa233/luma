import { test, expect } from "@playwright/test";
import { replaceNoteText } from "../apps/worker/src/note-replace";
import {
  HOME_BOARD_ID,
  type NoteResource,
} from "../packages/contracts/src/index";

test("替换跨格式匹配，保留首段样式，不跨硬换行", () => {
  const bold = { type: "bold" };
  const note: NoteResource = {
    kind: "note",
    id: "n",
    title: "abcd",
    parent: null,
    revision: 0,
    doc: {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "ABC", marks: [bold] },
            { type: "text", text: "D AB" },
            { type: "hardBreak" },
            { type: "text", text: "CD ABCD" },
          ],
        },
      ],
    },
  };
  const input = {
    id: note.id,
    query: "abcd",
    replacement: "$1",
    caseSensitive: false,
  };
  const original = structuredClone(note);
  expect(
    replaceNoteText(note, {
      ...input,
      action: "preview_note_replace",
      offset: 0,
      limit: 10,
    }),
  ).toMatchObject({ total: 2, changed: 2 });
  expect(note).toEqual(original);
  const write = {
    ...input,
    action: "replace_note_text" as const,
    expectedRevision: 0,
    mutationId: crypto.randomUUID(),
  };
  expect(replaceNoteText(note, write).changed).toBe(2);
  expect(note.doc.content![0].content).toEqual([
    { type: "text", text: "$1", marks: [bold] },
    { type: "text", text: " AB" },
    { type: "hardBreak" },
    { type: "text", text: "CD " },
    { type: "text", text: "$1" },
  ]);
  expect(note.title).toBe("abcd");
  replaceNoteText(original, { ...write, occurrence: 2, replacement: "" });
  expect(original.doc.content![0].content!.map((t) => t.text).join("")).toBe(
    "ABCD ABCD ",
  );
  original.pageStyle = { locked: true };
  expect(() => replaceNoteText(original, write)).toThrow();
});

test("同一工作区两个标签页首次打开只初始化一个首页版本", async ({
  context,
  page,
}) => {
  const second = await context.newPage();
  await Promise.all(
    [page, second].map(async (p) => {
      await p.goto("/");
      await expect(p.getByRole("tab", { name: "默认首页" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
    }),
  );
  expect(
    await page.evaluate(
      async (id) =>
        new Promise((resolve, reject) => {
          const open = indexedDB.open("luma");
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const db = open.result;
            const tx = db.transaction(["resources", "history"]);
            const home = tx.objectStore("resources").get(id);
            const history = tx
              .objectStore("history")
              .count(IDBKeyRange.bound([id, 0], [id, Number.MAX_SAFE_INTEGER]));
            tx.oncomplete = () => {
              db.close();
              resolve([home.result?.revision, history.result]);
            };
            tx.onabort = () => reject(tx.error);
          };
        }),
      HOME_BOARD_ID,
    ),
  ).toEqual([0, 1]);
});
