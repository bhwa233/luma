import { pickOption } from "./pick-option";
import { test, expect, type Page } from "@playwright/test";
async function settings(p: Page) {
  await p.getByLabel("切换工作区").click();
  await p.getByText("个人设置", { exact: true }).click();
  await p.getByRole("button", { name: "存储与备份", exact: true }).click();
}
test("定期备份到期补做，预览、下载和删除", async ({ page: p }) => {
  await p.goto("/");
  await settings(p);
  await pickOption(p.getByRole("combobox", { name: "本机自动备份" }), "1");
  const preview = p.getByText("预览恢复", { exact: true });
  await expect(preview).toHaveCount(1);
  await p.reload();
  await settings(p);
  await expect(preview).toHaveCount(1);
  await p.evaluate(
    () =>
      new Promise<void>((ok) => {
        const req = indexedDB.open("luma");
        req.onsuccess = () => {
          const tx = req.result.transaction("control", "readwrite"),
            s = tx.objectStore("control");
          const cursor = s.openCursor(
            IDBKeyRange.bound("snapshot:", "snapshot:zzz"),
          );
          cursor.onsuccess = () => {
            const c = cursor.result!;
            s.put(c.value, "snapshot:12345");
            c.delete();
          };
          tx.oncomplete = () => {
            req.result.close();
            ok();
          };
        };
      }),
  );
  await p.reload();
  await settings(p);
  await expect(preview).toHaveCount(2);
  await preview.first().click();
  await expect(p.getByText("确认导入")).toBeVisible();
  const download = p.waitForEvent("download");
  await p.getByRole("button", { name: "下载", exact: true }).first().click();
  expect((await download).suggestedFilename()).toMatch(/\.luma$/);
  await p.getByText("删除备份").last().click();
  await p.getByText("确认删除", { exact: true }).click();
  await expect(preview).toHaveCount(1);
});
test("冲突窗口意外退出后仍可将未写入的正文另存为副本", async ({
  page: p,
  context,
}) => {
  await p.goto("/");
  await p.getByRole("button", { name: "新建", exact: true }).click();
  await p.locator(".tiptap").click();
  await p.keyboard.insertText("原文");
  const other = await context.newPage();
  await other.goto(p.url());
  await expect(other.locator(".tiptap")).toHaveText("原文");
  await p.keyboard.insertText("甲");
  await other.locator(".tiptap").click();
  await other.keyboard.press("Control+End");
  await other.keyboard.insertText("乙");
  await expect(other.getByRole("alert")).toContainText("其他窗口");
  expect(
    await other.evaluate(
      () =>
        !window.dispatchEvent(new Event("beforeunload", { cancelable: true })),
    ),
  ).toBeTruthy();
  await other.close();
  const url = p.url();
  await p.reload();
  await p.getByText("恢复为副本").click();
  await expect(p.locator(".tiptap")).toHaveText("原文乙");
  await p.goto(url);
  await expect(p.locator(".tiptap")).toHaveText("原文甲");
  await expect(p.getByText("恢复为副本")).toHaveCount(0);
});
test("附件缺失后校验原文件再恢复，保留原引用", async ({ page: p }) => {
  await p.goto("/#intro");
  await p.locator(".tiptap").click();
  const file = {
    name: "restore.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("correct"),
  };
  await p.getByLabel("选择附件").setInputFiles(file);
  await expect(p.locator(".tiptap a[download]")).toHaveCount(1);
  await p.evaluate(
    () =>
      new Promise<void>((ok) => {
        const req = indexedDB.open("luma");
        req.onsuccess = () => {
          const tx = req.result.transaction("assets", "readwrite");
          tx.objectStore("assets").clear();
          tx.oncomplete = () => {
            req.result.close();
            ok();
          };
        };
      }),
  );
  await p.reload();
  await settings(p);
  await p.getByRole("button", { name: "附件管理", exact: true }).click();
  const input = p.getByLabel("补回原文件");
  await input.setInputFiles({ ...file, buffer: Buffer.from("bad") });
  await expect(p.getByText(/恢复失败/)).toBeVisible();
  await input.setInputFiles(file);
  await expect(p.getByRole("button", { name: file.name })).toBeVisible();
  await p.reload();
  await expect(p.locator(".tiptap a[download]")).toHaveCount(1);
});
