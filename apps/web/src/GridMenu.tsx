import type { Field } from "@luma/contracts";
import {
  CalendarDays,
  CircleDot,
  FileText,
  Hash,
  Link2,
  ListChecks,
  Paperclip,
  Search,
  SquareCheck,
  Sigma,
  Type,
  Waypoints,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "./ui/dropdown-menu";
import { tr } from "./i18n";
import { isStatus } from "@luma/contracts";
import { fieldTypeLabels } from "./TableControls";

const icons = {
  button: CircleDot,
  location: Waypoints,
  text: Type,
  number: Hash,
  choice: CircleDot,
  multi: ListChecks,
  check: SquareCheck,
  date: CalendarDays,
  url: Link2,
  attachment: Paperclip,
  relation: Waypoints,
  lookup: Search,
  formula: Sigma,
  note: FileText,
};
type Action = {
  label: string;
  icon: typeof Type;
  run: () => void;
  disabled?: boolean;
  destructive?: boolean;
};
export function GridMenu({
  point,
  title,
  field,
  groups,
  close,
  restoreFocus,
}: {
  point: { left: number; top: number };
  title?: string;
  field?: Field;
  groups: Action[][];
  close: () => void;
  restoreFocus: () => void;
}) {
  const label = title ?? tr(field ? "字段操作" : "当前行");
  const Icon = field && icons[field.type];
  const typeLabel =
    field && fieldTypeLabels[isStatus(field) ? "status" : field.type];
  return (
    <DropdownMenu
      open
      modal={false}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DropdownMenuTrigger
        aria-label={label}
        tabIndex={-1}
        className="pointer-events-none absolute size-px opacity-0"
        style={{ left: point.left, top: point.top }}
      />
      <DropdownMenuContent
        aria-label={label}
        sideOffset={3}
        finalFocus={false}
        onKeyDown={(e) => {
          if (e.key === "Escape") restoreFocus();
        }}
        className="grid-context-menu w-[220px] max-w-[calc(100vw-16px)] rounded-[10px] p-[5px] shadow-xl"
      >
        {field && Icon && (
          <div className="flex items-center gap-3 px-2.5 py-1.5 text-xs text-muted-foreground">
            <span className="truncate flex-1" title={field.title}>
              {field.title}
            </span>
            <span title={typeLabel === field.title ? undefined : typeLabel}>
              <Icon className="size-3.5" />
              <span className="sr-only">{typeLabel}</span>
            </span>
          </div>
        )}
        {groups
          .filter((group) => group.length)
          .map((group, i) => (
            <div key={i}>
              {i > 0 && <DropdownMenuSeparator className="mx-1 my-1" />}
              {group.map(
                ({ icon: Icon, label, run, disabled, destructive }) => (
                  <DropdownMenuItem
                    key={label}
                    disabled={disabled}
                    variant={destructive ? "destructive" : "default"}
                    className="min-h-8 gap-2.5 px-2.5 text-[13px] data-highlighted:bg-accent"
                    onClick={run}
                  >
                    <Icon
                      className={destructive ? "" : "text-muted-foreground"}
                    />
                    {label}
                  </DropdownMenuItem>
                ),
              )}
            </div>
          ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
