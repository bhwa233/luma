import { pickOption } from "./pick-option";
import { expect, test, type Page } from "@playwright/test";
import { publicNote } from "../apps/worker/src/public-note";
import { mapsIn, editMap, type Block } from "../packages/contracts/src/index";
async function insert(p: Page, withTiles = false) {
  await p.route("https://tile.openstreetmap.org/**", (route) =>
    withTiles
      ? route.fulfill({
          contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="teal"/></svg>',
        })
      : route.abort(),
  );
  await p.goto("/");
  if ((p.viewportSize()?.width ?? 1000) < 760)
    await p.getByLabel("展开目录").click();
  await p.getByRole("button", { name: "新建", exact: true }).click();
  await p.locator(".tiptap").click();
  await p.keyboard.type("/map");
  await p.getByRole("option", { name: "地图" }).click();
  await expect(p.locator(".place-surface")).toBeVisible();
}
async function saved(p: Page) {
  const status = p.getByRole("status", { includeHidden: true });
  await expect(status).toHaveAttribute("aria-busy", "false");
  await expect(status).toHaveText("已保存到本地");
}
const commit = (p: Page) =>
  p.getByRole("dialog").getByText("保存", { exact: true }).click();
test("POI 仅在提交时搜索，预览、保存、刷新、编辑与删除", async ({
  page: p,
}) => {
  let searches = 0;
  await p.route("https://photon.komoot.io/**", async (route) => {
    searches++;
    await route.fulfill({
      json: {
        features: [
          {
            geometry: { coordinates: [120.15, 30.26] },
            properties: {
              name: "断桥",
              city: "杭州",
              osm_type: "N",
              osm_id: 12345,
            },
          },
        ],
      },
    });
  });
  await insert(p);
  const query = p.getByLabel("地点名称或坐标");
  await query.fill("断桥");
  expect(searches).toBe(0);
  await query.press("Enter");
  await p.locator(".place-results button").first().click();
  expect(searches).toBe(1);
  await expect(p.locator(".place-row")).toHaveCount(0);
  await p
    .locator(".place-candidate")
    .getByRole("button", { name: "添加地点", exact: true })
    .click();
  await expect(p.getByLabel("地址", { exact: true })).toHaveValue("杭州");
  await p.getByLabel("地点备注").fill("上午九点集合");
  await commit(p);
  await saved(p);
  await p.reload();
  await expect(p.locator(".place-row")).toContainText("上午九点集合");
  await expect(p.locator(".luma-pin")).toBeInViewport();
  await p.locator(".luma-pin").click();
  await expect(p.locator(".poi-detail")).toContainText("上午九点集合");
  await expect(p.getByRole("dialog")).toHaveCount(0);
  await p.locator(".poi-detail").getByText("编辑", { exact: true }).click();
  await p.getByLabel("地点备注").fill("修改草稿");
  await p.keyboard.press("Escape");
  await p.getByText("放弃修改", { exact: true }).click();
  await expect(p.locator(".place-row")).toContainText("上午九点集合");
  await p.getByLabel("编辑地点 断桥").click();
  await p.getByLabel("地点名称", { exact: true }).fill("断桥残雪");
  await commit(p);
  await saved(p);
  await p.getByLabel("编辑地点 断桥残雪").click();
  await p.getByText("删除地点", { exact: true }).click();
  await p.getByText("确认删除", { exact: true }).click();
  await saved(p);
  await p.reload();
  await expect(p.locator(".place-heading")).toContainText("0 个地点");
  expect(searches).toBe(1);
});
test("无底图时仍能标点、拖动和输入坐标，拒绝非法坐标", async ({ page: p }) => {
  await insert(p);
  await p.getByRole("button", { name: "添加地点", exact: true }).click();
  await p.locator(".place-surface").click({ position: { x: 285, y: 130 } });
  await p.getByLabel("地点名称", { exact: true }).fill("手动点");
  await commit(p);
  await saved(p);
  const target = p.getByLabel("在 Google 地图打开 手动点");
  const before = await target.getAttribute("href");
  await p.getByRole("button", { name: "添加地点", exact: true }).click();
  const box = (await p.locator(".luma-pin").boundingBox())!;
  await p.mouse.move(box.x + 14, box.y + 14);
  await p.mouse.down();
  await p.mouse.move(box.x + 80, box.y + 70, { steps: 12 });
  await p.mouse.up();
  await commit(p);
  await saved(p);
  expect(await target.getAttribute("href")).not.toBe(before);
  const q = p.getByLabel("地点名称或坐标");
  await q.fill("91,182");
  await q.press("Enter");
  await expect(p.getByText("坐标超出范围")).toBeVisible();
  await q.fill("30.4,120.2");
  await q.press("Enter");
  await p
    .locator(".place-candidate")
    .getByRole("button", { name: "添加地点", exact: true })
    .click();
  await p.getByLabel("地点名称", { exact: true }).fill("坐标点");
  await commit(p);
  await saved(p);
  await p.reload();
  await expect(p.locator(".place-row")).toHaveCount(2);
});
test("地图块不向只读分享暴露坐标和地点备注", async () => {
  const doc: Block = { type: "doc" };
  editMap(doc, "create_map", { title: "私密路线" }, "map");
  editMap(
    doc,
    "add_place",
    {
      mapId: "map",
      place: { name: "公司", lat: 30.44, lng: 120, note: "内部备注" },
    },
    "point",
  );
  expect(mapsIn(doc)[0].places).toHaveLength(1);
  const html = String(await publicNote(doc, false));
  expect(html).toContain("私有地图");
  expect(html).not.toMatch(/内部备注|公司|30\.44|私密路线/);
});
test("窄屏地图展开与收起，输入和保存不撑宽页面", async ({ page: p }) => {
  await p.setViewportSize({ width: 390, height: 810 });
  await insert(p);
  await p.getByLabel("展开地图").click();
  await expect(p.locator(".place-card.is-wide")).toBeVisible();
  await p.getByLabel("收起地图").click();
  const q = p.getByLabel("地点名称或坐标");
  await q.fill("30.4,120.2");
  await q.press("Enter");
  await p
    .locator(".place-candidate")
    .getByRole("button", { name: "添加地点", exact: true })
    .click();
  await p
    .getByLabel("地点名称", { exact: true })
    .fill("一条很长的地名".repeat(10));
  await commit(p);
  await saved(p);
  expect(
    await p
      .locator(".place-card")
      .evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
});

test("标点和取消标点后底图仍正常显示", async ({ page: p }) => {
  await p.emulateMedia({ colorScheme: "dark" });
  await insert(p, true);
  const tile = p.locator(".place-surface .leaflet-tile-loaded").first();
  await expect(tile).toBeVisible();
  const width = (await tile.boundingBox())!.width;
  for (const name of ["添加地点", "取消"]) {
    await p.getByRole("button", { name, exact: true }).click();
    await expect(tile).toBeVisible();
    expect((await tile.boundingBox())!.width).toBe(width);
  }
});

import {
  mapData,
  mergePlaces,
  convertMap,
  queryMap,
} from "../packages/contracts/src/index";
import { noteEmbeds } from "../apps/worker/src/shared-note";
import { grantMaps, sharedMaps } from "../apps/worker/src/shared-maps";
test("1000 点上限与去重、转换、卡片授权和筛选", async () => {
  const places = Array.from({ length: 1000 }, (_, i) => ({
    name: "POI " + i,
    id: "p" + i,
    address: "A" + i,
    lat: 30 + i / 200,
    lng: 120,
    note: "n" + i,
    category: i % 2 ? "饭店" : "咖啡",
  }));
  const attrs = { title: "test", block_id: "m", places };
  expect(mapData.safeParse(attrs).success).toBeTruthy();
  expect(
    mapData.safeParse({
      ...attrs,
      places: [...places, { ...places[0], id: "last" }],
    }).success,
  ).toBeFalsy();
  expect(mergePlaces(places, [places[2]], "seed").skipped).toBe(1);
  const note = {
    kind: "note" as const,
    id: "n",
    revision: 0,
    parent: null,
    title: "test",
    doc: { type: "doc", content: [{ type: "placeMap", attrs }] },
  };
  const load = async () => undefined;
  expect(
    noteEmbeds(
      note.doc,
      {},
      () => undefined,
      () => [],
    ).maps,
  ).toHaveLength(1);
  const policy = JSON.parse(
    await grantMaps(note, { m: { show: false } }, load),
  );
  expect(
    noteEmbeds(
      note.doc,
      policy,
      () => undefined,
      () => [],
    ).maps,
  ).toHaveLength(0);
  const { table } = convertMap(note, "m", "t");
  const view = table.views![0];
  view.conditions = [{ field: "category", op: "is", value: "饭店" }];
  expect(queryMap(table, "map").points).toHaveLength(500);
  const scope = JSON.parse(
    await grantMaps(
      table,
      { map: { name: false, note: false, address: false } },
      load,
      "map",
    ),
  );
  const data = (await sharedMaps(table, scope)).get("map")!;
  expect(data.places[0]).toMatchObject({
    name: "#1",
    note: "",
    address: "",
    category: "饭店",
  });
  expect(JSON.stringify(data)).not.toContain("POI ");
  table.fields!.push({ id: "secret", type: "text", title: "Private" });
  view.map!.details = ["secret"];
  expect((await sharedMaps(table, scope)).size).toBe(0);
});
test("千点 CSV 导入、聚合、虚拟列表与原位转换后双向编辑", async ({
  page: p,
}) => {
  test.setTimeout(40000);
  await insert(p, true);
  const csv =
    "名称,纬度,经度,地址,备注,分类\n" +
    Array.from({ length: 1000 }, (_, i) =>
      [
        "店铺" + i,
        30 + i / 10000,
        120 + i / 10000,
        "A" + i,
        "推荐" + i,
        i % 2 ? "餐厅" : "茶馆",
      ].join(","),
    ).join("\n");
  await p.getByLabel("导入地点文件").setInputFiles({
    name: "map.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv),
  });
  await p.getByRole("button", { name: "确认导入" }).click();
  await saved(p);
  await p.reload();
  await expect(p.getByText("1000 个地点")).toBeVisible();
  await expect(p.locator(".map-cluster").first()).toBeVisible();
  await expect(p.locator(".place-row")).toHaveCount(16);
  await p.getByPlaceholder("筛选已存地点").fill("店铺999");
  await expect(p.locator(".place-row")).toHaveCount(1);
  await p.getByRole("button", { name: "地图操作" }).click();
  await p.getByRole("menuitem", { name: "转为多维表格" }).click();
  await p.getByRole("button", { name: "确认转换" }).click();
  await expect(p.locator(".inline-grid-host .place-card")).toBeVisible();
  await saved(p);
  await p.reload();
  await expect(p.getByText("1000 个地点")).toBeVisible();
  await p.getByLabel("编辑地点 店铺0", { exact: true }).click();
  await p.getByLabel("地点名称", { exact: true }).fill("西湖餐厅");
  await commit(p);
  await saved(p);
  await p.reload();
  await expect(p.getByLabel("编辑地点 西湖餐厅")).toBeVisible();
  await p.getByLabel("打开详情 西湖餐厅").click();
  await expect(p.getByRole("dialog").first()).toBeVisible();
});
test("原表新建地图视图、配置范围、地图新增记录和刷新", async ({ page: p }) => {
  await insert(p, true);
  await p.getByRole("button", { name: "地图操作" }).click();
  await p.getByRole("menuitem", { name: "转为多维表格" }).click();
  await p.getByRole("button", { name: "确认转换" }).click();
  await p.getByLabel("打开原表").click();
  await p.getByRole("button", { name: "新建视图", exact: true }).click();
  await p.getByLabel("视图名称").fill("周末去处");
  await p.getByLabel("视图布局").click();
  await p.getByRole("option", { name: "地图", exact: true }).click();
  await p.getByText("创建视图", { exact: true }).click();
  await expect(p.locator(".place-surface")).toHaveCSS("touch-action", "none");
  await p.getByText("地图设置", { exact: true }).click();
  await pickOption(p.getByLabel("标记名称"), "name");
  await expect(p.getByRole("listbox")).toHaveCount(0);
  await saved(p);
  await pickOption(p.getByRole("combobox", { name: /分类颜色/ }), "category");
  await expect(p.getByRole("combobox", { name: /分类颜色/ })).toContainText(
    "分类",
  );
  await saved(p);
  await pickOption(p.getByRole("combobox", { name: "图标" }), "star");
  await p.getByText("设为默认范围").click();
  const q = p.getByLabel("地点名称或坐标");
  await q.fill("30.4,120.2");
  await q.press("Enter");
  await p
    .locator(".place-candidate")
    .getByRole("button", { name: "添加地点", exact: true })
    .click();
  await p.getByLabel("地点名称", { exact: true }).fill("周末小店");
  await commit(p);
  await expect(p.getByRole("dialog").first()).toBeVisible();
  await p.keyboard.press("Escape");
  await saved(p);
  await p.reload();
  await expect(p.getByLabel("编辑地点 周末小店")).toBeVisible();
  await p.getByLabel("显示全部地点").click();
  await expect(p.locator(".luma-pin").first()).toHaveText("★");
  await p.getByText("恢复自动范围").click();
  await saved(p);
});

for (const shared of [false, true]) {
  test(
    (shared ? "分享页" : "笔记") +
      "地图无需点击即可滚轮缩放，移出再进入和切换全屏后仍可缩放",
    async ({ page: p }) => {
      if (shared) {
        const firstTile = p.waitForRequest("https://tile.openstreetmap.org/**");
        await p.route("https://tile.openstreetmap.org/**", (r) => r.abort());
        await p.route("**/public-map-test?*", (r) =>
          r.fulfill({
            contentType: "text/html",
            headers: { "Referrer-Policy": "no-referrer" },
            body: `<!doctype html><html lang="zh-CN"><link rel="stylesheet" href="/share-map.css"><div class="published-map" data-places='{"title":"测试","places":[],"options":{},"style":{}}'></div><script src="/share-map.js"></script></html>`,
          }),
        );
        await p.goto("/public-map-test?private=secret");
        expect((await firstTile).headers().referer).toBe(
          new URL(p.url()).origin + "/",
        );
        await expect(p.getByRole("button", { name: "地图操作" })).toHaveCount(
          0,
        );
      } else await insert(p, true);
      const map = p.locator(".place-surface");
      const scroll = () =>
        map.evaluate((el) =>
          el.dispatchEvent(
            new WheelEvent("wheel", {
              deltaY: -90,
              bubbles: true,
              cancelable: true,
            }),
          ),
        );
      await map.hover();
      const zoom = p.waitForRequest((r) =>
        /tile.openstreetmap.org\/(14|15|16|17)\//.test(r.url()),
      );
      await p.mouse.wheel(0, -90);
      await zoom;
      await p.locator(".place-heading").hover();
      await map.hover();
      expect(await scroll()).toBe(false);
      await p
        .getByRole("button", {
          name: shared ? "全屏" : "展开地图",
          exact: true,
        })
        .click();
      await expect(p.locator(".place-card.is-wide")).toBeVisible();
      expect(await scroll()).toBe(false);
      await p
        .getByRole("button", {
          name: shared ? "退出全屏" : "收起地图",
          exact: true,
        })
        .click();
      expect(await scroll()).toBe(false);
    },
  );
}

test("地图菜单设置、文件选择及筛选后导出全部地点", async ({ page: p }) => {
  await insert(p, true);
  const menu = p.getByRole("button", { name: "地图操作" });
  await expect(p.getByText("转为多维表格")).toHaveCount(0);
  await menu.click();
  await p.getByRole("menuitem", { name: "地图设置" }).click();
  const dialog = p.getByRole("dialog");
  await dialog.getByLabel("地图名称").fill("分享餐厅");
  await dialog.getByLabel("聚合").uncheck();
  await commit(p);
  await saved(p);
  await p.reload();
  await expect(p.getByText("分享餐厅")).toBeVisible();
  await expect(p.getByLabel("聚合", { exact: true })).not.toBeChecked();
  await menu.click();
  const file = p.waitForEvent("filechooser");
  await p.getByRole("menuitem", { name: "导入地点" }).click();
  await (
    await file
  ).setFiles({
    name: "places.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      '名称,纬度,经度,分类,备注\n茶社,30,120,茶饮,=1+2\n小馆,-31,-121,餐厅,"一,二"',
    ),
  });
  await p.getByRole("button", { name: "确认导入" }).click();
  await p.getByLabel("筛选分类").click();
  await p.getByRole("option", { name: "餐厅" }).click();
  await expect(p.locator(".place-row")).toHaveCount(1);
  await menu.click();
  const download = p.waitForEvent("download");
  await p.getByRole("menuitem", { name: /导出地点/ }).click();
  const csv = await download;
  expect(csv.suggestedFilename()).toBe("分享餐厅.csv");
  const content = await (
    await import("node:fs/promises")
  ).readFile(await csv.path(), "utf8");
  expect(content).toContain("茶社,30,120");
  expect(content).toContain("'=1+2");
  expect(content).toContain('小馆,-31,-121,,"一,二",餐厅');
});

