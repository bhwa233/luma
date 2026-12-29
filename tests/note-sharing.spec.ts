import { test, expect } from "@playwright/test";
import { publicPage } from "../apps/worker/src/public-page";
import { noteEmbeds } from "../apps/worker/src/shared-note";
import type {
  Resource,
  SheetResource,
  TableView,
} from "../packages/contracts/src/index";

const view: TableView = {
  id: "default",
  title: "默认视图",
  sort: false,
  filter: "",
  hidden: ["phone"],
  columnGroups: [{ title: "内部", collapsed: true, fields: ["private"] }],
  conditions: [{ field: "phone", op: "is", value: "secret" }],
};
const table: SheetResource = {
  kind: "table",
  id: "tab",
  title: "群友推荐餐厅汇总",
  revision: 1,
  parent: null,
  fields: [
    { id: "name", title: "餐厅", type: "text" },
    { id: "city", title: "城市", type: "text" },
    { id: "address", title: "地址", type: "text" },
    { id: "phone", title: "私人电话", type: "text" },
    { id: "private", title: "内部备注", type: "text" },
  ],
  views: [view],
  rows: Array.from({ length: 463 }, (_, i) => ({
    id: "raw-id-" + i,
    cells: {
      name: i === 462 ? "隐藏餐厅" : "餐厅 " + (i + 1),
      city: i % 2 ? "杭州" : "上海",
      address: "示例街道 " + i + " 号",
      phone: i === 462 ? "no" : "secret",
      private: "hidden value",
    },
  })),
};
const note: Extract<Resource, { kind: "note" }> = {
  kind: "note",
  id: "note",
  title: "全国美食交流群友推荐餐厅地图",
  revision: 1,
  parent: null,
  doc: {
    type: "doc",
    content: [
      {
        type: "placeMap",
        attrs: {
          block_id: "m",
          title: "餐厅地图",
          places: Array.from({ length: 270 }, (_, i) => ({
            id: "p" + i,
            name: "示例餐厅",
            lat: [31, 30, 39, 22, 31.8][i % 5] + i / 4000,
            lng: [121, 120, 116, 113, 104][i % 5] + i / 3000,
            address: "",
            note: "",
          })),
        },
      },
      {
        type: "resourceEmbed",
        attrs: { block_id: "grid", target: "tab", view: "default" },
      },
      {
        type: "resourceEmbed",
        attrs: {
          block_id: "private",
          target: "tab",
          record: "raw-id-3",
          title: "私人记录",
        },
      },
    ],
  },
};
function pageBody(download = false) {
  const embeds = noteEmbeds(
    note.doc,
    { download },
    (id) => (id === "tab" ? table : undefined),
    () => [table],
  );
  return String(
    publicPage(note, false, new Map(embeds.maps), new Map(embeds.grids)),
  );
}

