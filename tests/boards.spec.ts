import { test, expect } from "@playwright/test";
import {
  boardRows,
  publicBoard,
  boardSchema,
  type Resource,
} from "../packages/contracts/src/index";
test("跨表状态、字段投影与公开范围", () => {
  const table: Resource = {
    kind: "table",
    id: "t",
    title: "私人表",
    revision: 1,
    parent: null,
    fields: [
      { id: "title", type: "text", title: "项目" },
      { id: "check", type: "check", title: "完成" },
    ],
    rows: [{ id: "a", cells: { title: "项目A", check: "1", secret: "私密" } }],
  };
  const board = boardSchema.parse({
    tiles: ["recent", "tasks", "list", "inbox", "favorites"].map((type, i) => ({
      id: String(i),
      type,
      title: type,
      w: 6,
      h: 3,
    })),
    sources: [
      { table: "t", status: "check", title: "title" },
      { table: "u", title: "title" },
    ],
  });
  const data = boardRows(
    publicBoard(board),
    [table, { ...table, id: "u" }],
    true,
  );
  expect(data.length).toBe(2);
  expect(
    JSON.stringify(
      boardRows(
        publicBoard({ ...board, excluded: ["title", "status"] }),
        [table],
        true,
      ),
    ),
  ).not.toContain("项目A");
  expect(data[0].done).toBe(true);
  expect(publicBoard(board).tiles.map((t) => t.type)).toEqual(["list"]);
  expect(JSON.stringify(data)).not.toMatch(/私人表|私密/);
});
test("个人首页任务写回、创建工作台与保存布局", async ({ page: p }) => {
  test.setTimeout(35000);
  await p.route("https://tile.openstreetmap.org/**", (r) => r.abort());
  await p.goto("/");
  const btn = (name: string) => p.getByRole("button", { name, exact: true });
  await btn("工作台").click();
  await expect(p.locator(".wb-tile")).toHaveCount(9);
  const task = p.locator(".wb input[type=checkbox]").first();
  await expect(task).toBeChecked();
  await task.click();
  await expect(task).not.toBeChecked();
  await btn("编辑布局").click();
  await btn("＋ 添加组件").click();
  await btn("文本").click();
  await p.getByLabel("组件标题").fill("本周计划");
  await p.getByPlaceholder("正文", { exact: true }).fill("整理旅行攻略");
  await btn("添加到工作台").click();
  await btn("完成").click();
  await expect(p.getByLabel("标题", { exact: true })).toHaveValue("我的首页");
  await expect(p.getByText("整理旅行攻略", { exact: true })).toBeVisible();
  await p.reload();
  await expect(p.getByText("整理旅行攻略", { exact: true })).toBeVisible();
  await expect(task).not.toBeChecked();
  await btn("编辑布局").click();
  await btn("数据源").click();
  await expect(p.getByText("合并预览")).toBeVisible();
  await btn("保存设置").click();
  await btn("完成").click();
  await btn("访客预览").click();
  await expect(p.locator(".wb-head").getByText("最近访问")).toHaveCount(0);
  await btn("退出预览").click();
  await btn("＋ 新建工作台").click();
  await btn("美食地图").click();
  await expect(p.locator(".wb .leaflet-container")).toBeVisible();
  await p.setViewportSize({ width: 390, height: 800 });
  await expect
    .poll(() =>
      p.locator(".wb").evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    )
    .toBe(true);
});
test("工作台 AI 只追加草稿，撤销后不持久化", async ({ page: p }) => {
  await p.route("**/api/ai/settings", (r) =>
    r.fulfill({ json: { provider: "mock", model: "demo" } }),
  );
  await p.route("**/api/ai/chat", (r) =>
    r.fulfill({
      contentType: "text/event-stream",
      body:
        "data: " +
        JSON.stringify({
          text: JSON.stringify([
            { type: "rank", title: "城市排行榜", w: 6, h: 5 },
          ]),
        }) +
        '\n\ndata: {"done":true}\n\n',
    }),
  );
  await p.goto("/#/desk");
  const b = (name: string) => p.getByRole("button", { name, exact: true });
  await b("编辑布局").click();
  await b("✦ AI 添加组件").click();
  await p.getByPlaceholder("例如，加一张全宽地图和城市排行榜").fill("城市排名");
  await b("生成草稿").click();
  await b("确认发送").click();
  await expect(p.locator(".wb-head").getByText(/城市排行榜/)).toBeVisible();
  await p.locator(".wb-top").getByText("撤销").click();
  await expect(p.locator(".wb-head").getByText(/城市排行榜/)).toHaveCount(0);
});
test("餐厅地图导入转表后在工作台筛选、定位并隐藏备注", async ({ page: p }) => {
  test.setTimeout(35000);

  const b = (name: string) => p.getByRole("button", { name, exact: true });
  await p.route("https://tile.openstreetmap.org/**", (r) => r.abort());
  await p.goto("/");
  await b("新建").click();
  await p.locator(".tiptap").click();
  await p.keyboard.type("/map");
  await p.getByRole("option", { name: "地图" }).click();
  await p.getByLabel("导入地点文件").setInputFiles({
    name: "test.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "名称,纬度,经度,分类,备注\n小馆,31.1,121.3,本帮菜,仅我可见\n茶馆,30.2,120.3,茶饮,示例",
    ),
  });
  await b("确认导入").click();
  await p.getByRole("button", { name: "地图操作" }).click();
  await p.getByRole("menuitem", { name: "转为多维表格" }).click();
  await p.getByRole("button", { name: "确认转换" }).click();
  await p.locator(".inline-grid-host .place-card").waitFor();
  await b("工作台").click();
  await b("＋ 新建工作台").click();
  await b("美食地图").click();
  await b("编辑布局").click();
  await b("数据源").click();
  await p.getByRole("dialog").getByRole("checkbox").last().check();
  await b("保存设置").click();
  await b("完成").click();
  await b("访客预览").click();
  await expect(p.locator(".wb-num").first()).toHaveText("2");
  const mapFilter = p.locator(".published-map .wb-picker");
  await mapFilter.click();
  await p.getByRole("option", { name: "茶饮", exact: true }).click();
  await expect(p.locator(".place-row")).toHaveCount(1);
  await mapFilter.click();
  await p.getByRole("option", { name: "全部分类" }).click();
  await expect(p.locator(".wb-options:visible")).toHaveCount(0);
  await p.getByLabel("分类", { exact: true }).first().click();
  await p
    .locator(".wb-options[data-open]")
    .getByRole("option", { name: "茶饮", exact: true })
    .click();
  await expect(p.locator(".wb-num").first()).toHaveText("1");
  await p.locator(".wb-link").getByText("茶馆").click();
  await expect(p.locator(".public-poi")).toContainText("茶馆");
  await expect(p.locator(".public-poi")).not.toContainText("示例");
  await b("地点列表").click();
  await expect(p.locator(".place-stage")).toBeHidden();
  await p.locator(".place-row").first().click();
  await expect(p.locator(".place-stage")).toBeVisible();
});

