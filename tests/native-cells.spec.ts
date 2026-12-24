import { expect, test, type Page } from "@playwright/test";
import { digest } from "../packages/contracts/src/history";
import { publish } from "../packages/automation/src";
import { publicLinkHtml } from "../apps/worker/src/public-link-html";

const fields = [
  { id: "task", title: "任务", type: "text" },
  { id: "done", title: "已验收", type: "check" },
  { id: "sync", title: "自动同步", type: "check", checkDisplay: "switch" },
  { id: "mark", title: "单选标记", type: "check", checkDisplay: "radio" },
  { id: "pct", title: "完成进度", type: "number", display: "progress" },
  {
    id: "act",
    title: "操作",
    type: "button",
    buttonLabel: "同步",
    flowId: "run",
  },
];
const rows = ["85", "0", "100", ""].map((pct, i) => ({
  id: "r" + i,
  cells: {
    task: "项目" + i,
    pct,
    done: i ? "" : "1",
    sync: i ? "" : "1",
    mark: i ? "" : "1",
  },
}));
const canvas = (p: Page) => p.locator(".vgrid canvas").first();
const saved = (p: Page) =>
  expect(p.getByRole("status")).toHaveText("已保存到本地");
async function seed(p: Page) {
  await p.goto("/#plan");
  await canvas(p).waitFor();
  const flow = publish({
    id: "run",
    version: 0,
    enabled: false,
    draft: {
      name: "同步任务",
      trigger: "manual",
      condition: "",
      zone: "Asia/Shanghai",
      actions: [
        {
          kind: "set",
          field: "task",
          expression: true,
          value: 'CONCAT({task},"!")',
        },
      ],
    },
  });
  const original = await p.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((ok) => {
      const q = indexedDB.open("luma");
      q.onsuccess = () => ok(q.result);
    });
    const q = db.transaction("resources").objectStore("resources").get("plan");
    return new Promise<{ id: string; revision: number }>((ok) => {
      q.onsuccess = () => {
        db.close();
        ok(q.result);
      };
    });
  });
  const table = {
    ...original,
    fields,
    rows,
    workflows: [flow],
    views: [{ id: "default", title: "默认", filter: "", sort: false }],
  };
  await p.evaluate(
    async ({ table, hash }) => {
      const db = await new Promise<IDBDatabase>((ok) => {
        const q = indexedDB.open("luma");
        q.onsuccess = () => ok(q.result);
      });
      const tx = db.transaction(["resources", "history"], "readwrite"),
        history = tx.objectStore("history"),
        q = history.get(["plan", table.revision]);
      tx.objectStore("resources").put(table);
      q.onsuccess = () => history.put({ ...q.result, afterHash: hash });
      await new Promise<void>((ok, fail) => {
        tx.oncomplete = () => ok();
        tx.onabort = fail;
      });
      db.close();
    },
    { table, hash: digest(table) },
  );
  await p.reload();
  await canvas(p).waitFor();
}
async function click(p: Page, col: number, y = 98) {
  const c = canvas(p),
    w = (await c.boundingBox())!.width;
  await c.click({
    position: { x: Math.round((w * (col + 0.5)) / fields.length), y },
  });
}
async function accentPixels(p: Page, col: number, y: number) {
  return canvas(p).evaluate(
    (el, { col, y }) => {
      const c = el as HTMLCanvasElement,
        scale = c.width / c.getBoundingClientRect().width;
      const w = c.width / 6;
      const pixels = c
        .getContext("2d")!
        .getImageData(
          w * col + 12 * scale,
          (y - 9) * scale,
          w - 62 * scale,
          18 * scale,
        ).data;
      let count = 0;
      for (let i = 0; i < pixels.length; i += 4)
        if (pixels[i + 2] - pixels[i + 1] > 55 && pixels[i + 2] > 170) count++;
      return count / (scale * scale);
    },
    { col, y },
  );
}
test("原生布尔列可分别切换，复制显示值，切换样式保留记录", async ({
  page: p,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await p.emulateMedia({ colorScheme: "dark" });
  await seed(p);
  await expect.poll(() => accentPixels(p, 4, 55)).toBeGreaterThan(160);
  expect(await accentPixels(p, 4, 98)).toBe(0);
  expect(await accentPixels(p, 4, 181)).toBe(0);
  for (const col of [1, 2, 3]) {
    await click(p, col);
    await saved(p);
    await expect(p.getByText(/已勾选 2/)).toHaveCount(1);
    await expect.poll(() => accentPixels(p, col, 98)).toBeGreaterThan(45);
    await click(p, 0);
    for (let j = 0; j < col; j++) await p.keyboard.press("ArrowRight");
    await p.keyboard.press("Control+c");
    await expect
      .poll(() => p.evaluate(() => navigator.clipboard.readText()))
      .toBe("☑");
    await click(p, col);
    await saved(p);
    await expect(p.getByText(/已勾选 2/)).toHaveCount(0);
    await expect.poll(() => accentPixels(p, col, 98)).toBeLessThan(45);
  }
  await click(p, 1, 18);
  await p.getByLabel("显示方式", { exact: true }).click();
  await p.getByRole("option", { name: "开关", exact: true }).click();
  await p.getByRole("button", { name: "保存", exact: true }).click();
  await saved(p);
  await p.reload();
  await canvas(p).waitFor();
  await click(p, 1, 18);
  await expect(p.getByLabel("显示方式", { exact: true })).toContainText("开关");
  await expect(p.getByText(/已勾选 1/)).toHaveCount(3);
});
test("原生按钮仅在点击按钮时运行当前行一次", async ({ page: p }) => {
  await seed(p);
  await canvas(p).click({
    position: { x: (await canvas(p).boundingBox())!.width - 10, y: 55 },
  });
  await click(p, 5);
  await saved(p);
  const read = async (y: number) => {
    await canvas(p).dblclick({ position: { x: 47, y } });
    const input = p.getByRole("textbox", { name: "任务", exact: true });
    const value = await input.inputValue();
    await input.press("Escape");
    return value;
  };
  await expect.poll(() => read(98)).toBe("项目1!");
  expect(await read(55)).toBe("项目0");
});
for (const mode of ["read", "edit"])
  test("分享原生控件 " + mode, async ({ page: p }) => {
    const payload = {
      live: true,
      title: "清单",
      mode,
      revision: 0,
      fields: fields.slice(0, 5),
      rows: rows.map(({ id, cells }) => ({ id, cells: { ...cells } })),
    };
    const changes: unknown[] = [];
    await p.route("**/s/links/example", (r) =>
      r.fulfill({ contentType: "text/html", body: publicLinkHtml(payload) }),
    );
    await p.route("**/api/public/links/example", (r) => {
      if (r.request().method() === "POST") {
        changes.push(r.request().postDataJSON().change);
        return r.fulfill({ json: { revision: changes.length } });
      }
      return r.fulfill({ json: payload });
    });
    await p.goto("/s/links/example");
    const c = canvas(p);
    await expect(c).toBeVisible({ timeout: 16000 });
    for (const [i, fraction] of [0.435, 0.57, 0.715].entries()) {
      await c.click({
        position: {
          x: Math.round((await c.boundingBox())!.width * fraction),
          y: 98,
        },
      });
      if (mode === "edit") await expect.poll(() => changes.length).toBe(i + 1);
    }
    expect(changes).toEqual(
      mode === "edit"
        ? ["done", "sync", "mark"].map((key) => ({
            op: "save",
            row: "r1",
            cells: { [key]: "1" },
          }))
        : [],
    );
    await expect(
      p.getByText(mode === "edit" ? /已勾选 2/ : /已勾选 1/),
    ).toHaveCount(3);
    await p.setViewportSize({ width: 375, height: 740 });
    await expect(c).toBeVisible();
    expect(
      await p.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(375);
    // The first control should remain centered after percentage columns shrink.
    await expect
      .poll(() =>
        c.evaluate((el) => {
          const canvas = el as HTMLCanvasElement,
            scale = canvas.width / canvas.getBoundingClientRect().width;
          const pixels = canvas
            .getContext("2d")!
            .getImageData(145 * scale, 48 * scale, 16 * scale, 15 * scale).data;
          return pixels.some((v, i) => i % 4 === 2 && v - pixels[i - 2] > 45);
        }),
      )
      .toBe(true);
  });

test("切换主题后重绘原生控件和表体", async ({ page: p }) => {
  await p.emulateMedia({ colorScheme: "light" });
  await seed(p);
  const sample = () =>
    canvas(p).evaluate((el) => {
      const c = el as HTMLCanvasElement,
        scale = c.width / c.getBoundingClientRect().width;
      return c.getContext("2d")!.getImageData(95 * scale, 55 * scale, 1, 1)
        .data[0];
    });
  await expect.poll(sample).toBeGreaterThan(185);
  await p.emulateMedia({ colorScheme: "dark" });
  await expect.poll(sample).toBeLessThan(80);
  await expect.poll(() => accentPixels(p, 1, 55)).toBeGreaterThan(45);
  await p.emulateMedia({ colorScheme: "light" });
  await expect.poll(sample).toBeGreaterThan(185);
});
