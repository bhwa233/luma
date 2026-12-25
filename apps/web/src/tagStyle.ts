import { validColor } from "@luma/contracts";

// Blend in sRGB so canvas tags and DOM tags look alike on either theme.
export function tagStyle(color: string, dark: boolean) {
  const hex = validColor(color) ? color : "#909399";
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const mix = (base: number, ratio: number) =>
    "rgb(" +
    channels.map((x) => Math.round(base + (x - base) * ratio)).join(",") +
    ")";
  const brightness =
    channels[0] * 0.299 + channels[1] * 0.587 + channels[2] * 0.114;
  return {
    background: dark
      ? mix(25, Math.min(0.58, 74 / Math.max(1, brightness)))
      : mix(255, 0.19),
    foreground: dark ? mix(255, 0.12) : mix(18, 0.36),
    dot: dark ? mix(255, 0.84) : mix(0, 0.9),
  };
}