test("只发送当前视图投影，失效引用不回退到全表", () => {
  const html = pageBody();
  expect(html).toContain("462 条记录");
  expect(html).not.toMatch(
    /secret|私人电话|内部备注|私人记录|隐藏餐厅|hidden value|raw-id|私有引用/,
  );
  const doc = structuredClone(note.doc);
  const a = doc.content![1].attrs!;
  a.view = "missing";
  expect(
    noteEmbeds(
      doc,
      {},
      () => table,
      () => [table],
    ).grids,
  ).toHaveLength(0);
  a.view = "default";
  a.localView = {
    ...view,
    hidden: ["phone", "city"],
    conditions: [{ field: "city", op: "is", value: "杭州" }],
  };
  const result = noteEmbeds(
    doc,
    { grants: [{ key: "m", options: { show: false } }] },
    () => table,
    () => [table],
  );
  expect(result.maps).toHaveLength(0);
  expect(result.grids[0][1].rows).toHaveLength(231);
  expect(JSON.stringify(result)).not.toMatch(/城市|上海|杭州/);
  expect(
    noteEmbeds(
      doc,
      {},
      () => ({ ...table, deleted: true }),
      () => [],
    ).grids,
  ).toHaveLength(0);
});
test("分享笔记桌面分页、过滤、详情和手机列表，品牌不换行", async ({
  page: p,
}) => {
  await p.route("**/share-fixture", (r) =>
    r.fulfill({ contentType: "text/html", body: pageBody() }),
  );
  if (!process.env.LUMA_SHARE_DIR)
    await p.route("https://tile.openstreetmap.org/**", (r) => r.abort());
  await p.emulateMedia({ colorScheme: "dark" });
  await p.goto("/share-fixture");
  const grid = p.locator(".shared-grid");
  await expect(grid.locator("tbody tr")).toHaveCount(10);
  await expect(grid.getByLabel("下载 CSV")).toHaveCount(0);
  if (process.env.LUMA_SHARE_DIR) {
    await p.waitForLoadState("networkidle");
    await p.screenshot({
      path: process.env.LUMA_SHARE_DIR + "/Luma-share-desktop.png",
      fullPage: true,
    });
  }
  await grid.getByText("下一页").click();
  await expect(grid.locator("tbody tr").first()).toContainText("餐厅 11");
  await grid.getByLabel("筛选").click();
  await p.getByRole("button", { name: "城市", exact: true }).click();
  await p.getByRole("button", { name: "杭州", exact: true }).click();
  await p.keyboard.press("Escape");
  await expect(grid.getByRole("status")).toContainText("231");
  await p.reload();
  for (const width of [390, 360, 320]) {
    await p.setViewportSize({ width, height: 840 });
    await expect(grid.locator(".grid-mobile")).toBeVisible();
    if (width === 390 && process.env.LUMA_SHARE_DIR) {
      await p.waitForLoadState("networkidle");
      await p.evaluate(() => scrollTo(0, 0));
      await p.waitForTimeout(250);
      await p.screenshot({
        path: process.env.LUMA_SHARE_DIR + "/Luma-share-mobile.png",
        fullPage: true,
      });
    }
    expect(
      await p.locator("header b").evaluate((el) => el.clientHeight),
    ).toBeLessThan(30);
    expect(
      await p.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
  await grid.getByText(/加载更多/).click();
  await expect(grid.locator(".grid-mobile strong")).toHaveCount(30);
  await grid.getByLabel("搜索记录").fill("餐厅 462");
  await grid.getByText("餐厅 462", { exact: true }).last().click();
  await expect(p.getByRole("dialog")).toContainText("示例街道 461 号");
  const sheet = p.getByRole("dialog");
  await expect(sheet.getByRole("heading")).toHaveText("餐厅 462");
  expect(
    await sheet.evaluate((el) => el.getBoundingClientRect().bottom),
  ).toBeCloseTo(840, 0);
  if (process.env.LUMA_SHARE_DIR)
    await p.screenshot({
      path: process.env.LUMA_SHARE_DIR + "/luma-visitor-review.png",
    });
  await sheet.getByText("← 返回列表").click();
  await expect(sheet).toBeHidden();
  await expect(grid.getByLabel("搜索记录")).toHaveValue("餐厅 462");
});
for (const id of ["intro", "plan"])
  test("新版分享入口 " + id, async ({ page: p }) => {
    await p.emulateMedia({ colorScheme: "dark" });
    await p.addInitScript(() => {
      localStorage.setItem(
        "luma-profile",
        JSON.stringify({
          userId: "fixture",
          name: "Test",
          email: "test@example.org",
        }),
      );
      localStorage.cloud = "fixture";
    });
    await p.routeWebSocket("**/api/socket", () => {});
    const requests: string[] = [];
    await p.route("**/api/**", (r) => {
      const req = r.request();
      const path = new URL(req.url()).pathname;
      if (path.includes("/shares/") || path.endsWith("/share-inventory"))
        requests.push(path);
      if (path.endsWith("/directory")) {
        requests.push(req.postDataJSON().action);
        return r.fulfill({
          json: { links: [], legacy: [{ id, slug: "previous", mode: "read" }] },
        });
      }
      return r.fulfill({
        json: { seq: 1, latest: 1, events: [], assets: [], marks: [] },
      });
    });
    await p.goto("/#" + id);
    await p
      .locator(id === "intro" ? ".tiptap" : ".vgrid canvas")
      .first()
      .waitFor();
    await p.evaluate(
      () =>
        new Promise<void>((resolve, reject) => {
          const req = indexedDB.open("luma:personal:fixture");
          req.onsuccess = () => {
            const tx = req.result.transaction("control", "readwrite");
            tx.objectStore("control").put("1", "since");
            tx.oncomplete = () => {
              req.result.close();
              resolve();
            };
            tx.onabort = () => reject(tx.error);
          };
        }),
    );
    await p.reload();
    await p.getByRole("button", { name: "分享", exact: true }).click();
    const dialog = p.getByRole("dialog", { name: "分享", exact: true });
    await expect(dialog.getByText("尚未创建链接")).toBeVisible();
    await expect(dialog.locator("details")).toHaveCount(0);
    await expect(
      dialog.getByText(/原分享设置|协作与 API|previous/),
    ).toHaveCount(0);
    expect(requests).toEqual(["list_public_links"]);
    await dialog.getByText("新建链接").click();
    await expect(dialog.getByText("可编辑", { exact: true })).toBeVisible();
    await dialog.getByText("固定快照", { exact: true }).click();
    await expect(dialog.getByText("可编辑", { exact: true })).toHaveCount(0);
    if (process.env.LUMA_LINK_REVIEW)
      await dialog.screenshot({ path: "/tmp/single-" + id + ".png" });
  });

test("嵌入表格和筛选器使用原表颜色且不泄露未公开选项", async ({ page: p }) => {
  const source = structuredClone(table);
  source.fields![1] = {
    id: "city",
    title: "城市",
    type: "choice",
    options: ["未公开城市", "杭州", "上海"],
    colors: ["#ff1122", "#228844", "#bb4422"],
  };
  source.fields![2] = {
    id: "address",
    title: "分类",
    type: "multi",
    options: ["菜馆", "面食", "仅内部"],
    colors: ["#3344ee", "#339988", "#aa2233"],
  };
  for (const row of source.rows) row.cells.address = "菜馆，面食";
  source.rows.at(-1)!.cells.city = "未公开城市";
  const embeds = noteEmbeds(
    note.doc,
    {},
    () => source,
    () => [source],
  );
  const result = String(
    publicPage(note, false, new Map(embeds.maps), new Map(embeds.grids)),
  );
  expect(result).not.toMatch(/未公开城市|仅内部|#ff1122|#aa2233/);
  await p.route("**/color-share", (r) =>
    r.fulfill({ contentType: "text/html", body: result }),
  );
  await p.route("https://tile.openstreetmap.org/**", (r) => r.abort());
  await p.goto("/color-share");
  const grid = p.locator(".shared-grid");
  const first = grid.locator("tbody tr").first();
  await expect(first.locator(".pill")).toHaveText(["上海", "菜馆", "面食"]);
  await expect(first.locator(".pill").first()).toHaveCSS("--tint", "#bb4422");
  await grid.getByLabel("筛选").click();
  const opt = p.getByRole("button", { name: "杭州", exact: true });
  await expect(opt.locator(".pill")).toHaveCSS("--tint", "#228844");
  await opt.click();
  await p.keyboard.press("Escape");
  await expect(first.locator(".pill").first()).toHaveCSS("--tint", "#228844");
  await expect(grid.locator(".grid-tags .pill")).toHaveCSS("--tint", "#228844");
  await p.setViewportSize({ width: 390, height: 820 });
  await expect(grid.locator(".grid-mobile .pill").first()).toHaveCSS(
    "--tint",
    "#228844",
  );
  await grid.locator(".grid-mobile button").first().click();
  await expect(p.getByRole("dialog").locator(".pill").first()).toHaveCSS(
    "--tint",
    "#228844",
  );
});

test("联动只传投影序号，跨页定位、反向定位、筛选和手机详情", async ({
  page: p,
}) => {
  const source = structuredClone(table);
  source.fields!.push({ id: "loc", title: "定位", type: "location" });
  source.views!.push({
    ...view,
    id: "places",
    layout: "map",
    layoutField: "loc",
    map: { cluster: false },
  });
  for (const i of [0, 23, 462])
    source.rows[i].cells.loc = JSON.stringify({
      id: "secret-point",
      lat: 31,
      lng: 120 + i / 100,
      name: "店" + i,
    });
  const doc = structuredClone(note.doc);
  doc.content![0] = {
    type: "resourceEmbed",
    attrs: { block_id: "m", target: "tab", view: "places" },
  };
  const embeds = noteEmbeds(
    doc,
    {},
    () => source,
    () => [source],
  );
  expect(embeds.grids[0][1].link?.numbers?.slice(0, 3)).toEqual([1, 0, 0]);
  expect(JSON.stringify(embeds)).not.toMatch(
    /raw-id|secret|店462|hidden value/,
  );
  const html = String(
    publicPage(
      { ...note, doc },
      false,
      new Map(embeds.maps),
      new Map(embeds.grids),
    ),
  );
  await p.route("**/link-test", (r) =>
    r.fulfill({ contentType: "text/html", body: html }),
  );
  await p.route("https://tile.openstreetmap.org/**", (r) => r.abort());
  await p.goto("/link-test");
  const pin = p.getByRole("button", { name: "店23", exact: true });
  await pin.click();
  const match = p.locator("tbody tr[data-linked=true]");
  await expect(match).toContainText("餐厅 24");
  await expect(match.locator(".poi-id")).toHaveText("2");
  await p.getByText("上一页").click();
  await p.getByText("上一页").click();
  await p.locator("tbody tr").first().click();
  await expect(p.locator(".poi-detail")).toContainText("店0");
  await p.setViewportSize({ width: 390, height: 840 });
  await p.reload();
  await p.getByLabel("搜索记录").fill("餐厅 1");
  await pin.click();
  await p.getByText("记录已被筛选，显示记录").click();
  const mobile = p.locator(".grid-mobile [data-linked=true]");
  await expect(mobile).toContainText("餐厅 24");
  await expect(mobile).toBeInViewport();
  await mobile.getByLabel("记录详情 餐厅 24").click();
  await expect(p.getByRole("dialog")).toContainText("餐厅 24");
});
test("笔记内原表地图与表格双向定位，设置可关闭", async ({ page: p }) => {
  await p.route("https://tile.openstreetmap.org/**", (r) => r.abort());
  await p.goto("/#intro");
  await expect(p.locator(".tiptap").first()).toBeVisible();
  const source = structuredClone(table);
  source.fields!.push({ id: "loc", title: "定位", type: "location" });
  source.views!.push({
    ...view,
    id: "places",
    layout: "map",
    layoutField: "loc",
    map: { cluster: false },
  });
  source.rows = source.rows.slice(0, 35);
  for (const i of [0, 23])
    source.rows[i].cells.loc = JSON.stringify({
      id: "p" + i,
      lat: 31,
      lng: 120 + i / 100,
      name: "店" + i,
    });
  const doc = structuredClone(note.doc);
  doc.content!.pop();
  doc.content![0] = {
    type: "resourceEmbed",
    attrs: { block_id: "m", target: "tab", view: "places", title: "地图" },
  };
  await p.evaluate(
    async (data) =>
      new Promise<void>((resolve) => {
        const req = indexedDB.open("luma");
        req.onsuccess = () => {
          const db = req.result,
            tx = db.transaction("resources", "readwrite");
          for (const r of data) tx.objectStore("resources").put(r);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
        };
      }),
    [source, { ...note, doc }],
  );
  await p.goto("/#note");
  await p.reload();
  const pin = p.getByRole("button", { name: "店23", exact: true });
  await expect(p.getByText("POI", { exact: true })).toBeVisible();
  const surface = p.locator(".inline-grid-host .place-surface");
  const height = () => surface.evaluate((el) => el.clientHeight);
  const before = await height();
  await p.getByRole("separator", { name: "调整地图高度" }).press("ArrowDown");
  await expect.poll(height).toBe(before + 32);
  await p.getByRole("separator", { name: "调整地图宽度" }).press("ArrowLeft");
  await pin.click();
  const poi = p.getByRole("button", { name: "定位 POI 2", exact: true });
  await expect(poi).toBeVisible();
  await p.locator(".poi-detail").getByRole("button", { name: "关闭" }).click();
  await poi.click();
  await expect(p.locator(".poi-detail")).toContainText("店23");
  await p.getByLabel("页面设置", { exact: true }).click();
  await p.getByText("组件联动", { exact: true }).click();
  await p.getByRole("tab", { name: "自定义" }).click();
  await p.getByText(/新增规则/).click();
  await expect(p.getByText("双向联动")).toBeVisible();
  await p.screenshot({ path: test.info().outputPath("settings.png") });
  await p.getByRole("tab", { name: "不联动" }).click();
  await p
    .getByRole("dialog", { name: "组件联动设置" })
    .getByRole("button", { name: "保存", exact: true })
    .click();
  await p.keyboard.press("Escape");
  await expect(p.getByText("POI", { exact: true })).toHaveCount(0);
});

test("跨表字段匹配支持一对多，拒绝从隐藏列推断关系", () => {
  const other = { ...table, id: "second" };
  const doc = structuredClone(note.doc);
  doc.content![0] = {
    type: "resourceEmbed",
    attrs: { block_id: "first", target: "second", view: "default" },
  };
  const link = (field: string) =>
    noteEmbeds(
      doc,
      {},
      (id) => (id === "tab" ? table : other),
      () => [table, other],
      {
        mode: "custom",
        rules: [
          {
            source: "first",
            target: "grid",
            action: "filter",
            sourceField: field,
            targetField: field,
            scroll: false,
            both: false,
          },
        ],
      },
    ).grids;
  expect(link("phone")[0][1].link).toBeUndefined();
  const [from, to] = link("city");
  const edge = from[1].link!.edges[0];
  expect(edge.targets.filter((k) => k === edge.keys[0])).toHaveLength(231);
  expect(to[1].link?.edges).toEqual([]);
});
