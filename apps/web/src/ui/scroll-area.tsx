import { forwardRef, type ComponentPropsWithoutRef } from "react";
import { ScrollArea as Area } from "@base-ui/react/scroll-area";
import "./scroll-area.css";

// Keep native scroll events, refs and accessibility attributes on the viewport.
type Props = ComponentPropsWithoutRef<"div"> & {
  rootClassName?: string;
  horizontal?: boolean;
};
export const ScrollArea = forwardRef<HTMLDivElement, Props>(function ScrollArea(
  {
    rootClassName = "",
    className = "",
    children,
    horizontal = false,
    ...props
  },
  ref,
) {
  return (
    <Area.Root className={"luma-scroll " + rootClassName}>
      <Area.Viewport
        style={horizontal ? undefined : { overflowX: "hidden" }}
        {...props}
        ref={ref}
        className={"luma-viewport " + className}
      >
        <Area.Content style={horizontal ? undefined : { minWidth: 0 }}>
          {children}
        </Area.Content>
      </Area.Viewport>
      <ScrollBar />
      {horizontal && (
        <>
          <ScrollBar orientation="horizontal" />
          <Area.Corner />
        </>
      )}
    </Area.Root>
  );
});
export function ScrollBar({
  orientation = "vertical",
}: {
  orientation?: "vertical" | "horizontal";
}) {
  return (
    <Area.Scrollbar className="luma-track" orientation={orientation}>
      <Area.Thumb className="luma-thumb" />
    </Area.Scrollbar>
  );
}
