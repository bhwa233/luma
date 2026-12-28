import { iconImage, type Resource } from "@luma/contracts";
import type { ReactNode } from "react";

export function iconOf(item?: Resource) {
  return item?.kind === "shortcut" ? undefined : item?.pageStyle?.icon;
}
export function PageIcon({
  item,
  value = iconOf(item),
  fallback = null,
  size = 16,
}: {
  item?: Resource;
  value?: string;
  fallback?: ReactNode;
  size?: number;
}) {
  if (!value) return <>{fallback}</>;
  const src = iconImage(value);
  return (
    <span
      className="page-symbol"
      aria-hidden="true"
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        verticalAlign: "middle",
        fontSize: size,
        width: size,
        height: size,
        flexShrink: 0,
        lineHeight: 1,
        overflow: "hidden",
      }}
    >
      {src ? (
        <img
          src={src}
          width={size}
          height={size}
          alt=""
          style={{ objectFit: "contain", borderRadius: 3 }}
        />
      ) : (
        value
      )}
    </span>
  );
}
