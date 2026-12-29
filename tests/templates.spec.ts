import { test, expect, type Page } from "@playwright/test";
import {
  validateResources,
  type Resource,
} from "../packages/contracts/src/index";
const title = (p: Page) => p.getByLabel("标题", { exact: true });
const dialog = (p: Page) => p.getByRole("dialog");
const choose = async (p: Page) => {
  await p.getByLabel("新建类型").click();
  await expect(p.getByText("从任务模板创建")).toHaveCount(0);
  await p.getByRole("menuitem", { name: "从模板创建" }).click();
};
const saveAs = async (p: Page, name: string) => {
  await p.getByLabel("更多", { exact: true }).click();
  await p.getByRole("menuitem", { name: "保存为模板" }).click();
  await p.getByLabel("模板名称").fill(name);
  await dialog(p).getByRole("button", { name: "保存", exact: true }).click();
};
async function current(p: Page) {
  await expect(p.getByRole("status")).toHaveText("已保存到本地");
  return p.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const r = indexedDB.open("luma");
      r.onsuccess = () => resolve(r.result);
    });
    const req = db
      .transaction("resources")
      .objectStore("resources")
      .get(location.hash.slice(1));
    db.close();
    return new Promise<Resource>((resolve) => {
      req.onsuccess = () => resolve(req.result);
    });
  });
}
test("三种内置表格模板保留字段和视图，文件夹内创建落在指定目录", async ({
  page: p,
}) => {
  await p.goto("/#intro");
  for (const [name, first] of [
    ["任务管理", "任务"],
    ["项目管理", "项目名称"],
    ["读书清单", "书名"],
  ]) {
    const folder = p.getByText("灵感创作", { exact: true }).first();
    await folder.hover();
    await folder.locator("../..").getByLabel("在文件夹中新建").click();
    await p.getByRole("menuitem", { name: "从模板创建" }).click();
    await dialog(p).getByRole("button", { name }).click();
    await expect(title(p)).toHaveValue(name);
    await expect(p.locator(".crumb")).toContainText("灵感创作");
    await expect(p.getByText("暂无记录")).toBeVisible();
    const table = await current(p);
    if (table.kind !== "table") throw Error();
    validateResources([{ ...table, parent: null }]);
    expect(table.views?.map((v) => v.layout)).toEqual([
      "grid",
      "board",
      "calendar",
    ]);
    expect(table.fields?.[0].title).toBe(first);
    await p.getByText("新增行").click();
    const input = p.getByRole("textbox", { name: first, exact: true });
    await input.fill("演示");
    await input.press("Enter");
    await current(p);
  }
});
test("笔记模板可重命名、删除，内容独立，重载后仍可复用", async ({
  page: p,
}) => {
  await p.goto("/#intro");
  await saveAs(p, "我的笔记");
  await expect(dialog(p)).toHaveCount(0);
  const source = await current(p);
  await p.locator(".tiptap").fill("改写原文");
  await current(p);
  await p.reload();
  await choose(p);
  await p.getByLabel("重命名模板 我的笔记").click();
  await p.getByLabel("模板名称").fill("新名字");
  await dialog(p).getByRole("button", { name: "保存", exact: true }).click();
  await dialog(p).getByRole("button", { name: "新名字", exact: true }).click();
  await expect(title(p)).toHaveValue("新名字");
  await expect(p.locator(".tiptap h2")).toHaveText("减少切换");
  const copy = await current(p);
  if (copy.kind !== "note" || source.kind !== "note") throw Error();
  expect(copy.id).not.toBe(source.id);
  expect(copy.doc.content?.[0].attrs?.block_id).not.toBe(
    source.doc.content?.[0].attrs?.block_id,
  );
  await saveAs(p, "新名字");
  await expect(dialog(p).getByRole("alert")).toHaveText("模板名称已存在");
  await p.keyboard.press("Escape");
  await choose(p);
  await p.getByLabel("删除模板 新名字").click();
  await p.getByRole("button", { name: "确认删除模板" }).click();
  await expect(
    dialog(p).getByText("将笔记或表格保存为模板，方便下次复用。"),
  ).toBeVisible();
  await p.reload();
  await expect(title(p)).toHaveValue("新名字");
  await choose(p);
  await expect(dialog(p).getByText("新名字")).toHaveCount(0);
  await dialog(p).getByText("模板回收站").click();
  await dialog(p).getByRole("button", { name: "恢复", exact: true }).click();
  await expect(p.getByLabel("删除模板 新名字")).toBeVisible();
});
test("表格模板不带原记录，支持从模板弹窗保存", async ({ page: p }) => {
  await p.goto("/#plan");
  await expect(p.locator("canvas")).toBeVisible();
  const original = await current(p);
  await choose(p);
  await p.getByRole("button", { name: "保存当前页为模板" }).click();
  await p.getByLabel("模板名称").fill("空白计划");
  await dialog(p).getByRole("button", { name: "保存", exact: true }).click();
  await dialog(p)
    .getByRole("button", { name: "空白计划", exact: true })
    .click();
  await expect(title(p)).toHaveValue("空白计划");
  await expect(p.getByText("暂无记录")).toBeVisible();
  const copy = await current(p);
  if (copy.kind !== "table" || original.kind !== "table") throw Error();
  expect(copy.rows).toEqual([]);
  expect(copy.rules).toBeUndefined();
  expect(copy.fields).toEqual(original.fields);
  expect(copy.views).toEqual(original.views);
  expect(copy.id).not.toEqual(original.id);
});
test("窄屏英文模板菜单可用", async ({ page: p }) => {
  await p.setViewportSize({ width: 390, height: 810 });
  await p.addInitScript(() => localStorage.setItem("luma-language", "en"));
  await p.goto("/#intro");
  await p.getByLabel("Expand sidebar").click({ timeout: 3000 });
  await p.locator(".new button").last().click();
  await p.getByRole("menuitem", { name: "Create from template" }).click();
  await expect(dialog(p)).not.toContainText(/[\u4e00-\u9fff]/);
  await dialog(p).getByRole("button", { name: "Reading list" }).click();
  await expect(p.getByLabel("Title", { exact: true })).toHaveValue("Reading list");
});

