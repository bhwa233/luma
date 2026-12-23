import { Switch as Primitive } from "@base-ui/react/switch";
import { cn } from "./cn";

export function Switch({
  className,
  ...props
}: Primitive.Root.Props & { className?: string }) {
  return (
    <Primitive.Root
      {...props}
      data-slot="switch"
      className={cn(
        "inline-flex h-5 w-9 shrink-0 items-center rounded-full bg-muted-foreground/40 p-0.5 transition-colors data-checked:bg-[var(--blue)] focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
        className,
      )}
    >
      <Primitive.Thumb className="size-4 rounded-full bg-white shadow-sm transition-transform data-checked:translate-x-4" />
    </Primitive.Root>
  );
}
