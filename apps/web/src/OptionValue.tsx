import { Fragment } from "react";
import { valueColors, type Field } from "@luma/contracts";

export function OptionValue({
  value,
  field,
  colors = valueColors(field, value),
}: {
  value: string;
  field?: Field;
  colors?: string[];
}) {
  if (!colors.length) return value;
  return (colors.length === 1 ? [value] : value.split("，")).map(
    (label, index) => (
      <Fragment key={index}>
        {index > 0 && "，"}
        {colors[index] && (
          <span
            aria-hidden="true"
            className="inline-block size-2 shrink-0 rounded-full mr-1"
            style={{ backgroundColor: colors[index] }}
          />
        )}
        {label}
      </Fragment>
    ),
  );
}
