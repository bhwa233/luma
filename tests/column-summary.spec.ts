import { publicLinkHtml } from "../apps/worker/src/public-link-html";
import { test, expect, type Page } from "@playwright/test";

async function fixture(p: Page) {
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.addInitScript(() => {
    const draw = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (
      ...args: Parameters<typeof draw>
    ) {
      if (this.canvas.closest(".column-summary")) {
        const target = this.canvas as HTMLCanvasElement & {
          drawn?: Set<string>;
        };
        (target.drawn ??= new Set()).add(String(args[0]));
      }
      return draw.apply(this, args);
    };
  });
  await p.goto("/#plan");
  await p.getByLabel("导入导出").click();
  await p.getByLabel("导入预览").setInputFiles({
    name: "统计样例.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "团队,工时\n甲组,4\n甲组,6\n乙组,8\n乙组,8\n乙组,9\n乙组,9\n乙组,\n丙组,0",
    ),
  });
  await p.getByRole("button", { name: "导入 · 8 条记录" }).click();
  await expect(p.getByLabel("标题", { exact: true })).toHaveValue("统计样例");
  return errors;
}
const trigger = (p: Page) => p.locator(".grid-summary button").first();
async function choose(p: Page, name: string) {
  await p.getByRole("combobox", { name: "统计方式" }).click();
  await p.getByRole("option", { name, exact: true }).click();
}
const chart = (p: Page) => p.locator(".column-summary canvas");
async function painted(p: Page, labels: string[]) {
  await expect
    .poll(() =>
      chart(p).evaluate((el) =>
        Array.from(
          (el as HTMLCanvasElement & { drawn?: Set<string> }).drawn ?? [],
        ),
      ),
    )
    .toEqual(expect.arrayContaining(labels));
}
test("分组数字列总体按原值统计，重载和重新打开保留模式", async ({
  page: p,
}) => {
  await p.emulateMedia({ colorScheme: "dark" });
  const errors = await fixture(p);
  await p.getByText("分组", { exact: true }).click();
  await p.getByLabel("分组字段").click();
  await p.getByRole("option", { name: "团队" }).click();
  await p.keyboard.press("Escape");
  await expect(trigger(p)).toContainText("合计 44");
  await trigger(p).click();
  await choose(p, "平均值");
  await expect(trigger(p)).toContainText("平均值 6.285714");
  await painted(p, ["总体", "甲组", "乙组", "8.5"]);
  await chart(p).hover({ position: { x: 246, y: 144 } });
  await expect(
    p.locator(".vtable__bubble-tooltip-element--shown"),
  ).toContainText(String(44 / 7));
  await trigger(p).hover();
  await p.keyboard.press("Escape");
  await expect(chart(p)).toHaveCount(0);
  await expect(p.getByRole("status")).toHaveAttribute("aria-busy", "false");
  await p.reload();
  await expect(trigger(p)).toContainText("平均值 6.285714");
  await trigger(p).click();
  await painted(p, ["总体", "8.5"]);
  await choose(p, "计数");
  await expect(trigger(p)).toContainText("计数 7");
  await painted(p, ["计数", "7"]);
  await p.keyboard.press("Escape");
  await p.getByRole("button", { name: "新建视图", exact: true }).click();
  await p.getByLabel("视图名称").fill("独立视图");
  await p.getByText("创建视图", { exact: true }).click();
  await expect(trigger(p)).toContainText("合计 44");
  await p.getByText("默认视图", { exact: true }).click();
  await expect(trigger(p)).toContainText("计数 7");
  await trigger(p).click();
  await expect(chart(p)).toHaveCount(1);
  await painted(p, ["总体", "计数", "7"]);
  expect(errors).toEqual([]);
});
test("窄屏列统计展开明细、筛选、关闭和重开", async ({ page: p }) => {
  const errors = await fixture(p);
  await p.setViewportSize({ width: 375, height: 812 });
  await trigger(p).click();
  await expect(chart(p)).toBeInViewport({ ratio: 1 });
  await painted(p, ["合计", "44", "序号"]);
  await p.keyboard.press("Escape");
  await expect(chart(p)).toHaveCount(0);
  await p.getByLabel("搜索团队").click();
  await p.getByPlaceholder("搜索团队").fill("甲组");
  await expect(trigger(p)).toContainText("合计 10");
  await trigger(p).click();
  await painted(p, ["合计", "10", "4", "6"]);
  await p.keyboard.press("Escape");
  await p.getByPlaceholder("搜索团队").fill("无此团队");
  await expect(trigger(p)).toContainText("合计 0");
  await trigger(p).click();
  await painted(p, ["合计", "0"]);
  expect(errors).toEqual([]);
});

for (const mode of ["read", "edit"]) {
  test("实时分享页只在本地切换统计方式 " + mode, async ({ page: p }) => {
    const payload = {
      live: true,
      title: "进度表",
      mode,
      keyField: "task",
      revision: 0,
      fields: [
        { id: "task", type: "text", title: "任务" },
        { id: "hours", type: "number", title: "工时" },
      ],
      rows: ["", "4", "4", "0"].map((hours, i) => ({
        id: "r" + i,
        cells: { task: "任务" + i, hours },
      })),
    };
    const writes: string[] = [];
    await p.route("**/s/links/example", (r) =>
      r.fulfill({ contentType: "text/html", body: publicLinkHtml(payload) }),
    );
    await p.route("**/api/public/links/example", (r) => {
      if (r.request().method() !== "GET") writes.push(r.request().method());
      return r.fulfill({ json: payload });
    });
    await p.goto("/s/links/example");
    await expect(trigger(p)).toContainText("合计 8");
    await trigger(p).click();
    await expect(chart(p)).toBeVisible();
    await choose(p, "计数");
    await expect(trigger(p)).toContainText("计数 3");
    await p.keyboard.press("Escape");
    await expect(chart(p)).toHaveCount(0);
    expect(writes).toEqual([]);
  });
}
