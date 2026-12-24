import { expect, test, type Page } from "@playwright/test";
import { publicLinkHtml } from "../apps/worker/src/public-link-html";
const canvas = (p: Page) => p.locator(".vgrid canvas").first();
const saved = (p: Page) =>
  expect(p.getByRole("status")).toHaveText("已保存到本地");
const values = ["1，5，3，8", "-3 0 7.5 5", "不是数字", "", "8,8,8", "1;3;0;9"];
async function seed(p: Page, count = 6) {
  await p.emulateMedia({ colorScheme: "dark" });
  await p.goto("/#plan");
  await p.getByLabel("导入导出").click();
  await p.getByLabel("导入预览").setInputFiles({
    name: "拍摄项目.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "项目,趋势,状态\n" +
        Array.from({ length: count }, (_, i) => values[i % values.length])
          .map((v, i) => "素材" + i + ',"' + v + '",待审核')
          .join("\n"),
    ),
  });
  await p.getByRole("button", { name: "导入 · " + count + " 条记录" }).click();
  await expect(p.getByLabel("标题", { exact: true })).toHaveValue("拍摄项目");
  await canvas(p).waitFor();
}
async function click(p: Page, x: number, y: number) {
  const c = canvas(p);
  await c.click({ position: { x: (await c.boundingBox())!.width * x, y } });
}
async function pixels(
  p: Page,
  x: number,
  y: number,
  color: "line" | "green" | "header" | "video",
) {
  return canvas(p).evaluate(
    (el, { x, y, color }) => {
      const c = el as HTMLCanvasElement;
      const scale = c.width / c.getBoundingClientRect().width;
      const data = c
        .getContext("2d")!
        .getImageData(
          c.width * x - 93 * scale,
          (y - 14) * scale,
          186 * scale,
          28 * scale,
        ).data;
      let n = 0;
      for (let i = 0; i < data.length; i += 4) {
        const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
        if (
          color === "green"
            ? g > 165 && r < 50 && b < 70
            : color === "video"
              ? r > 180 && g < 80 && b < 70
              : color === "header"
                ? b - r > 25 && b > 50
                : b > 150 && b - g > 45
        )
          n++;
      }
      return n / (scale * scale);
    },
    { x, y, color },
  );
}
test("趋势图保留编辑与复制原文，表头只跟随选中列", async ({
  page: p,
  context,
}) => {
  test.setTimeout(38000);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await seed(p);
  await click(p, 0.5, 18);
  await p.getByLabel("字段用途").click();
  await p.getByRole("option", { name: "迷你趋势图" }).click();
  await p.getByRole("button", { name: "保存", exact: true }).click();
  await saved(p);
  await p.reload();
  await canvas(p).waitFor();
  const b = (await canvas(p).boundingBox())!;
  await p.mouse.move(b.x + b.width * 0.15, b.y + 55);
  await p.mouse.down();
  await p.mouse.move(b.x + b.width * 0.5, b.y + 98, { steps: 10 });
  await p.mouse.up();
  await p.mouse.move(b.x - 30, b.y);
  for (const x of [0.15, 0.5])
    await expect.poll(() => pixels(p, x, 17, "header")).toBeGreaterThan(2400);
  expect(await pixels(p, 0.85, 17, "header")).toBeLessThan(200);
  await click(p, 0.85, 98);
  await expect.poll(() => pixels(p, 0.5, 17, "header")).toBeLessThan(200);
  await expect.poll(() => pixels(p, 0.5, 55, "line")).toBeGreaterThan(80);
  expect(await pixels(p, 0.5, 139, "line")).toBe(0);
  await click(p, 0.5, 55);
  await p.keyboard.press("Control+c");
  await expect
    .poll(() => p.evaluate(() => navigator.clipboard.readText()))
    .toBe(values[0]);
  await canvas(p).dblclick({ position: { x: b.width * 0.5, y: 55 } });
  const input = p.getByRole("textbox", { name: "趋势", exact: true });
  await expect(input).toHaveValue(values[0]);
  await input.fill("改为普通文字");
  await input.press("Enter");
  await saved(p);
  await expect.poll(() => pixels(p, 0.5, 55, "line")).toBeLessThan(25);
});
test("附件网格渲染图片、视频与音频，复制与打开使用原文件", async ({
  page: p,
  context,
}) => {
  test.setTimeout(40000);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await p.addInitScript(() => {
    const make = URL.createObjectURL,
      revoke = URL.revokeObjectURL;
    const active = new Set<string>();
    Object.assign(window, { activePreviews: active });
    URL.createObjectURL = (file) => {
      const url = make(file);
      if (file instanceof Blob && file.type === "image/png") active.add(url);
      return url;
    };
    URL.revokeObjectURL = (url) => {
      active.delete(url);
      revoke(url);
    };
  });
  await seed(p, 38);
  await p.getByLabel("新增字段").click();
  await p.getByLabel("字段名称").fill("素材");
  await p.getByLabel("字段类型").click();
  await p.getByRole("option", { name: "附件", exact: true }).click();
  await p.getByText("创建字段").click();
  await saved(p);
  const files = await p.evaluate(async () => {
    const c = document.createElement("canvas");
    c.width = 60;
    c.height = 40;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#00ff00";
    ctx.fillRect(0, 0, 60, 40);
    const image = c.toDataURL().split(",")[1];
    const stream = c.captureStream(12);
    const recorder = new MediaRecorder(stream, { mimeType: "video/webm" });
    const data = new Promise<Blob>(
      (resolve) => (recorder.ondataavailable = (e) => resolve(e.data)),
    );
    recorder.start();
    ctx.fillStyle = "#ff0000";
    ctx.fillRect(0, 0, 60, 40);
    await new Promise((resolve) => setTimeout(resolve, 280));
    recorder.stop();
    const blob = await data;
    stream.getTracks().forEach((t) => t.stop());
    return [
      image,
      btoa(String.fromCharCode(...new Uint8Array(await blob.arrayBuffer()))),
    ];
  });
  for (const [i, [name, mimeType]] of [
    ["照片.png", "image/png"],
    ["短片.webm", "video/webm"],
    ["录音.wav", "audio/wav"],
    ["说明.txt", "text/plain"],
  ].entries()) {
    await click(p, 0.875, 55 + 42 * i);
    const upload = p.getByLabel("上传表格附件");
    await upload.setInputFiles({
      name,
      mimeType,
      buffer: files[i]
        ? Buffer.from(files[i], "base64")
        : Buffer.from("fixture" + i),
    });
    await expect(upload).toHaveCount(0);
    await saved(p);
  }
  await p.reload();
  await canvas(p).waitFor();
  await expect.poll(() => pixels(p, 0.875, 55, "green")).toBeGreaterThan(200);
  await expect.poll(() => pixels(p, 0.875, 97, "video")).toBeGreaterThan(120);
  const active = () =>
    p.evaluate(
      () =>
        (window as unknown as { activePreviews: Set<string> }).activePreviews
          .size,
    );
  await expect.poll(active).toBeGreaterThan(0);
  await canvas(p).hover({ position: { x: 90, y: 145 } });
  await p.mouse.wheel(0, 1200);
  await expect.poll(active).toBe(0);
  await p.mouse.wheel(0, -1400);
  await expect.poll(() => pixels(p, 0.875, 55, "green")).toBeGreaterThan(200);
  // VTable leaves wheel interaction mode after its 100ms debounce.
  await p.waitForTimeout(150);
  await click(p, 0.625, 55);
  await p.keyboard.press("ArrowRight");
  await p.keyboard.press("Control+c");
  await expect
    .poll(() => p.evaluate(() => navigator.clipboard.readText()))
    .toBe("照片.png");
  await click(p, 0.875, 139);
  await p.locator('a[download="录音.wav"]').click();
  await expect(p.locator("audio[controls]")).toBeVisible();
  await expect(p.locator("audio")).not.toHaveAttribute("autoplay", "");
});
for (const mode of ["read", "edit"])
  test("分享趋势图 " + mode, async ({ page: p }) => {
    const changes: unknown[] = [];
    const payload = {
      live: true,
      title: "素材",
      mode,
      revision: 0,
      fields: [
        { id: "name", type: "text", title: "名称" },
        { id: "trend", type: "text", title: "趋势", sparkline: true },
        { id: "tag", type: "text", title: "状态" },
      ],
      rows: values.map((trend, i) => ({
        id: "r" + i,
        cells: { name: "素材" + i, trend, tag: "待审" },
      })),
    };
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
    await c.waitFor();
    await expect.poll(() => pixels(p, 0.5, 55, "line")).toBeGreaterThan(80);
    await c.dblclick({
      position: { x: (await c.boundingBox())!.width * 0.5, y: 55 },
    });
    const input = p.getByRole("textbox", { name: "趋势", exact: true });
    if (mode === "edit") {
      await expect(input).toHaveValue(values[0]);
      await input.fill("1,3,9");
      await input.press("Enter");
      await expect
        .poll(() => changes)
        .toEqual([{ op: "save", row: "r0", cells: { trend: "1,3,9" } }]);
    } else {
      await expect(input).toHaveCount(0);
      expect(changes).toEqual([]);
    }
  });

