import { test, expect, type Page } from "@playwright/test";
const saved = (p: Page) =>
  expect(p.getByRole("status")).toHaveText("已保存到本地");
const title = (p: Page) => p.getByLabel("标题", { exact: true });
async function create(p: Page) {
  await p.goto("/");
  await p.getByRole("button", { name: "新建", exact: true }).click();
  await title(p).fill("春季计划");
  await title(p).press("Enter");
  await expect(p.locator(".tiptap")).toBeFocused();
}
test("跨格式查找，单次事务批量替换、撤销及重载", async ({ page: p }) => {
  await create(p);
  await p.keyboard.insertText("计划");
  await p.keyboard.press("Control+b");
  await p.keyboard.insertText("书");
  await p.keyboard.press("Control+b");
  await p.keyboard.insertText(" / 计划书");
  await saved(p);
  await p.keyboard.press("Control+f");
  await p.getByLabel("查找正文").fill("计划书");
  await expect(p.getByRole("search")).toContainText("1/2");
  await p.getByLabel("查找正文").press("Enter");
  await expect(p.getByRole("search")).toContainText("2/2");
  await p.getByLabel("展开替换").click();
  await p.getByLabel("替换为").fill("草稿");
  await p.getByText("全部替换", { exact: true }).click();
  await expect(p.locator(".tiptap")).toHaveText("草稿 / 草稿");
  await saved(p);
  await p.getByLabel("关闭查找").click();
  await p.getByLabel("撤销", { exact: true }).click();
  await expect(p.locator(".tiptap")).toHaveText("计划书 / 计划书");
  await expect(p.locator(".tiptap strong")).toHaveText("书");
  await p.getByLabel("重做", { exact: true }).click();
  await saved(p);
  await p.reload();
  await expect(p.locator(".tiptap")).toHaveText("草稿 / 草稿");
});
test("带格式的笔记与多附件副本独立保存", async ({ page: p }) => {
  await create(p);
  await p.keyboard.insertText("用户正文");
  await p.keyboard.press("Shift+Home");
  await p.getByLabel("下划线", { exact: true }).click();
  await p.getByLabel("高亮", { exact: true }).click();
  await expect(p.locator(".tiptap mark")).toHaveText("用户正文");
  await p.keyboard.press("ArrowRight");
  await p.keyboard.press("Enter");
  await p.getByLabel("选择附件").setInputFiles(
    ["A.txt", "B.txt"].map((name) => ({
      name,
      mimeType: "text/plain",
      buffer: Buffer.from(name),
    })),
  );
  await expect(p.locator(".tiptap a[download]")).toHaveCount(2);
  await saved(p);
  const src = p.url();
  await p.getByLabel("更多", { exact: true }).click();
  await p.getByRole("menuitem", { name: "复制笔记" }).click();
  await expect(title(p)).toHaveValue("春季计划（副本）");
  await p.locator(".tiptap").click();
  await p.keyboard.press("Control+End");
  await p.keyboard.insertText("副本补充");
  await saved(p);
  await p.reload();
  await expect(p.locator(".tiptap")).toContainText("副本补充");
  await p.goto(src);
  await expect(title(p)).toHaveValue("春季计划");
  await expect(p.locator(".tiptap")).not.toContainText("副本补充");
  await expect(p.locator(".tiptap u")).toHaveText("用户正文");
  await expect(p.locator(".tiptap a[download]")).toHaveCount(2);
});
test("两个窗口保存冲突时可以保留两份笔记", async ({ page: p, context }) => {
  await create(p);
  await p.keyboard.insertText("原文");
  await saved(p);
  const other = await context.newPage();
  await other.goto(p.url());
  await expect(other.locator(".tiptap")).toHaveText("原文");
  await p.keyboard.insertText("甲");
  await saved(p);
  await other.locator(".tiptap").click();
  await other.keyboard.press("Control+End");
  await other.evaluate(() => {
    for (const char of ["乙", "丙"])
      document.execCommand("insertText", false, char);
  });
  await expect(other.getByRole("alert")).toContainText("其他窗口");
  await other.getByText("另存为副本").click();
  await expect(title(other)).toHaveValue("春季计划（冲突副本）");
  await saved(other);
  await other.reload();
  await expect(other.locator(".tiptap")).toHaveText("原文乙丙");
  await p.reload();
  await expect(p.locator(".tiptap")).toHaveText("原文甲");
});
test("长笔记重载后保留阅读位置，新笔记从顶部开始", async ({ page: p }) => {
  await create(p);
  await p.keyboard.insertText("连续阅读的长段落。".repeat(500));
  await saved(p);
  const main = p.locator("main");
  await main.evaluate((el) => (el.scrollTop = 640));
  await expect
    .poll(() =>
      p.evaluate(() =>
        Object.keys(sessionStorage).some(
          (k) => k.startsWith("reading:") && sessionStorage[k] === "640",
        ),
      ),
    )
    .toBe(true);
  await p.reload();
  await expect(p.locator(".tiptap")).toBeVisible();
  // Chrome may adjust the scroll anchor by one CSS pixel during font loading.
  await expect
    .poll(() => main.evaluate((el) => Math.abs(el.scrollTop - 640)))
    .toBeLessThanOrEqual(1);
  await p.getByRole("button", { name: "新建", exact: true }).click();
  await expect(title(p)).toHaveValue("");
  await expect.poll(() => main.evaluate((el) => el.scrollTop)).toBe(0);
});
test("单次替换包含原词的内容后定位下一处", async ({ page: p }) => {
  await create(p);
  await p.keyboard.insertText("目标 / 目标");
  await saved(p);
  await p.keyboard.press("Control+f");
  await p.getByLabel("查找正文").fill("目标");
  await p.getByLabel("展开替换").click();
  await p.getByLabel("替换为").fill("新目标");
  const replace = p.getByRole("button", { name: "替换", exact: true });
  await replace.click();
  await expect(p.getByRole("search")).toContainText("2/2");
  await replace.click();
  await expect(p.locator(".tiptap")).toHaveText("新目标 / 新目标");
});
test("正文失焦和重复快捷键都聚焦当前笔记内查找", async ({ page: p }) => {
  await p.goto("/#intro");
  await expect(p.locator(".note-host .tiptap").first()).toBeVisible();
  await p.keyboard.press("Control+f");
  const find = p.getByLabel("查找正文");
  await expect(find).toBeFocused();
  await find.fill("计划");
  await p.locator(".note-host .tiptap").first().click();
  await p.keyboard.press("Meta+f");
  await expect(find).toBeFocused();
  await p.keyboard.insertText("设计");
  await expect(find).toHaveValue("设计");
});
test("长笔记查找框保持在视口内，定位时不挤动正文", async ({ page: p }) => {
  await create(p);
  await p.keyboard.insertText("标记" + "长笔记".repeat(1800) + "标记");
  await saved(p);
  const main = p.locator("main");
  await main.evaluate((el) => (el.scrollTop = el.scrollHeight));
  const top = await main.evaluate((el) => el.scrollTop);
  expect(top).toBeGreaterThan(200);
  await p.keyboard.press("Control+f");
  const input = p.getByLabel("查找正文");
  await expect(input).toBeInViewport();
  expect(await main.evaluate((el) => el.scrollTop)).toBe(top);
  await input.fill("标记");
  await expect(p.locator(".find-current")).toBeInViewport();
  await input.press("Enter");
  await expect(p.getByRole("search")).toContainText("2/2");
  await expect(p.locator(".find-current")).toBeInViewport();
  await expect(input).toBeInViewport();
  await input.press("Escape");
  await expect(p.locator(".find-current")).toHaveCount(0);
});
