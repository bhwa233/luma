import { isStatus, valueColors, type Field } from "@luma/contracts";
import { tagStyle } from "./tagStyle";
import "./option-value.css";

export function OptionValue({
  value,
  field,
  colors = valueColors(field, value),
  status = isStatus(field),
}: {
  value: string;
  field?: Field;
  colors?: string[];
  status?: boolean;
}) {
  if (!colors.length) return value;
  return (colors.length === 1 ? [value] : value.split("，")).map(
    (label, index) => (
      <span
        key={index}
        className="option-value"
        data-status={status || undefined}
        style={
          {
            "--option-color": colors[index] || "#909399",
            "--option-dark": tagStyle(colors[index] ?? "", true).background,
          } as React.CSSProperties
        }
      >
        {status && <span aria-hidden="true" className="option-dot" />}
        <span className="truncate">{label}</span>
      </span>
    ),
  );
}