test("从 v4 升级保留目录和正文，模板按工作区隔离", async ({ page: p }) => {
  await p.addInitScript(() => {
    if (sessionStorage.seeded) return;
    sessionStorage.seeded = "yes";
    const req = indexedDB.open("luma", 4);
    req.onupgradeneeded = () => {
      const db = req.result;
      const row = {
        id: "intro",
        parent: null,
        kind: "note",
        title: "旧版笔记",
      };
      db.createObjectStore("directory", { keyPath: "id" }).add(row);
      db.createObjectStore("resources", { keyPath: "id" }).add({
        ...row,
        revision: 0,
        doc: {
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: [{ type: "text", text: "旧版正文" }],
            },
          ],
        },
      });
      db.createObjectStore("history", { keyPath: ["resourceId", "revision"] });
      db.createObjectStore("outbox", { autoIncrement: true });
      for (const name of ["control", "cellHeads", "annotations", "assets"])
        db.createObjectStore(name);
    };
    req.onsuccess = () => req.result.close();
  });
  await p.goto("/#intro");
  await expect(p.locator(".tiptap")).toHaveText("旧版正文");
  await saveAs(p, "访客模板");
  await expect(dialog(p)).toHaveCount(0);
  await p.reload();
  await expect(p.locator("aside nav")).toContainText("旧版笔记");
  await choose(p);
  await expect(dialog(p).getByText("访客模板")).toBeVisible();
  await p.evaluate(() =>
    localStorage.setItem(
      "luma-profile",
      JSON.stringify({
        userId: "template-user",
        email: "t@example.com",
        name: "Test",
      }),
    ),
  );
  await p.reload();
  await choose(p);
  await expect(
    dialog(p).getByText("将笔记或表格保存为模板，方便下次复用。"),
  ).toBeVisible();
  await expect(dialog(p)).not.toContainText("访客模板");
});
