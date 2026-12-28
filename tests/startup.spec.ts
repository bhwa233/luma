import { expect, test } from "@playwright/test";

for (const [theme, width] of [
  ["dark", 1320],
  ["light", 1320],
  ["system", 1320],
  ["dark", 390],
] as const) {
  test(`${width}px 刷新 interview 时模块加载前使用 ${theme} 主题，加载后保留笔记`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 820 });
    const dark = theme !== "light";
    await page.emulateMedia({
      colorScheme: theme === "dark" ? "light" : "dark",
    });
    await page.addInitScript((value) => {
      localStorage.theme = value;
    }, theme);
    await page.goto("/#interview");
    const title = page.getByLabel("标题", { exact: true });
    await expect(title).toHaveValue("用户访谈");
    await title.fill("已保存的访谈");
    await expect(page.getByRole("status", { includeHidden: true })).toHaveText(
      "已保存到本地",
    );
    let resume!: () => void;
    const gate = new Promise<void>((resolve) => {
      resume = resolve;
    });
    await page.route("**/src/main.tsx*", async (route) => {
      await gate;
      await route.continue();
    });
    await page.reload({ waitUntil: "commit" });
    const logo = await page.locator(".boot b svg:first-child").boundingBox();
    const color = dark ? "rgb(17, 17, 17)" : "rgb(255, 255, 255)";
    try {
      await expect(page.locator(".boot")).toBeVisible();
      await expect(page.locator(".boot-page")).toContainText("已保存的访谈");
      await expect(page.locator("[contenteditable]")).toHaveCount(0);
      await expect(page.locator("html")).toHaveCSS("background-color", color);
      await expect(page.locator(".workspace")).toHaveCount(0);
    } finally {
      resume();
    }
    await expect(title).toHaveValue("已保存的访谈");
    await expect(page.locator(".boot")).toHaveCount(0);
    expect(logo).not.toBeNull();
    expect(
      await page
        .locator(width < 760 ? "header .brand-mark" : ".brand .brand-mark")
        .boundingBox(),
    ).toEqual(logo);
    await expect(page.locator("body")).toHaveCSS("background-color", color);
  });
}

test("笔记先打开，延迟返回的目录不会覆盖提前输入的内容", async ({ page }) => {
  await page.goto("/#interview");
  const title = page.getByLabel("标题", { exact: true });
  await expect(title).toHaveValue("用户访谈");
  await page.addInitScript(() => {
    const getAll = IDBObjectStore.prototype.getAll;
    IDBObjectStore.prototype.getAll = function (...args) {
      const request = getAll.apply(this, args);
      if (this.name === "resources" && !sessionStorage.held) {
        sessionStorage.held = document.querySelector(".tiptap")
          ? "mounted"
          : "missing";
        // Delay delivery of the old read without blocking the actual transaction.
        const target: EventTarget = request;
        const add = target.addEventListener.bind(target);
        target.addEventListener = (event, listener, options) => {
          if (event !== "success" || typeof listener !== "function")
            return add(event, listener, options);
          add("success", (e) =>
            window.addEventListener(
              "release-read",
              () => listener.call(request, e),
              { once: true },
            ),
          );
        };
      }
      return request;
    };
  });
  await page.reload();
  await expect(title).toHaveValue("用户访谈");
  await expect
    .poll(() => page.evaluate(() => sessionStorage.held))
    .toBe("mounted");
  await expect(page.locator(".workspace")).toHaveAttribute("aria-busy", "true");
  const share = page.getByRole("button", { name: "分享", exact: true });
  const toolbarPositions = () =>
    page.locator("header button, header small").evaluateAll((elements) =>
      elements.map((element) => {
        const { x, y } = element.getBoundingClientRect();
        return [x, y];
      }),
    );
  await expect(share).toBeDisabled();
  await expect(share).toHaveCSS("opacity", "1");
  const positions = await toolbarPositions();
  await expect(page.locator("aside .boot-tree")).toContainText("迭代计划");
  await title.fill("抢先编辑");
  await expect(page.getByRole("status")).toHaveText("已保存到本地");
  await page.evaluate(() => window.dispatchEvent(new Event("release-read")));
  await expect(page.locator(".workspace")).toHaveAttribute(
    "aria-busy",
    "false",
  );
  await expect(share).toBeEnabled();
  expect(await toolbarPositions()).toEqual(positions);
  await expect(title).toHaveValue("抢先编辑");
  await expect(
    page.getByRole("navigation").getByText("迭代计划"),
  ).toBeVisible();
  await page.reload();
  await expect(title).toHaveValue("抢先编辑");
});

