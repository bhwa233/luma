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
