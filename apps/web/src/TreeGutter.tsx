import type { GridGeometry } from "./grid-layout";
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  CornerDownRight,
} from "lucide-react";
import { GridGutter } from "./CanvasGrid";
import { tr, locale } from "./i18n";
import { Button } from "./ui/button";
import type { hierarchy, treeStats } from "@luma/contracts";

export function TreeGutter({
  rows,
  tree,
  stats,
  folded,
  fold,
  offset,
  height,
  geometry,
  move,
  readOnly,
  metric,
  average,
}: {
  rows: { id: string }[];
  tree: ReturnType<typeof hierarchy>;
  stats: ReturnType<typeof treeStats>;
  folded: ReadonlySet<string>;
  fold: (ids: Set<string>) => void;
  offset: number;
  height: number;
  geometry?: GridGeometry;
  move: (id: string, parent: string | null) => void;
  readOnly?: boolean;
  metric?: string;
  average?: boolean;
}) {
  const summary = metric
    ? (average ? tr("平均值") : tr("求和")) + " · " + metric
    : tr("子记录数");
  const all = folded.size ? tr("展开全部记录") : tr("折叠全部记录");
  const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 });
  return (
    <GridGutter
      rows={rows}
      height={height}
      geometry={geometry}
      offset={offset}
      width={metric ? 128 : 90}
      className="tree-gutter border-r border-border"
      header={
        <Button
          size="xs"
          variant="ghost"
          aria-label={all}
          title={summary}
          onClick={() =>
            fold(folded.size ? new Set() : new Set(tree.children.keys()))
          }
        >
          {folded.size ? <ChevronsUpDown /> : <ChevronsDownUp />}
          <span className="truncate max-w-20">{metric ?? tr("层级")}</span>
        </Button>
      }
    >
      {(row, index, style) => {
        const id = row.id;
        const depth = tree.depth.get(id) ?? 0;
        const info = stats.get(id);
        const label = tr("第 ") + (index + 1) + tr(" 行");
        const branch = tree.children.has(id);
        const collapsed = folded.has(id);
        return (
          <div
            key={id}
            className="absolute w-full border-b border-border flex items-center gap-1 overflow-hidden"
            style={{ ...style, paddingLeft: Math.min(depth, 4) * 10 + 3 }}
            title={tr("层级") + " " + (depth + 1) + " · " + summary}
            onDragOver={(e) => {
              if (!readOnly) e.preventDefault();
            }}
            onDrop={(e) => {
              if (readOnly) return;
              e.preventDefault();
              const source = e.dataTransfer.getData("application/x-luma-row");
              if (source) move(source, id);
            }}
          >
            {branch ? (
              <Button
                variant="ghost"
                size="icon-xs"
                aria-expanded={!collapsed}
                aria-label={
                  (collapsed ? tr("展开子记录") : tr("折叠子记录")) +
                  " · " +
                  label
                }
                onClick={() => {
                  const set = new Set(folded);
                  if (collapsed) set.delete(id);
                  else set.add(id);
                  fold(set);
                }}
              >
                {collapsed ? <ChevronRight /> : <ChevronDown />}
              </Button>
            ) : depth > 0 ? (
              <CornerDownRight size={14} className="ml-1" />
            ) : null}
            {branch && (
              <span
                className="truncate tabular-nums"
                title={
                  summary + " · " + (info?.descendants ?? 0) + tr("条记录")
                }
              >
                {metric
                  ? info?.value === undefined
                    ? "—"
                    : format.format(info.value)
                  : info?.descendants}
              </span>
            )}
          </div>
        );
      }}
    </GridGutter>
  );
}
