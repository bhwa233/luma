import { test, expect, type Page } from "@playwright/test";
async function setup(p: Page) {
  await p.clock.setFixedTime(new Date("2026-03-08T15:00:00Z"));
  await p.goto("/#plan");
  await p.getByLabel("导入导出").click();
  const rows = [
    "周六,2026-02-28",
    "周日,2026-03-01",
    "待排,",
    "周一,2026-03-09",
    "四月,2026-04-01",
    ...Array.from({ length: 5 }, (_, i) => "拍摄" + i + ",2026-03-08"),
  ];
  await p.getByLabel("导入预览").setInputFiles({
    name: "排期.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("任务,日期\n" + rows.join("\n")),
  });
  await p.getByRole("button", { name: "导入 · 10 条记录" }).click();
  await expect(p.getByLabel("标题", { exact: true })).toHaveValue("排期");
  await p.getByRole("button", { name: "新建视图", exact: true }).click();
  await p.getByLabel("视图名称").fill("项目月历");
  await p.getByLabel("视图布局").click();
  await p.getByRole("option", { name: "月历", exact: true }).click();
  await p.getByText("创建视图", { exact: true }).click();
  await expect(p.locator(".month-view canvas").first()).toBeVisible();
}
function day(p: Page, key: string) {
  return p.locator('[data-lane="' + key + '"]');
}
test.describe("夏令时边界", () => {
  test.use({ timezoneId: "America/New_York", colorScheme: "dark" });
  test("月历跨月、周末、溢出与周历切换", async ({ page: p }) => {
    const errors: string[] = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await setup(p);
    const sat = day(p, "2026-02-28");
    const sun = day(p, "2026-03-01");
    expect((await sat.boundingBox())!.y).toBe((await sun.boundingBox())!.y);
    expect((await sat.boundingBox())!.x).toBeLessThan(
      (await sun.boundingBox())!.x,
    );
    await expect(day(p, "2026-02-28")).toContainText("周六");
    await expect(day(p, "2026-03-01")).toContainText("周日");
    await expect(day(p, "2026-03-09")).toContainText("周一");
    await expect(day(p, "2026-04-01")).toContainText("四月");
    const sunday = day(p, "2026-03-08");
    await sunday.getByText("+3 更多").click();
    await expect(p.getByText("拍摄4", { exact: true })).toBeVisible();
    await p.getByText("拍摄4", { exact: true }).click();
    await expect(p.locator(".mobile-detail")).toBeVisible();
    await p.keyboard.press("Escape");
    await p.getByRole("button", { name: "周历", exact: true }).click();
    await expect(p.locator(".month-view [data-lane]")).toHaveCount(8);
    await expect(sunday).toContainText("拍摄4");
    await p.getByLabel("下一周", { exact: true }).click();
    await expect(day(p, "2026-03-09")).toContainText("周一");
    await p.getByRole("button", { name: "月历", exact: true }).click();
    await p.getByLabel("下个月", { exact: true }).click();
    await expect(day(p, "2026-04-01")).toContainText("四月");
    await p.setViewportSize({ width: 375, height: 810 });
    await expect
      .poll(() =>
        p.locator(".month-view").evaluate((e) => e.scrollWidth - e.clientWidth),
      )
      .toBeLessThan(2);
    expect(errors).toEqual([]);
  });
});
test.describe("东八区", () => {
  test.use({ timezoneId: "Asia/Shanghai" });
  test("未排期拖入、撤销、移除日期和重载", async ({ page: p }) => {
    const errors: string[] = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await setup(p);
    const unscheduled = day(p, "");
    const first = day(p, "2026-03-01");
    const wrong = day(p, "2026-03-08").getByRole("button", {
      name: "拍摄1",
      exact: true,
    });
    await first
      .getByRole("button", { name: "周日", exact: true })
      .dispatchEvent("pointerdown");
    expect(
      await wrong.evaluate((el) =>
        el.dispatchEvent(
          new DragEvent("dragstart", {
            bubbles: true,
            cancelable: true,
            dataTransfer: new DataTransfer(),
          }),
        ),
      ),
    ).toBe(false);
    await unscheduled.getByText("待排").dragTo(first);
    await expect(first).toContainText("待排");
    await p.getByLabel("撤销", { exact: true }).click();
    await expect(unscheduled).toContainText("待排");
    await first
      .getByRole("button", { name: "周日", exact: true })
      .dragTo(unscheduled);
    await expect(unscheduled).toContainText("周日");
    await expect(p.getByRole("status")).toHaveText("已保存到本地");
    await p.reload();
    await expect(unscheduled).toContainText("周日");
    await expect(first).not.toContainText("周日");
    await p.getByLabel("新增记录 2026-03-02", { exact: true }).click();
    await expect(day(p, "2026-03-02")).toContainText("未命名记录");
    expect(errors).toEqual([]);
  });
});
