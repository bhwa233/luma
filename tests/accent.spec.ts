import {test,expect} from "@playwright/test"
test("全局强调色随设置切换、按模式适配，重载后保留",async({page:p})=>{
 await p.goto("/#plan")
 const settings=async()=>{
 await p.getByLabel("切换工作区").click()
 await p.getByText("个人设置",{exact:true}).click()
 await p.getByRole("button",{name:"外观",exact:true}).click()
 }
 await settings()
 const input=p.getByLabel("主题色 HEX")
 await p.getByLabel("森林绿",{exact:true}).click()
 await expect(input).toHaveValue("#10B981")
 const brand=()=>p.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue("--brand").trim())
 await expect.poll(brand).toBe("#10B981")
 await input.fill("#ABCDEF")
 await expect.poll(brand).toBe("#ABCDEF")
 await p.getByRole("button",{name:"深色",exact:true}).click()
 await expect(p.locator("html")).toHaveAttribute("data-accent","#abcdef")
 await p.reload()
 await expect(p.locator(".vgrid canvas")).toBeVisible()
 await expect.poll(brand).toBe("#ABCDEF")
 await expect(p.locator(".automation-bolt").first()).toHaveCSS("color","rgb(171, 205, 239)")
 await settings()
 await p.getByLabel("极简黑白").click()
 await expect.poll(brand).toBe("#F5F5F5")
 await p.getByRole("button",{name:"浅色",exact:true}).click()
 await expect.poll(brand).toBe("#171717")
 await p.getByText("恢复默认色").click()
 await expect.poll(brand).toBe("#8B5CF6")
})

test("侧栏选中项只强调图标和背景，悬停保持中性", async ({ page }) => {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto("/#plan");
    const current = page.locator("aside .row.selected");
    const link = page.locator("aside").getByRole("button", { name: "全部笔记", exact: true });
    await expect(current).toBeVisible();
    await link.hover();
    await expect.poll(() => link.evaluate(node =>
      getComputedStyle(node).backgroundColor === getComputedStyle(node.querySelector("svg")!).color
    )).toBe(false);
    for (const el of [current, link]) {
      if (el === link) await link.click();
      await expect.poll(() => el.evaluate(node => {
        const row = getComputedStyle(node);
        const icon = getComputedStyle(node.querySelector("svg")!);
        return [row.borderRadius, row.height, row.fontWeight,
          getComputedStyle(node, "::before").content, row.boxShadow.includes("inset"),
          icon.color !== row.color, row.color === getComputedStyle(document.body).color];
      })).toEqual([el === link ? "6px" : "5px", el === link ? "48px" : "28px", "500", "none", false, true, true]);
    }
  }
});
