import { chromium, expect } from "@playwright/test";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

// Exercise the current sources against the isolated Worker, even when the
// local public assets predate the change. Never point at a user's workspace.
export async function boardSync(base, both) {
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base) || !process.env.LUMA_TEST_STATE)
    throw Error("test origin required");
  const root = fileURLToPath(new URL("../apps/web/", import.meta.url));
  const { createServer } = await import(
    createRequire(root + "package.json").resolve("vite")
  );
  const server = await createServer({
    root,
    cacheDir: process.env.LUMA_TEST_STATE + "/vite",
    logLevel: "error",
    server: {
      host: "127.0.0.1",
      port: 0,
      proxy: { "/api": { target: base, ws: true } },
    },
  });
  let browser;
  try {
    await server.listen();
    const url = server.resolvedUrls.local[0];
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_PATH,
    });
    async function connect() {
      const p = await browser.newPage();
      p.setDefaultTimeout(16000);
      await p.goto(url);
      await expect(p.locator(".wb-grid")).toBeVisible({ timeout: 16000 });
      await p.getByLabel("切换工作区").click();
      await p.getByText("个人设置", { exact: true }).click();
      await p.getByRole("button", { name: "登录同步", exact: true }).click();
      await p.getByLabel("邮箱").fill("test@example.org");
      await p
        .getByLabel("密码", { exact: true })
        .fill(process.env.LUMA_TEST_KEY);
      await p.getByRole("button", { name: "登录并连接" }).click();
      await expect(p.getByRole("status")).toHaveText("已同步", {
        timeout: 12000,
      });
      await expect(
        p.getByRole("tab", { name: "Project", exact: true }),
      ).toBeVisible();
      return p;
    }
    const a = await connect(),
      b = await connect();
    const before = await both("query_board");
    const name = "Sync " + randomUUID().slice(0, 8);
    const edit = await both("edit_board_tiles", {
      id: "luma-default-board",
      expectedRevision: before.revision,
      mutationId: randomUUID(),
      edits: [
        {
          op: "update",
          tileId: before.board.tiles[0].id,
          patch: { title: name },
        },
      ],
    });
    for (const p of [a, b])
      await expect(p.locator(".wb-head").first()).toContainText(name, {
        timeout: 16000,
      });
    await a.getByRole("button", { name: "编辑布局" }).click();
    await a.getByLabel("操作 " + name).click();
    await a.getByRole("menuitem", { name: "复制" }).click();
    await a.getByRole("button", { name: "完成", exact: true }).click();
    await expect(b.locator(".wb-tile")).toHaveCount(
      edit.board.tiles.length + 1,
      { timeout: 16000 },
    );
    const after = await both("query_board");
    expect(after.revision).toBe(edit.revision + 1);
    expect(after.board.tiles).toHaveLength(edit.board.tiles.length + 1);
    console.log("Two browsers, MCP and HTTP share one persisted home");
  } finally {
    await browser?.close();
    await server.close();
  }
}