test("工作台深色启动菜单支持键盘，卡片操作使用菜单", async ({ page: p }) => {
  await p.emulateMedia({ colorScheme: "dark" });
  await p.goto("/#/desk");
  const startup = p.getByLabel("启动页面", { exact: true });
  await startup.click();
  await expect(
    p.getByRole("option", { name: "恢复上次页面" }).locator("svg"),
  ).toBeVisible();
  await p.keyboard.press("ArrowDown");
  await p.keyboard.press("Enter");
  await expect(startup).toContainText("启动 · 默认首页");
  await p.reload();
  await expect(startup).toContainText("启动 · 默认首页");
  await p.getByRole("button", { name: "编辑布局" }).click();
  await p.getByLabel("操作 今日待办").click();
  await p.getByRole("menuitem", { name: "复制" }).click();
  await expect(p.locator(".wb-tile")).toHaveCount(10);
  await p.locator(".wb-head").first().getByText("设置").click();
  const method = p.getByLabel("统计方式", { exact: true });
  await method.click();
  await expect(p.getByLabel("搜索 统计方式")).toBeFocused();
  await p.keyboard.press("Escape");
  await expect(p.locator(".wb-dialog")).toBeVisible();
  await expect(p.locator(".wb-options:visible")).toHaveCount(0);
});
test("独立分享页的长筛选列表可以搜索、键盘选择和清除", async ({ page: p }) => {
  const data = {
    title: "访客",
    board: { tiles: [{ id: "a", type: "filter", title: "筛选", w: 12, h: 3 }] },
    rows: Array.from({ length: 30 }, (_, i) => ({ category: "类型" + i })),
  };
  await p.route("**/public-board-test", (r) =>
    r.fulfill({
      contentType: "text/html",
      body:
        '<!doctype html><meta charset="UTF-8"><link rel="stylesheet" href="/share-board.css"><main id="board"></main><script type="application/json" id="payload">' +
        JSON.stringify(data) +
        '</script><script src="/share-board.js"></script>',
    }),
  );
  await p.goto("/public-board-test");
  const trigger = p.locator(".wb-picker").first();
  await trigger.click();
  const input = p.getByLabel("搜索 分类", { exact: true });
  await expect(p.locator(".wb-options .luma-thumb")).toBeAttached();
  await input.fill("类型28");
  await expect(p.getByRole("option")).toHaveCount(1);
  await input.press("ArrowDown");
  await input.press("Enter");
  await expect(trigger).toContainText("类型28");
  await trigger.click();
  await p.getByRole("option", { name: "分类 · 全部" }).click();
  await expect(trigger).toContainText("全部");
});
