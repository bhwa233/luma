import { test, expect as baseExpect, type Page } from "@playwright/test";
const expect = baseExpect.configure({ timeout: 10000 });
import {
  emptyNoteMap,
  copyDraftNote,
  homeBoard,
  mapResource,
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
  const home = homeBoard(items);
  const backup = copyDraftNote(
    { ...home, pageStyle: { ...home.pageStyle, noteMap: valid } },
    "Recovered",
  );
  expect(backup.pageStyle).toBeUndefined();
  expect(validHome(backup)).toBe(true);
  expect(
    JSON.parse(backup.doc.content?.at(-1)?.content?.[0]?.text ?? "{}").noteMap,
  ).toEqual(valid);
  expect(validHome(mapResource(null, state))).toBe(true);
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
          const home = tx.objectStore("resources").get("luma-global-map");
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
  await page.getByLabel("定位节点…", { exact: true }).fill("Luma");
  await page.getByRole("option", { name: "Luma", exact: true }).click();
  await page
    .getByRole("button", { name: "展开分支", exact: true })
    .first()
    .click();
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

test("画布工具、折叠、回滚、清除坐标、快速刷新和暗色触屏", async ({ page }) => {
  test.setTimeout(150000);
  await page.setViewportSize({ width: 1440, height: 960 });
  page.on("dialog", (dialog) => dialog.accept());
  const card = (id: string) => page.locator(`[data-resource-id="${id}"]`);
  const btn = (name: string) =>
    page.getByRole("button", { name, exact: true }).first();
  const select = async (name: string) => {
    await page.getByLabel("定位节点…", { exact: true }).fill(name);
    await page.getByRole("option", { name, exact: true }).click();
  };
  const draw = async (
    key: string,
    x: number,
    y: number,
    x2: number,
    y2: number,
  ) => {
    await page.mouse.click(1370, 893);
    await page.keyboard.press("Escape");
    await page.keyboard.press(key);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x2, y2, { steps: 10 });
    await page.mouse.up();
    await page.keyboard.press("Escape");
  };
  const remark = async (label: string, x: number, y: number) => {
    await page.mouse.click(1370, 893);
    await page.keyboard.press("Escape");
    await page.keyboard.press("t");
    await page.mouse.click(x, y);
    const editor = page.locator(".excalidraw-wysiwyg");
    await expect(editor).toBeVisible();
    await page.keyboard.insertText(label);
    await page.keyboard.press("Escape");
  };
  await page.goto("/#/note-map");
  await expect(card("luma")).toBeVisible({ timeout: 60000 });
  await btn("适应屏幕").click();
  await expect(page.locator(".note-map-card")).toHaveCount(4);
  await select("Luma");
  await btn("展开分支").click();
  await btn("适应屏幕").click();
  await expect(page.locator(".note-map-card")).toHaveCount(7);
  await select("Luma");
  await btn("折叠分支").click();
  await expect(card("intro")).toHaveCount(0);
  await expect
    .poll(async () => (await localMap(page)).map?.collapsed.includes("luma"))
    .toBe(true);
  await page.reload();
  await expect(card("luma")).toBeVisible({ timeout: 30000 });
  await expect(card("intro")).toHaveCount(0);
  await select("产品设计原则");
  await expect(card("intro")).toBeVisible();
  await expect
    .poll(async () => (await localMap(page)).map?.collapsed.includes("luma"))
    .toBe(false);
  const box = await card("intro").boundingBox();
  if (!box) throw Error("card missing");
  await page.mouse.click(box.x + 10, box.y + 10);
  await page.keyboard.press("Delete");
  await expect(card("intro")).toBeVisible();
  expect((await localMap(page)).parent).toBe("luma");
  await btn("适应屏幕").click();
  await page.waitForTimeout(600);
  await draw("2", 1160, 690, 1250, 748);
  await draw("5", 1050, 770, 1260, 770);
  await draw("7", 1050, 820, 1250, 860);
  for (const kind of ["rectangle", "arrow", "freedraw"])
    await expect
      .poll(async () =>
        (await localMap(page)).map?.annotations.some((a) => a.type === kind),
      )
      .toBe(true);
  await remark("测试备注中文", 1110, 620);
  await expect
    .poll(async () =>
      (await localMap(page)).map?.annotations.some(
        (a) => a.text === "测试备注中文",
      ),
    )
    .toBe(true);
  await page.keyboard.press("Control+z");
  await expect
    .poll(async () =>
      (await localMap(page)).map?.annotations.some(
        (a) => a.text === "测试备注中文",
      ),
    )
    .toBe(false);
  await page.keyboard.press("Control+Shift+z");
  await expect
    .poll(async () =>
      (await localMap(page)).map?.annotations.some(
        (a) => a.text === "测试备注中文",
      ),
    )
    .toBe(true);
  await select("产品设计原则");
  await expect(btn("打开")).toBeEnabled();
  await page.waitForTimeout(300);
  const dragged = await card("intro").boundingBox();
  if (!dragged) throw Error("card missing");
  await page.mouse.move(dragged.x + 10, dragged.y + 10);
  await page.mouse.down();
  await page.mouse.move(dragged.x + 75, dragged.y + 40, { steps: 8 });
  await page.mouse.up();
  await expect
    .poll(async () =>
      (await localMap(page)).map?.positions.some((p) => p.id === "intro"),
    )
    .toBe(true);
  await btn("重排布局").click();
  await expect
    .poll(async () => (await localMap(page)).map?.positions.length)
    .toBe(0);
  await btn("适应屏幕").click();
  await page.waitForTimeout(500);
  await remark("立即刷新测试", 1120, 585);
  await page.reload();
  await expect(card("luma")).toBeVisible({ timeout: 30000 });
  await expect
    .poll(async () =>
      (await localMap(page)).map?.annotations.some(
        (a) => a.text === "立即刷新测试",
      ),
    )
    .toBe(true);
  await select("Luma");
  await btn("移动资源").click();
  await expect(
    page
      .getByRole("dialog")
      .getByRole("button", { name: "工作项目 / Luma", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("dialog").getByRole("button", {
      name: "工作项目 / Luma / 产品设计原则",
      exact: true,
    }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.reload();
  await expect(page.locator(".excalidraw.theme--dark")).toBeVisible({
    timeout: 30000,
  });
  await page.setViewportSize({ width: 390, height: 800 });
  await select("产品设计原则");
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBe(390);
});

test("不同版本的未保存地图草稿不会覆盖已保存地图", async ({ page }) => {
  test.setTimeout(90000);
  await page.goto("/#/note-map");
  await expect(page.getByTestId("note-map-canvas")).toBeVisible({
    timeout: 60000,
  });
  const prior = await localMap(page);
  // Inject only a synthetic stale tab draft; never overwrite IndexedDB.
  await page.evaluate(() =>
    sessionStorage.setItem(
      "note-map-draft-v1",
      JSON.stringify({
        base: "stale-scene",
        state: {
          version: 1,
          positions: [],
          collapsed: [],
          annotations: [
            {
              id: "draft",
              type: "text",
              x: 0,
              y: 0,
              width: 100,
              height: 20,
              text: "仅草稿",
              boundElements: [],
            },
          ],
        },
      }),
    ),
  );
  await page.reload();
  await expect(
    page.getByText("笔记地图有冲突草稿，请先导出或丢弃"),
  ).toBeVisible({ timeout: 30000 });
  expect(await localMap(page)).toEqual(prior);
  const exported = page.waitForEvent("download");
  await page.getByRole("button", { name: "导出草稿", exact: true }).click();
  expect((await exported).suggestedFilename()).toBe("note-map-draft.json");
  await page.getByRole("button", { name: "丢弃草稿", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "确认丢弃", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "确认丢弃", exact: true }).click();
  await expect(
    page.getByText("笔记地图有冲突草稿，请先导出或丢弃"),
  ).toHaveCount(0);
  expect(await localMap(page)).toEqual(prior);
});

test("自动布局绕开已固定的同级卡片", () => {
  const layout = noteMapLayout(items, {
    ...emptyNoteMap(),
    positions: [{ id: "note", x: 400, y: 205 }],
  });
  expect(layout.find((n) => n.resource.id === "note")?.y).toBe(205);
  expect(layout.find((n) => n.resource.id === "table")?.y).toBe(365);
});
