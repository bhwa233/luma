import {
  defaultColor,
  optionColor,
  palette,
  type Field,
} from "@luma/contracts";
export {
  defaultColor,
  optionColor,
  palette,
  validColor,
} from "@luma/contracts";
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
