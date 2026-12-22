import { builtinTemplates } from "@luma/contracts";
import { tr } from "./i18n";
export function builtins() {
  return builtinTemplates(tr);
}
export { fromTemplate } from "@luma/contracts";
