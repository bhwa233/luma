import { emptyGrid } from "./empty-grid";
import { publicLinkHtml } from "../apps/worker/src/public-link-html";
import { test, expect } from "@playwright/test";
for (const [width, mode] of [
  [390, "edit"],
  [1320, "edit"],
  [1240, "full"],
  [1200, "read"],
  [393, "touch"],
] as const)
  test.describe(mode + width, () => {
    test.use({ hasTouch: mode === "touch" });
    test("实时共享表格 " + width, async ({ page: p }) => {
      await p.setViewportSize({ width, height: 820 });
      await p.emulateMedia({ colorScheme: width === 390 ? "dark" : "light" });
      const changes: any[] = [];
      const errors: string[] = [];
      p.on("pageerror", (e) => errors.push(e.message));
      const payload = {
        live: true,
        title: "题材清单",
        mode: mode === "touch" ? "edit" : mode,
        keyField: "label",
        revision: changes.length,
        fields: [
          { id: "label", title: "标签", type: "text" },
          { id: "alias", title: "昵称", type: "multi" },
          {
            id: "stocks",
            title: "股票",
            type: "multi",
            options: ["甲", "乙"],
          },
        ],
        rows: [
          {
            id: "one",
            cells: {
              label: mode === "read" ? "示例\t多行\n第二行" : "示例",
              alias: "示范",
              stocks: "甲，乙",
            },
          },
        ],
      };
      if (mode === "full" || mode === "read")
        payload.rows.push({
          id: "two",
          cells: { label: "第二条", alias: "", stocks: "" },
        });
      let reads = 0;
      await p.route("**/s/links/example", (r) =>
        r.fulfill({ contentType: "text/html", body: publicLinkHtml(payload) }),
      );
      await p.route("**/api/public/links/example", (r) => {
        if (r.request().method() === "POST") {
          changes.push(r.request().postDataJSON());
          return r.fulfill({ json: { revision: changes.length } });
        }
        reads++;
        return r.fulfill({ json: payload });
      });
      await p.goto("/s/links/example");
      await expect(p.locator(".page-table")).toBeVisible({ timeout: 16000 });
      expect(reads).toBe(0);
      expect(await p.locator('script[src="/share-links.js"]').count()).toBe(0);
      if (mode === "touch") {
        await p.getByText("新增行", { exact: true }).tap({ timeout: 16000 });
        await expect(p.getByRole("dialog")).toBeVisible();
        const input = p.getByRole("textbox", { name: "标签", exact: true });
        await input.fill("触屏记录");
        await input.blur();
        await expect.poll(() => changes.length).toBe(1);
        expect(changes[0].change.cells.label).toEqual("触屏记录");
        expect(errors).toEqual([]);
        return;
      }
      await expect(p.locator(".vgrid canvas").first()).toBeVisible({
        timeout: 16000,
      });
      expect(errors).toEqual([]);
      await expect(p.getByText("自动化", { exact: true })).toHaveCount(0);
      const viewTab = p.locator(".view-strip button").first();
      if (mode === "full") {
        await viewTab.click({ button: "right" });
        await expect(p.getByRole("menuitem", { name: "重命名" })).toBeVisible();
        await expect(p.getByRole("menuitem", { name: "删除视图" })).toHaveCount(
          0,
        );
        await expect(
          p.getByRole("menuitem", { name: "复制视图链接" }),
        ).toHaveCount(0);
        await p.keyboard.press("Escape");
      } else {
        await expect(viewTab).not.toHaveAttribute("aria-haspopup", "menu");
      }
      async function selectRows() {
        const box = (await p.locator(".vgrid canvas").first().boundingBox())!;
        await p.mouse.move(box.x + 50, box.y + 55);
        await p.mouse.down();
        await p.mouse.move(box.x + 70, box.y + 98, { steps: 10 });
        await p.mouse.up();
        await p.mouse.click(box.x + 60, box.y + 55, { button: "right" });
        return p.getByRole("menuitem", { name: "删除选中的 2 行" });
      }
      if (mode === "read") {
        await expect(await selectRows()).toBeDisabled();
        await p.keyboard.press("Escape");
        await p
          .context()
          .grantPermissions(["clipboard-read", "clipboard-write"]);
        await p
          .locator(".vgrid canvas")
          .first()
          .click({ position: { x: 64, y: 55 } });
        await p.keyboard.press("Control+c");
        await expect
          .poll(() => p.evaluate(() => navigator.clipboard.readText()))
          .toBe('"示例\t多行\n第二行"');
        await expect(p.getByLabel("导入导出")).toHaveCount(0);
        await expect(p.getByText("新增行", { exact: true })).toBeDisabled();
        await expect(p.getByLabel("新增字段")).toHaveCount(0);
        await expect(p.getByText("筛选", { exact: true })).toBeVisible();
        expect(changes).toEqual([]);
        return;
      }
      if (mode === "full") {
        const grid = p.locator(".vgrid canvas").first();
        const box = (await grid.boundingBox())!;
        await p.mouse.move(box.x + box.width * 0.5, box.y + 16);
        await p.mouse.down();
        await p.mouse.move(box.x + 42, box.y + 16, { steps: 15 });
        await p.mouse.up();
        await expect.poll(() => changes.length).toBe(1);
        expect(changes[0].change).toMatchObject({
          op: "view",
          order: ["alias", "label", "stocks"],
        });
        await grid.click({ position: { x: 40, y: 16 }, button: "right" });
        await expect(p.getByRole("menu", { name: "字段操作" })).toBeVisible();
        await expect(p.getByRole("menuitem", { name: "删除字段" })).toHaveCount(
          0,
        );
        await p.keyboard.press("Escape");
        await p.getByLabel("新增字段").click();
        await p.getByLabel("字段名称").fill("备注");
        await p.getByText("创建字段", { exact: true }).click();
        await expect.poll(() => changes.length).toBe(2);
        expect(changes[1].change).toMatchObject({ op: "field", title: "备注" });
        const remove = await selectRows();
        p.once("dialog", (d) => d.accept());
        await remove.click();
        await expect.poll(() => changes.length).toBe(3);
        expect(changes[2].change).toEqual({
          op: "batch",
          changes: [
            { op: "delete", row: "one" },
            { op: "delete", row: "two" },
          ],
        });
        expect(errors).toEqual([]);
        return;
      }
      await expect(p.getByLabel("新增字段")).toHaveCount(0);
      if (process.env.LIVE_SHOTS)
        await p.screenshot({ path: "/tmp/live-screen-" + width + ".png" });
      await p.getByRole("button", { name: "新增行", exact: true }).click();
      const input = p.getByRole("textbox", { name: "标签", exact: true });
      await input.fill("新题材");
      expect(changes).toHaveLength(0);
      await input.press("Enter");
      await expect.poll(() => changes.length).toBe(1);
      expect(changes[0].change.cells.label).toEqual("新题材");
      const canvas = p.locator(".vgrid canvas").first();
      const box = (await canvas.boundingBox())!;
      await canvas.click({ position: { x: box.width * 0.81, y: 56 } });
      const search = p.getByPlaceholder("查找或创建选项");
      await search.evaluate((input) => {
        const clipboardData = new DataTransfer();
        clipboardData.setData("text", "乙、甲、乙、丙");
        input.dispatchEvent(
          new ClipboardEvent("paste", {
            clipboardData,
            bubbles: true,
            cancelable: true,
          }),
        );
      });
      await p.getByLabel("移除 甲").press("ArrowLeft");
      if (process.env.LIVE_SHOTS)
        await p.screenshot({ path: "/tmp/live-picker-" + width + ".png" });
      await p.getByText("完成", { exact: true }).click();
      await expect.poll(() => changes.length).toBe(2);
      expect(changes[1].change.cells.stocks).toEqual("甲，乙，丙");
      expect(changes[1].expectedRevision).toBe(1);
      await p
        .locator(".canvas-sheet button")
        .filter({ hasText: /^1$/ })
        .first()
        .click();
      await p.getByText("打开详情", { exact: true }).click();
      await expect(p.getByRole("dialog")).toBeVisible();
      await expect(p.getByText("记录历史")).toHaveCount(0);
      expect(errors).toEqual([]);
    });
  });
