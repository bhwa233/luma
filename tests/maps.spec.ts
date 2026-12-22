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
