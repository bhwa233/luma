import { pickOption } from "./pick-option";
import { test, expect, type Page } from "@playwright/test";
import {
  aggregateChart,
  dateBucket,
  filterChartRows,
  type Chart,
} from "../packages/contracts/src/charts";
test("跨年周、季度、空值、负数、去重与加权合计", () => {
  expect(dateBucket("2026-01-01", "week")).toBe("2025-12-29");
  expect(dateBucket("2026-11-30", "quarter")).toBe("2026 Q4");
  const chart: Chart = {
    id: "a",
    title: "A",
    group: "day",
    bucket: "month",
    split: "team",
    value: "n",
    type: "pivot",
    aggregate: "average",
  };
  const rows = ["-3", "0", "9", ""].map((n, i) => ({
    id: "r" + i,
    cells: {
      day: i < 2 ? "2025-03-03" : "2025-04-01",
      team: i % 2 ? "A" : "B",
      n,
    },
  }));
  const result = aggregateChart(rows, chart);
  expect(result.total).toBe(2);
  expect(result.data.map((d) => d.value)).toEqual([-1.5, 9]);
  expect(result.data[1].series[1].value).toBeNull();
  expect(
    aggregateChart(rows, { ...chart, aggregate: "distinct", value: "team" })
      .total,
  ).toBe(2);
  expect(
    filterChartRows(rows, [
      { field: "day", bucket: "month", label: "2025-03" },
      { field: "team", label: "B" },
    ]).map((r) => r.id),
  ).toEqual(["r0"]);
});
async function create(p: Page, name: string) {
  await p.goto("/#plan");
  await p.getByRole("button", { name: "新建视图", exact: true }).click();
  await p.getByLabel("视图名称").fill("交付进展");
  await p.getByLabel("视图布局").click();
  await p.getByRole("option", { name, exact: true }).click();
  await p.getByText("创建视图", { exact: true }).click();
  await expect(p.locator("article").first()).toBeVisible();
}
test("仪表盘联动、下钻与正文嵌入", async ({ page: p }) => {
  await p.emulateMedia({ colorScheme: "dark" });
  await create(p, "仪表盘");
  const metric = p.getByRole("article", { name: /指标卡/ });
  await expect(metric).toContainText("8");
  await p.getByRole("button", { name: "已完成 · 3" }).click();
  await p.getByText("联动筛选").click();
  await expect(metric).toContainText("3");
  await metric.getByRole("button", { name: "3", exact: true }).click();
  await p.getByRole("dialog").getByText("完成多维表视图切换交互").click();
  await expect(p.locator(".mobile-detail")).toBeVisible();
  await p.keyboard.press("Escape");
  await p.getByText("清除联动").click();
  await expect(metric).toContainText("8");
  await p.getByText("添加图表").click();
  await pickOption(p.getByLabel("图表类型"), "pivot");
  await pickOption(p.getByLabel("列字段"), "priority");
  await p.getByText("保存图表").click();
  const canvas = p.locator("article[data-chart=pivot] canvas").first();
  await canvas.click({ position: { x: 168, y: 54 } });
  await expect(p.getByRole("dialog").getByRole("heading")).toContainText(
    "待处理 · P0 · 1",
  );
  await p.keyboard.press("Escape");
  const firstTotal = p
    .locator("article table tbody tr")
    .first()
    .getByRole("button")
    .last();
  await firstTotal.focus();
  await p.keyboard.press("Enter");
  await expect(p.getByRole("dialog").getByRole("heading")).toContainText(
    "待处理 · 3",
  );
  await p.keyboard.press("Escape");
  await expect(p.locator("article table")).toContainText("P0");
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
  await p.reload();
  await expect(p.locator("article table")).toContainText("P0");
  await p.getByRole("button", { name: "新建", exact: true }).click();
  await p.locator(".tiptap").click();
  await p.keyboard.insertText("/多维表格");
  await p.keyboard.press("Enter");
  const dialog = p.getByRole("dialog");
  await dialog.getByLabel("搜索多维表格").fill("迭代");
  await dialog.getByLabel("选择视图或记录 · 迭代计划").click();
  await dialog.getByText("交付进展", { exact: true }).click();
  await expect(
    p.locator(".inline-grid-host article canvas").first(),
  ).toBeVisible();
  await expect(p.locator(".inline-grid-host article table")).toContainText(
    "P0",
  );
});
test("切换十种图表与日期粒度", async ({ page: p }) => {
  await create(p, "图表");
  for (const [type, selector] of Object.entries({
    column: "svg rect",
    line: "svg polyline",
    area: "svg polygon",
    pie: "svg circle",
    donut: "svg circle",
    pivot: "canvas",
    pivotChart: "canvas",
    rank: "button",
    bar: "button",
    metric: "button",
  })) {
    await p.getByText("图表设置", { exact: true }).click();
    await pickOption(p.getByLabel("图表类型"), type);
    if (type === "column") {
      await pickOption(p.getByLabel("分组字段"), "due");
      await pickOption(p.getByLabel("日期粒度"), "month");
      await expect
        .poll(() =>
          p
            .locator(".chart-preview svg.plot-series")
            .evaluate((el) => el.getBoundingClientRect().height),
        )
        .toBeGreaterThan(150);
    }
    await p.getByText("保存图表").click();
    await expect(p.locator("article " + selector).first()).toBeVisible();
    if (type === "column")
      await expect(p.getByRole("button", { name: /2025-05/ })).toBeVisible();
  }
});
test("透视表双向翻页保留全局去重合计与同名分组下钻", async ({ page: p }) => {
  await p.addInitScript(() => {
    const draw = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (text, ...args) {
      if (this.canvas.closest("article[data-chart=pivot]")) {
        if (text === "__proto__" || text === "C12")
          this.canvas.dataset.lastColumn = text;
      }
      return draw.call(this, text, ...args);
    };
  });
  await p.goto("/#plan");
  await p.getByLabel("导入导出").click();
  const lines = Array.from(
    { length: 60 },
    (_, i) => "北京" + i + ",C" + (i % 20) + ",A",
  );
  lines.push("合计,__proto__,B", "合计,__proto__,B");
  await p.getByLabel("导入预览").setInputFiles({
    name: "分组.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("项目,渠道,客户\n" + lines.join("\n")),
  });
  await p.getByRole("button", { name: "导入 · 62 条记录" }).click();
  await expect(p.getByLabel("标题", { exact: true })).toHaveValue("分组");
  await p.getByRole("button", { name: "新建视图", exact: true }).click();
  await p.getByLabel("视图名称").fill("客户分析");
  await p.getByLabel("视图布局").click();
  await p.getByRole("option", { name: "图表", exact: true }).click();
  await p.getByText("创建视图", { exact: true }).click();
  await p.getByText("图表设置", { exact: true }).click();
  await pickOption(p.getByLabel("图表类型"), "pivot");
  async function field(name: string, title: string) {
    await p.getByLabel(name).click();
    await p.getByRole("option", { name: title, exact: true }).click();
  }
  await p.locator(".chart-preview canvas").first().waitFor();
  await field("列字段", "渠道");
  await pickOption(p.getByLabel("聚合方式"), "distinct");
  await field("指标字段", "客户");
  await p.getByText("保存图表").click();
  const a = p.locator("article[data-chart=pivot]");
  await expect(a.locator("tr").last().locator("td").last()).toHaveText("2");
  await p.setViewportSize({ width: 375, height: 820 });
  const canvas = a.locator("canvas").first();
  await canvas.hover();
  await canvas.evaluate((el) => el.removeAttribute("data-last-column"));
  await p.mouse.wheel(850, 0);
  await expect(canvas).toHaveAttribute("data-last-column", "C12");
  await expect
    .poll(() => canvas.evaluate((el) => el.getBoundingClientRect().width))
    .toBeLessThan(375);
  await a.getByText("›", { exact: true }).first().click();
  await a.getByText("›", { exact: true }).last().click();

  await expect(canvas).toHaveAttribute("data-last-column", "__proto__");
  await expect(a.locator("th").nth(1)).toHaveText("__proto__");
  await expect(a.locator("tr").last().locator("td").last()).toHaveText("2");
  await expect
    .poll(() => a.evaluate((el) => el.scrollWidth - el.clientWidth))
    .toBeLessThanOrEqual(1);
  await a
    .locator("canvas")
    .first()
    .click({ position: { x: 166, y: 54 } });
  await expect(p.getByRole("dialog").getByRole("heading")).toContainText(
    "合计 · __proto__ · 2",
  );
});
test("原生透视图联动与下钻", async ({ page: p }) => {
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.emulateMedia({ colorScheme: "dark" });
  await create(p, "仪表盘");
  await p.getByText("添加图表").click();
  await pickOption(p.getByLabel("图表类型"), "pivotChart");
  await p.locator(".chart-preview canvas").first().waitFor();
  await pickOption(p.getByLabel("列字段"), "priority");
  await p.getByText("保存图表").click();
  const a = p.locator("article[data-chart=pivotChart]");
  const canvas = a.locator("canvas").first();
  await canvas.waitFor();
  await canvas.hover({ position: { x: 193, y: 68 } });
  await expect(
    p
      .locator(".vtable__bubble-tooltip-element__content")
      .filter({ hasText: "待处理 · P0 · 1" })
      .first(),
  ).toBeVisible();
  await canvas.click({ position: { x: 193, y: 68 } });
  await expect(p.getByRole("dialog").getByRole("heading")).toContainText(
    "待处理 · P0 · 1",
  );
  await p.getByText("联动筛选").click();
  await expect(p.getByRole("article", { name: /指标卡/ })).toContainText("1");
  await expect(a.locator("tbody tr")).toHaveCount(1);
  await p.getByText("清除联动").click();
  await expect(a.locator("tbody tr")).toHaveCount(3);
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
  await p.reload();
  await canvas.waitFor();
  await canvas.click({ position: { x: 193, y: 68 } });
  await expect(p.getByRole("dialog").getByRole("heading")).toContainText(
    "待处理 · P0 · 1",
  );
  expect(errors).toEqual([]);
});
test("透视图统一正负比例并区分零与空值", async ({ page: p }) => {
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto("/#plan");
  await p.getByLabel("导入导出").click();
  await p.getByLabel("导入预览").setInputFiles({
    name: "预算.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "类别,状态,预算\nA,筹备,100\nA,拍摄,50\nB,筹备,-50\nB,拍摄,0\nC,筹备,\nD,拍摄,25",
    ),
  });
  await p.getByRole("button", { name: "导入 · 6 条记录" }).click();
  await expect(p.getByLabel("标题", { exact: true })).toHaveValue("预算");
  await p.getByRole("button", { name: "新建视图", exact: true }).click();
  await p.getByLabel("视图名称").fill("预算分布");
  await p.getByLabel("视图布局").click();
  await p.getByRole("option", { name: "图表", exact: true }).click();
  await p.getByText("创建视图", { exact: true }).click();
  await p.getByText("图表设置", { exact: true }).click();
  await pickOption(p.getByLabel("图表类型"), "pivotChart");
  await p.locator(".chart-preview canvas").first().waitFor();
  await p.getByLabel("列字段").click();
  await p.getByRole("option", { name: "状态", exact: true }).click();
  await pickOption(p.getByLabel("聚合方式"), "sum");
  await p.getByText("保存图表").click();
  const a = p.locator("article[data-chart=pivotChart]");
  const c = a.locator("canvas").first();
  await c.waitFor();
  // Measure the rendered bars, including the two sides of the shared zero line.
  await expect
    .poll(() =>
      c.evaluate((el) => {
        const canvas = el as HTMLCanvasElement;
        const g = canvas.getContext("2d")!;
        const width = (canvas.width - 126) / 2;
        const heights = [];
        for (let r = 0; r < 4; r++)
          for (let col = 0; col < 2; col++) {
            const x = Math.round(126 + (col + 0.5) * width);
            const data = g.getImageData(x, 37 + r * 78, 1, 76).data;
            let h = 0,
              first = -1;
            for (let i = 0; i < data.length; i += 4)
              if (data[i] < 130 && data[i + 3] > 200) {
                if (first < 0) first = i / 4;
                h++;
              }
            heights.push(first > 44 ? -h : h);
          }
        return heights;
      }),
    )
    .toEqual([44, 22, -22, 0, 0, 0, 0, 11]);
  await expect(
    a
      .locator("tbody tr")
      .nth(1)
      .getByRole("button", { name: "0", exact: true }),
  ).toHaveCount(1);
  await expect(a.locator("tbody tr").nth(2).getByRole("button")).toHaveCount(1);
  await p.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
  });
  await expect
    .poll(() =>
      c.evaluate(
        (el) =>
          (el as HTMLCanvasElement)
            .getContext("2d")!
            .getImageData(152, 59, 1, 1).data[0],
      ),
    )
    .toBeLessThan(40);
  await c.click({ position: { x: 720, y: 230 } });
  await expect(p.getByRole("dialog")).toHaveCount(0);
  await p.setViewportSize({ width: 375, height: 810 });
  await expect
    .poll(() => c.evaluate((el) => el.getBoundingClientRect().width))
    .toBeLessThan(375);
  await c.click({ position: { x: 177, y: 230 } });
  await expect(p.getByRole("dialog").getByRole("heading")).toContainText(
    "C · 筹备 · 1",
  );
  expect(errors).toEqual([]);
});
