import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
const saved = (p: Page) =>
  expect(p.getByRole("status")).toHaveText("已保存到本地");
const title = (p: Page) => p.getByLabel("标题", { exact: true });
async function history(p: Page) {
  await saved(p);
  await expect(p.locator(".tiptap,canvas").first()).toBeVisible();
  await p.getByLabel("更多").click();
  const action = p.getByText("版本历史", { exact: true });
  await expect(action).toBeEnabled();
  await action.click();
  await expect(p.getByText("查看逐次修改")).toBeVisible();
}
test.beforeEach(async ({ page: p }, info) => {
  if (info.title.startsWith("升级旧")) return;
  await p.goto("/#intro");
  await saved(p);
});
test("本地备份校验、拒绝损坏文件并原子恢复", async ({ page: p }) => {
  await title(p).fill("备份前");
  await saved(p);
  const settings = async () => {
    await p.getByLabel("切换工作区").click();
    await p.getByText("个人设置").click();
    await p.getByRole("button", { name: "存储与备份", exact: true }).click();
  };
  await settings();
  const d = p.waitForEvent("download");
  await p.getByRole("button", { name: "导出备份", exact: true }).click();
  const bytes = await readFile(await (await d).path());
  const data = JSON.parse(bytes.toString());
  expect(data.history.at(-1)).toBeDefined();
  await p.keyboard.press("Escape");
  await title(p).fill("备份后");
  await saved(p);
  await settings();
  const file = p.getByLabel("导入备份文件");
  await file.setInputFiles({
    name: "bad.luma",
    mimeType: "application/json",
    buffer: Buffer.from(bytes.toString().replace("备份前", "损坏")),
  });
  await expect(p.getByRole("alert")).toContainText("校验");
  await expect(p.getByText("确认导入")).toHaveCount(0);
  await file.setInputFiles({
    name: "good.luma",
    mimeType: "application/json",
    buffer: bytes,
  });
  await expect(p.getByText(/校验通过/)).toBeVisible();
  await p.getByText("确认导入").click();
  await expect(title(p)).toHaveValue("备份前");
  await history(p);
});
test("撤销重做与版本恢复不丢失后续版本", async ({ page: p }) => {
  await title(p).fill("版本A");
  await saved(p);
  await title(p).fill("版本B");
  await saved(p);
  await p.getByLabel("撤销", { exact: true }).click();
  await expect(title(p)).toHaveValue("版本A");
  await p.getByLabel("重做", { exact: true }).click();
  await expect(title(p)).toHaveValue("版本B");
  await saved(p);
  await history(p);
  const dialog = p.getByRole("dialog");
  await dialog.getByText("查看逐次修改").click();
  await dialog
    .getByText(/更新属性/)
    .last()
    .click();
  await dialog.getByLabel("更多操作", { exact: true }).click();
  await p.getByPlaceholder("版本名称").fill("留档");
  await p.getByLabel("收藏版本").click();
  await p.keyboard.press("Escape");
  await dialog.getByText("预览恢复").click();
  await dialog.getByText("确认恢复").click();
  await expect(p.locator(".version-browser")).toHaveCount(0);
  await saved(p);
  await p.reload();
  await expect(title(p)).toHaveValue("版本A");
  await history(p);
  await expect(dialog.getByText(/恢复版本/)).toBeVisible();
  await expect(dialog.getByText(/★ 留档/)).toBeVisible();
  await expect(dialog.getByText(/重做/)).toBeVisible();
});
test("表格历史重放、恢复和撤销", async ({ page: p }) => {
  await p.getByText("迭代计划", { exact: true }).click();
  const edit = async () => {
    await p.locator("canvas").dblclick({ position: { x: 80, y: 55 } });
    return p.getByRole("textbox", { name: "任务", exact: true });
  };
  let input = await edit();
  await input.fill("版本B");
  await input.press("Enter");
  await saved(p);
  await history(p);
  await p.getByText("初始版本", { exact: true }).click();
  await expect(p.getByText(/修改 1/)).toBeVisible();
  await p.getByText("预览恢复").click();
  await p.getByText("确认恢复").click();
  await expect(p.locator(".version-browser")).toHaveCount(0);
  await saved(p);
  input = await edit();
  await expect(input).toHaveValue(/完成多维表/);
  await input.press("Escape");
  await p.getByLabel("撤销", { exact: true }).click();
  await expect(await edit()).toHaveValue("版本B");
});
test("增量重放经过快照边界仍能校验，篡改不可恢复", async ({ page: p }) => {
  const result = await p.evaluate(
    async (path) => {
      const { entry, replay } = await import(path);
      let prev = {
        id: "test",
        kind: "note",
        parent: null,
        revision: 0,
        title: "基线",
        doc: {
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: [{ type: "text", text: "不变的段落".repeat(200) }],
            },
          ],
        },
      };
      const log = [entry(prev)];
      for (let i = 1; i <= 205; i++) {
        const next = { ...prev, title: "版本 " + i, revision: i };
        log.push(entry(next, prev, log.at(-1)));
        prev = next;
      }
      const last = replay(log),
        middle = replay(log, 151);
      log[10].summary = "tamper";
      let rejected = false;
      try {
        replay(log, 205, true);
      } catch {
        rejected = true;
      }
      return {
        last: last.title,
        middle: middle.title,
        rejected,
        snapshots: log.filter((e) => e.snapshot).length,
        size: JSON.stringify(log[150].delta).length,
      };
    },
    "/@fs" + process.cwd() + "/packages/contracts/src/index.ts",
  );
  expect(result).toMatchObject({
    last: "版本 205",
    middle: "版本 151",
    rejected: true,
    snapshots: 2,
  });
  expect(result.size).toBeLessThan(200);
});
test("升级旧 IndexedDB 时保留内容、建立基线并隔离旧操作", async ({
  page: p,
}) => {
  await p.addInitScript(() => {
    if (sessionStorage.upgraded) return;
    sessionStorage.upgraded = "1";
    const req = indexedDB.open("luma", 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore("cellHeads");
      db.createObjectStore("outbox", { autoIncrement: true }).add({
        resourceId: "intro",
        baseRevision: 6,
        mutationId: "legacy",
      });
      db.createObjectStore("resources", { keyPath: "id" }).add({
        id: "intro",
        revision: 7,
        parent: null,
        kind: "note",
        title: "旧工作区",
        doc: {
          type: "doc",
          content: [
            {
              type: "paragraph",
              attrs: { block_id: "old-paragraph" },
              content: [{ type: "text", text: "保留的正文" }],
            },
          ],
        },
      });
    };
    req.onsuccess = () => req.result.close();
  });
  await p.goto("/#intro");
  await expect(title(p)).toHaveValue("旧工作区");
  await title(p).fill("新版本");
  await saved(p);
  await p.reload();
  await expect(p.locator(".tiptap")).toHaveText("保留的正文");
  await history(p);
  await p.getByText("设为比较起点").click();
  await p.getByText("初始版本", { exact: true }).click();
  await expect(p.getByText(/v8 → v7/)).toBeVisible();
  await expect(p.getByText("改为与当前内容比较")).toBeVisible();
});