test.describe("触屏笔记地图", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 810 },
  });
  test("内嵌地图首触直接平移，支持双指缩放与全屏拖动", async ({ page: p }) => {
    await insert(p, true);
    const map = p.locator(".place-surface");
    const pane = map.locator(".leaflet-map-pane");
    const main = p.locator("main");
    await p
      .locator(".tiptap")
      .evaluate((el) => (el.style.minHeight = "2000px"));
    await map.scrollIntoViewIfNeeded();
    const session = await p.context().newCDPSession(p);
    async function drag() {
      const box = (await map.boundingBox())!;
      const x = box.x + 90,
        y = box.y + box.height * 0.72;
      for (let i = 0; i < 9; i++)
        await session.send("Input.dispatchTouchEvent", {
          type: i ? "touchMove" : "touchStart",
          touchPoints: [{ x, y: y - i * 10 }],
        });
      await session.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
    }
    const top = () => main.evaluate((el) => el.scrollTop);
    const start = await top();
    const offset = () =>
      pane.evaluate(
        (el) =>
          el.getBoundingClientRect().top -
          el.parentElement!.getBoundingClientRect().top,
      );
    const before = await offset();
    await drag();
    await expect.poll(offset).toBeLessThan(before - 20);
    await expect.poll(top).toBe(start);
    const b = (await map.boundingBox())!;
    const zoom = p.waitForRequest(
      (r) => /tile.openstreetmap.org\/1[45]\//.test(r.url()),
      { timeout: 5000 },
    );
    for (let i = 0; i < 8; i++)
      await session.send("Input.dispatchTouchEvent", {
        type: i ? "touchMove" : "touchStart",
        touchPoints: [-1, 1].map((side, id) => ({
          id,
          x: b.x + b.width / 2 + side * (30 + i * 7),
          y: b.y + b.height / 2,
        })),
      });
    await session.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await zoom;
    await expect(pane).not.toHaveClass(/leaflet-zoom-anim/);
    const collapsed = await offset();
    await p.getByLabel("展开地图").tap();
    await expect(map).toHaveCSS("touch-action", "none");
    // Wait for Leaflet to recenter after the full-screen ResizeObserver delivery.
    await expect.poll(offset).not.toBe(collapsed);
    const full = await offset();
    await drag();
    await expect.poll(offset).toBeLessThan(full - 20);
    await p.getByLabel("收起地图").tap();
    await expect(map).toHaveCSS("touch-action", "none");
  });
});