test("快照遵守工作区与父目录可见性，正文不写入 Web Storage", async ({
  page,
}) => {
  await page.goto("/#interview");
  const title = page.getByLabel("标题", { exact: true });
  await expect(title).toHaveValue("用户访谈");
  await page.locator(".tiptap").fill("访客私密内容 <img src=x>");
  await expect(page.getByRole("status")).toHaveText("已保存到本地");
  const blocked = async (callback: () => Promise<void>) => {
    let resume!: () => void;
    const gate = new Promise<void>((resolve) => {
      resume = resolve;
    });
    await page.route(
      "**/src/main.tsx*",
      async (route) => {
        await gate;
        await route.continue();
      },
      { times: 1 },
    );
    await page.reload({ waitUntil: "commit" });
    try {
      await page.waitForFunction(() => !!window.lumaStartup);
      await page.evaluate(() => window.lumaStartup);
      await callback();
    } finally {
      resume();
    }
    await expect(page.locator(".workspace")).toHaveAttribute(
      "aria-busy",
      "false",
    );
  };
  await blocked(async () => {
    await expect(page.locator(".boot-page")).toContainText(
      "访客私密内容 <img src=x>",
    );
    await expect(page.locator(".boot-page img")).toHaveCount(0);
    expect(
      await page.evaluate(() => JSON.stringify([localStorage, sessionStorage])),
    ).not.toContain("访客私密内容");
  });
  await page.evaluate(() =>
    localStorage.setItem(
      "luma-profile",
      JSON.stringify({
        userId: "test-owner",
        name: "Owner",
        email: "owner@example.org",
      }),
    ),
  );
  await blocked(async () => {
    await expect(page.locator(".boot-page")).toHaveCount(0);
  });
  await expect(page.locator(".tiptap")).not.toContainText("访客私密内容");
  await page.evaluate(async () => {
    localStorage.removeItem("luma-profile");
    const db = await new Promise<IDBDatabase>((resolve) => {
      const r = indexedDB.open("luma");
      r.onsuccess = () => resolve(r.result);
    });
    const tx = db.transaction("resources", "readwrite"),
      store = tx.objectStore("resources");
    const r = store.get("luma");
    r.onsuccess = () => store.put({ ...r.result, deleted: true });
    await new Promise<void>((resolve) => {
      tx.oncomplete = () => resolve();
    });
    db.close();
  });
  await blocked(async () => {
    await expect(page.locator(".boot-page")).toHaveCount(0);
  });
  await expect(page.locator("body")).not.toContainText("访客私密内容");
});

test("富文本和展开的目录在主模块前显示，标题、列表、正文和目录位置保持一致", async ({
  page,
}) => {
  await page.goto("/#intro");
  await expect(page.locator(".tiptap h2")).toHaveText("减少切换");
  await expect(page.locator("aside nav .row.selected")).toContainText(
    "产品设计原则",
  );
  let resume!: () => void;
  const gate = new Promise<void>((resolve) => {
    resume = resolve;
  });
  await page.route("**/src/main.tsx*", async (route) => {
    await gate;
    await route.continue();
  });
  await page.reload({ waitUntil: "commit" });
  const positions = (before: boolean) =>
    page.evaluate((boot) => {
      const root = boot ? ".boot-body" : ".tiptap";
      return [
        ...document.querySelectorAll(
          root +
            " h2," +
            root +
            " p," +
            (boot ? ".boot-tree > div span" : "aside nav .row span"),
        ),
      ].map((el) => {
        const { x, y } = el.getBoundingClientRect();
        return [el.textContent, x, y];
      });
    }, before);
  let previous;
  try {
    await expect(page.locator(".boot-tree .selected")).toHaveText(
      "产品设计原则",
    );
    await expect(page.locator(".boot-tree")).toContainText("迭代计划");
    await expect(page.locator(".boot-body h2")).toHaveText("减少切换");
    await expect(page.locator(".boot-body ol strong")).toHaveCount(2);
    await expect(page.locator(".boot-body input:checked")).toHaveCount(2);
    await expect(page.locator(".workspace")).toHaveCount(0);
    previous = await positions(true);
  } finally {
    resume();
  }
  await expect(page.locator(".workspace")).toHaveAttribute(
    "aria-busy",
    "false",
  );
  expect(await positions(false)).toEqual(previous);
});