test("配置整表协作和映射 API", async ({ page: p }) => {
  let config: any;
  await p.route("**/api/directory", (r) => {
    const input = r.request().postDataJSON();
    if (input.action === "set_live_table") config = input.config;
    return r.fulfill({
      json: {
        version: config ? 1 : 0,
        revision: 0,
        ...(config ? { slug: "visitor", reader: "readonly", config } : {}),
      },
    });
  });
  await p.goto("/#plan");
  await expect(p.locator(".vgrid canvas")).toBeVisible();
  await p.evaluate(async () => {
    document.body.replaceChildren();
    const mount = document.createElement("div");
    mount.style.cssText = "width:min(500px,100%);margin:4rem auto;";
    document.body.appendChild(mount);
    const mod = (path: string) => import(path);
    const loaded = (name: string) =>
      performance
        .getEntriesByType("resource")
        .find((e) => e.name.includes("/deps/" + name + ".js?"))!.name;
    const react = (await mod(loaded("react"))).default,
      dom = (await mod(loaded("react-dom_client"))).default;
    const { LiveSettings } = await mod("/src/LiveSettings.tsx");
    dom.createRoot(mount).render(
      react.createElement(LiveSettings, {
        table: {
          id: "t",
          revision: 0,
          fields: [
            { id: "label", type: "text", title: "标签" },
            { id: "stocks", type: "multi", title: "股票" },
            { id: "aliases", type: "multi", title: "别名" },
          ],
        },
        library: () => "股票库",
        synced: true,
      }),
    );
  });

  await p.getByText("实时表格 · 协作与 API").click();
  await p.getByLabel("独立只读 API").click();
  await p.getByText("映射", { exact: true }).click();
  await p.getByLabel("值字段", { exact: true }).click();
  await p.getByRole("option", { name: "股票" }).click();
  await p.getByLabel("别名字段", { exact: true }).click();
  // The closing value picker also has an alias option. Scope to the open menu.
  await p
    .locator('[data-slot="select-content"][data-open]')
    .getByRole("option", { name: "别名" })
    .click();
  await p.getByRole("button", { name: "保存", exact: true }).click();
  await expect(p.getByLabel("API 地址", { exact: true })).toHaveValue(
    /links\/readonly/,
  );
  expect(config).toEqual({
    mode: "edit",
    key: "label",
    aliases: "aliases",
    value: "stocks",
    api: "map",
  });
  if (process.env.LIVE_SHOTS)
    await p.screenshot({ path: "/tmp/live-settings-actual.png" });
});

