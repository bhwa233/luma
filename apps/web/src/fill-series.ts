import { numberRule, Direction } from "@visactor/vtable-plugins";
import { dayNumber, isoDay, sequence, type Field } from "@luma/contracts";

// Use the plugin's pure series rule. Installing both fill listeners would
// mutate the live grid before the workspace can validate the entire change.
export function fillSeries(
  field: Field,
  seeds: string[],
  length: number,
  up: boolean,
) {
  const first = seeds[0];
  const numbers = seeds.map((v) =>
    field.type === "date"
      ? dayNumber(v)
      : field.type === "text"
        ? Number(/\d+$/.exec(v)?.[0])
        : Number(v),
  );
  if (!first || !numbers.every(Number.isFinite)) throw Error();
  // 1.26.9 forecast rounds to five decimals. Preserve smaller steps with
  // the same arithmetic sequence operation used by MCP and HTTP.
  if (
    field.type === "number" &&
    numbers.some((v) => Number(v.toFixed(5)) !== v)
  ) {
    const step = numbers.length > 1 ? numbers[1] - numbers[0] : 1;
    if (!numbers.every((v, i) => Number(sequence(field, first, step, i)) === v))
      throw Error();
    return Array.from({ length }, (_, i) =>
      sequence(field, first, step, up ? i - length : i + numbers.length),
    );
  }
  const index = numbers.map((_, i) => i);
  const result = numberRule.applyFunctions?.series?.(
    { data: numbers.map((v) => ({ v })), index },
    length,
    up ? Direction.UP : Direction.DOWN,
    {},
  );
  if (result?.length !== length) throw Error();
  return result.map((cell) => {
    const n = Number(cell?.v);
    if (!Number.isFinite(n)) throw Error();
    if (field.type === "number") return String(Number(n.toPrecision(15)));
    if (!Number.isSafeInteger(n)) throw Error();
    return field.type === "date"
      ? isoDay(n)
      : sequence(field, first, n - numbers[0], 1);
  });
}
