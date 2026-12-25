import { test, expect } from "@playwright/test";
import {
  applyRules,
  type SheetResource,
  type Rule,
} from "../packages/contracts/src/index";
import { plan } from "../packages/automation/src/index";

test("目录定位、折叠、子树菜单与偏好保存", async ({ page: p }) => {
  await p.goto("/#intro");
  const nav = p.getByRole("navigation", { name: "目录" });
  const current = nav.getByTitle("产品设计原则");
  const work = nav.getByTitle("工作项目");
  const tools = p.getByRole("button", { name: "目录操作" });
  await expect(current).toBeVisible();
  await p.getByRole("button", { name: "全部收起", exact: true }).click();
  await expect(current).toHaveCount(0);
  await expect(p.getByLabel("标题", { exact: true })).toHaveValue(
    "产品设计原则",
  );
  await p.reload();
  await expect(work).toHaveAttribute("aria-expanded", "false");
  await p.getByLabel("定位当前笔记", { exact: true }).click();
  await expect(current).toBeInViewport();
  await work.click({ button: "right" });
  await expect(p.getByRole("menuitem", { name: "新建多维表格" })).toBeVisible();
  await p.getByRole("menuitem", { name: "收起所有子目录" }).click();
  await nav.getByRole("button",{name:"展开工作项目",exact:true}).click();
  await expect(current).toHaveCount(0);
  await work.click({ button: "right" });
  await p.getByRole("menuitem", { name: "展开所有子目录" }).click();
  await expect(current).toBeVisible();
  await tools.click();
  await p.getByText("排序方式", { exact: true }).hover();
  await p.getByText("名称排序", { exact: true }).click();
  await expect(p.getByRole("menu")).toHaveCount(0);
  await tools.click();
  await p.getByText("显示设置", { exact: true }).hover();
  for (const name of ["显示笔记数量", "自动定位当前笔记", "文件夹优先"])
    await p.getByText(name, { exact: true }).click();
  await p.keyboard.press("Escape");
  await p.keyboard.press("Escape");
  await expect(p.getByRole("menu")).toHaveCount(0);
  await p.keyboard.press("Control+Shift+u");
  await expect(current).toHaveCount(0);
  await p.evaluate(() => (location.hash = "plan"));
  await expect(p.locator(".vgrid canvas").first()).toBeVisible();
  await expect(work).toHaveAttribute("aria-expanded", "false");
  await p.reload();
  await expect(work).toBeVisible();
  await expect(work.locator("small")).toHaveCount(0);
  await p.keyboard.press("Control+Shift+l");
  await expect(nav.getByTitle("迭代计划")).toBeInViewport();
  await tools.click();
  await p.getByText("排序方式", { exact: true }).hover();
  await expect(
    p.getByRole("menuitemradio", { name: "名称排序" }),
  ).toHaveAttribute("aria-checked", "true");
});
test("快捷规则配置多列日志并在重载后查看变更", async ({ page: p }) => {
  await p.goto("/#plan");
  await p.getByRole("button", { name: "自动化", exact: true }).click();
  await p.getByText("新建变更日志").click();
  await p.getByText("指定字段变化").click();
  await p.getByRole("checkbox", { name: "状态", exact: true }).click();
  await p.getByRole("checkbox", { name: "优先级", exact: true }).click();
  await p.getByLabel("写入字段", { exact: true }).click();
  await p.getByRole("option", { name: "任务", exact: true }).click();
  await p.getByRole("tab", { name: "开头" }).click();
  await p.getByRole("button", { name: "保存规则" }).click();
  await expect(p.getByText("变更日志", { exact: true })).toBeVisible();
  await p.keyboard.press("Escape");
  const g = p.locator(".vgrid canvas").first();
  const { width } = (await g.boundingBox())!;
  await g.click({ position: { x: width * 0.44, y: 56 } });
  await p.getByRole("option", { name: "进行中", exact: true }).click();
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
  await p.reload();
  await p.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await g.click({ position: { x: 70, y: 56 } });
  await p.keyboard.press("Control+c");
  await expect
    .poll(() => p.evaluate(() => navigator.clipboard.readText()))
    .toMatch(
      /\d\d:\d\d 状态：已完成 → 进行中 · 手动编辑\r?\n完成多维表视图切换交互/,
    );
});
test("日志按列记前后值，跳过自身，并识别工作流写入", () => {
  const rule: Rule = {
    id: "changes",
    name: "日志",
    trigger: "change",
    enabled: true,
    equals: "",
    watch: "__journal__",
    target: "log",
    journal: { fields: "all", position: "end" },
    value:
      "{{操作时间}} {{操作来源}} {{变更字段}} {{变更前的值}} → {{变更后的值}}",
  };
  const t: SheetResource = {
    kind: "table",
    id: "sample",
    title: "示例",
    parent: null,
    revision: 0,
    fields: [
      { id: "name", title: "名称", type: "text" },
      {
        id: "state",
        title: "状态",
        type: "choice",
        options: ["开始", "结束"],
        optionIds: ["a", "b"],
      },
      { id: "log", title: "历史", type: "text" },
    ],
    rows: [{ id: "r", cells: { name: "甲", state: "a", log: "原文" } }],
    rules: [rule],
  };
  const now = "2026-12-31T16:02:48Z";
  const changed = structuredClone(t);
  changed.rows[0].cells = { name: "乙", state: "b", log: "追加前" };
  const after = applyRules(t, changed, "mcp", now);
  expect(after.rows[0].cells.log).toBe(
    "追加前\n2027-01-01 00:02 MCP 名称 甲 → 乙\n2027-01-01 00:02 MCP 状态 开始 → 结束",
  );
  const logOnly = structuredClone(after);
  logOnly.rows[0].cells.log = "手改";
  expect(applyRules(after, logOnly, "web", now).rows[0].cells.log).toBe("手改");
  const result = plan(
    after,
    {
      ...after,
      workflows: [
        {
          id: "f",
          version: 1,
          enabled: true,
          live: {
            name: "写入",
            trigger: "manual",
            actions: [{ kind: "set", field: "name", value: "丙" }],
          },
        },
      ],
    },
    [after],
    { origin: "manual", now, flow: "f" },
  ).item as SheetResource;
  expect(result.rows[0].cells.log).toContain("00:02 自动化 名称 乙 → 丙");
});

