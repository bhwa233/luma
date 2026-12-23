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
  await p.getByText("添加地点", { exact: true }).click();
  await expect(p.getByLabel("地址", { exact: true })).toHaveValue("杭州");
  await p.getByLabel("地点备注").fill("上午九点集合");
  await commit(p);
  await saved(p);
  await p.reload();
  await expect(p.locator(".place-row")).toContainText("上午九点集合");
  await expect(p.locator(".luma-pin")).toBeInViewport();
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
  await p.getByRole("button", { name: "标点", exact: true }).click();
  await p.locator(".place-surface").click({ position: { x: 285, y: 130 } });
  await p.getByLabel("地点名称", { exact: true }).fill("手动点");
  await commit(p);
  await saved(p);
  const target = p.getByLabel("在 Google 地图打开 手动点");
  const before = await target.getAttribute("href");
  await p.getByRole("button", { name: "标点", exact: true }).click();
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
  await p.getByText("添加地点", { exact: true }).click();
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
  await p.getByText("添加地点", { exact: true }).click();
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
  for (const name of ["标点", "取消"]) {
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
  expect((await sharedMaps(note, undefined, load)).size).toBe(0);
  const policy = JSON.parse(
    await grantMaps(note, { m: { show: false } }, load),
  );
  expect((await sharedMaps(note, policy, load)).size).toBe(0);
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
  const data = (await sharedMaps(table, scope, load)).get("map")!;
  expect(data.places[0]).toMatchObject({
    name: "#1",
    note: "",
    address: "",
    category: "饭店",
  });
  expect(JSON.stringify(data)).not.toContain("POI ");
  table.fields!.push({ id: "secret", type: "text", title: "Private" });
  view.map!.details = ["secret"];
  expect((await sharedMaps(table, scope, load)).size).toBe(0);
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
  p.once("dialog", (d) => d.accept());
  await p.getByText("转为多维表格").click();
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
  p.once("dialog", (d) => d.accept());
  await p.getByText("转为多维表格").click();
  await p.getByLabel("打开原表").click();
  await p.getByRole("button", { name: "新建视图", exact: true }).click();
  await p.getByLabel("视图名称").fill("周末去处");
  await p.getByLabel("视图布局").click();
  await p.getByRole("option", { name: "地图", exact: true }).click();
  await p.getByText("创建视图", { exact: true }).click();
  await p.getByText("地图设置", { exact: true }).click();
  await p.getByLabel("标记名称").selectOption("name");
  await p.getByLabel("分类颜色").selectOption("category");
  await p.getByRole("combobox", { name: "图标" }).selectOption("star");
  await p.getByText("设为默认范围").click();
  const q = p.getByLabel("地点名称或坐标");
  await q.fill("30.4,120.2");
  await q.press("Enter");
  await p.getByText("添加地点", { exact: true }).click();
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
