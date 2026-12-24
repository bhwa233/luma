import type { GridGeometry } from "./grid-layout";
import {
  useLayoutEffect,
  useRef,
  type DependencyList,
  type ReactNode,
  type CSSProperties,
} from "react";
import { ListTable, type ListTableConstructorOptions } from "@visactor/vtable";
import { gridTheme, headerHeight } from "./grid-theme";

// The caller supplies the interaction policy. Neither resource lists nor
// embedded grids should inherit the spreadsheet's keyboard/paste handlers.
export function useCanvasGrid(
  configure: (el: HTMLDivElement) => ListTableConstructorOptions,
  bind: (instance: ListTable, el: HTMLDivElement) => void | (() => void),
  dependencies: DependencyList,
  rows: { id: string }[],
  fit: boolean,
  list = false,
  recreateOnResize = false,
) {
  const host = useRef<HTMLDivElement>(null);
  const grid = useRef<ListTable | null>(null);
  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    const instance = new ListTable(el, {
      records: [],
      widthMode: "standard",
      defaultHeaderRowHeight: headerHeight,
      theme: gridTheme(el, list),
      ...configure(el),
    });
    grid.current = instance;
    const unbind = bind(instance, el);
    // Height-only refits interrupt active edits. Only refit automatic columns.
    let lastWidth = el.clientWidth;
    const resize = new ResizeObserver(() => {
      const width = el.clientWidth;
      if (!width || width === lastWidth) return;
      lastWidth = width;
      const fill = instance.autoFillWidth;
      instance.autoFillWidth = true;
      try {
        instance.resize();
        // VTable 1.26 retains the old center of native controls after a refit.
        if (recreateOnResize) instance.renderWithRecreateCells();
      } finally {
        instance.autoFillWidth = fill;
      }
    });
    if (fit) resize.observe(el);
    const theme = new MutationObserver(() =>
      instance.updateTheme(gridTheme(el, list)),
    );
    theme.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "data-accent"],
    });
    return () => {
      unbind?.();
      resize.disconnect();
      theme.disconnect();
      instance.release();
      grid.current = null;
    };
  }, dependencies);
  useLayoutEffect(() => {
    grid.current?.setRecords(rows);
  }, [rows, ...dependencies]);
  return { host, grid };
}

export function GridGutter<T extends { id: string }>({
  rows,
  offset,
  height,
  header,
  children,
  className = "",
  width = 36,
  geometry,
}: {
  rows: T[];
  offset: number;
  height: number;
  header: ReactNode;
  className?: string;
  width?: number;
  geometry?: GridGeometry;
  children: (row: T, index: number, style: CSSProperties) => ReactNode;
}) {
  const first = geometry?.first ?? Math.floor(offset / height);
  return (
    <div
      className={
        "relative shrink-0 overflow-hidden text-xs text-muted-foreground " +
        className
      }
      style={{ width }}
    >
      <div
        style={{ height: geometry?.header }}
        className="relative z-10 grid h-9 place-items-center bg-[var(--bar)] border-b border-border"
      >
        {header}
      </div>
      {rows
        .slice(
          first,
          geometry
            ? first + geometry.positions.length
            : Math.ceil((offset + window.innerHeight) / height),
        )
        .map((r, i) =>
          children(
            r,
            i + first,
            geometry?.positions[i] ?? {
              height,
              top: headerHeight + (first + i) * height - offset,
            },
          ),
        )}
    </div>
  );
}
