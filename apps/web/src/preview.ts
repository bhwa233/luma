import { widgetText } from "@luma/contracts";
import {
  escapeHTML,
  renderJSONContentToString,
  serializeChildrenToHTMLString as join,
} from "@tiptap/static-renderer/json/html-string";
import type { Block } from "@luma/contracts";

// Only literal tags are emitted. Never forward URLs, styles or arbitrary attributes
// from an imported document into the startup shell.
const wrap =
  (tag: string) =>
  ({ children }: { children?: string | string[] }) =>
    `<${tag}>${join(children)}</${tag}>`;
const pass = ({ children }: { children?: string | string[] }) => join(children);
const render = renderJSONContentToString<
  NonNullable<Block["marks"]>[number],
  Block
>({
  nodeMapping: {
    doc: pass,
    text: ({ node }) => escapeHTML(String(node.text ?? "")),
    paragraph: ({ children }) => `<p>${join(children) || "<br>"}</p>`,
    heading: ({ node, children }) => {
      const level = Number(node.attrs?.level);
      return wrap("h" + ([1, 2, 3, 4, 5, 6].includes(level) ? level : 2))({
        children,
      });
    },
    hardBreak: () => "<br>",
    horizontalRule: () => "<hr>",
    orderedList: ({ node, children }) =>
      `<ol start="${Number(node.attrs?.start) || 1}">${join(children)}</ol>`,
    bulletList: wrap("ul"),
    listItem: wrap("li"),
    blockquote: wrap("blockquote"),
    codeBlock: wrap("pre"),
    taskList: wrap("ul"),
    taskItem: ({ node, children }) =>
      `<li data-type="taskItem"><input type="checkbox" tabindex="-1" ${node.attrs?.checked ? "checked" : ""}><div>${join(children)}</div></li>`,
    callout: ({ children }) =>
      `<div data-type="callout">${join(children)}</div>`,
    details: ({ node, children }) =>
      `<details ${node.attrs?.open ? "open" : ""}>${join(children)}</details>`,
    detailsSummary: wrap("summary"),
    detailsContent: wrap("div"),
    table: wrap("table"),
    tableRow: wrap("tr"),
    tableHeader: wrap("th"),
    tableCell: wrap("td"),
    noteWidget: ({ node }) =>
      `<p>${escapeHTML(widgetText(node.attrs?.widget))}</p>`,
    placeMap: ({ node }) =>
      '<div style="min-height:360px">' +
      escapeHTML(String(node.attrs?.title ?? "")) +
      "</div>",
    resourceEmbed: ({ node }) =>
      `<div>${escapeHTML(String(node.attrs?.title ?? ""))}</div>`,
  },
  markMapping: {
    bold: wrap("strong"),
    historyAdded: wrap("ins"),
    historyRemoved: wrap("del"),
    italic: wrap("em"),
    strike: wrap("s"),
    underline: wrap("u"),
    highlight: wrap("mark"),
    code: wrap("code"),
    link: wrap("a"),
    noteLink: wrap("a"),
  },
  unhandledNode: pass,
  unhandledMark: pass,
});
export function renderPreview(doc: Block, scroll: number) {
  // Render enough blocks for the saved viewport, without mounting an entire long note.
  return render({
    content: {
      type: "doc",
      content: doc.content?.slice(
        0,
        Math.ceil((scroll + innerHeight) / 20) + 16,
      ),
    },
  });
}