test("分享首屏转义用户正文", () => {
  const title = "</script><img src=x>";
  const html = publicLinkHtml({ live: true, title });
  expect(html).not.toContain(title);
  expect(
    JSON.parse(html.split('type="application/json">')[1].split("</script>")[0])
      .title,
  ).toEqual(title);
});

for (const touch of [false, true]) {
  test.describe("分享直出 " + (touch ? "手机" : "桌面"), () => {
    test.use({
      hasTouch: touch,
      viewport: { width: touch ? 393 : 1320, height: 845 },
      colorScheme: "dark",
    });
    test("脚本到达之前可读，接管保留首行位置", async ({ page }) => {
      const payload = {
        live: true,
        title: "题材 <示例>",
        mode: "edit",
        revision: 1,
        primary: "label",
        fields: [
          { id: "label", title: "标签", type: "text" },
          { id: "due", title: "日期", type: "text" },
          { id: "status", title: "状态", type: "text" },
        ],
        views: [{ id: "first", title: "题材", filter: "公开", sort: true }],
        rows: [
          { id: "skip", cells: { label: "筛掉的记录", status: "隐藏" } },
          ...Array.from({ length: 25 }, (_, i) => ({
            id: String(i),
            cells: {
              label: "记录" + i + "<img src=x>",
              status: "公开",
              due: String(25 - i),
            },
          })),
        ],
      };
      let resume!: () => void;
      const gate = new Promise<void>((resolve) => {
        resume = resolve;
      });
      await page.route("**/s/links/preview", (r) =>
        r.fulfill({ contentType: "text/html", body: publicLinkHtml(payload) }),
      );
      await page.route("**/live-grid.js", async (r) => {
        await gate;
        await r.continue();
      });
      await page.goto("/s/links/preview", { waitUntil: "commit" });
      const preview = page.locator("#live-preview");
      const rows = preview.locator(
        touch ? ".lp-card" : ".lp-row:not(.lp-head)",
      );
      await expect(rows).toHaveCount(20);
      await expect(rows.first()).toBeVisible();
      await expect(rows.first()).toContainText("记录24<img src=x>");
      await expect(preview).not.toContainText("筛掉的记录");
      await expect(preview.locator("img")).toHaveCount(0);
      const start = (await rows.first().boundingBox())!;
      resume();
      const ready = page
        .locator(touch ? ".page-table .scroll button" : ".vgrid canvas")
        .first();
      await expect(ready).toBeVisible({ timeout: 16000 });
      await expect(preview).toHaveCount(0);
      const end = (await ready.boundingBox())!;
      expect(Math.abs(end.y + (touch ? 0 : 36) - start.y)).toBeLessThan(3);
    });
  });
}

