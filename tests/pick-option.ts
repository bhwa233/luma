import type { Locator } from "@playwright/test";
export async function pickOption(trigger: Locator, value: string) {
  await trigger.click();
  await trigger
    .page()
    .locator(`[role="option"][data-value="${value}"]:visible`)
    .click();
}