test("手机抽屉目录操作及变更日志表单不会横向溢出", async ({ page: p }) => {
  await p.setViewportSize({ width: 375, height: 760 });
  await p.goto("/#plan");
  await p.getByLabel("展开目录").click();
  const bar = p.locator(".rail-directory-head");
  await expect(bar).toBeVisible();
  expect(await bar.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await p.getByLabel("目录操作").click();
  await p.getByText("全部展开", { exact: true }).click();
  await expect(
    p.locator("nav .row > button:first-child[aria-expanded=false]"),
  ).toHaveCount(0);
  await p.getByLabel("收起目录").click();
  await p.getByRole("button", { name: "自动化", exact: true }).click();
  await p.getByText("新建变更日志").click();
  await p.getByText("指定字段变化").click();
  const dialog = p.getByRole("dialog");
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await expect(dialog.getByText("保存规则")).toBeVisible();
});
test("目录排序不覆盖手动顺序，新文件夹创建在根级", async ({ page: p }) => {
  await p.goto("/#intro");
  const nav = p.getByRole("navigation", { name: "目录" });
  const tools = p.getByRole("button", { name: "目录操作" });
  const folders = nav.locator(":scope > div > .row > button:first-child");
  await expect(folders.first()).toBeVisible();
  const titles = () =>
    folders.evaluateAll((nodes) => nodes.map((n) => n.getAttribute("title") ?? ""));
  const manual = await titles();
  for (const name of ["名称排序", "最近编辑", "创建时间", "手动排序"]) {
    await tools.click();
    await p.getByText("排序方式", { exact: true }).hover();
    await p.getByText(name, { exact: true }).click();
    await expect(p.getByRole("menu")).toHaveCount(0);
    if (name === "名称排序")
      expect(await titles()).toEqual(
        [...manual].sort(new Intl.Collator("zh", { numeric: true }).compare),
      );
  }
  expect(await titles()).toEqual(manual);
  await tools.click();
  await p.getByRole("menuitem", { name: "新建文件夹" }).click();
  await p.getByPlaceholder("文件夹名称").fill("示例目录");
  await p.getByRole("button", { name: "创建", exact: true }).click();
  await expect.poll(titles).toContain("示例目录");
});
