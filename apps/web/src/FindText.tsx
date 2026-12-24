import { useEffect, useRef, useState } from "react";
import { Extension, type Editor } from "@tiptap/react";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Node } from "@tiptap/pm/model";
import { ChevronUp, ChevronDown, X } from "lucide-react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { tr } from "./i18n";
type Hit = { from: number; to: number };
const key = new PluginKey<DecorationSet>("luma-find");
export const FindMarks = Extension.create({
  name: "findMarks",
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key,
        state: {
          init: () => DecorationSet.empty,
          apply(transaction, old) {
            const meta = transaction.getMeta(key) as
              { hits: Hit[]; index: number } | undefined;
            if (meta)
              return DecorationSet.create(
                transaction.doc,
                meta.hits.map(({ from, to }, i) =>
                  Decoration.inline(from, to, {
                    class: i === meta.index ? "find-current" : "find-other",
                  }),
                ),
              );
            return transaction.docChanged ? DecorationSet.empty : old;
          },
        },
        props: { decorations: (state) => key.getState(state) },
      }),
    ];
  },
});
// Scan text blocks instead of individual text nodes. A mark boundary must
// not split a match and an inline atom must never be replaced as text.
function find(doc: Node, needle: string) {
  const hits: Hit[] = [];
  if (!needle) return hits;
  const re = new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu");
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return;
    let text = "";
    node.forEach((n) => {
      text += n.isText ? n.text : "\u0000".repeat(n.nodeSize);
    });
    for (const m of text.matchAll(re)) {
      const from = pos + 1 + m.index!;
      hits.push({ from, to: from + m[0].length });
    }
    return false;
  });
  return hits;
}
export function FindText({
  editor,
  close,
}: {
  editor: Editor;
  close: () => void;
}) {
  const [needle, search] = useState(() =>
    editor.state.doc
      .textBetween(editor.state.selection.from, editor.state.selection.to, " ")
      .slice(0, 256),
  );
  const [replacement, update] = useState("");
  const [index, select] = useState(0);
  const [hits, setHits] = useState<Hit[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const after = useRef<number>();
  const scroll = useRef(true);
  useEffect(() => {
    input.current?.select();
    return () => {
      if (!editor.isDestroyed)
        editor.view.dispatch(
          editor.state.tr.setMeta(key, { hits: [], index: 0 }),
        );
    };
  }, [editor]);
  useEffect(() => {
    const refresh = () => {
      const next = find(editor.state.doc, needle);
      setHits(next);
      const pos = after.current;
      after.current = undefined;
      select((i) =>
        pos === undefined
          ? Math.min(i, Math.max(0, next.length - 1))
          : Math.max(
              0,
              next.findIndex((h) => h.from >= pos),
            ),
      );
    };
    editor.on("update", refresh);
    refresh();
    return () => {
      editor.off("update", refresh);
    };
  }, [editor, needle]);
  useEffect(() => {
    if (editor.isDestroyed) return;
    editor.view.dispatch(
      editor.state.tr
        .setMeta(key, { hits, index })
        .setMeta("addToHistory", false),
    );
    if (!scroll.current) return;
    scroll.current = false;
    editor.view.dom
      .querySelector(".find-current")
      ?.scrollIntoView({ block: "center" });
  }, [editor, hits, index]);
  function step(d: number) {
    scroll.current = true;
    if (hits.length) select((index + d + hits.length) % hits.length);
  }
  function replace(all = false) {
    if (!hits.length || !editor.isEditable || !hits[index]) return;
    const tx = editor.state.tr;
    for (const { from, to } of all ? [...hits].reverse() : [hits[index]]) {
      if (replacement)
        tx.replaceWith(
          from,
          to,
          editor.schema.text(
            replacement,
            tx.doc.resolve(from).nodeAfter?.marks,
          ),
        );
      else tx.delete(from, to);
    }
    scroll.current = true;
    after.current = all ? 0 : tx.mapping.map(hits[index].to);
    editor.view.dispatch(tx.setMeta("luma-batch", true));
  }
  return (
    <div
      className="sticky top-[68px] ml-auto z-20 bg-popover border border-border shadow-md rounded-lg grid p-2 gap-2 mb-3 max-w-sm"
      role="search"
      aria-label={tr("查找替换")}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Escape") {
          e.stopPropagation();
          close();
          editor.commands.focus();
        }
        if (e.key === "Enter" && e.target === input.current) {
          e.preventDefault();
          step(e.shiftKey ? -1 : 1);
        }
      }}
    >
      <div className="flex items-center gap-1">
        <Input
          autoFocus
          ref={input}
          aria-label={tr("查找正文")}
          placeholder={tr("查找正文")}
          value={needle}
          onChange={(e) => {
            scroll.current = true;
            select(0);
            search(e.target.value);
          }}
        />
        <small className="shrink-0 tabular-nums" aria-live="polite">
          {hits.length ? index + 1 : 0}/{hits.length}
        </small>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={tr("上一处")}
          disabled={!hits.length}
          onClick={() => step(-1)}
        >
          <ChevronUp />
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={tr("下一处")}
          disabled={!hits.length}
          onClick={() => step(1)}
        >
          <ChevronDown />
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={tr("关闭查找")}
          onClick={close}
        >
          <X />
        </Button>
      </div>
      {editor.isEditable && (
        <div className="flex gap-1">
          <Input
            aria-label={tr("替换为")}
            placeholder={tr("替换为")}
            value={replacement}
            onChange={(e) => update(e.target.value)}
          />
          <Button
            size="sm"
            variant="outline"
            disabled={!hits.length}
            onClick={() => replace()}
          >
            {tr("替换")}
          </Button>
          <Button
            size="sm"
            disabled={!hits.length}
            onClick={() => replace(true)}
          >
            {tr("全部替换")}
          </Button>
        </div>
      )}
    </div>
  );
}
