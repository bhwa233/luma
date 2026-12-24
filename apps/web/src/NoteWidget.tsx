import { lazy, Suspense } from "react";
import {
  Node,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from "@tiptap/react";
import { widgetText } from "@luma/contracts";
const Panel = lazy(() => import("./WidgetPanel"));
export const widgetNames = {
  math: "数学公式",
  bookmark: "网页书签",
  embed: "嵌入网页",
  toc: "正文目录",
  date: "日期提醒",
  button: "页面按钮",
};
function View(props: NodeViewProps) {
  return (
    <NodeViewWrapper contentEditable={false} className="my-4">
      <Suspense fallback={widgetText(props.node.attrs.widget)}>
        <Panel {...props} />
      </Suspense>
    </NodeViewWrapper>
  );
}
export const NoteWidget = Node.create({
  name: "noteWidget",
  group: "block",
  atom: true,
  selectable: true,
  addAttributes: () => ({ widget: { default: null } }),
  renderHTML({ node }) {
    return ["div", {}, widgetText(node.attrs.widget)];
  },
  renderMarkdown(node) {
    return widgetText(node.attrs?.widget) + "\n\n";
  },
  addNodeView() {
    return ReactNodeViewRenderer(View, {
      stopEvent: ({ event }) =>
        event.target instanceof Element &&
        !!event.target.closest(
          "button,input,textarea,select,a,[role=button],[contenteditable=true]:not(.ProseMirror)",
        ),
    });
  },
});
