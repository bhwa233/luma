import { test, expect } from "@playwright/test";
import {
  boardRows,
  applyRules,
  readSheet,
  writeSheet,
  fieldUsers,
  type SheetResource,
  type Board,
} from "../packages/contracts/src";
const table: SheetResource = {
  kind: "table",
  parent: null,
  id: "t",
  revision: 1,
  title: "T",
  rows: [
    { id: "p", cells: { task: "parent" } },
    { id: "c", parentId: "p", cells: { task: "child", status: "done" } },
  ],
  views: [{ id: "v", title: "V", tree: true, filter: "已完成", sort: false }],
};
test("公开工作台只发送筛选命中行，私有视图保留父级", () => {
  const board = {
    sources: [{ table: "t", view: "v", title: "task" }],
    tiles: [],
  } as unknown as Board;
  expect(boardRows(board, [table]).map((r) => r.title)).toEqual([
    "parent",
    "child",
  ]);
  expect(boardRows(board, [table], true).map((r) => r.title)).toEqual([
    "child",
  ]);
});
test("历史笔记默认值可用于新行", () => {
  const next: SheetResource = {
    ...table,
    fields: [{ id: "n", type: "note", title: "N", defaultValue: "note1" }],
  };
  expect(applyRules({ ...next, rows: [] }, next, "web").rows[0].cells.n).toBe(
    "note1",
  );
});
test("多选筛选和高亮跟随选项 ID，字段依赖包含筛选", () => {
  const conditions = [{ field: "m", op: "hasAny" as const, value: "甲,乙" }];
  const view = {
    ...table.views![0],
    filter: "",
    conditions,
    highlights: [{ conditions, color: "#abcdef" }],
  };
  const t = {
    ...table,
    fields: [
      {
        id: "m",
        type: "multi" as const,
        title: "M",
        options: ["甲", "乙"],
        optionIds: ["a", "b"],
      },
    ],
    views: [view],
  } as SheetResource;
  expect(fieldUsers([t], t, "m")).toContain("V");
  const [wire] = writeSheet(t, { op: "command", label: "save" });
  wire.fields![0].options = ["丙", "乙"];
  const saved = readSheet(wire).views![0];
  expect(saved.conditions![0].value).toBe("丙，乙");
  expect(saved.highlights![0].conditions[0].value).toBe("丙，乙");
});
import { copySheetData } from "../apps/web/src/copySheet";
import { extra } from "../packages/formula/src/extended";
import { grantMaps, sharedMaps } from "../apps/worker/src/shared-maps";
test("复制整表重定向层级和自关联，不改原表", () => {
  const copy = copySheetData(
    {
      ...table,
      fields: [
        { id: "rel", title: "关系", type: "relation", targetTable: "t" },
      ],
      rows: [table.rows[0], { ...table.rows[1], cells: { rel: '["p"]' } }],
    },
    "new",
    true,
  );
  expect(copy.fields![0].targetTable).toBe("new");
  expect(copy.rows[1].parentId).toBe(copy.rows[0].id);
  expect(JSON.parse(copy.rows[1].cells.rel)).toEqual([copy.rows[0].id]);
  expect(table.rows[1].parentId).toBe("p");
});
test("格式化 UTC 时间不受系统夏令时跳时影响", () => {
  expect(
    extra("DATE_FORMAT", ["2026-03-08T02:30:00Z", "yyyy-MM-dd HH:mm", "UTC"]),
  ).toBe("2026-03-08 02:30");
});
test("公开独立地图允许更新记录，筛选范围发生变化时停止提供地点", async () => {
  const t: SheetResource = {
    ...table,
    rows: [],
    fields: [{ id: "loc", type: "location", title: "位置" }],
    views: [
      {
        id: "v",
        title: "地图",
        layout: "map",
        layoutField: "loc",
        sort: false,
        filter: "已完成",
      },
    ],
  };
  const policy = JSON.parse(await grantMaps(t, {}, async () => undefined, "v"));
  const resolve = async () => ({ points: [], view: t.views![0] });
  expect(
    (await sharedMaps({ ...t, revision: 2 }, policy, resolve)).has("v"),
  ).toBe(true);
  t.views![0].filter = "";
  expect((await sharedMaps(t, policy, resolve)).size).toBe(0);
});
import { entry } from "../packages/contracts/src";
test("同批两个离线冲突都生成副本，保留第三条正常编辑", async ({ page }) => {
  const entries = ["one", "two", "three"].map((id) =>
    entry({
      kind: "note",
      id,
      title: id,
      parent: null,
      revision: 0,
      doc: { type: "doc" },
    }),
  );
  const pushed: string[][] = [];
  await page.route("**/api/pull?*", (r) =>
    r.fulfill({
      json: { events: [], seq: 1, latest: 1, marks: [], assets: [] },
    }),
  );
  await page.route("**/api/push", (r) => {
    const ids = r
      .request()
      .postDataJSON()
      .events.map((e: { entry: { resourceId: string } }) => e.entry.resourceId);
    pushed.push(ids);
    const conflict = ["one", "two"].find((id) => ids.includes(id));
    return r.fulfill({ status: conflict ? 409 : 200, json: { conflict } });
  });
  await page.goto("/");
  await page.evaluate(async (entries) => {
    const path = "/src/sync.ts";
    const { sync } = await import(path);
    await sync({
      queue: async () => ({
        events: entries.map((entry) => ({ entry })),
        since: 1,
        marks: [],
        assets: [],
      }),
      history: async (id: string) => ({
        log: entries.filter((e) => e.resourceId === id),
      }),
      receive: async () => true,
    });
  }, entries);
  expect(pushed).toHaveLength(3);
  expect(pushed[2]).toEqual([
    "three",
    "conflict-" + entries[0].id,
    "conflict-" + entries[1].id,
  ]);
});
import { preserveAutomation, operationNames } from "../packages/contracts/src";
import { readFileSync } from "node:fs";
test("全部注册操作具有审计名称", () => {
  const registry = readFileSync("apps/worker/src/operations.ts", "utf8");
  const custom = readFileSync("apps/worker/src/index.ts", "utf8");
  const keys = [
    ...registry.matchAll(/^  (\w+): op\(/gm),
    ...custom.matchAll(/register\(\s*"(\w+)"/g),
  ].map((m) => m[1]);
  expect(keys.length).toBeGreaterThan(100);
  expect(keys.filter((k) => !(k in operationNames))).toEqual([]);
});
test("回滚内容保持当前快捷规则和执行记录", () => {
  const rule = {
    id: "r",
    name: "R",
    enabled: true,
    trigger: "create" as const,
    watch: "task",
    equals: "",
    target: "task",
    value: "X",
  };
  const past = { ...table, rules: [rule] };
  const current = { ...table, rules: [{ ...rule, enabled: false }], runs: [] };
  preserveAutomation(current, past);
  expect(past.rules[0].enabled).toBe(false);
  expect(past).toHaveProperty("runs", []);
});
test("仅移除指定账号的工作区和 AI 历史", async ({ page }) => {
  await page.goto("/");
  const result = await page.evaluate(async () => {
    const path = "/src/spaces.ts";
    const { clearAccountDatabases, databaseName } = await import(path);
    const names = [
      databaseName("alice"),
      databaseName("alice") + ":ai",
      databaseName("bob") + ":ai",
    ];
    for (const name of names)
      await new Promise<void>((resolve, reject) => {
        const r = indexedDB.open(name);
        r.onsuccess = () => {
          r.result.close();
          resolve();
        };
        r.onerror = () => reject(r.error);
      });
    await clearAccountDatabases("alice");
    return (await indexedDB.databases())
      .map((db) => db.name)
      .filter((k) => names.includes(k));
  });
  expect(result).toEqual(["luma:personal:bob:ai"]);
});
test("公开表单在写入文件前验证唯一性，合法提交才落库", async () => {
  const { Forms } = await import("../apps/worker/src/forms");
  const { formDefinition, digest } = await import("../packages/contracts/src");
  const t: SheetResource = {
    ...table,
    fields: [
      {
        id: "task",
        title: "名称",
        type: "text",
        constraints: { unique: true },
      },
      { id: "image", title: "图", type: "attachment" },
    ],
    views: [
      {
        id: "form",
        title: "test",
        layout: "form",
        filter: "",
        sort: false,
        form: {
          title: "test",
          submit: "Send",
          success: "OK",
          description: "",
          fields: ["image", "task"].map((id) => ({
            id,
            required: true,
            hint: "",
            hidden: false,
            value: "",
          })),
        },
      },
    ],
  };
  const version = digest(formDefinition(t, t.views![0]));
  let published = true;
  const writes: string[] = [];
  let uploads = 0,
    commits = 0;
  const sql = {
    exec: (query: string) => {
      if (query.includes("INTO") && query.includes("attachments"))
        writes.push(query);
      return {
        toArray: () =>
          published && query.includes("FROM form_links")
            ? [{ version, resource: t.id, view: "form", total: 0 }]
            : [],
        one: () => ({ n: 1 }),
      };
    },
  };
  const forms = new Forms(
    sql as unknown as SqlStorage,
    {
      FILES: {
        put: async () => {
          uploads++;
          if (uploads === 1) published = false;
        },
      },
    } as unknown as ConstructorParameters<typeof Forms>[1],
    () => t,
    () => {
      commits++;
    },
    (fn) => fn(),
  );
  const answer = {
    request: crypto.randomUUID(),
    version,
    values: { task: "parent" },
    files: {
      image: { name: "test.png", type: "image/png", data: "iVBORw0KGgo=" },
    },
  };
  const respond = () =>
    forms.respond({ token: "x".repeat(72), ip: "test", answer });
  await expect(respond()).rejects.toThrow();
  expect([uploads, commits]).toEqual([0, 0]);
  answer.values.task = "new";
  expect((await respond()).status).toBe(404);
  expect([uploads, commits]).toEqual([1, 0]);
  expect(writes).toHaveLength(1);
  expect(writes[0]).toContain("pending_attachments");
  published = true;
  expect((await respond()).status).toBe(200);
  expect([uploads, commits]).toEqual([2, 1]);
  expect(writes.at(-1)).toContain("INTO attachments");
});

test("空状态的工作台任务仍能勾选，只读视图不允许修改", () => {
  const board = {
    sources: [{ table: "t", view: "v", title: "task", status: "status" }],
    tiles: [{ type: "tasks" }],
  } as unknown as Board;
  const view = { ...table.views![0], filter: "" };
  const input = { ...table, views: [view] };
  const row = boardRows(board, [input])[0];
  expect(row.status).toBe("");
  expect(row.canToggle).toBe(true);
  expect(
    boardRows(board, [{ ...table, views: [{ ...view, readOnly: true }] }])[0]
      .canToggle,
  ).toBe(false);
});

test("删除视图需确认，可撤销且不删除记录", async ({ page: p }) => {
  await p.goto("/#plan");
  await p.getByRole("button", { name: "新建视图", exact: true }).click();
  await p.getByLabel("视图名称").fill("临时视图");
  await p.getByText("创建视图", { exact: true }).click();
  const tab = p.getByTitle("临时视图", { exact: true });
  await tab.click();
  await p.getByText("编辑当前视图", { exact: true }).click();
  await p.getByText("删除视图，保留记录").click();
  await expect(p.getByText("删除视图「临时视图」？")).toBeVisible();
  if (process.env.UX_SHOTS)
    await p.screenshot({ path: "/tmp/delete-view.png" });
  await p.getByRole("dialog").getByText("删除", { exact: true }).click();
  await expect(tab).toHaveCount(0);
  await expect(p.getByRole("status", { includeHidden: true })).toHaveText(
    "已保存到本地",
  );
  await p.keyboard.press("Control+z");
  await expect(tab).toBeVisible();
});
test("公式错误位置跟随显示字段名", async () => {
  const { formulaOffset } = await import("../packages/formula/src");
  expect(
    formulaOffset("{任务}+{不存在}", [
      { id: "long_field_id", title: "任务", type: "text" },
    ]),
  ).toBe(5);
});
