import { z } from "zod";
import { iconPaths } from "./iconPaths";

export const iconColors = {
  gray: "#92959b",
  brown: "#af8164",
  orange: "#e28a40",
  yellow: "#ce9c29",
  green: "#39a679",
  blue: "#548fe5",
  purple: "#9b76e6",
  pink: "#d76fa5",
  red: "#df6464",
};
const glyph = new RegExp(
  "^lucide:(" +
    Object.keys(iconColors).join("|") +
    "):(" +
    Object.keys(iconPaths).join("|") +
    ")$",
);
const raster = /^data:image\/(?:png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
// Keep existing short text and emoji icons readable without a migration.
export const pageIcon = z.union([
  z.string().max(16),
  z.string().max(64).regex(glyph),
  z.string().max(24576).regex(raster),
]);

export function iconImage(value?: string) {
  if (!value) return;
  if (raster.test(value)) return value;
  const match = glyph.exec(value);
  if (!match) return;
  const color = iconColors[match[1] as keyof typeof iconColors];
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="' +
    color +
    '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    iconPaths[match[2]] +
    "</svg>";
  return "data:image/svg+xml," + encodeURIComponent(svg);
}
