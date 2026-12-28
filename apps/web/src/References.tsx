import {PageIcon} from "./PageIcon";
import { useLink, revealLinked } from "./link-runtime";
import { useEffect, useRef } from "react";
import { sourceNode, independentBlock, replaceSource } from "@luma/contracts";
import { renderPreview } from "./preview";
import { lazy, Suspense } from "react";
import { plainText as plain } from "@luma/contracts";
import { calculate } from "./derived";
import { project } from "./projection";
import { displayValue } from "./field-values";
import { tr } from "./i18n";
import { readSheet, initialFields } from "@luma/contracts";
import { useContext, useState } from "react";
import {
  Node,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from "@tiptap/react";
import type { Resource, Block } from "@luma/contracts";

import { Button } from "./ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import {
  FileText,
  Table2,
  ChevronsDownUp,
  ChevronsUpDown,
  Maximize2,
  ChevronDown,
  Check,
} from "lucide-react";
import { Workspace } from "./workspace-context";
export { Workspace };
export { plain };
export function references(b: Block, id: string): boolean {
  return (
    (b.type === "resourceEmbed" && b.attrs?.target === id) ||
    !!b.marks?.some((m) => m.type === "noteLink" && m.attrs?.target === id) ||
    !!b.content?.some((x) => references(x, id))
  );
}
import { AssetLink, fileRefsFromDoc } from "./Attachment";
export { AssetLink };
const EmbeddedGrid = lazy(() => import("./Grid"));
const SyncEditor = lazy(() => import("./SyncEditor"));
function Embed({ editor, node, updateAttributes, getPos }: NodeViewProps) {
  const [editing, edit] = useState<Block>();
  const [compact, setCompact] = useState(false);
  const [height, resize] = useState(360);
  const [savedViews] = useState(
    () => new Map<string, import("@luma/contracts").TableView>(),
  );
  const adjust = (n: number) => resize(Math.min(900, Math.max(120, n)));
  const { items, open, save, ready } = useContext(Workspace);
  const { target, title, asset, record } = node.attrs;
  const r = items.find((v) => v.id === target);
  const source = sourceNode(r, node.attrs.sourceBlock);
  const inline = r?.kind === "table" && !record;
  const expanded = inline && !compact;
  const linked = useLink(inline ? undefined : node.attrs.block_id);
  const marker = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (linked.selection?.scroll) revealLinked(marker.current?.parentElement);
  }, [linked.selection]);
  const table = r?.kind === "table" ? (expanded ? r : readSheet(r)) : undefined;
  const view =
    (node.attrs.localView as import("@luma/contracts").TableView | null) ??
    (node.attrs.view
      ? table?.views?.find((v) => v.id === node.attrs.view)
      : record
        ? undefined
        : table?.views?.[0]);
  const current = view ?? {
    id: "default",
    title: tr("默认视图"),
    filter: "",
    sort: false,
  };
  const all = table?.fields ?? initialFields;
  const ids = [...new Set([...(view?.order ?? []), ...all.map((f) => f.id)])];
  const fields = ids.flatMap((k) =>
    all.filter((f) => f.id === k && !view?.hidden?.includes(f.id)),
  );
  const rows: Record<string, string>[] =
    table && !expanded
      ? project(
          calculate(table, items),
          all,
          view ?? { title: "", id: "default", filter: "", sort: false },
          items,
          "",
        )
      : [];
  const missing =
    (node.attrs.view && !view) ||
    (record && !rows.some((row) => row.id === record));
  return (
    <NodeViewWrapper
      className={
        inline
          ? "my-4 min-w-0 text-sm"
          : asset
            ? "my-2 min-w-0 text-sm"
            : "my-2 rounded-lg border border-border p-3 text-sm"
      }
      contentEditable={false}
      onClick={() => linked.emit(0)}
      style={
        linked.selection ? { outline: "2px solid var(--blue)" } : undefined
      }
      data-drag-handle=""
    >
      <span ref={marker} hidden />
      {node.attrs.sourceBlock && !ready ? (
        <span>{title}</span>
      ) : node.attrs.sourceBlock ? (
        !source || r?.kind !== "note" ? (
          <span>
            {tr("引用不可用 ·")}
            {title}
          </span>
        ) : (
          <>
            <div className="flex items-center gap-1 flex-wrap">
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  (location.hash = target + "/block/" + node.attrs.sourceBlock)
                }
              >
                ↗ {r.title || tr("未命名")}
              </Button>
              {editor.isEditable && (
                <>
                  {!node.attrs.synced ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => updateAttributes({ synced: true })}
                    >
                      {tr("转为同步块")}
                    </Button>
                  ) : (
                    <Button
                      disabled={r.pageStyle?.locked}
                      size="sm"
                      variant="ghost"
                      onClick={() => edit(source)}
                    >
                      {tr("编辑同步块")}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      const pos = getPos();
                      if (typeof pos === "number")
                        editor.commands.insertContentAt(
                          { from: pos, to: pos + node.nodeSize },
                          independentBlock(source, node.attrs.block_id),
                        );
                    }}
                  >
                    {tr(node.attrs.synced ? "解除同步" : "转为独立块")}
                  </Button>
                </>
              )}
            </div>
            <div
              className="px-2"
              dangerouslySetInnerHTML={{
                __html: renderPreview(
                  { type: "doc", content: [source] },
                  Infinity,
                ),
              }}
            />
            {editing && (
              <Suspense fallback={null}>
                <SyncEditor
                  initial={editing}
                  close={() => edit(undefined)}
                  apply={(next) => {
                    if (
                      !editor.isEditable ||
                      r.pageStyle?.locked ||
                      JSON.stringify(source) !== JSON.stringify(editing)
                    )
                      return false;
                    let from = -1,
                      to = -1;
                    editor.state.doc.descendants((b, p) => {
                      if (b.attrs.block_id === node.attrs.sourceBlock) {
                        from = p;
                        to = p + b.nodeSize;
                      }
                    });
                    if (editor.view.dom.dataset.note === r.id)
                      return (
                        from >= 0 &&
                        editor.commands.insertContentAt({ from, to }, next)
                      );
                    save(
                      {
                        ...r,
                        doc: replaceSource(r.doc, source, next),
                      },
                      { op: "command", label: tr("编辑同步块") },
                    );
                    return true;
                  }}
                />
              </Suspense>
            )}
          </>
        )
      ) : asset ? (
        <AssetLink
          id={asset}
          inNote
          imageStyle={node.attrs.imageStyle}
          imageEditor={editor.isEditable ? updateAttributes : undefined}
          title={title}
          gallery={() => fileRefsFromDoc(editor.getJSON() as Block)}
        />
      ) : !ready ? (
        <span>{title}</span>
      ) : !r || missing ? (
        <span>
          {tr("引用不可用 ·")}
          {title}
        </span>
      ) : (
        <>
          <div className="flex items-center gap-1 min-w-0">
            <Button
              variant="ghost"
              size="sm"
              className="min-w-0 font-semibold px-1"
              onClick={() => open(r)}
            >
              <PageIcon item={r} fallback={r.kind === "note" ? <FileText /> : <Table2 />}/>
              <span className="truncate">
                {r.title || tr("未命名")}
                {compact ? " · " + current.title : ""}
              </span>
            </Button>
            {inline && (
              <>
                <div className="flex-1" />
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="text-muted-foreground"
                  aria-label={tr(compact ? "展开表格" : "紧凑预览")}
                  title={tr(compact ? "展开表格" : "紧凑预览")}
                  onClick={() => setCompact(!compact)}
                >
                  {compact ? <ChevronsUpDown /> : <ChevronsDownUp />}
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="text-muted-foreground"
                  aria-label={tr("打开原表")}
                  title={tr("打开原表")}
                  onClick={() => open(r)}
                >
                  <Maximize2 />
                </Button>
              </>
            )}
          </div>
          {r.kind === "note" && (
            <p className="truncate text-muted-foreground">
              {plain(r.doc).slice(0, 160)}
            </p>
          )}
          {expanded ? (
            <div
              className="inline-grid-host"
              style={
                { "--inline-height": height + "px" } as React.CSSProperties
              }
              onMouseDown={(e) => e.stopPropagation()}
            >
              <Suspense fallback={tr("正在加载表格…")}>
                <EmbeddedGrid
                  key={current.id}
                  table={r}
                  open={open}
                  notes={items.filter((n) => n.kind === "note")}
                  save={save}
                  embedded={{
                    linkId: node.attrs.block_id,
                    view: current,
                    picker: (
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={tr("切换视图")}
                              className="max-w-full text-foreground"
                            />
                          }
                        >
                          <Table2 />
                          <span className="truncate">{current.title}</span>
                          <ChevronDown />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start">
                          {(r.views?.length ? r.views : [current]).map((v) => (
                            <DropdownMenuItem
                              key={v.id}
                              onClick={() => {
                                if (v.id === current.id) return;
                                if (node.attrs.localView)
                                  savedViews.set(current.id, current);
                                updateAttributes({
                                  view: v.id,
                                  localView: savedViews.get(v.id) ?? null,
                                  title: r.title + " · " + v.title,
                                });
                              }}
                            >
                              <Table2 />
                              {v.title}
                              {v.id === current.id && (
                                <Check className="ml-auto" />
                              )}
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    ),
                    save: (localView) => updateAttributes({ localView }),
                  }}
                />
              </Suspense>
              {(!current.layout || current.layout === "grid") && (
                <div
                  role="separator"
                  aria-label={tr("调整表格高度")}
                  tabIndex={0}
                  aria-valuemin={120}
                  aria-valuemax={900}
                  aria-valuenow={height}
                  className="inline-resize"
                  onKeyDown={(e) => {
                    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                      e.preventDefault();
                      e.stopPropagation();
                      adjust(height + (e.key === "ArrowUp" ? -32 : 32));
                    }
                  }}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.currentTarget.setPointerCapture(e.pointerId);
                    const actual =
                      e.currentTarget.parentElement?.querySelector(
                        ".vgrid",
                      )?.clientHeight;
                    e.currentTarget.dataset.origin = String(
                      e.clientY - (actual || height),
                    );
                  }}
                  onPointerMove={(e) => {
                    if (e.currentTarget.hasPointerCapture(e.pointerId))
                      adjust(
                        e.clientY - Number(e.currentTarget.dataset.origin),
                      );
                  }}
                />
              )}
            </div>
          ) : (
            r.kind === "table" && (
              <div className="overflow-auto">
                <table className="text-left w-full">
                  <thead>
                    <tr>
                      {fields.slice(0, 4).map((f) => (
                        <th key={f.id}>{f.title}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows
                      .filter((row) => !record || row.id === record)
                      .slice(0, 5)
                      .map((row) => (
                        <tr key={row.id}>
                          {fields.slice(0, 4).map((f) => (
                            <td
                              key={f.id}
                              className="border-t border-border max-w-56 truncate"
                            >
                              {displayValue(f, row[f.id] ?? "", items)}
                            </td>
                          ))}
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )
          )}
        </>
      )}
    </NodeViewWrapper>
  );
}
export const ResourceEmbed = Node.create({
  name: "resourceEmbed",
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes: () => ({
    imageStyle: { default: null, rendered: false },
    sourceBlock: { default: null },
    synced: { default: false },
    localView: { default: null, rendered: false },
    target: { default: null },
    record: { default: null },
    view: { default: null },
    asset: { default: null },
    title: { default: "" },
  }),
  renderHTML({ node }) {
    return [
      "div",
      { "data-luma-ref": node.attrs.target ?? node.attrs.asset },
      node.attrs.title,
    ];
  },
  renderMarkdown(node) {
    const a = node.attrs ?? {};
    return (
      "[" +
      String(a.title).replace(/[\[\]]/g, "") +
      "](luma://" +
      (a.asset
        ? "asset/" + a.asset
        : "resource/" +
          a.target +
          (a.sourceBlock
            ? "/block/" + a.sourceBlock
            : a.record
              ? "/" + a.record
              : a.view
                ? "/view/" + a.view
                : "")) +
      ")\n\n"
    );
  },
  addNodeView() {
    return ReactNodeViewRenderer(Embed);
  },
});
