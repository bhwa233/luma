import { expect, type Page } from "@playwright/test";
// Verify that the canvas itself paints the label in the body, separate from its accessible copy.
export async function emptyGrid(p: Page, text = "暂无记录") {
  const grid = p.locator(".vgrid canvas").first();
  await expect(p.getByText(text, { exact: true }).first()).toBeAttached();
  await expect
    .poll(() =>
      grid.evaluate((canvas: HTMLCanvasElement) => {
        const scale = canvas.width / canvas.clientWidth;
        const ctx = canvas.getContext("2d")!;
        const pixels = ctx.getImageData(
          Math.round(canvas.width / 2 - 80 * scale),
          Math.round(canvas.height - 44 * scale),
          Math.round(160 * scale),
          Math.round(28 * scale),
        ).data;
        const bg = pixels[0];
        let ink = 0;
        for (let i = 0; i < pixels.length; i += 4)
          if (Math.abs(pixels[i] - bg) > 65) ink++;
        return ink;
      }),
    )
    .toBeGreaterThan(50);
}
