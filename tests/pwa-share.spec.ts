import { test, expect } from "@playwright/test";
import { receiveShare } from "../apps/share-target";
import { sharedTask, taskLink } from "../apps/web/src/share-target";

test("Android shares use one editable task and keep link parameters intact", async () => {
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
  await expect(sheet.getByLabel("记录内容")).toHaveValue("手冲指南", {
    timeout: 30000,
  });
  await expect(page).toHaveURL(/\/#\/daily$/);
  await sheet.getByText("取消", { exact: true }).click();
  await expect(sheet).toHaveCount(0);
  await expect(
    page.locator(".daily-task").filter({ hasText: "手冲指南" }),
  ).toHaveCount(0);
  await page.reload();
  await page.goto(path);
  await page.reload();
  await sheet.getByLabel("记录内容").fill("周末试试");
  await sheet.getByRole("button", { name: "编辑链接" }).click();
  const address = sheet.getByRole("textbox", { name: "分享链接" });
  await expect(address).toHaveValue(url);
  await address.fill("javascript:alert(1)");
  await expect(
    sheet.getByRole("button", { name: "添加到今日笔记" }),
  ).toBeDisabled();
  const edited = url + "?brew=1#notes";
  await address.fill(edited);
  await address.press("Enter");
  await sheet.getByRole("tab", { name: "新建笔记" }).click();
  await sheet.getByRole("tab", { name: "今日笔记" }).click();
  await expect(sheet.getByLabel("记录内容")).toHaveValue("周末试试");
  await sheet.getByRole("button", { name: "添加到今日笔记" }).click();
  await expect(sheet).toHaveCount(0);
  const task = page.locator(".daily-task").filter({ hasText: "周末试试" });
  await expect(task.getByRole("link")).toHaveAttribute("href", edited);
  await page.reload();
  await page.getByRole("tab", { name: /统一任务/ }).click();
  await expect(task).toHaveCount(1);
  await expect(sheet).toHaveCount(0);
});

test("纯文字分享和普通速记不显示链接编辑器", async ({ page }) => {
  await page.goto("/#/capture?text=Hello");
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByLabel("记录内容")).toHaveValue("Hello", {
    timeout: 10000,
  });
  await expect(sheet.getByRole("button", { name: "编辑链接" })).toHaveCount(0);
  await sheet.getByText("取消", { exact: true }).click();
  await page
    .locator(".daily-actions")
    .getByRole("button", { name: "快速记录" })
    .click();
  await expect(sheet.getByLabel("记录内容")).toHaveValue("");
  await expect(sheet.getByText("剪贴板", { exact: true })).toBeVisible();
});