test("v3 工作区升级时回填目录，排除已删除资源、记录详情和正文", async ({
  page,
}) => {
  await page.addInitScript(() => {
    if (sessionStorage.seeded) return;
    sessionStorage.seeded = "yes";
    const req = indexedDB.open("luma", 3);
    req.onupgradeneeded = () => {
      const db = req.result;
      const store = db.createObjectStore("resources", { keyPath: "id" });
      db.createObjectStore("history", { keyPath: ["resourceId", "revision"] });
      db.createObjectStore("control");
      db.createObjectStore("outbox", { autoIncrement: true });
      db.createObjectStore("cellHeads");
      db.createObjectStore("assets", { keyPath: "id" });
      db.createObjectStore("annotations", { keyPath: "id" });
      const note = {
        id: "intro",
        parent: null,
        kind: "note",
        revision: 0,
        title: "升级笔记",
        doc: {
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: [{ type: "text", text: "正文仅在资源表" }],
            },
          ],
        },
      };
      store.add(note);
      store.add({ ...note, id: "deleted", deleted: true });
      store.add({ ...note, id: "hidden", detailOf: { table: "t", row: "r" } });
    };
    req.onsuccess = () => req.result.close();
  });
  await page.goto("/#intro");
  await expect(page.locator(".tiptap")).toHaveText("正文仅在资源表");
  const title = page.getByLabel("标题", { exact: true });
  const rows = () =>
    page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve) => {
        const r = indexedDB.open("luma");
        r.onsuccess = () => resolve(r.result);
      });
      const req = db.transaction("directory").objectStore("directory").getAll();
      db.close();
      return new Promise<unknown[]>((resolve) => {
        req.onsuccess = () => resolve(req.result);
      });
    });
  const expected = {
    id: "intro",
    parent: null,
    kind: "note",
    title: "升级笔记",
  };
  expect(await rows()).toEqual([expected]);
  await title.fill("更新标题");
  await expect.poll(rows).toEqual([{ ...expected, title: "更新标题" }]);
  await page.reload();
  await expect(title).toHaveValue("更新标题");
  await expect(page.locator(".tiptap")).toHaveText("正文仅在资源表");
});

test("启动模块临时断开时自动恢复原页，成功后重置重试次数", async ({ page }) => {
  let requests = 0;
  await page.route("**/src/main.tsx*", (route) =>
    ++requests % 2 ? route.abort("connectionreset") : route.continue(),
  );
  await page.goto("/#interview", { waitUntil: "commit" });
  const title = page.getByLabel("标题", { exact: true });
  await expect(title).toHaveValue("用户访谈", { timeout: 8000 });
  expect(requests).toBe(2);
  await title.fill("重试后仍保留本地内容");
  await expect(page.getByRole("status")).toHaveText("已保存到本地");
  await page.reload({ waitUntil: "commit" });
  await expect(title).toHaveValue("重试后仍保留本地内容", { timeout: 8000 });
  expect(requests).toBe(4);
  await expect(page).toHaveURL(/#interview$/);
});

test("启动模块连续返回 HTML 时允许提前手动恢复", async ({ page }) => {
  let requests = 0;
  const path = "**/src/main.tsx*";
  await page.route(path, (route) => {
    requests++;
    return route.fulfill({ contentType: "text/html", body: "<html></html>" });
  });
  await page.goto("/#intro", { waitUntil: "commit" });
  const retry = page.getByRole("button", { name: /启动脚本加载失败/ });
  await expect(retry).toBeVisible({ timeout: 8000 });
  expect(requests).toBe(2);
  await page.unroute(path);
  await retry.click();
  await expect(page.getByLabel("标题", { exact: true })).toHaveValue("产品设计原则");
});

test("发布切换期间多次缺失脚本，退避重试并在上限后停止", async ({ page }) => {
  test.setTimeout(55000);
  let requests = 0;
  const path = "**/src/main.tsx*";
  await page.route(path, (route) => {
    requests++;
    return route.fulfill({ status: 404, body: "Not found" });
  });
  await page.goto("/#interview", { waitUntil: "commit" });
  await expect.poll(() => requests, { timeout: 43000 }).toBe(5);
  await expect(page.getByRole("button", { name: /启动脚本加载失败/ })).toBeVisible();
  await page.unroute(path);
  await page.getByRole("button", { name: /启动脚本加载失败/ }).click();
  await expect(page.getByLabel("标题", { exact: true })).toHaveValue("用户访谈");
});
