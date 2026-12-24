import type { Field } from "./index";
export function columnLimits(field: Field) {
  switch (field.type) {
    case "check":
      return [64, 100];
    case "number":
      return [85, 180];
    case "date":
      return [110, 210];
    case "choice":
      return [90, 220];
    case "multi":
      return [120, 320];
    case "url":
    case "location":
      return [120, 360];
    case "attachment":
      return [100, 300];
    default:
      return field.multiline ? [160, 480] : [100, 400];
  }
}
