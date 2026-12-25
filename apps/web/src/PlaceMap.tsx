import { useContext } from "react";
import { Workspace } from "./References";
import { lazy, Suspense } from "react";
import {
  Node,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from "@tiptap/react";
import { mapData, placeSummary } from "@luma/contracts";
import { tr } from "./i18n";
const MapPanel = lazy(() => import("./MapPanel"));
function View({ node, editor, updateAttributes }: NodeViewProps) {
  const ws = useContext(Workspace);
  const attrs = mapData.safeParse(node.attrs);
  return (
    <NodeViewWrapper contentEditable={false} className="my-4">
      {attrs.success ? (
        <Suspense
          fallback={
            <div className="h-96 rounded-xl border border-border p-4">
              {tr("加载中…")}
            </div>
          }
        >
          <MapPanel
            embedded
            data={attrs.data}
            readOnly={!editor.isEditable}
            convert={
              ws?.convertMap
                ? () =>
                    ws.convertMap(
                      editor.view.dom.dataset.note!,
                      attrs.data.block_id,
                    )
                : undefined
            }
            save={updateAttributes}
          />
        </Suspense>
      ) : (
        tr("地图数据无效")
      )}
    </NodeViewWrapper>
  );
}
export const PlaceMap = Node.create({
  name: "placeMap",
  group: "block",
  atom: true,
  selectable: true,
  addAttributes: () => ({
    title: { default: "" },
    cluster: { default: true },
    places: { default: [] },
  }),
  renderHTML({ node }) {
    return ["div", { "data-map": "" }, node.attrs.title];
  },
  renderMarkdown(node) {
    const map = mapData.safeParse(node.attrs);
    if (!map.success) return "";
    return (
      [map.data.title, ...map.data.places.map(placeSummary)]
        .join("\n\n")
        .replace(/[\[\]*_<>#`]/g, "") + "\n\n"
    );
  },
  addNodeView() {
    return ReactNodeViewRenderer(View, { stopEvent: () => true });
  },
});
