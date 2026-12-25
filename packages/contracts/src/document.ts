import { widgetText } from "./widgets";
import { mapData, placeSummary } from "./maps";
import type { Block, Resource } from "./index";
export type NoteResource = Extract<Resource, { kind: "note" }>;
export function plainText(node: Block): string {
  if (node.type === "noteWidget") return widgetText(node.attrs?.widget);
  if (node.type === "placeMap") {
    const m = mapData.safeParse(node.attrs);
    return m.success
      ? [m.data.title, ...m.data.places.map(placeSummary)].join("\n")
      : "";
  }
  if (node.text !== undefined) return node.text;
  if (node.type === "hardBreak") return "\n";
  if (!node.content) return String(node.attrs?.title ?? node.attrs?.alt ?? "");
  return node.content
    .map(plainText)
    .join(
      ["paragraph", "heading", "codeBlock", "detailsSummary"].includes(
        node.type ?? "",
      )
        ? ""
        : "\n",
    );
}
export function cloneBlock(b: Block): Block {
  const copy = structuredClone(b);
  function visit(n: Block) {
    if (n.attrs?.block_id) n.attrs.block_id = crypto.randomUUID();
    n.content?.forEach(visit);
  }
  visit(copy);
  return copy;
}
export function copyNote(
  source: NoteResource,
  title: string,
  parent = source.parent,
): NoteResource {
  return {
    id: crypto.randomUUID(),
    kind: "note",
    title,
    parent,
    revision: 0,
    doc: cloneBlock(source.doc),
    ...(source.noteMetadata
      ? { noteMetadata: structuredClone(source.noteMetadata) }
      : source.pageStyle?.noteProperties
        ? {
            noteMetadata: {
              properties: structuredClone(source.pageStyle.noteProperties),
            },
          }
        : {}),
    ...(source.noteLibraryConfig || source.pageStyle?.noteLibrary
      ? {
          noteLibraryConfig: structuredClone(
            source.noteLibraryConfig ?? source.pageStyle?.noteLibrary,
          ),
        }
      : {}),
    ...(source.pageStyle?.board
      ? {
          pageStyle: structuredClone({
            ...source.pageStyle,
            noteMap: undefined,
            noteProperties: undefined,
            noteLibrary: undefined,
          }),
        }
      : {}),
  };
}
// Recovery copies of the private default dashboard cannot be another map owner.
// Preserve its recoverable JSON in an ordinary note rather than dropping the draft.
export function copyDraftNote(
  source: NoteResource,
  title: string,
): NoteResource {
  const copy = copyNote(source, title, null);
  if (!source.pageStyle?.noteMap) return copy;
  delete copy.pageStyle;
  copy.doc = {
    type: "doc",
    content: [
      ...(copy.doc.content ?? []),
      {
        type: "heading",
        attrs: { level: 2, block_id: crypto.randomUUID() },
        content: [{ type: "text", text: "Note map recovery JSON" }],
      },
      {
        type: "codeBlock",
        attrs: { language: "json", block_id: crypto.randomUUID() },
        content: [{ type: "text", text: JSON.stringify(source.pageStyle) }],
      },
    ],
  };
  return copy;
}
export function documentReferences(doc: Block) {
  const links = new Map<string, string>();
  function visit(n: Block) {
    const a = n.attrs;
    if (n.type === "resourceEmbed" && a) {
      const key = JSON.stringify([
        a.asset,
        a.target,
        a.view,
        a.record,
        a.sourceBlock,
        a.synced,
      ]);
      links.set(key, String(a.title || a.asset || a.target || ""));
    }
    for (const m of n.marks ?? []) {
      if (m.type === "noteLink" && m.attrs?.target) {
        const key = JSON.stringify(["noteLink", m.attrs.target, m.attrs.targetBlock]);
        links.set(key, n.text || String(m.attrs.target));
      }
    }
    n.content?.forEach(visit);
  }
  visit(doc);
  return links;
}
