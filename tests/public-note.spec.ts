import { test, expect } from "@playwright/test";
import { publicNote } from "../apps/worker/src/public-note";
test("分享页保留富文本，隐藏私有附件和引用，正文按纯文本转义", async ({
  page,
}) => {
  const result = await publicNote(
    {
      type: "doc",
      content: [
        {
          type: "resourceEmbed",
          attrs: { title: "私人笔记", target: "private-id" },
        },
        {
          type: "resourceEmbed",
          attrs: { title: "保密文件", asset: "private-asset" },
        },
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "<script>示例</script>",
              marks: [{ type: "bold" }],
            },
            {
              type: "text",
              text: "内部链接",
              marks: [{ type: "link", attrs: { href: "/notes/private-id" } }],
            },
            {
              type: "text",
              text: "外链",
              marks: [
                { type: "link", attrs: { href: "https://example.com/" } },
              ],
            },
          ],
        },
      ],
    },
    false,
  );
  const output = String(result);
  expect(output).not.toMatch(/private-|私人笔记|保密文件/);
  await page.setContent(output);
  await expect(page.locator("small")).toHaveCount(2);
  await expect(page.locator("strong")).toHaveText("<script>示例</script>");
  await expect(page.locator("a")).toHaveCount(1);
  await expect(page.locator("a")).toHaveAttribute(
    "href",
    "https://example.com/",
  );
});
test("分享页保留简单表格、提示和可交互折叠内容", async ({ page }) => {
  const text = { type: "text", text: "会议纪要" };
  const paragraph = { type: "paragraph", content: [text] };
  const result = await publicNote(
    {
      type: "doc",
      content: [
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [
                { type: "tableHeader", content: [paragraph] },
                { type: "tableCell", content: [paragraph] },
              ],
            },
          ],
        },
        { type: "callout", content: [paragraph] },
        {
          type: "details",
          content: [
            { type: "detailsSummary", content: [text] },
            { type: "detailsContent", content: [paragraph] },
          ],
        },
      ],
    },
    false,
  );
  await page.setContent(String(result));
  await expect(page.locator("th")).toHaveText("会议纪要");
  await expect(page.locator("td")).toHaveText("会议纪要");
  await expect(page.locator("aside")).toHaveText("会议纪要");
  await expect(page.locator("details p")).toBeHidden();
  await page.locator("summary").click();
  await expect(page.locator("details p")).toBeVisible();
});
