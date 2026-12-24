import { appendOptions, type Field } from "@luma/contracts";
export {
  defaultColor,
  optionColor,
  palette,
  validColor,
} from "@luma/contracts";
// Extend a field without renumbering any existing option.
export function appendOption(field: Field, value: string): Field {
  return appendOptions(field, [value]);
}
