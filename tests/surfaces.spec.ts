import { expect, test } from "@playwright/test";
test("表格紧凑页头、独立浮层色、优先级改色和重排持久化", async ({
  page: p,
}) => {
  await p.emulateMedia({ colorScheme: "dark" });
  await p.goto("/#plan");
  const canvas = p.locator(".vgrid canvas");
  await expect(canvas).toBeVisible();
  const rect = (await canvas.boundingBox())!;
  expect(rect.y).toBeLessThanOrEqual(145);
  const cell = (y: number) =>
    canvas.click({ position: { x: rect.width * 0.56, y } });
  const dot = (name: string) =>
    p
      .getByRole("option", { name, exact: true })
      .locator("span[aria-hidden=true]")
      .first();
  await cell(56);
  await expect(p.locator('[data-slot="select-content"]')).toHaveCSS(
    "background-color",
    "rgb(38, 38, 38)",
  );
  await expect(dot("P0")).toHaveCSS("background-color", "rgb(239, 83, 80)");
  await expect(dot("P1")).toHaveCSS("background-color", "rgb(245, 158, 11)");
  await expect(dot("P2")).toHaveCSS("background-color", "rgb(59, 130, 246)");
  await p.keyboard.press("Escape");
  await cell(16);
  await p.getByLabel("选项颜色 1").click();
  await p.getByLabel("自定义颜色").fill("invalid");
  await expect(p.getByLabel("应用颜色")).toBeDisabled();
  await p.getByLabel("自定义颜色").fill("#a54ecc");
  await p.getByLabel("应用颜色").click();
  await p.getByLabel("移动选项 1").press("ArrowDown");
  await p.getByRole("button", { name: "保存", exact: true }).click();
  await expect(p.getByRole("status")).toHaveAttribute("aria-busy", "false");
  await p.reload();
  await cell(56);
  await expect(dot("P0")).toHaveCSS("background-color", "rgb(165, 78, 204)");
  await expect(p.getByRole("option", { name: "P0" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await p.keyboard.press("Escape");
  await cell(16);
  await p.getByLabel("选项颜色 2").click();
  await p.getByText("恢复默认颜色").click();
  await expect(p.getByLabel("单选选项 2")).toHaveCSS(
    "--option-color",
    "#ef5350",
  );
  await p.getByLabel("选项颜色 2").click();
  await expect(p.getByLabel("#ef5350")).toHaveAttribute("aria-pressed", "true");
});
test("顶部 Logo 切换工作区，菜单向下展开", async ({ page: p }) => {
  await p.goto("/#plan");
  const trigger = p.getByLabel("切换工作区");
  await expect(trigger).toContainText("仅本机");
  const anchor = (await trigger.boundingBox())!;
  expect(anchor.y).toBeLessThan(12);
  await expect(trigger.locator(".brand-mark")).toBeVisible();
  await trigger.click();
  const menu = p.getByRole("menu");
  await expect(menu.getByText("登录同步")).toBeVisible();
  await expect(menu.getByText("个人设置")).toBeVisible();
  expect((await menu.boundingBox())!.y).toBeGreaterThanOrEqual(
    anchor.y + anchor.height,
  );
});
test("快速写入不闪烁，持续保存延迟显示并保留至少 400ms", async ({
  page: p,
}) => {
  await p.goto("/#plan");
  const status = p.getByRole("status");
  const title = p.getByLabel("标题", { exact: true });
  await expect(p.locator(".vgrid canvas")).toBeVisible();
  await p.evaluate(() => {
    const el = document.querySelector('[role="status"]')!;
    new MutationObserver(() => {
      if (el.textContent === "保存中…")
        document.body.dataset.saving = String(performance.now());
      else if (document.body.dataset.saving)
        document.body.dataset.saved = String(performance.now());
    }).observe(el, { subtree: true, childList: true, characterData: true });
  });
  await title.fill("快速写入");
  await expect(status).toHaveAttribute("aria-busy", "false");
  expect(await p.locator("body").getAttribute("data-saving")).toBeNull();
  await p.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open("luma");
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result,
            tx = db.transaction("resources", "readwrite"),
            store = tx.objectStore("resources");
          const start = performance.now();
          function hold() {
            store.get("plan").onsuccess = () => {
              resolve();
              if (
                !document.body.dataset.release &&
                performance.now() - start < 4000
              )
                hold();
              else db.close();
            };
          }
          hold();
        };
      }),
  );
  await title.fill("持久化");
  await expect(status).toHaveAttribute("aria-busy", "true");
  await expect(status).toHaveText("保存中…");
  await p.evaluate(() => (document.body.dataset.release = "yes"));
  await expect(status).toHaveText("已保存到本地");
  expect(
    await p.evaluate(
      () =>
        Number(document.body.dataset.saved) -
        Number(document.body.dataset.saving),
    ),
  ).toBeGreaterThanOrEqual(390);
  await p.reload();
  await expect(title).toHaveValue("持久化");
});