test("内嵌地图按屏幕调高，拖动两边、键盘调整、刷新和还原", async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 1500, height: 1000 });
  await p.emulateMedia({ colorScheme: "dark" });
  await insert(p, true);
  await saved(p);
  const surface = p.locator(".place-surface");
  const handle = (axis: string) =>
    p.getByRole("separator", { name: "调整地图" + axis });
  const h = handle("高度"),
    w = handle("宽度");
  const height = () => surface.evaluate((el) => el.clientHeight);
  const width = () => surface.evaluate((el) => el.clientWidth);
  const full = await width(),
    base = await height();
  expect(base).toBeGreaterThanOrEqual(460);
  async function drag(grip: typeof h, x: number, y: number) {
    await grip.scrollIntoViewIfNeeded();
    const box = (await grip.boundingBox())!;
    const a = box.x + box.width / 2,
      b = box.y + box.height / 2;
    await p.mouse.move(a, b);
    await p.mouse.down();
    await p.mouse.move(a + x, b + y, { steps: 8 });
    await p.mouse.up();
  }
  await drag(h, 0, 100);
  await expect.poll(height).toBeCloseTo(base + 100, 0);
  await drag(w, -120, 0);
  await expect.poll(width).toBeCloseTo(full - 120, 0);
  await w.hover();
  await p.screenshot({ path: test.info().outputPath("map-width.png") });
  await p.reload();
  await expect.poll(width).toBeCloseTo(full - 120, 0);
  await expect.poll(height).toBeCloseTo(base + 100, 0);
  await p.getByLabel("展开地图").click();
  await expect(h).toBeHidden();
  await expect.poll(width).toBeGreaterThan(full);
  await p.getByLabel("收起地图").click();
  await expect.poll(width).toBeCloseTo(full - 120, 0);
  await drag(w, 120, 0);
  await expect.poll(width).toBeCloseTo(full, 0);
  await h.press("ArrowUp");
  await expect.poll(height).toBeCloseTo(base + 68, 0);
  await h.hover();
  await p.screenshot({ path: test.info().outputPath("map-height.png") });
  await h.dblclick();
  await expect.poll(height).toBe(base);
  await p.setViewportSize({ width: 390, height: 810 });
  await expect(w).toBeHidden();
  expect(await width()).toBeLessThan(390);
});