test.describe("触屏滚动", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 800 } });
  test("分享网格触摸滚动不触发表头菜单或修改记录", async ({ page: p }) => {
    const changes: unknown[] = [];
    const payload = {
      live: true,
      title: "进度",
      mode: "edit",
      revision: 0,
      fields: Array.from({ length: 6 }, (_, i) => ({
        id: "c" + i,
        type: "text",
        title: "字段" + i,
        sparkline: i === 1,
      })),
      rows: Array.from({ length: 36 }, (_, i) => ({
        id: "r" + i,
        cells: { c0: "第" + i + "项", c1: "1,3,4,2" },
      })),
    };
    await p.route("**/s/links/example", (r) =>
      r.fulfill({ contentType: "text/html", body: publicLinkHtml(payload) }),
    );
    await p.route("**/api/public/links/example", (r) => {
      if (r.request().method() === "POST")
        changes.push(r.request().postDataJSON());
      return r.fulfill({ json: payload });
    });
    await p.goto("/s/links/example");
    await p.getByText("切换到网格", { exact: true }).click();
    await canvas(p).waitFor();
    const b = (await canvas(p).boundingBox())!;
    const s = await p.context().newCDPSession(p);
    const x = b.x + 125,
      y = b.y + 260;
    await expect(p.getByLabel("第 1 行操作", { exact: true })).toBeInViewport();
    // At the top edge, the grid should allow the parent to consume a downward swipe.
    await p.evaluate(() => {
      const events: boolean[] = [];
      Object.assign(window, { touchEvents: events });
      window.addEventListener(
        "touchmove",
        (e) => {
          if (e.cancelable) events.push(e.defaultPrevented);
        },
        { passive: true },
      );
    });
    await s.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x, y }],
    });
    for (let i = 1; i <= 4; i++)
      await s.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x, y: y + i * 15 }],
      });
    await s.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    expect(
      await p.evaluate(
        () => (window as unknown as { touchEvents: boolean[] }).touchEvents,
      ),
    ).toContain(false);
    await expect(p.getByLabel("第 1 行操作", { exact: true })).toBeInViewport();
    await s.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x, y }],
    });
    for (let i = 1; i <= 9; i++)
      await s.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x, y: y - i * 18 }],
      });
    await s.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await expect(
      p.getByLabel("第 1 行操作", { exact: true }),
    ).not.toBeInViewport();
    await expect(p.getByRole("dialog")).toHaveCount(0);
    await expect(p.getByRole("menu")).toHaveCount(0);
    expect(
      await p.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(390);
    expect(changes).toEqual([]);
  });
});
