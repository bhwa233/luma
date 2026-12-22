import type { Field } from "./index";
export const palette = [
  "#f59e0b",
  "#3b82f6",
  "#22a65a",
  "#ef5350",
  "#a78bfa",
  "#14b8a6",
  "#ec4899",
  "#6366f1",
  "#f97316",
  "#909399",
];
const priorities = [
  palette[3],
  palette[0],
  palette[1],
  palette[2],
  ...palette.slice(4),
];
export const validColor = (color: string) => /^#[0-9a-f]{6}$/i.test(color);
export function defaultColor(
  index: number,
  fieldId?: string,
  optionId?: string,
) {
  const priority = fieldId === "priority";
  const original = (
    priority
      ? ["priority0", "priority1", "priority2"]
      : fieldId === "status"
        ? ["todo", "doing", "done"]
        : []
  ).indexOf(optionId ?? "");
  const colors = priority ? priorities : palette;
  return colors[(original >= 0 ? original : index) % colors.length];
}
export function optionColor(
  field: Pick<Field, "id" | "colors" | "optionIds">,
  index: number,
) {
  const color = field.colors?.[index];
  return color && validColor(color)
    ? color
    : defaultColor(index, field.id, field.optionIds?.[index]);
}