test("绘制矩形、图层和节点，撤销重做与路线规划", async ({ page: p }) => {
  p.on("pageerror", (e) => console.log(e.message.slice(0, 180)));
  await p.setViewportSize({ width: 1650, height: 980 });
  await insert(p, true);
  const button = (name: string) => p.getByRole("button", { name, exact: true });
  const map = p.locator(".place-surface");
  const tap = async (x: number, y: number) => {
    await map.hover({ position: { x, y } });
    await map.click({ position: { x, y } });
  };
  await button("图层").click();
  await button("新建图层").click();
  await expect(p.getByLabel("图层名称")).toHaveValue("图层 1");
  await button("矩形").click();
  await tap(100, 120);
  await tap(250, 235);
  await commit(p);
  await expect(map.locator("path.leaflet-interactive")).toHaveCount(1);
  await button("撤销绘制").click();
  await expect(map.locator("path.leaflet-interactive")).toHaveCount(0);
  await button("重做绘制").click();
  await button("数据").click();
  await p.locator(".place-row button").first().click();
  await button("属性").click();
  await expect(p.locator(".geo-stack")).toContainText("m²");
  await button("编辑节点").click();
  await expect(map.locator(".marker-icon").first()).toBeVisible();
  await button("保存节点").click();
  await commit(p);
  await p.screenshot({ path: test.info().outputPath("shape.png") });
  let calls = 0;
  await p.route("https://valhalla1.openstreetmap.de/route", (r) => {
    calls++;
    return r.fulfill({
      json: {
        trip: {
          legs: [{ shape: "??AA" }],
          summary: { time: 360, length: 1.5 },
        },
      },
    });
  });
  await button("路线").click();
  await tap(70, 150);
  await tap(145, 172);
  expect(calls).toBe(0);
  await button("步行").click();
  await button("规划").click();
  await expect(p.locator(".geo-stack")).toContainText("1.50 km");
  await button("保存路线").click();
  await commit(p);
  await saved(p);
  await p.reload();
  await expect(p.locator(".place-row")).toHaveCount(2);
});

