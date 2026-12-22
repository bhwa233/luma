import { lazy, Suspense } from "react";
import { plainText as plain } from "@luma/contracts";
import { calculate } from "./derived";
import { project } from "./projection";
import { displayValue } from "./field-values";
import { tr } from "./i18n";
import { readSheet, initialFields } from "@luma/contracts";
import { createContext, useContext, useEffect, useState } from "react";
import {
  Node,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from "@tiptap/react";
import type { Resource, Block } from "@luma/contracts";
import type { LocalRepository, Asset } from "@luma/repository";
import { Button } from "./ui/button";
import { FileText, Table2, Paperclip } from "lucide-react";
export const Workspace = createContext<{
  db: LocalRepository;
  items: Resource[];
  all: Resource[];
  save: (item: Resource, c: import("@luma/contracts").Change) => void;
  open: (r: Resource) => void;
}>(null!);
export { plain };
export function searchText(r: Resource) {
  return [
    r.title,
    ...(r.kind === "table"
      ? [
          ...(r.fields ?? []).map((f) => f.title),
          ...readSheet(r).rows.flatMap((row) => Object.values(row.cells)),
        ]
      : r.kind === "note"
        ? [plain(r.doc)]
        : []),
  ]
    .join(" ")
    .toLowerCase();
}
export function references(b: Block, id: string): boolean {
  return (
    (b.type === "resourceEmbed" && b.attrs?.target === id) ||
    !!b.content?.some((x) => references(x, id))
  );
}
export function AssetLink({ id, title }: { id: string; title: string }) {
  const { db } = useContext(Workspace);
  const [asset, set] = useState<Asset>();
  useEffect(() => {
    let live = true;
    db.asset(id).then((a) => {
      if (live) set(a);
    });
    return () => {
      live = false;
    };
  }, [id, db]);
  if (!asset)
    return (
      <small>
        {tr("附件不可用 ·")}
        {title}
      </small>
    );
  const image = /^image\/(png|gif|jpeg|webp|avif)$/.test(asset.type);
  const url =
    "data:" +
    (image ? asset.type : "application/octet-stream") +
    ";base64," +
    asset.data;
  return (
    <a
      href={url}
      download={title || asset.name}
      className="inline-flex items-center gap-1"
    >
      {image ? (
        <img className="rounded-lg max-h-96" alt={title} src={url} />
      ) : (
        <>
          <Paperclip />
          {title || asset.name}
        </>
      )}
    </a>
  );
}
const EmbeddedGrid = lazy(() => import("./Grid"));
function Embed({ node, updateAttributes }: NodeViewProps) {
  const [editing, edit] = useState(false);
  const { items, open, save } = useContext(Workspace);
  const { target, title, asset, record } = node.attrs;
  const r = items.find((v) => v.id === target);
  const table = r?.kind === "table" ? readSheet(r) : undefined;
  const view =
    (node.attrs.localView as import("@luma/contracts").TableView | null) ??
    table?.views?.find((v) => v.id === node.attrs.view);
  const all = table?.fields ?? initialFields;
  const ids = [...new Set([...(view?.order ?? []), ...all.map((f) => f.id)])];
  const fields = ids.flatMap((k) =>
    all.filter((f) => f.id === k && !view?.hidden?.includes(f.id)),
  );
  const rows: Record<string, string>[] = table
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
      className="my-2 rounded-lg border border-border p-3 text-sm"
      contentEditable={false}
      data-drag-handle=""
    >
      {asset ? (
        <AssetLink id={asset} title={title} />
      ) : !r || missing ? (
        <span>
          {tr("引用不可用 ·")}
          {title}
        </span>
      ) : (
        <>
          <Button variant="ghost" size="sm" onClick={() => open(r)}>
            {r.kind === "note" ? <FileText /> : <Table2 />}
            {r.title || tr("未命名")}
            {view ? " · " + view.title : ""}
          </Button>
          {r.kind === "note" && (
            <p className="truncate text-muted-foreground">
              {plain(r.doc).slice(0, 160)}
            </p>
          )}
          {r.kind === "table" && !record && (
            <Button
              variant="outline"
              size="sm"
              aria-pressed={editing}
              onClick={() => edit(!editing)}
            >
              {tr(editing ? "收起表格" : "编辑嵌入表格")}
            </Button>
          )}
          {r.kind === "table" && editing ? (
            <div
              className="inline-grid-host"
              onMouseDown={(e) => e.stopPropagation()}
            >
              <Suspense fallback={tr("正在加载表格…")}>
                <EmbeddedGrid
                  table={r}
                  open={open}
                  notes={items.filter((n) => n.kind === "note")}
                  save={save}
                  embedded={{
                    view: view ?? {
                      id: "default",
                      title: tr("默认视图"),
                      sort: false,
                      filter: "",
                    },
                    save: (localView) => updateAttributes({ localView }),
                  }}
                />
              </Suspense>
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
          (a.record ? "/" + a.record : a.view ? "/view/" + a.view : "")) +
      ")\n\n"
    );
  },
  addNodeView() {
    return ReactNodeViewRenderer(Embed);
  },
});
