import type { Field } from "@luma/contracts";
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

export function nextOptionColor(used: string[], fieldId?: string, index = 0) {
  const taken = new Set(used.map((c) => c.toLowerCase()));
  return (
    palette
      .map((_, i) => defaultColor(i, fieldId))
      .filter((c) => !taken.has(c))[index] ??
    defaultColor(used.length + index, fieldId)
  );
}

// Extend a field without renumbering any existing option.
export function appendOption(field: Field, value: string): Field {
  const options = field.options ?? [];
  if (options.includes(value)) return field;
  const colors = options.map((_, i) => optionColor(field, i));
  return {
    ...field,
    options: [...options, value],
    optionIds: [
      ...(field.optionIds ?? options.map(() => crypto.randomUUID())),
      crypto.randomUUID(),
    ],
    colors: [...colors, nextOptionColor(colors, field.id)],
  };
}
