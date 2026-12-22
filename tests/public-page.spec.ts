import { test, expect } from "@playwright/test";
import { publicField, publicPage } from "../apps/worker/src/public-page";
import type { Resource } from "../packages/contracts/src";

test("分享快照只保留公开选项、有效颜色和指定的显示格式", async ({ page }) => {
  const field = publicField(
    {
      id: "label",
      title: "标签",
      type: "multi",
      options: ["私人", "可见", "其他"],
      optionIds: ["hidden-id", "id1", "id2"],
      colors: ["#123456", "#5544ff", "red;background:url(https://invalid)"],
      description: "private-description",
    },
    ["可见，其他"],
  );
  expect(field.options).toEqual(["可见", "其他"]);
  expect(field.colors?.[0]).toBe("#5544ff");
  expect(JSON.stringify(field)).not.toMatch(
    /hidden|私人|123456|background|private|optionIds/,
  );
  const table: Resource = {
    kind: "table",
    id: "secret-resource",
    parent: null,
    revision: 1,
    title: "<img src=x>",
    fields: [
      field,
      {
        id: "n",
        type: "number",
        title: "金额",
        format: "percent",
        precision: 1,
      },
      { id: "d", type: "date", title: "日期", dateFormat: "slash" },
      { id: "r", title: "关联", type: "relation" },
      { id: "u", title: "网址", type: "url" },
    ],
    rows: [
      {
        id: "secret-id",
        cells: {
          label: "可见，其他",
          n: "0.36",
          d: "2026-01-02",
          r: "secret-note",
          u: 'javascript:alert("test")',
        },
      },
    ],
  };
  const result = String(await publicPage(table, true));
  expect(result).not.toMatch(/secret|关联/);
  await page.setContent(result);
  await expect(page.locator("img,a")).toHaveCount(0);
  await expect(page.locator(".pill")).toHaveText(["可见", "其他"]);
  await expect(page.locator("td").nth(1)).toHaveText("36.0%");
  await expect(page.locator("time")).toHaveText("2026/01/02");
  await expect(page.locator("#count")).toHaveText("1 record");
});

test("旧分享快照无需脚本即可读取，保留空行和默认标签颜色", async ({
  browser,
}) => {
  const page = await browser.newPage({
    javaScriptEnabled: false,
    viewport: { width: 390, height: 844 },
  });
  const output = String(
    await publicPage(
      {
        kind: "table",
        title: "迭代计划",
        id: "plan",
        parent: null,
        revision: 1,
        fields: [
          { id: "task", type: "text", title: "任务" },
          { id: "status", type: "choice", title: "状态" },
        ],
        rows: [
          { id: "1", cells: { task: "第一行\n第二行", status: "进行中" } },
          { id: "2", cells: { task: "", status: "待处理" } },
        ],
      },
      false,
    ),
  );
  await page.route("**/s/legacy", (route) =>
    route.fulfill({ contentType: "text/html", body: output }),
  );
  await page.goto("/s/legacy");
  await expect(page.locator(".pill").first()).toHaveAttribute(
    "style",
    /3b82f6/,
  );
  await expect(page.locator(".empty")).toHaveCount(1);
  expect(await page.locator("td").first().textContent()).toBe("第一行\n第二行");
  await expect(page.locator("thead")).toBeHidden();
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await page.close();
});
