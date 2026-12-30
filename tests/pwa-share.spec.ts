import { test, expect } from "@playwright/test";
import { receiveShare } from "../apps/share-target";
import { sharedTask, taskLink } from "../apps/web/src/share-target";

test("Android shares use one editable collection draft and keep link parameters intact", async () => {
  const link = "https://example.org/a?q=1&b=2#hello";
  const response = await receiveShare(
    new Request("https://luma.example/share-target", {
      method: "POST",
      body: new URLSearchParams({
        title: "读一读",
        text: "读一读\n" + link,
        url: link,
      }),
    }),
  );
  expect(response.status).toBe(303);
  const dest = new URL(response.headers.get("location")!);
  expect(dest.search).toBe("");
  expect(sharedTask(dest.hash)).toBe("读一读 " + link);
  expect(sharedTask("#/capture?text=abc%0Adef")).toBe("abc def");
  expect(sharedTask("#/capture?title=" + encodeURIComponent(link))).toBe(link);
  expect(sharedTask("#/capture?text=Read+https://example.org/+later")).toBe(
    "Read later https://example.org/",
  );
  expect(taskLink("标题 javascript:alert(1)")).toBeUndefined();
  expect(taskLink("标题 " + link)?.url).toBe(link);
  expect(sharedTask("#/daily")).toBeUndefined();
});

test("review, cancel, edit and save a mobile share without duplicate writes", async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.setViewportSize({ width: 390, height: 844 });
  const { share_target: target } = await (
    await page.request.get("/manifest.webmanifest")
  ).json();
  expect(target.method).toBe("POST");
  const url = "https://example.com/coffee";
  const form = new URLSearchParams({
    [target.params.title]: "手冲指南",
    [target.params.text]: url,
  });
  const redirect = await receiveShare(
    new Request(new URL(target.action, "https://example.org"), {
      method: target.method,
      body: form,
    }),
  );
  const path = "/" + new URL(redirect.headers.get("location")!).hash;
  await page.goto(path);
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByLabel("记录内容")).toHaveValue("手冲指南 " + url, {
    timeout: 30000,
  });
  await expect(page).toHaveURL(/\/#\/collect$/);
  await sheet.getByText("取消", { exact: true }).click();
  await expect(page.locator(".collect-row")).toHaveCount(0);
  await page.goto(path);
  await sheet.getByLabel("备注").fill("周末试试");
  await sheet.getByRole("button", { name: "收集", exact: true }).click();
  await expect(sheet).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".collect-row")).toHaveCount(1);
  await page.locator(".collect-row").click();
  await expect(page.getByRole("link", { name: "打开原文" })).toHaveAttribute(
    "href",
    url,
  );
  await expect(page.locator(".collect-reader")).toContainText("周末试试");
  await page.getByRole("button", { name: "转为笔记" }).click();
  await sheet.getByRole("button", { name: "创建并归档" }).click();
  await expect(sheet).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".collections")).toBeVisible();
  await expect(page.locator(".collect-row")).toHaveCount(0);
  await page.locator(".collect-tabs").getByText("已归档").click();
  await expect(page.locator(".collect-row")).toHaveCount(1);
  await expect(
    page.locator(".collect-mobile-actions").getByRole("button", {
      name: "取消归档",
    }),
  ).toHaveCount(0);
  const mobileQuick = page.locator(".clip-quick-actions button");
  await expect(mobileQuick.nth(0)).toHaveAttribute("aria-label", "取消归档");
  await expect(mobileQuick.nth(1)).toHaveAttribute("aria-label", "复制链接");
  await mobileQuick.nth(0).click();
  await expect(page.locator(".collect-row")).toHaveCount(0);
});
test("desktop collects, filters, restores and appends without duplicate entries", async ({
  page: p,
}) => {
  test.setTimeout(60000);
  await p.goto("/#/daily");
  const hub = p.locator(".collections");
  const sheet = p.getByRole("dialog");
  await hub.getByRole("button", { name: "快速收集" }).click({ timeout: 30000 });
  await sheet.getByLabel("记录内容").fill("新设计测试");
  await sheet.getByText("灵感", { exact: true }).click();
  await sheet.getByRole("button", { name: "收集", exact: true }).click();
  await expect(hub.locator(".collect-row")).toHaveCount(1);
  const quick = hub.locator(".clip-quick-actions button");
  await expect(quick.nth(0)).toHaveAttribute("aria-label", "归档");
  await expect(quick.nth(1)).toHaveAttribute("aria-label", "复制正文");
  await quick.nth(0).click();
  await expect(hub.locator(".collect-row")).toHaveCount(0);
  await expect(hub.locator(".collect-status")).toContainText("已归档");
  await hub.locator(".collect-status").getByRole("button", { name: "撤销" }).click();
  await expect(hub.locator(".collect-row")).toHaveCount(1);
  await hub.locator(".collect-tools").getByLabel("添加星标").click();
  await hub.locator(".collect-tabs").getByText("星标").click();
  await expect(hub.locator(".collect-reader")).toContainText("新设计测试");
  await hub.locator(".collect-tools").getByLabel("更多操作").click();
  await p.getByRole("menuitem", { name: "移到回收站" }).click();
  await hub.locator(".collect-tabs").getByText("回收站").click();
  await expect(
    hub.locator(".clip-quick-actions").getByRole("button", { name: /归档/ }),
  ).toHaveCount(0);
  await hub.locator(".collect-tools").getByText("恢复").click();
  await hub.locator(".collect-tabs").getByText("收集箱").click();
  await hub.getByRole("button", { name: "转为笔记" }).click();
  await sheet.getByLabel("笔记标题").fill("整理后的笔记");
  await sheet.getByText("创建并归档").click();
  await expect(sheet).toHaveCount(0);
  await p.reload();
  await expect(p.getByText("整理后的笔记").first()).toBeVisible({
    timeout: 10000,
  });
  await expect(p.locator(".collect-row")).toHaveCount(0);

  await hub.locator(".collect-tabs").getByText("已归档").click();
  await hub.getByRole("button", { name: "转为笔记" }).click();
  await sheet.getByText("追加到已有笔记").click();
  await sheet.getByLabel("保存位置").click();
  await p.getByRole("option", { name: "整理后的笔记" }).click();
  await sheet.getByText("追加并归档").click();
  await expect(sheet).toHaveCount(0);
  await p.reload();
  await expect(p.locator(".collect-row")).toHaveCount(0);
  await p.getByText("整理后的笔记", { exact: true }).first().click();
  await expect(p.locator(".ProseMirror").first()).toContainText(
    "新设计测试新设计测试",
  );
});
