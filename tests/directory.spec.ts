import { test, expect } from "@playwright/test";
for (const mobile of [false, true])
  test(
    "协作清单 · " + (mobile ? "手机批量添加" : "标签别名和标注"),
    async ({ page: p }) => {
      await p.setViewportSize(
        mobile ? { width: 390, height: 844 } : { width: 1366, height: 850 },
      );
      const rows = [
        {
          id: "1",
          label: "CPO",
          aliases: ["光模块"],
          items: ["天孚通信", "中际旭创"],
        },
        {
          id: "2",
          label: "AIDC",
          aliases: [],
          items: ["锐捷网络", "浪潮信息"],
        },
      ];
      const items = rows.flatMap((r) => r.items);
      let reads = 0;
      const changes: any[] = [];
      await p.route("**/s/links/example", (r) =>
        r.fulfill({
          contentType: "text/html",
          body: '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><link rel="stylesheet" href="/share.css"><link rel="stylesheet" href="/share-links.css"><main id="links"></main><script src="/share-links.js"></script></html>',
        }),
      );
      await p.route("**/api/public/links/example", (r) => {
        if (r.request().method() === "POST") {
          changes.push(r.request().postDataJSON());
          return r.fulfill({ json: { state: "applied" } });
        }
        return r.fulfill({
          json: {
            title: "股票题材",
            rows: ++reads === 1 ? rows : [],
            items,
            mode: "edit",
            notes: [],
          },
        });
      });
      await p.clock.install();
      await p.goto("/s/links/example");
      await p.getByPlaceholder("搜索标签、别名或股票").fill("光模块");
      await expect(p.locator("tbody tr")).toHaveCount(1);
      if (mobile) {
        await p.getByRole("button", { name: "添加至CPO" }).click();
        await p.getByPlaceholder("搜索或粘贴多个股票名称").evaluate((el) => {
          const data = new DataTransfer();
          data.setData("text/plain", "锐捷网络\n浪潮信息\n锐捷网络");
          el.dispatchEvent(
            new ClipboardEvent("paste", {
              clipboardData: data,
              bubbles: true,
              cancelable: true,
            }),
          );
        });
        await expect(p.getByText("锐捷网络 ×")).toBeVisible();
      } else {
        await p.getByText("天孚通信").click();
        await p
          .getByPlaceholder("关联标注（协作者可见）")
          .fill("关注光模块业务");
      }
      await expect(p.getByRole("dialog")).toBeVisible();
      await p.clock.fastForward(16000);
      expect(reads).toBe(1);
      expect(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      if (process.env.DIR_SHOTS)
        await p.screenshot({
          path: "/mnt/data/directory-" + (mobile ? "mobile" : "web") + ".png",
        });
      await p
        .getByText(mobile ? "确认添加" : "保存标注", { exact: true })
        .click();
      await expect.poll(() => changes.length).toBe(1);
      expect(changes[0].items).toEqual(
        mobile ? ["锐捷网络", "浪潮信息"] : ["天孚通信"],
      );
    },
  );
test("配置独立协作链接、审核及撤销", async ({ page: p }) => {
  let version = 0,
    action = "",
    approved = false;
  await p.route("**/api/directory", (r) => {
    const input = r.request().postDataJSON();
    if (input.action !== "directory_status") {
      version++;
      action = input.action;
      if (input.decision === "approve") approved = true;
      return r.fulfill({ json: { version } });
    }
    return r.fulfill({
      json: {
        version,
        revision: 0,
        ...(version > 0 && version <= 3
          ? {
              config: {
                label: "label",
                relation: "stocks",
                aliases: "aliases",
                mode: "edit",
              },
              slug: "guest",
              reader: "read",
              events: [
                {
                  label: "光模块",
                  items: ["天孚通信"],
                  actor: "访客",
                  kind: "remove",
                  time: 1000000000000,
                  state: approved ? "applied" : "pending",
                  mutationId: "event",
                },
              ],
            }
          : {}),
      },
    });
  });
  await p.goto("/#plan");
  await expect(p.locator(".vgrid canvas")).toBeVisible();
  await p.evaluate(async () => {
    document.body.replaceChildren();
    const mount = document.createElement("div");
    mount.style.cssText = "width:min(500px,100%);margin:4rem auto;";
    document.body.appendChild(mount);
    const mod = (path: string) => import(path);
    const loaded = (name: string) =>
      performance
        .getEntriesByType("resource")
        .find((e) => e.name.includes("/deps/" + name + ".js?"))!.name;
    const react = (await mod(loaded("react"))).default,
      dom = (await mod(loaded("react-dom_client"))).default;
    const { DirectorySettings } = await mod("/src/DirectorySettings.tsx");
    dom.createRoot(mount).render(
      react.createElement(DirectorySettings, {
        table: {
          id: "t",
          revision: 0,
          fields: [
            { id: "label", type: "text", title: "标签" },
            { id: "stocks", type: "relation", targetTable: "s", title: "股票" },
            { id: "aliases", type: "text", title: "别名" },
          ],
        },
        library: () => "股票库",
        synced: true,
      }),
    );
  });
  await p.getByText("关联清单 · 协作与 API").click();
  await p.getByText("生成协作与 API 链接").click();
  await expect(p.getByLabel("只读 JSON", { exact: true })).toHaveValue(
    /links\/read/,
  );
  if (process.env.DIR_SHOTS)
    await p.screenshot({ path: "/mnt/data/directory-settings.png" });
  await p.getByText(/协作记录 ·/).click();
  await expect(p.getByText("通过", { exact: true })).toBeVisible();
  if (process.env.DIR_SHOTS)
    await p.screenshot({ path: "/mnt/data/directory-review.png" });
  await p.getByText("通过", { exact: true }).click();
  await expect(p.getByText("撤销", { exact: true })).toBeVisible();
  expect(action).toBe("review_directory");
  await p.getByText("分享设置", { exact: true }).click();
  await p.getByText("保存更改", { exact: true }).click();
  await expect(p.getByText("确认更新关联清单设置？")).toBeVisible();
  if (process.env.UX_SHOTS) await p.screenshot({ path: "/tmp/keep.png" });
  const update = p.waitForRequest(
    (r) =>
      r.url().endsWith("/api/directory") && r.postDataJSON()?.keepLink === true,
  );
  await p.getByText("确认更新", { exact: true }).click();
  await update;
  await p.getByText("撤销链接", { exact: true }).click();
  await p.getByText("确认", { exact: true }).click();
  await expect(p.getByLabel("只读 JSON", { exact: true })).toHaveCount(0);
  expect(action).toBe("set_directory");
});
