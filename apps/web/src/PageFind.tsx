import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChevronUp, ChevronDown, Search, X } from "lucide-react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { tr } from "./i18n";

export function findShortcut(e: KeyboardEvent) {
  return (
    !e.isComposing &&
    (e.metaKey || e.ctrlKey) &&
    !e.altKey &&
    !e.shiftKey &&
    !e.defaultPrevented &&
    (e.key.toLowerCase() === "f" || e.code === "KeyF")
  );
}
export function activeDialog() {
  return Array.from(
    document.querySelectorAll('[role="dialog"],[role="alertdialog"]'),
  )
    .filter((el) => el.getClientRects().length)
    .at(-1);
}

export function PageFind({
  label,
  needle,
  change,
  index,
  total,
  step,
  close,
  children,
}: {
  label: string;
  needle: string;
  change: (value: string) => void;
  index: number;
  total: number;
  step: (delta: number) => void;
  close: () => void;
  children?: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [expanded, expand] = useState(false);
  useLayoutEffect(() => {
    input.current?.focus({ preventScroll: true });
    input.current?.select();
  }, []);
  return (
    <div
      className="fixed right-3 top-14 z-50 bg-popover border border-border shadow-md rounded-lg grid p-1.5 gap-1.5 w-[23rem] max-w-[calc(100%-1.5rem)]"
      role="search"
      aria-label={tr("搜索")}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Escape") {
          e.stopPropagation();
          close();
          e.preventDefault();
        }
        if (e.key === "Enter" && e.target === input.current) {
          e.preventDefault();
          step(e.shiftKey ? -1 : 1);
        }
      }}
    >
      <div className="relative flex items-center gap-1">
        <Search className="pointer-events-none absolute left-2 size-3.5 text-muted-foreground" />
        <Input
          className="h-7 flex-1 pl-7"
          ref={input}
          aria-label={label}
          placeholder={label}
          value={needle}
          onChange={(e) => change(e.target.value)}
        />
        <small className="shrink-0 tabular-nums" aria-live="polite">
          {total ? index + 1 : 0}/{total}
        </small>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={tr("上一处")}
          disabled={!total}
          onClick={() => step(-1)}
        >
          <ChevronUp />
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={tr("下一处")}
          disabled={!total}
          onClick={() => step(1)}
        >
          <ChevronDown />
        </Button>
        {children && (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-expanded={expanded}
            aria-label={tr(expanded ? "收起替换" : "展开替换")}
            onClick={() => expand(!expanded)}
          >
            <ChevronDown className={expanded ? "rotate-180" : ""} />
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={tr("关闭查找")}
          onClick={close}
        >
          <X />
        </Button>
      </div>
      {expanded && children}
    </div>
  );
}