test("共享列重排仅调整公开字段，校验权限、重复列与私有字段", async () => {
  const { applyLive, livePage } = await import("../apps/worker/src/live-table");
  const v = {
    id: "default",
    title: "视图",
    filter: "",
    sort: false,
    order: ["a", "private", "b"],
    highlights: [
      {
        mode: "scale" as const,
        target: "b",
        color: "#3399ff",
        conditions: [
          { field: "private", op: "filled" as const, value: "private" },
        ],
      },
    ],
    autoRowHeight: true,
    rowHeights: { private: 96, one: 104 },
    columnGroups: [
      { title: "private", fields: ["a", "private"], collapsed: false },
      { title: "公开", fields: ["b"], collapsed: false },
    ],
    rightFrozenColCount: 2,
  };
  const table: import("../packages/contracts/src").SheetResource = {
    kind: "table",
    id: "table",
    parent: null,
    title: "表格",
    revision: 0,
    fields: [
      { id: "a", title: "A", type: "text" },
      { id: "private", title: "隐藏", type: "attachment" },
      { id: "b", title: "B", type: "number" },
    ],
    views: [v],
    rows: [{ id: "one", cells: { a: "1" } }],
  };
  const config = { mode: "full", api: "off" } as const;
  const change = { ...v, op: "view" as const, order: ["b", "a"] };
  expect(() => applyLive(table, { ...config, mode: "edit" }, change)).toThrow();
  for (const order of [["a", "private"], ["a", "a"], ["b"]])
    expect(() => applyLive(table, config, { ...change, order })).toThrow();
  applyLive(table, config, change);
  expect(v.order).toEqual(["b", "private", "a"]);
  const data = livePage(table, config);
  expect(data.views![0].rowHeights).toEqual({ one: 104 });
  expect(data.views![0].autoRowHeight).toBe(true);
  expect(data.views![0].columnGroups).toEqual([v.columnGroups[1]]);
  expect(data.views![0].order).toEqual(["b", "a"]);
  expect(data.views![0].rightFrozenColCount).toBe(1);
  expect(JSON.stringify(data)).not.toContain("private");
});

