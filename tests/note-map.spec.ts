import { test, expect, type Page } from "@playwright/test";
import {
  emptyNoteMap,
  homeBoard,
  noteMapLayout,
  noteMapSchema,
  validHome,
  type Resource,
  type NoteMapLayout,
} from "../packages/contracts/src/index";
const items: Resource[] = [
  { id: "folder", kind: "folder", parent: null, title: "Folder", revision: 0 },
  {
    id: "note",
    kind: "note",
    parent: "folder",
    title: "Note",
    revision: 0,
    doc: { type: "doc", content: [] },
  },
  {
    id: "table",
    kind: "table",
    parent: "folder",
    title: "Table",
    revision: 0,
    rows: [],
  },
];
test("笔记地图投影、折叠、坐标和注释约束", () => {
  const state = emptyNoteMap();
  expect(noteMapLayout(items, state).map((n) => n.resource.id)).toEqual([
    "folder",
    "note",
    "table",
  ]);
  state.positions = [{ id: "note", x: 123, y: 456 }];
  expect(
    noteMapLayout(items, state).find((n) => n.resource.id === "note"),
  ).toMatchObject({ x: 123, y: 456, parent: "folder" });
  state.collapsed = ["folder"];
  expect(noteMapLayout(items, state).map((n) => n.resource.id)).toEqual([
    "folder",
  ]);
  expect(items[1].parent).toBe("folder");
  expect(
    noteMapSchema.safeParse({
      ...state,
      annotations: [
        { id: "evil", type: "iframe", x: 0, y: 0, width: 100, height: 100 },
      ],
    }).success,
  ).toBe(false);
  const valid = noteMapSchema.parse({
    ...state,
    annotations: [
      {
        id: "text",
        type: "text",
        x: 0,
        y: 0,
        width: 100,
        height: 20,
        text: "备注",
        link: "https://example.com",
      },
    ],
  });
  expect(valid.annotations[0]).not.toHaveProperty("link");
  expect(
    validHome({
      ...homeBoard(items),
      pageStyle: { ...homeBoard(items).pageStyle, noteMap: state },
    }),
  ).toBe(true);
  expect(
    validHome({
      ...items[1],
      kind: "note",
      doc: { type: "doc" },
      pageStyle: { noteMap: state },
    }),
  ).toBe(false);
});
async function localMap(page: Page) {
  return page.evaluate(
    () =>
      new Promise<{
        map?: NoteMapLayout;
        parent?: string | null;
        revision?: number;
      }>((resolve, reject) => {
        const req = indexedDB.open("luma");
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction("resources");
          const home = tx.objectStore("resources").get("luma-default-board");
          const note = tx.objectStore("resources").get("intro");
          tx.oncomplete = () => {
            resolve({
              map: home.result?.pageStyle?.noteMap,
              parent: note.result?.parent,
              revision: home.result?.revision,
            });
            db.close();
          };
        };
      }),
  );
}
test("工作区地图拖动、中文备注、重载、打开与目录移动", async ({ page }) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto("/#/note-map");
  const canvas = page.getByTestId("note-map-canvas");
  await expect(canvas).toBeVisible({ timeout: 60000 });
  const note = canvas.locator('[data-resource-id="intro"]');
  await page.getByRole("button", { name: "适应屏幕", exact: true }).click();
  await expect(note).toBeVisible({ timeout: 30000 });
  const node = await note.boundingBox();
  if (!node) throw Error("missing note card");
  await page.mouse.move(node.x + 8, node.y + 8);
  await page.mouse.down();
  await page.mouse.move(node.x + 70, node.y + 55, { steps: 8 });
  await page.mouse.up();
  await expect
    .poll(async () => Math.abs((await note.boundingBox())!.x - node.x))
    .toBeGreaterThan(10);
  await expect
    .poll(async () =>
      (await localMap(page)).map?.positions.some((p) => p.id === "intro"),
    )
    .toBe(true);
  expect((await localMap(page)).parent).toBe("luma");
  await page.keyboard.press("Escape");
  await page.keyboard.press("t");
  await page.mouse.click(1200, 720);
  await page.keyboard.insertText("画布备注");
  await page.keyboard.press("Escape");
  await expect
    .poll(async () =>
      (await localMap(page)).map?.annotations.some(
        (a) => a.text === "画布备注",
      ),
    )
    .toBe(true);
  const saved = await localMap(page);
  await page.reload();
  await expect(note).toBeVisible({ timeout: 30000 });
  expect(await localMap(page)).toEqual(saved);
  await page.getByLabel("定位节点…", { exact: true }).fill("产品设计原则");
  await page.getByRole("option", { name: "产品设计原则" }).click();
  await page.getByRole("button", { name: "打开", exact: true }).first().click();
  await expect(page.locator(".tiptap").first()).toBeVisible({ timeout: 20000 });
  await page.goto("/#/note-map");
  await expect(canvas).toBeVisible({ timeout: 30000 });
  await page.getByLabel("定位节点…", { exact: true }).fill("产品设计原则");
  await page.getByRole("option", { name: "产品设计原则", exact: true }).click();
  await page
    .getByRole("button", { name: "移动资源", exact: true })
    .first()
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "生活手记", exact: true })
    .click();
  await page.getByRole("button", { name: "确认移动", exact: true }).click();
  await expect.poll(async () => (await localMap(page)).parent).toBe("life");
  await page.setViewportSize({ width: 390, height: 800 });
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
});