test("GeoJSON、KML 和 GPX 文件导入、导出，宽屏右侧面板及手机抽屉", async ({
  page: p,
}) => {
  await insert(p, true);
  const button = (name: string) => p.getByRole("button", { name, exact: true });
  for (const [ext, data] of [
    [
      "geojson",
      JSON.stringify({
        type: "Feature",
        properties: { name: "湖滨" },
        geometry: { type: "Point", coordinates: [120, 30] },
      }),
    ],
    [
      "gpx",
      '<gpx xmlns="http://www.topografix.com/GPX/1/1"><trk><name>沿湖</name><trkseg><trkpt lon="120" lat="30"><ele>22</ele></trkpt><trkpt lon="120.1" lat="30.1"/></trkseg></trk></gpx>',
    ],
    [
      "kml",
      '<kml xmlns="http://www.opengis.net/kml/2.2"><Placemark><name>西湖</name><Point><coordinates>120.1,30.1,11</coordinates></Point></Placemark></kml>',
    ],
  ]) {
    await p.getByLabel("导入地点文件").setInputFiles({
      name: "example." + ext,
      mimeType: "application/octet-stream",
      buffer: Buffer.from(data),
    });
    await button("确认导入").click();
  }
  await expect(p.locator(".place-row")).toHaveCount(3);
  await button("显示全部地点").click();
  await button("展开地图").click();
  await expect(
    p.locator(".place-surface path.leaflet-interactive").first(),
  ).toBeVisible();
  await p.screenshot({ path: test.info().outputPath("dock.png") });
  await expect(p.locator(".geo-divider")).toBeVisible();
  await expect
    .poll(() =>
      p
        .locator(".place-surface .leaflet-overlay-pane > svg")
        .first()
        .evaluate((el) => el.getBoundingClientRect().width),
    )
    .toBeGreaterThan(500);
  for (const f of ["GeoJSON", "GPX", "KML"]) {
    await p.locator(".geo-tools").getByText("导出").click();
    const file = p.waitForEvent("download");
    await p.getByRole("menuitem", { name: f }).click();
    const text = await (
      await import("node:fs/promises")
    ).readFile(await (await file).path(), "utf8");
    expect(text).toContain("沿湖");
  }
  await p.setViewportSize({ width: 390, height: 830 });
  await expect(p.locator(".geo-handle")).toBeVisible();
  await p.screenshot({ path: test.info().outputPath("drawer.png") });
  await button("收起地点列表").click();
  await p.locator(".geo-reopen").click();
  await expect(p.locator(".place-row")).toHaveCount(3);
});

test("折线和圆形可绘制，测距与取消不会写入地点", async ({ page: p }) => {
  await insert(p, true);
  const button = (name: string) => p.getByRole("button", { name, exact: true });
  const map = p.locator(".place-surface");
  const tap = async (x: number, y: number) => {
    await map.hover({ position: { x, y } });
    await map.click({ position: { x, y } });
  };
  for (const tool of ["折线", "圆形", "测距"]) {
    await button(tool).click();
    await tap(110, 130);
    await tap(200, 205);
    if (tool !== "圆形") await tap(200, 205);
    if (tool === "测距")
      await expect(p.locator(".geo-status")).toContainText("km");
    else await commit(p);
  }
  await button("区域").click();
  await tap(235, 126);
  await p.keyboard.press("Escape");
  await expect(p.locator(".place-row")).toHaveCount(2);
  await saved(p);
  await p.reload();
  await expect(map.locator(".geo-saved")).toHaveCount(2);
});