test("可编辑分享页原生溢出提示和选区统计只读展示", async ({ page: p }) => {
  const text = "跨团队跟进采购进度及各项里程碑变更".repeat(4);
  const payload = {
    live: true,
    title: "项目清单",
    mode: "edit",
    keyField: "label",
    revision: 0,
    fields: [
      { id: "label", title: "任务", type: "text" },
      { id: "qty", title: "数量", type: "number" },
    ],
    rows: [
      { id: "one", cells: { label: text, qty: "0" } },
      { id: "two", cells: { label: "123", qty: "24" } },
    ],
  };
  await p.route("**/s/links/example", (r) =>
    r.fulfill({ contentType: "text/html", body: publicLinkHtml(payload) }),
  );
  const writes: string[] = [];
  await p.route("**/api/public/links/example", (r) => {
    if (r.request().method() === "POST") writes.push("POST");
    return r.fulfill({ json: payload });
  });
  await p.goto("/s/links/example");
  const grid = p.locator(".vgrid canvas").first();
  await expect(grid).toBeVisible({ timeout: 12000 });
  const box = (await grid.boundingBox())!;
  await p.mouse.move(box.x + box.width * 0.75, box.y + 56);
  await p.mouse.down();
  await p.mouse.move(box.x + box.width * 0.75, box.y + 98, { steps: 8 });
  await p.mouse.up();
  const summary = p.getByText(/计数 2\s+求和 24\s+平均值 12/);
  await expect(summary).toBeVisible();
  await grid.hover({ position: { x: 45, y: 55 } });
  await expect(
    p.locator(".vtable__bubble-tooltip-element--shown"),
  ).toContainText(text);
  const bubble = p.locator(".vtable__bubble-tooltip-element--shown");
  await expect(bubble).toHaveCSS("opacity", "1");
  await expect(bubble).toBeInViewport({ ratio: 1 });
  if (process.env.LIVE_SHOTS)
    await p.screenshot({ path: "/tmp/grid-summary.png" });
  await grid.click({ position: { x: 45, y: 98 } });
  await expect(summary).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("可编辑分享页横向滚动时右侧字段仍能命中原记录", async ({ page: p }) => {
  await p.setViewportSize({ width: 1080, height: 800 });
  const fields = Array.from({ length: 14 }, (_, i) => ({
    id: "f" + i,
    title: "字段" + i,
    type: "text",
  }));
  const payload = {
    live: true,
    title: "冻结测试",
    mode: "edit",
    revision: 0,
    fields,
    views: [
      {
        id: "default",
        title: "默认视图",
        sort: false,
        filter: "",
        frozen: 1,
        rightFrozenColCount: 1,
      },
    ],
    rows: [
      {
        id: "one",
        cells: Object.fromEntries(fields.map((f) => [f.id, f.title])),
      },
    ],
  };
  await p.route("**/s/links/example", (r) =>
    r.fulfill({ contentType: "text/html", body: publicLinkHtml(payload) }),
  );
  await p.route("**/api/public/links/example", (r) =>
    r.fulfill({ json: payload }),
  );
  await p.goto("/s/links/example");
  const grid = p.locator(".vgrid canvas").first();
  await expect(grid).toBeVisible({ timeout: 12000 });
  const b = (await grid.boundingBox())!;
  for (const dx of [0, 400]) {
    await grid.hover({ position: { x: 400, y: 56 } });
    if (dx) await p.mouse.wheel(dx, 0);
    await grid.dblclick({ position: { x: b.width - 75, y: 56 } });
    const input = p.getByRole("textbox", { name: "字段13", exact: true });
    await expect(input).toHaveValue("字段13");
    await input.press("Escape");
  }
});

test("可编辑分享页自适应行高和分组表头保留搜索定位与底栏", async ({
  page: p,
}) => {
  const payload = {
    live: true,
    title: "清单",
    mode: "edit",
    keyField: "a",
    revision: 0,
    fields: [
      { id: "a", title: "任务", type: "text" },
      { id: "b", title: "状态", type: "text" },
    ],
    views: [
      {
        id: "default",
        title: "视图",
        filter: "",
        sort: false,
        autoRowHeight: true,
        columnGroups: [{ title: "概览", fields: ["a", "b"], collapsed: false }],
      },
    ],
    rows: Array.from({ length: 48 }, (_, i) => ({
      id: "r" + i,
      cells: { a: i ? "任务" + i : "本季度交付计划".repeat(24), b: "未完成" },
    })),
  };
  await p.route("**/s/links/example", (r) =>
    r.fulfill({ contentType: "text/html", body: publicLinkHtml(payload) }),
  );
  await p.route("**/api/public/links/example", (r) =>
    r.fulfill({ json: payload }),
  );
  await p.goto("/s/links/example");
  const canvas = p.locator(".vgrid canvas").first();
  await expect(canvas).toBeVisible({ timeout: 12000 });
  const row = p.getByLabel("第 1 行操作");
  await expect
    .poll(async () => (await row.boundingBox())?.height)
    .toBeGreaterThan(60);
  await canvas.click({ position: { x: 80, y: 95 } });
  await p.keyboard.press("Control+f");
  await expect(p.getByLabel("查找表格", { exact: true })).toBeFocused();
  await p.getByLabel("查找表格", { exact: true }).fill("任务47");
  await expect(p.getByRole("search")).toContainText("1/1");
  await expect(p.getByLabel("第 48 行操作")).toBeInViewport();
  await expect(p.locator(".grid-summary")).toBeInViewport();
});
for (const mode of ["edit", "read"])
  test("分享页手动行高只读与长文本编辑 " + mode, async ({ page: p }) => {
    const payload = {
      live: true,
      title: "清单",
      mode,
      keyField: "a",
      revision: 0,
      fields: [{ id: "a", title: "正文", type: "text", multiline: true }],
      views: [
        {
          id: "default",
          title: "默认",
          filter: "",
          sort: false,
          rowHeights: { r1: 92 },
        },
      ],
      rows: [
        { id: "r1", cells: { a: "第一行" } },
        { id: "r2", cells: { a: "第二行" } },
      ],
    };
    const changes: any[] = [];
    await p.route("**/s/links/example", (r) =>
      r.fulfill({ contentType: "text/html", body: publicLinkHtml(payload) }),
    );
    await p.route("**/api/public/links/example", (r) => {
      if (r.request().method() === "POST") {
        changes.push(r.request().postDataJSON().change);
        return r.fulfill({ json: { revision: changes.length } });
      }
      return r.fulfill({ json: payload });
    });
    await p.goto("/s/links/example");
    const canvas = p.locator(".vgrid canvas").first();
    await expect(canvas).toBeVisible({ timeout: 16000 });
    const row = p.getByLabel("第 1 行操作");
    await expect.poll(async () => (await row.boundingBox())?.height).toBe(92);
    const box = (await canvas.boundingBox())!;
    await p.mouse.move(box.x + 65, box.y + 127);
    await p.mouse.down();
    await p.mouse.move(box.x + 65, box.y + 168, { steps: 8 });
    await p.mouse.up();
    expect((await row.boundingBox())?.height).toBe(92);
    await canvas.dblclick({ position: { x: 60, y: 80 } });
    const field = p.locator(".vgrid textarea");
    if (mode === "read") {
      await expect(field).toHaveCount(0);
      expect(changes).toEqual([]);
      return;
    }
    await field.fill("正文一\n正文二");
    await field.press("Enter");
    await expect.poll(() => changes.length).toBe(1);
    expect(changes[0].cells.a).toBe("正文一\n正文二");
  });

test("分享表格按数字步长填充只发送一次批量请求", async ({ page: p }) => {
  const payload = {
    live: true,
    title: "清单",
    mode: "edit",
    keyField: "b",
    revision: 0,
    fields: [
      { id: "a", title: "数量", type: "number" },
      { id: "b", title: "任务", type: "text" },
    ],
    rows: ["2", "5", "", ""].map((a, i) => ({
      id: "r" + i,
      cells: { a, b: "任务" },
    })),
  };
  const changes: any[] = [];
  await p.route("**/s/links/example", (r) =>
    r.fulfill({ contentType: "text/html", body: publicLinkHtml(payload) }),
  );
  await p.route("**/api/public/links/example", (r) => {
    if (r.request().method() === "POST") {
      changes.push(r.request().postDataJSON().change);
      return r.fulfill({ json: { revision: changes.length } });
    }
    return r.fulfill({ json: payload });
  });
  await p.goto("/s/links/example");
  const canvas = p.locator(".vgrid canvas").first();
  await expect(canvas).toBeVisible({ timeout: 16000 });
  const box = (await canvas.boundingBox())!;
  await p.mouse.move(box.x + 50, box.y + 54);
  await p.mouse.down();
  await p.mouse.move(box.x + 60, box.y + 98, { steps: 9 });
  await p.mouse.up();
  await expect(p.getByText(/计数 2\s+求和 7/)).toBeVisible();
  const current = (await canvas.boundingBox())!;
  const second = (await p.getByLabel("第 2 行操作").boundingBox())!;
  const fourth = (await p.getByLabel("第 4 行操作").boundingBox())!;
  const x = current.x + Math.round(current.width / 2) - 5;
  await p.mouse.move(x, second.y + second.height - 5);
  await p.mouse.down();
  await p.mouse.move(x, fourth.y + fourth.height / 2, { steps: 12 });
  await p.mouse.up();
  await p.getByRole("menuitem", { name: "填充序列" }).click({ timeout: 4000 });
  await expect.poll(() => changes.length).toBe(1);
  expect(changes).toEqual([
    {
      op: "batch",
      changes: [
        { op: "save", row: "r2", cells: { a: "8" } },
        { op: "save", row: "r3", cells: { a: "11" } },
      ],
    },
  ]);
});
test("可编辑分享页空表引导", async ({ page: p }) => {
  const payload = {
    live: true,
    title: "项目清单",
    mode: "edit",
    keyField: "label",
    revision: 0,
    fields: [{ id: "label", title: "任务", type: "text" }],
    rows: [],
  };
  await p.route("**/s/links/example", (r) =>
    r.fulfill({ contentType: "text/html", body: publicLinkHtml(payload) }),
  );
  await p.route("**/api/public/links/example", (r) =>
    r.fulfill({ json: payload }),
  );
  await p.goto("/s/links/example");
  await expect(p.locator(".vgrid canvas")).toBeVisible();
  await emptyGrid(p);
  await p.evaluate(() => (document.documentElement.dataset.theme = "dark"));
  await expect
    .poll(() =>
      p
        .locator(".vgrid canvas")
        .evaluate(
          (el: HTMLCanvasElement) =>
            el.getContext("2d")!.getImageData(16, 58, 1, 1).data[0],
        ),
    )
    .toBeLessThan(65);
  await emptyGrid(p);
});

test("多选标签按文字宽度横排，窄列自动换行", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  const options = ["中科曙光", "TSLA", "01810", "飞龙股份"];
  const view = {
    id: "default",
    title: "默认视图",
    sort: false,
    filter: "",
    widths: { label: 150, stocks: 340 },
    autoRowHeight: true,
  };
  await page.route("**/s/links/stocks", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: publicLinkHtml({
        live: true,
        title: "题材清单",
        mode: "edit",
        keyField: "label",
        revision: 0,
        fields: [
          { id: "label", title: "标签", type: "text" },
          {
            id: "stocks",
            title: "股票",
            type: "multi",
            options,
            colors: ["#ff0000", "#0099ff", "#00cc66", "#ff9900"],
          },
        ],
        views: [view],
        rows: [
          { id: "one", cells: { label: "示例", stocks: options.join("，") } },
        ],
      }),
    }),
  );
  await page.goto("/s/links/stocks");
  const canvas = page.locator(".vgrid canvas").first();
  await expect(canvas).toBeVisible();
  // Sample the solid strip above the glyphs. A visible chip needs a full
  // panel and a gap before the next one, not just a sliver of its color.
  const panels = (y: number) =>
    canvas.evaluate((node: HTMLCanvasElement, y) => {
      const scale = node.width / node.clientWidth;
      const data = node
        .getContext("2d")!
        .getImageData(0, Math.round(y * scale), node.width, 1).data;
      let count = 0,
        run = 0;
      for (let i = 0; i < data.length; i += 4) {
        const [r, g, b] = data.subarray(i, i + 3);
        if (Math.max(r, g, b) - Math.min(r, g, b) > 40) run++;
        else {
          if (run >= 35 * scale) count++;
          run = 0;
        }
      }
      return count;
    }, y);
  await expect.poll(() => panels(49)).toBe(4);
  view.widths.stocks = 145;
  await page.reload();
  await expect.poll(() => panels(49)).toBe(2);
  await expect.poll(() => panels(73)).toBe(2);
});
