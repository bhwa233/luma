import {
  lazy,
  useContext,
  useEffect,
  Suspense,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Workspace } from "./workspace-context";
import {
  replay,
  viewSchema,
  imageStyleSchema,
  mapData,
  type Block,
} from "@luma/contracts";
import { TABLE_EVENT_TYPE, TYPES } from "@visactor/vtable";
import { useCanvasGrid } from "./CanvasGrid";
import { gridTags } from "./grid-tags";
import { renderPreview } from "./preview";
import { useFile } from "./Attachment";
import {
  annotatedBlock,
  versionDiff,
  projectHistory,
  type Part,
  type Hit,
  type HistoryTable,
} from "./version-diff";
import { tr } from "./i18n";
import { Picker } from "./TableControls";
const MapPanel = lazy(() => import("./MapPanel"));

function FilePreview({ id, block }: { id: string; block: Block }) {
  const file = useFile(id),
    style = imageStyleSchema.safeParse(block.attrs?.imageStyle).data;
  if (!file?.type.startsWith("image/"))
    return <p>{file?.name || String(block.attrs?.title || tr("附件"))}</p>;
  return (
    <figure
      style={{
        width: (style?.width ?? 100) + "%",
        marginInlineStart: style?.align === "left" ? 0 : "auto",
        marginInlineEnd: style?.align === "right" ? 0 : "auto",
      }}
    >
      <img src={file.url} alt={file.name} className="max-w-full rounded-md" />
      {style?.caption && <figcaption>{style.caption}</figcaption>}
    </figure>
  );
}
const noHits: Hit[] = [];
function EmbeddedSnapshot({ block, at }: { block: Block; at: number }) {
  const { items, db } = useContext(Workspace);
  const attrs = block.attrs;
  const current = items.find(
    (r) => r.id === attrs?.target && !r.deleted && !r.purged,
  );
  const [preview, set] = useState<HistoryTable | null>();
  useEffect(() => {
    let live = true;
    if (current?.kind !== "table" || !attrs) return;
    set(undefined);
    db.history(current.id)
      .then(({ log }) => {
        if (!live) return;
        let index = log.length - 1;
        while (index >= 0 && log[index].createdAt > at) index--;
        if (index < 0) return set(null);
        const source = replay(log, index);
        if (source.kind !== "table" || source.deleted || source.purged)
          return set(null);
        const view =
          viewSchema.safeParse(attrs.localView).data ??
          source.views?.find((v) => v.id === attrs.view);
        if (attrs.view && !view && attrs.view !== "default") return set(null);
        if (view) source.views = [view];
        if (attrs.record)
          source.rows = source.rows.filter((row) => row.id === attrs.record);
        set(versionDiff(source, source, current).table ?? null);
      })
      .catch(() => {
        if (live) set(null);
      });
    return () => {
      live = false;
    };
  }, [current, attrs, db, at]);
  return (
    <div className="border border-border rounded-lg p-3 my-2 text-sm">
      {preview?.sheet.title || String(attrs?.title || tr("引用"))}
      {preview ? (
        <>
          <small className="ml-2 text-muted-foreground">
            {tr("原表快照")} · v{preview.sheet.revision}
          </small>
          <div className="flex flex-col h-72 min-w-0">
            <TableSnapshot table={preview} hits={noHits} only={false} />
          </div>
        </>
      ) : (
        <small className="block text-muted-foreground">
          {current?.kind === "table"
            ? preview === null
              ? tr("此时没有可用的原表快照")
              : tr("加载历史…")
            : tr("此版本仅保存了引用")}
        </small>
      )}
    </div>
  );
}
function PreviewPart({ part, at }: { part: Part; at: number }) {
  const { block, old, kind } = part,
    attrs = block.attrs;
  const html = useMemo(
    () =>
      renderPreview(
        {
          type: "doc",
          content: [
            kind === "edit" && old ? annotatedBlock(old, block) : block,
          ],
        },
        Infinity,
      ),
    [part],
  );
  if (block.type === "resourceEmbed") {
    if (typeof attrs?.asset === "string")
      return <FilePreview id={attrs.asset} block={block} />;
    return <EmbeddedSnapshot key={at} block={block} at={at} />;
  }
  if (block.type === "placeMap") {
    const map = mapData.safeParse(attrs);
    if (map.success)
      return (
        <Suspense fallback={tr("加载中…")}>
          <MapPanel
            sizeId={"history:" + map.data.block_id}
            data={map.data}
            readOnly
            save={() => false}
          />
        </Suspense>
      );
  }
  return (
    <div
      ref={(el) => {
        el?.querySelectorAll("input").forEach((input) => {
          input.disabled = true;
        });
      }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
export function NoteSnapshot({
  parts,
  at,
  beforeAt,
  focus,
  only,
}: {
  parts: Part[];
  at: number;
  beforeAt: number;
  focus?: Hit;
  only: boolean;
}) {
  const active = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    active.current?.scrollIntoView({ block: "center" });
  }, [focus, only, parts]);
  return (
    <div className="tiptap version-note">
      {parts.map((p) =>
        only && !p.kind ? null : (
          <div
            key={p.id}
            data-change={p.kind}
            data-focused={focus?.block === p.id || undefined}
            ref={focus?.block === p.id ? active : null}
          >
            <PreviewPart part={p} at={p.kind === "remove" ? beforeAt : at} />
          </div>
        ),
      )}
    </div>
  );
}

export function TableSnapshot({
  table,
  hits,
  focus,
  only,
}: {
  table: HistoryTable;
  hits: Hit[];
  focus?: Hit;
  only: boolean;
}) {
  const [viewId, choose] = useState<string>();
  const views = table.sheet.views ?? [];
  const view = views.find((v) => v.id === viewId) ?? views[0];
  useLayoutEffect(() => {
    if (focus?.view) choose(focus.view);
  }, [focus]);
  const { columns, records } = useMemo(
    () => projectHistory(table, view, hits, only),
    [table, view, hits, only],
  );
  const byCell = useMemo(
    () => new Map(hits.map((h) => [(h.row ?? "") + ":" + (h.field ?? ""), h])),
    [hits],
  );
  const { host, grid } = useCanvasGrid(
    (el) => {
      const css = getComputedStyle(el);
      const normal = css.getPropertyValue("--paper").trim();
      const colors = {
        add: css.getPropertyValue("--history-add").trim(),
        remove: css.getPropertyValue("--history-remove").trim(),
        edit: css.getPropertyValue("--history-edit").trim(),
      };
      const color = (hit?: Hit) => (hit ? colors[hit.kind] : normal);
      return {
        rowSeriesNumber: {
          title: "#",
          width: 42,
          style: { textAlign: "center", padding: 0 },
          format: (_, row) => {
            const hit = byCell.get(records[(row ?? 0) - 1]?.id + ":");
            return hit?.kind === "add"
              ? "+"
              : hit?.kind === "remove"
                ? "−"
                : row;
          },
        },
        defaultRowHeight: view?.autoRowHeight ? "auto" : (view?.height ?? 42),
        disableColumnResize: true,
        resize: { rowResizeMode: "none" },
        customComputeRowHeight:
          view?.rowHeights || view?.autoRowHeight
            ? ({ row, realHeight }) =>
                row === 0
                  ? 36
                  : (view.rowHeights?.[records[row - 1]?.id] ??
                    (view.autoRowHeight
                      ? Math.max(42, (realHeight ?? 0) + 12)
                      : (view.height ?? 42)))
            : undefined,
        autoWrapText:
          !!view?.autoRowHeight ||
          !!view?.rowHeights ||
          (view?.height ?? 42) > 42,
        columns: columns.map(({ id, value: f }, i) => {
          const header = byCell.get(":" + id);
          return {
            field: "v" + i,
            title: f.title,
            width: view?.widths?.[id] ?? (i === 0 ? 260 : 162),
            headerStyle: header ? { bgColor: color(header) } : undefined,
            style: {
              lineThrough: ({ row }: { row: number }) =>
                header?.kind === "remove" ||
                byCell.get(records[row - 1]?.id + ":")?.kind === "remove",
              bgColor: ({ row }: { row: number }) => {
                const key = records[row - 1]?.id + ":";
                return color(
                  byCell.get(key + id) ??
                    byCell.get(key) ??
                    (header?.kind !== "edit" ? header : undefined),
                );
              },
            },
            customLayout:
              f.type === "choice" || f.type === "multi"
                ? gridTags(f, !!view?.autoRowHeight)
                : undefined,
          };
        }),
      };
    },
    (instance) => {
      const show = ({ col, row }: { col: number; row: number }) => {
        const field = columns[col - 1];
        if (!field) return;
        const hit = byCell.get((records[row - 1]?.id ?? "") + ":" + field.id);
        if (hit) {
          const theme = getComputedStyle(instance.getElement());
          instance.showTooltip(col, row, {
            content: hit.tooltip ?? hit.label,
            style: {
              bgColor: theme.getPropertyValue("--bar").trim(),
              color: theme.getPropertyValue("--ink").trim(),
              maxWidth: Math.min(360, innerWidth - 24),
              padding: [12, 14, 12, 14],
            },
            referencePosition: {
              rect: instance.getCellRelativeRect(col, row),
              placement: TYPES.Placement.bottom,
            },
          });
        }
      };
      instance.on(TABLE_EVENT_TYPE.MOUSEENTER_CELL, show);
      instance.on(TABLE_EVENT_TYPE.CLICK_CELL, show);
    },
    [records, columns, view, byCell],
    records,
    true,
    tr("暂无记录"),
  );
  useLayoutEffect(() => {
    if (!focus?.row && !focus?.field) {
      grid.current?.clearSelected();
      return;
    }
    const col = focus.field
      ? columns.findIndex((f) => f.id === focus.field) + 1
      : 1;
    const row = focus.row
      ? records.findIndex((r) => r.id === focus.row) + 1
      : 0;
    if (!col || !columns.length || (focus.row && !row)) return;
    grid.current?.scrollToCell({ col, row });
    grid.current?.selectCell(col, row);
  }, [focus, records, columns]);
  return (
    <>
      {view && (
        <div className="flex items-center gap-3 px-4 py-2 border-b border-border">
          <div className="max-w-[65%]">
            <Picker
              label={tr("视图")}
              value={view.id}
              options={views.map((v) => ({ label: v.title, value: v.id }))}
              change={choose}
            />
          </div>
          <span className="text-muted-foreground">
            {records.length} {tr("条记录")}
          </span>
        </div>
      )}
      <div
        ref={host}
        className="min-h-0 flex-1 overflow-hidden relative"
        data-history-grid=""
      />
      <table className="sr-only">
        <thead>
          <tr>
            {columns.map((f) => (
              <th key={f.id}>{f.value.title}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {records.slice(0, 50).map((r) => (
            <tr key={r.id}>
              {columns.map((f, i) => (
                <td key={f.id}>{(r as Record<string, string>)["v" + i]}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
