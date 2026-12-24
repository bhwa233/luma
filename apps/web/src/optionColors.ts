import { assignOptionColors, type Field } from "@luma/contracts";
export {
  defaultColor,
  optionColor,
  palette,
  validColor,
} from "@luma/contracts";
// Extend a field without renumbering any existing option.
export function appendOption(field: Field, value: string): Field {
  const options = field.options ?? [];
  if (options.includes(value)) return field;
  const updated = {
    ...field,
    options: [...options, value],
    optionIds: [
      ...(field.optionIds ?? options.map(() => crypto.randomUUID())),
      crypto.randomUUID(),
    ],
  };
  assignOptionColors(updated, field);
  return updated;
}
