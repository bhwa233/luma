import { NoteRelationships, WikiPicker, wikiRange, jumpToNote, type WikiChoice, type WikiPosition } from "./NoteLinks";
import { isOrdinaryNote, noteTargets, noteBlockTargets, visibleNoteIds, findNoteBlock } from "@luma/contracts";
import { Network } from "lucide-react";
import { NoteMetadataPanel } from "./NoteLibraryControls";
import { activeDialog, findShortcut } from "./PageFind";
import { BlockBatch } from "./BlockBatch";
import { columns, noteMeta } from "@luma/contracts";
import { widgetNames } from "./NoteWidget";
import { referencesTo, sourceNode } from "@luma/contracts";
import { askAI } from "./ai-client";
import { prefix } from "./spaces";
import { EmbedPicker } from "./EmbedPicker";
import { NoteTable } from "./NoteTable";
import { FindText } from "./FindText";
import { cloneBlock } from "@luma/contracts";
import { Underline, Highlighter, RemoveFormatting, Search } from "lucide-react";
import { Popover, PopoverTrigger, PopoverContent } from "./ui/popover";
import { tr } from "./i18n";
import { useContext, useEffect, useRef, useState } from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import { closeHistory } from "@tiptap/pm/history";
import { BubbleMenu } from "@tiptap/react/menus";
import { DragHandle } from "@tiptap/extension-drag-handle-react";
import {
  Bold,
  Italic,
  Strikethrough,
  Link,
  Code,
  GripVertical,
  Ellipsis,
  Paperclip,
  ListTree,
  Plus,
} from "lucide-react";
import type { Resource, Change } from "@luma/contracts";
import { create, extensions } from "./data";
import { Workspace } from "./References";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "./ui/dropdown-menu";
import { download } from "./Storage";
type Props = {
  item: Extract<Resource, { kind: "note" }>;
  save: (r: Resource, c: Change) => void;
  compact?: boolean;
  createChild?: () => void;
  convert?: (id: string) => void;
};
type BlockTarget = { pos: number; node: Editor["state"]["doc"] };

// The handle can outlive the block after a cut, undo or remote replacement.
// A valid offset alone could now point at a different block.
function currentBlock(doc: Editor["state"]["doc"], target?: BlockTarget) {
  if (!target || target.pos < 0 || target.pos >= doc.content.size) return;
  if (doc.nodeAt(target.pos) === target.node) return target;
}

type Command = { title: string; aliases?: string; run: () => void };
const slashRange = (editor: Editor) => {
  const { empty, $from } = editor.state.selection;
  if (!empty || $from.parent.type.name === "codeBlock") return;
  const match = $from.parent
    .textBetween(0, $from.parentOffset, "", (leaf) =>
      leaf.type.name === "hardBreak" ? "\n" : "\uFFFC",
    )
    .match(/(?:^|\s)(\/[^\s/]*)$/);
  if (match)
    return {
      from: $from.pos - match[1].length,
      to: $from.pos,
      query: match[1].slice(1),
    };
};
export function Note({
  item,
  save,
  compact = false,
  createChild,
  convert,
}: Props) {
  const { db, items, all, open, guest, save: saveResource } = useContext(Workspace);
  const guestRef = useRef(guest);
  guestRef.current = guest;
  const resources = useRef(items);
  resources.current = items;
  const linkResources = useRef(all);
  linkResources.current = all;
  const latest = useRef(item);
  latest.current = item;
  const [isNarrowScreen, setNarrow] = useState(
    () => matchMedia("(max-width:760px)").matches,
  );
  useEffect(() => {
    const screen = matchMedia("(max-width:760px)");
    const resize = () => setNarrow(screen.matches);
    screen.addEventListener("change", resize);
    return () => screen.removeEventListener("change", resize);
  }, []);
  const [finding, find] = useState(false);
  const [relationsExpanded, expandRelations] = useState(false);
  const [wiki, setWiki] = useState<WikiPosition>();
  const [wikiIndex, setWikiIndex] = useState(0);
  const [wikiTarget, setWikiTarget] = useState<string>();
  const [metadataExpanded, setMetadataExpanded] = useState(false);
  const metadata = noteMeta(item);
  const hasMetadata = !!(
    metadata.aliases?.length ||
    metadata.tagIds?.length ||
    Object.keys(metadata.properties ?? {}).length
  );
  const [panel, show] = useState(""),
    [outline, toggle] = useState(false),
    [link, url] = useState(""),
    [error, warn] = useState("");
  const [position, set] = useState<{ x: number; y: number; query: string }>(),
    [index, highlight] = useState(0);
  const file = useRef<HTMLInputElement>(null),
    markdown = useRef<HTMLInputElement>(null);
  const dragging = useRef<BlockTarget>();
  const hovered = useRef<BlockTarget>();
  const [menuTarget, setMenuTarget] = useState<BlockTarget>();
  const handler = useRef<(e: KeyboardEvent) => boolean>(() => false);
  const attach = useRef<(f: File[]) => void>(() => {});
  function update(editor: Editor) {
    const link = !guestRef.current && isOrdinaryNote(latest.current) && wikiRange(editor);
    if (link && editor.isFocused && editor.isEditable) {
      const r = editor.view.coordsAtPos(link.from);
      const maxWidth = Math.min(420, innerWidth - 16);
      const above = r.bottom + 280 > innerHeight && r.top > innerHeight - r.bottom;
      setWiki({
        ...link,
        x: Math.max(8, Math.min(innerWidth - maxWidth - 8, r.left)),
        y: above ? r.top - 5 : r.bottom + 5,
        above,
      });
      setWikiTarget(undefined);
      setWikiIndex(0);
      set(undefined);
      return;
    }
    setWiki(undefined);
    const range = slashRange(editor);
    if (!range || !editor.isFocused) {
      set(undefined);
      return;
    }
    const r = editor.view.coordsAtPos(range.from);
    set({
      x: Math.max(8, Math.min(innerWidth - 235, r.left)),
      y: r.bottom + 275 > innerHeight ? Math.max(4, r.top - 275) : r.bottom + 5,
      query: range.query,
    });
    highlight(0);
  }
  const editor = useEditor(
    {
      extensions,
      editable: !item.pageStyle?.locked,
      content: item.doc,
      editorProps: {
        attributes: {
          "data-note": item.id,
          "data-task-meta":
            !item.detailOf && !item.pageStyle?.board && !item.pageStyle?.noteMap
              ? "true"
              : "false",
          "aria-label": tr("笔记正文"),
          role: "textbox",
        },
        handleDOMEvents: {
          cut(view) {
            // Undo the cut separately even when it follows typing immediately.
            if (view.editable && !view.state.selection.empty)
              view.dispatch(closeHistory(view.state.tr));
            return false;
          },
        },
        handleKeyDown: (_, e) => handler.current(e),
        handleClick: (_, __, event) => {
          const element = event.target instanceof Element ? event.target.closest<HTMLElement>("a[data-luma-note-link]") : null;
          if (!element) return false;
          event.preventDefault();
          if (guestRef.current) return true;
          const id = element.dataset.lumaNoteLink;
          const block = element.dataset.lumaNoteBlock;
          const target = linkResources.current.find((r) => r.id === id);
          if (isOrdinaryNote(target) && visibleNoteIds(linkResources.current).has(target.id)) {
            if (!block || findNoteBlock(target, block)) jumpToNote(target.id, block);
            else { jumpToNote(target.id); warn(tr("引用块不可用")); }
          } else warn(tr("引用不可用"));
          return true;
        },
        handlePaste: (view, e) => {
          const text = e.clipboardData?.getData("text/plain").trim();
          if (text?.startsWith(location.href.split("#")[0] + "#")) {
            const m = text.match(/#([\w-]+)\/block\/([\w-]+)$/);
            const target = resources.current.find((r) => r.id === m?.[1]);
            if (m && target && sourceNode(target, m[2])) {
              view.dispatch(
                view.state.tr
                  .replaceSelectionWith(
                    view.state.schema.nodes.resourceEmbed.create({
                      target: target.id,
                      title: target.title,
                      sourceBlock: m[2],
                      block_id: crypto.randomUUID(),
                    }),
                  )
                  .scrollIntoView(),
              );
              return true;
            }
          }
          const f = e.clipboardData?.files;
          if (!f?.length) return false;
          attach.current(Array.from(f));
          return true;
        },
        handleDrop: (view, e) => {
          if (dragging.current) {
            const { doc, tr } = view.state;
            const target = currentBlock(doc, dragging.current);
            dragging.current = undefined;
            if (!target) return true;
            const { pos: from, node: src } = target;
            let dest = doc.content.size;
            let side = -1,
              left = false;
            // Snap to a top-level block boundary even when the pointer is inside text.
            doc.forEach((node, pos) => {
              const el = view.nodeDOM(pos);
              if (el instanceof HTMLElement) {
                const rect = el.getBoundingClientRect();
                const y = (e.clientY - rect.top) / rect.height,
                  x = (e.clientX - rect.left) / rect.width;
                if (
                  (from < pos || from >= pos + node.nodeSize) &&
                  y > 0.2 &&
                  y < 0.8 &&
                  x >= 0 &&
                  x <= 1 &&
                  (x < 0.18 || x > 0.82) &&
                  src.type.name !== "columnGroup" &&
                  doc.nodeAt(pos)?.type.name !== "columnGroup"
                ) {
                  side = pos;
                  left = x < 0.5;
                }
                if (e.clientY < rect.top + rect.height / 2)
                  dest = Math.min(dest, pos);
              }
            });
            if (side >= 0) {
              const target = doc.nodeAt(side)!;
              const pair = [src.toJSON(), target.toJSON()];
              const group = view.state.schema.nodeFromJSON(
                columns(left ? pair : pair.reverse()),
              );
              tr.delete(from, from + src.nodeSize);
              const start = tr.mapping.map(side);
              view.dispatch(
                tr
                  .replaceWith(
                    start,
                    tr.mapping.map(side + target.nodeSize, -1),
                    group,
                  )
                  .setMeta("luma-batch", true),
              );
              return true;
            }
            if (dest !== from && dest !== from + src.nodeSize) {
              tr.delete(from, from + src.nodeSize);
              view.dispatch(
                tr
                  .insert(tr.mapping.map(dest), src)
                  .setMeta("luma-batch", true),
              );
            }
            return true;
          }

          const f = e.dataTransfer?.files;
          if (!f?.length) return false;
          e.preventDefault();
          attach.current(Array.from(f));
          return true;
        },
      },
      onCreate({ editor }) {
        const pos = Number(
          sessionStorage.getItem(prefix + "cursor:" + item.id),
        );
        if (pos > 0)
          editor.commands.setTextSelection(
            Math.min(pos, editor.state.doc.content.size),
          );
      },
      onBlur() {
        setWiki(undefined);
        set(undefined);
      },
      onSelectionUpdate({ editor }) {
        sessionStorage.setItem(
          prefix + "cursor:" + item.id,
          String(editor.state.selection.from),
        );
        update(editor);
      },
      onUpdate({ editor, transaction, appendedTransactions }) {
        if (latest.current.pageStyle?.locked) return;
        save(
          { ...latest.current, doc: editor.getJSON() },
          {
            op: "document",
            format: "prosemirror-steps",
            imported: !!transaction.getMeta("luma-import"),
            paste:
              transaction.getMeta("uiEvent") === "paste" ||
              transaction.getMeta("luma-batch"),
            steps: [transaction, ...appendedTransactions].flatMap((t) =>
              t.steps.map((s) => s.toJSON()),
            ),
          },
        );
        update(editor);
      },
    },
    [!!item.pageStyle?.locked],
  );
  useEffect(() => {
    if (!editor) return;
    function refresh(e: Event) {
      const saved = (e as CustomEvent<Props["item"]>).detail;
      if (
        !editor ||
        editor.isDestroyed ||
        saved.id !== latest.current.id ||
        saved.revision < latest.current.revision
      )
        return;
      const { state, view } = editor;
      const next = state.schema.nodeFromJSON(saved.doc);
      const from = state.doc.content.findDiffStart(next.content);
      if (from == null) return;
      const end = state.doc.content.findDiffEnd(next.content)!;
      const overlap = Math.max(0, from - Math.min(end.a, end.b));
      const tr = state.tr.replace(
        from,
        end.a + overlap,
        next.slice(from, end.b + overlap),
      );
      latest.current = saved;
      view.dispatch(
        tr.setMeta("preventUpdate", true).setMeta("addToHistory", false),
      );
      const el = view.domAtPos(
        Math.min(from, view.state.doc.content.size),
      ).node;
      if (el instanceof HTMLElement && el !== view.dom)
        el.animate(
          [
            { backgroundColor: "#e4ba5255" },
            { backgroundColor: "transparent" },
          ],
          { duration: 1500 },
        );
    }
    window.addEventListener("luma-note-commit", refresh);
    return () => window.removeEventListener("luma-note-commit", refresh);
  }, [editor]);
  useEffect(() => {
    const hide = () => { set(undefined); setWiki(undefined); };
    window.addEventListener("resize", hide);
    return () => window.removeEventListener("resize", hide);
  }, []);
  useEffect(() => {
    if (!editor) return;
    const key = (e: KeyboardEvent) => {
      if (!findShortcut(e) || panel || editor.isDestroyed) return;
      const host = editor.view.dom.closest(".note-host");
      const dialog = activeDialog();
      if (!host?.getClientRects().length || (dialog && !dialog.contains(host)))
        return;
      e.preventDefault();
      e.stopPropagation();
      find(true);
      const input = host.querySelector<HTMLInputElement>(
        ":scope > [role=search] input",
      );
      input?.focus({ preventScroll: true });
      input?.select();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [editor, panel, item.pageStyle?.locked]);

  useEffect(() => {
    if (!editor || compact) return;
    let frame = 0;
    const jump = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (editor.isDestroyed) return;
        const [target, id] = location.hash.slice(1).split("/block/");
        if (target !== item.id || !id) return;
        editor.state.doc.descendants((node, pos) => {
          if (node.attrs.block_id !== id) return;
          const el = editor.view.nodeDOM(pos);
          if (el instanceof HTMLElement) {
            el.scrollIntoView({ block: "center" });
            el.animate(
              [
                { backgroundColor: "#e4ba5255" },
                { backgroundColor: "transparent" },
              ],
              { duration: 2200 },
            );
          }
        });
      });
    };
    jump();
    window.addEventListener("hashchange", jump);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("hashchange", jump);
    };
  }, [editor, item.id, compact]);
  const activeTarget =
    editor && (panel === "block" || panel === "convert")
      ? currentBlock(editor.state.doc, menuTarget)
      : undefined;
  useEffect(() => {
    if (menuTarget && !activeTarget) {
      setMenuTarget(undefined);
      if (panel === "block" || panel === "convert") show("");
    }
  }, [activeTarget, menuTarget, panel]);
  if (!editor) return null;
  const locked = !!item.pageStyle?.locked;
  function embed(attrs: Record<string, string>) {
    editor!
      .chain()
      .focus()
      .insertContent([{ type: "resourceEmbed", attrs }, { type: "paragraph" }])
      .setMeta("luma-batch", true)
      .run();

    show("");
  }
  attach.current = async (f) => {
    try {
      const files = await Promise.all(f.map((v) => db.putAsset(v)));
      if (!editor.isDestroyed)
        editor
          .chain()
          .focus()
          .insertContent([
            ...files.map((a, i) => ({
              type: "resourceEmbed",
              attrs: { title: f[i].name, asset: a.id },
            })),
            { type: "paragraph" },
          ])
          .setMeta("luma-batch", true)
          .run();
    } catch (e) {
      warn(tr((e as Error).message));
    }
  };
  function insertMarkdown(text: string) {
    const chain = editor!.chain().focus("end");
    // Restore only standalone Luma links emitted by our exporter. Leave fenced code intact.
    let markdown = "",
      fence = "";
    function flush() {
      if (markdown.trim())
        chain.insertContent(markdown, { contentType: "markdown" });
      markdown = "";
    }
    for (const line of text.split(/\r?\n/)) {
      const marker = line.match(/^ {0,3}(```+|~~~+)/)?.[1];
      if (marker)
        fence =
          fence && marker[0] === fence[0] && marker.length >= fence.length
            ? ""
            : fence || marker;
      const m =
        !fence &&
        line.match(
          /^\[([^\]]*)\]\(luma:\/\/(asset|resource)\/([\w-]+)(?:\/(view\/)?([\w-]+))?\)$/,
        );
      if (!m) {
        markdown += line + "\n";
        continue;
      }
      flush();
      const [, title, kind, id, view, extra] = m;
      const attrs =
        kind === "asset"
          ? { title, asset: id }
          : {
              title,
              target: id,
              ...(extra ? { [view ? "view" : "record"]: extra } : {}),
            };
      chain.insertContent([
        { type: "resourceEmbed", attrs },
        { type: "paragraph" },
      ]);
    }
    flush();
    chain.setMeta("luma-import", true).setMeta("luma-batch", true).run();
  }
  function go(pos: number) {
    editor!.commands.setTextSelection(pos + 1);
    const node = editor!.view.nodeDOM(pos);
    if (node instanceof HTMLElement) node.scrollIntoView({ block: "center" });
  }
  const menuBlock = () => currentBlock(editor.state.doc, menuTarget);
  function duplicateBlock() {
    const target = menuBlock();
    if (!target) return;
    const { pos, node } = target;
    editor!
      .chain()
      .focus()
      .insertContentAt(pos + node.nodeSize, cloneBlock(node.toJSON()))
      .setMeta("luma-batch", true)
      .run();
  }
  function action(dir: number) {
    const doc = editor!.state.doc;
    const target = menuBlock();
    if (!target) return;
    const { pos: from, node } = target;
    const end = from + node.nodeSize;
    if (!dir) {
      editor!.chain().focus().deleteRange({ from, to: end }).run();
      return;
    }
    const adjacent =
      dir === 1 ? doc.resolve(end).nodeAfter : doc.resolve(from).nodeBefore;
    if (!adjacent) return;
    editor!.view.dispatch(
      editor!.state.tr
        .delete(from, end)
        .insert(from + dir * adjacent.nodeSize, node)
        .scrollIntoView(),
    );
  }
  const chain = () => editor.chain().focus();
  const formats: Command[] = [
    {
      title: tr("正文段落"),
      aliases: "text paragraph 正文",
      run: () => chain().setParagraph().run(),
    },
    ...([1, 2, 3, 4, 5, 6] as const).map((level) => ({
      title: tr("标题 ") + level,
      aliases: "h" + level + " heading 标题" + level,
      run: () => chain().toggleHeading({ level }).run(),
    })),
    {
      title: tr("无序列表"),
      aliases: "ul bullet",
      run: () => chain().toggleBulletList().run(),
    },
    {
      title: tr("有序列表"),
      aliases: "ol numbered",
      run: () => chain().toggleOrderedList().run(),
    },
    {
      title: tr("待办清单"),
      aliases: "todo task",
      run: () => chain().toggleTaskList().run(),
    },
    {
      title: tr("代码块"),
      aliases: "code",
      run: () => chain().toggleCodeBlock().run(),
    },
    {
      title: tr("引用段落"),
      aliases: "quote",
      run: () => chain().toggleBlockquote().run(),
    },
    {
      title: tr("提示块"),
      aliases: "callout 提示",
      run: () => chain().toggleWrap("callout").run(),
    },
    {
      title: tr("折叠列表"),
      aliases: "toggle details 折叠",
      run: () =>
        chain().setDetails().updateAttributes("details", { open: true }).run(),
    },
  ];
  const commands: Command[] = [
    { title: "AI", aliases: "ai", run: () => askAI({ id: item.id }) },
    ...(createChild
      ? [
          {
            title: tr("子页面"),
            aliases: "page subpage",
            run: () => {
              chain().run();
              createChild();
            },
          },
        ]
      : []),
    ...formats,
    ...Object.entries(widgetNames)
      .filter(([k]) => !compact || !["date", "button"].includes(k))
      .map(([kind, name]) => ({
        title: tr(name),
        aliases: kind,
        run: () =>
          chain()
            .insertContent([
              {
                type: "noteWidget",
                attrs: { block_id: crypto.randomUUID(), widget: { kind } },
              },
              { type: "paragraph" },
            ])
            .run(),
      })),
    ...(!editor.isActive("table")
      ? [
          {
            title: tr("普通表格"),
            aliases: "table 表格",
            run: () =>
              chain()
                .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
                .run(),
          },
        ]
      : []),
    {
      title: tr("地图"),
      aliases: "map poi 位置 地点",
      run: () =>
        chain()
          .insertContent([
            {
              type: "placeMap",
              attrs: {
                block_id: crypto.randomUUID(),
                title: tr("我的地图"),
                places: [],
              },
            },
            { type: "paragraph" },
          ])
          .run(),
    },
    { title: tr("分隔线"), run: () => chain().setHorizontalRule().run() },
    { title: tr("图片与附件"), run: () => file.current?.click() },
    {
      title: tr("多维表格"),
      aliases: "database linked table",
      run: () => show(tr("嵌入资源")),
    },
    { title: tr("嵌入笔记或表格"), run: () => show(tr("嵌入资源")) },
    ...(!guest && isOrdinaryNote(item) ? [{ title: tr("插入笔记链接"), aliases: "wiki link", run: () => editor.chain().focus().insertContent("[[").run() }] : []),
  ];
  const results = commands.filter((c) =>
    (c.title + " " + (c.aliases ?? ""))
      .toLowerCase()
      .includes(position?.query.toLowerCase() ?? ""),
  );
  function run(c: Command) {
    const range = slashRange(editor!);
    if (range) editor!.commands.deleteRange({ from: range.from, to: range.to });
    set(undefined);
    c.run();
  }
  function insertWiki(choice: WikiChoice) {
    const range = wikiRange(editor!);
    const target = linkResources.current.find((r) => r.id === choice.target);
    if (!range || !wiki || range.from !== wiki.from || range.to !== wiki.to || !editor!.isEditable ||
        !isOrdinaryNote(target) || !visibleNoteIds(linkResources.current).has(target.id) ||
        (choice.targetBlock && !findNoteBlock(target, choice.targetBlock))) {
      setWiki(undefined);
      return;
    }
    const attrs = { target: target.id, ...(choice.targetBlock ? { targetBlock: choice.targetBlock } : {}) };
    editor!.chain().focus().insertContentAt({ from: range.from, to: range.to },
      { type: "text", text: choice.label, marks: [{ type: "noteLink", attrs }] }).setMeta("luma-batch", true).run();
    setWiki(undefined);
    setWikiTarget(undefined);
  }
  const wikiNotes = wiki ? noteTargets(all, wiki.query, item.id) : [];
  const blockNote = wikiNotes.find((c) => c.note.id === wikiTarget)?.note;
  const wikiBlocks = blockNote ? noteBlockTargets(blockNote) : [];
  handler.current = (e) => {
    if (locked) return false;
    if (e.isComposing || e.keyCode === 229) return false;
    if (wiki) {
      const count = blockNote ? wikiBlocks.length : wikiNotes.length;
      if (e.key === "Escape") { setWiki(undefined); return true; }
      if (e.key === "ArrowRight" && !blockNote && wikiNotes[wikiIndex]) {
        setWikiTarget(wikiNotes[wikiIndex].note.id); setWikiIndex(0); return true;
      }
      if (e.key === "ArrowLeft" && blockNote) { setWikiTarget(undefined); setWikiIndex(0); return true; }
      if (count && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
        setWikiIndex((wikiIndex + (e.key === "ArrowUp" ? -1 : 1) + count) % count);
        requestAnimationFrame(() => document.querySelector('#wiki-picker [aria-selected="true"], .wiki-picker [aria-selected="true"]')?.scrollIntoView({ block: "nearest" }));
        return true;
      }
      if (e.key === "Enter" && count) {
        if (blockNote && wikiBlocks[wikiIndex]) {
          const b = wikiBlocks[wikiIndex];
          insertWiki({ target: blockNote.id, targetBlock: b.id, label: blockNote.title + " · " + b.title.slice(0,48) });
        } else if (wikiNotes[wikiIndex]) {
          const note = wikiNotes[wikiIndex].note;
          insertWiki({ target: note.id, label: note.title || tr("未命名") });
        }
        return true;
      }
    }
    if (
      (e.ctrlKey || e.metaKey) &&
      e.key.toLowerCase() === "k" &&
      !editor.state.selection.empty
    ) {
      e.stopPropagation();
      url(editor.getAttributes("link").href ?? "");
      show(tr("编辑链接"));
      return true;
    }
    if (!position) return false;
    if (e.key === "Escape") {
      set(undefined);
      return true;
    }
    if (!results.length) return false;
    if (e.key === "Enter") {
      run(results[index]);
      return true;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const n =
        (index + (e.key === "ArrowUp" ? -1 : 1) + results.length) %
        results.length;
      highlight(n);
      document.getElementById("cmd-" + n)?.scrollIntoView({ block: "nearest" });
      return true;
    }
    return false;
  };
  const activeBlock = activeTarget?.node;
  function unwrapBlock() {
    const target = menuBlock();
    if (!target) return;
    const { pos, node: activeBlock } = target;
    if (activeBlock?.type.name === "details") {
      editor!
        .chain()
        .focus()
        .setTextSelection(pos + 2)
        .unsetDetails()
        .run();
    } else if (activeBlock) {
      editor!.view.dispatch(
        editor!.state.tr.replaceWith(
          pos,
          pos + activeBlock.nodeSize,
          activeBlock.content,
        ),
      );
      editor!.commands.focus(pos + 1);
    }
    show("");
  }
  const count = Array.from(
    editor.state.doc.textContent.replace(/\s/gu, ""),
  ).length;
  const headings: { pos: number; level: number; title: string }[] = [];
  if (outline)
    editor.state.doc.descendants((n, pos) => {
      if (n.type.name === "heading")
        headings.push({ pos, level: n.attrs.level, title: n.textContent });
    });
  return (
    <div className="note-host relative">
      <div className="flex gap-1 items-center mb-3 text-muted-foreground">
        {!locked && (
          <>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={tr("插入块")}
                  />
                }
              >
                <Plus />
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-48">
                {commands.map((c) => (
                  <DropdownMenuItem key={c.title} onClick={() => run(c)}>
                    {c.title}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={tr("添加附件")}
              onClick={() => file.current?.click()}
            >
              <Paperclip />
            </Button>
          </>
        )}
        <Button
          variant="ghost"
          size="sm"
          onClick={() => toggle(!outline)}
          aria-pressed={outline}
        >
          <ListTree />
          {tr("大纲")}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => find(!finding)}
          aria-pressed={finding}
          aria-label={tr("查找替换")}
        >
          <Search />
          <span className="hidden sm:inline">{tr("查找替换")}</span>
        </Button>
        {!compact && !guest && isOrdinaryNote(item) && (
          <Button size="icon-sm" variant="ghost" aria-label={tr("笔记关系")} onClick={() => {
            expandRelations(true);
            requestAnimationFrame(() => document.getElementById("note-relationships")?.scrollIntoView({ block: "nearest" }));
          }}><Network /></Button>
        )}
        {!locked && <BlockBatch editor={editor} />}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={tr("笔记操作")}
              />
            }
          >
            <Ellipsis />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-48">
            {!locked && (
              <>
                <DropdownMenuItem onClick={() => show(tr("嵌入资源"))}>
                  {tr("嵌入资源")}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => markdown.current?.click()}>
                  {tr("追加 Markdown")}
                </DropdownMenuItem>
              </>
            )}
            <DropdownMenuItem
              onClick={() => {
                if (
                  editor
                    .getJSON()
                    .content?.some((n) => n.type === "resourceEmbed")
                )
                  warn(
                    tr(
                      "嵌入和附件将导出为 Luma 链接，完整内容请使用工作区备份。",
                    ),
                  );
                download(
                  (item.title || tr("未命名")) + ".md",
                  editor.getMarkdown(),
                  "text/markdown",
                );
              }}
            >
              {tr("导出 Markdown")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        {!compact && !hasMetadata && (
          <NoteMetadataPanel
            key={item.id + ":trigger"}
            note={item}
            mobile={isNarrowScreen}
            inlineTrigger
            expanded={metadataExpanded}
            setExpanded={setMetadataExpanded}
          />
        )}
        <small className="ml-auto tabular-nums">
          {count} {tr("字")}
        </small>
      </div>
      {finding && <FindText editor={editor} close={() => find(false)} />}
      <Input
        plain
        type="file"
        multiple
        aria-label={tr("选择附件")}
        hidden
        ref={file}
        onChange={(e) => {
          const f = e.target.files;
          if (f?.length) attach.current(Array.from(f));
          e.target.value = "";
        }}
      />
      <Input
        plain
        type="file"
        hidden
        aria-label={tr("选择 Markdown")}
        ref={markdown}
        accept=".md,.markdown"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f)
            try {
              insertMarkdown(await f.text());
            } catch {
              warn(tr("Markdown 导入失败"));
            }
        }}
      />
      {outline && (
        <div className="rounded-md border border-border p-2 mb-4 grid max-h-60 overflow-auto">
          {headings.map(({ pos, title, level }) => (
            <Button
              key={pos}
              variant="ghost"
              size="sm"
              className="justify-start"
              style={{ paddingLeft: level * 10 }}
              onClick={() => go(pos)}
            >
              {title}
            </Button>
          ))}
          {!headings.length && <small>{tr("暂无标题")}</small>}
        </div>
      )}
      {error && (
        <p role="alert" onClick={() => warn("")}>
          {error}
        </p>
      )}
      {!locked && (
        <>
          <NoteTable editor={editor} />
          <BubbleMenu
            editor={editor}
            className="flex rounded-lg p-1 shadow-md bg-primary text-primary-foreground"
          >
            <Button
              size="xs"
              variant="plain"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                const { from, to } = editor.state.selection;
                askAI({
                  id: item.id,
                  mode: "replace",
                  selection: {
                    from,
                    to,
                    text: editor.state.doc.textBetween(from, to, "\n"),
                    revision: latest.current.revision,
                  },
                });
              }}
            >
              AI
            </Button>
            {[
              [Bold, tr("粗体"), () => chain().toggleBold().run()],
              [Italic, tr("斜体"), () => chain().toggleItalic().run()],
              [Underline, tr("下划线"), () => chain().toggleUnderline().run()],
              [Highlighter, tr("高亮"), () => chain().toggleHighlight().run()],
              [
                RemoveFormatting,
                tr("清除格式"),
                () => chain().unsetAllMarks().run(),
              ],
              [Strikethrough, tr("删除线"), () => chain().toggleStrike().run()],
              [Code, tr("行内代码"), () => chain().toggleCode().run()],
              [
                Link,
                tr("编辑链接"),
                () => {
                  url(editor.getAttributes("link").href ?? "");
                  show(tr("编辑链接"));
                },
              ],
            ].map(([I, label, fn]: any) => (
              <Button
                key={label}
                aria-label={label}
                variant="ghost"
                size="icon-sm"
                onMouseDown={(e) => e.preventDefault()}
                onClick={fn}
              >
                <I />
              </Button>
            ))}
          </BubbleMenu>
          <DragHandle
            editor={editor}
            onElementDragStart={() => {
              dragging.current = currentBlock(editor.state.doc, hovered.current);
            }}
            onElementDragEnd={() => {
              dragging.current = undefined;
            }}
            onNodeChange={({ pos, node }) => {
              hovered.current = node && pos >= 0 ? { pos, node } : undefined;
            }}
          >
            <Popover
              open={!!activeTarget}
              onOpenChange={(open) => {
                const target = open
                  ? currentBlock(editor.state.doc, hovered.current)
                  : undefined;
                setMenuTarget(target);
                show(target ? "block" : "");
              }}
            >
              <PopoverTrigger
                aria-label={tr("块操作")}
                render={
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    className="cursor-grab"
                  />
                }
              >
                <GripVertical />
              </PopoverTrigger>
              <PopoverContent
                className="w-44 grid gap-0 p-1 max-h-[60vh] overflow-auto [&_button]:justify-start"
                finalFocus={false}
              >
                {panel === "convert" ? (
                  <>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => show("block")}
                    >
                      ‹ {tr("转换为")}
                    </Button>
                    {formats.map((c) => (
                      <Button
                        variant="ghost"
                        size="sm"
                        key={c.title}
                        onClick={() => {
                          const target = menuBlock();
                          if (target?.node.isTextblock) {
                            const { pos, node } = target;
                            const offset = editor.state.selection.from;
                            editor.commands.setTextSelection(
                              offset > pos && offset < pos + node.nodeSize
                                ? offset
                                : pos + 1,
                            );
                            c.run();
                          }
                          show("");
                        }}
                      >
                        {c.title}
                      </Button>
                    ))}
                  </>
                ) : (
                  <>
                    {activeBlock?.isTextblock && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => show("convert")}
                      >
                        {tr("转换为")} <span className="ml-auto">›</span>
                      </Button>
                    )}
                    {activeBlock &&
                      ["callout", "details", "blockquote"].includes(
                        activeBlock.type.name,
                      ) && (
                        <Button variant="ghost" size="sm" onClick={unwrapBlock}>
                          {tr("转回正文")}
                        </Button>
                      )}
                    <div className="grid" onClick={() => show("")}>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={duplicateBlock}
                      >
                        {tr("创建块副本")}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => action(-1)}
                      >
                        {tr("上移块")}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => action(1)}
                      >
                        {tr("下移块")}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          const n = menuBlock()?.node;
                          if (n) navigator.clipboard.writeText(n.textContent);
                        }}
                      >
                        {tr("复制块文本")}
                      </Button>
                      {activeBlock?.attrs.block_id && !item.detailOf && (
                        <>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              navigator.clipboard.writeText(
                                location.href.split("#")[0] +
                                  "#" +
                                  item.id +
                                  "/block/" +
                                  activeBlock.attrs.block_id,
                              );
                              show("");
                            }}
                          >
                            {tr("复制块链接")}
                          </Button>
                          {referencesTo(
                            items,
                            item.id,
                            activeBlock.attrs.block_id,
                          ).map((ref) => (
                            <Button
                              key={ref.id + String(ref.blockId)}
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                show("");
                                location.hash =
                                  ref.id + "/block/" + ref.blockId;
                              }}
                            >
                              {tr("引用自")} {ref.title || tr("未命名")}
                            </Button>
                          ))}
                        </>
                      )}
                      {convert &&
                        activeTarget &&
                        editor.state.doc.resolve(activeTarget.pos).depth === 0 && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              const id = menuBlock()?.node.attrs.block_id;
                              if (id) convert(id);
                            }}
                          >
                            {tr("转为子页面")}
                          </Button>
                        )}
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => action(0)}
                      >
                        {tr("删除块")}
                      </Button>
                    </div>
                  </>
                )}
              </PopoverContent>
            </Popover>
          </DragHandle>
        </>
      )}
      {!compact && hasMetadata && (
        <NoteMetadataPanel
          key={item.id}
          note={item}
          mobile={isNarrowScreen}
          expanded={metadataExpanded}
          setExpanded={setMetadataExpanded}
        />
      )}
      <EditorContent editor={editor} />
      {!locked && !compact && isNarrowScreen && (
        <div className="mobile-format" role="toolbar" aria-label={tr("格式")}>
          {(
            [
              [Bold, "粗体", () => chain().toggleBold().run()],
              [Italic, "斜体", () => chain().toggleItalic().run()],
              [Underline, "下划线", () => chain().toggleUnderline().run()],
              [Highlighter, "高亮", () => chain().toggleHighlight().run()],
            ] as const
          ).map(([Icon, label, action]) => (
            <Button
              variant="ghost"
              key={label}
              aria-label={tr(label)}
              aria-pressed={editor.isActive(
                Icon === Bold
                  ? "bold"
                  : Icon === Italic
                    ? "italic"
                    : Icon === Underline
                      ? "underline"
                      : "highlight",
              )}
              onMouseDown={(e) => e.preventDefault()}
              onClick={action}
            >
              <Icon />
            </Button>
          ))}
        </div>
      )}
      {position && results.length > 0 && (
        <div
          role="listbox"
          aria-label={tr("块命令")}
          className="fixed z-50 grid w-56 rounded-lg bg-popover p-1 shadow-lg ring-1 ring-border max-h-64 overflow-auto"
          style={{ left: position.x, top: position.y }}
        >
          {results.map((c, i) => (
            <Button
              id={"cmd-" + i}
              variant="ghost"
              className="justify-start aria-selected:bg-muted"
              key={c.title}
              role="option"
              aria-selected={i === index}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => run(c)}
            >
              {c.title}
            </Button>
          ))}
        </div>
      )}
      {wiki && !guest && <WikiPicker resources={all} exclude={item.id} position={wiki} selected={insertWiki} blockTarget={wikiTarget} setBlockTarget={setWikiTarget} index={wikiIndex} setIndex={setWikiIndex} select={setWikiIndex} />}
      {!compact && <NoteRelationships note={item} expanded={relationsExpanded} setExpanded={expandRelations} />}
      <Dialog
        open={!!panel && panel !== "block" && panel !== "convert"}
        onOpenChange={(v) => {
          if (!v) {
            show("");
          }
        }}
      >
        <DialogContent
          className={
            panel === tr("嵌入资源")
              ? "sm:max-w-[500px] gap-3 max-h-[80dvh] flex flex-col"
              : undefined
          }
        >
          <DialogTitle>{panel}</DialogTitle>
          {panel === tr("编辑链接") ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (link && !/^https?:\/\//i.test(link)) return;
                link
                  ? chain()
                      .extendMarkRange("link")
                      .setLink({ href: link })
                      .run()
                  : chain().unsetLink().run();
                show("");
              }}
            >
              <Input
                autoFocus
                aria-label={tr("网址")}
                placeholder="https://"
                type="url"
                pattern="https?://.+"
                value={link}
                onChange={(e) => url(e.target.value)}
              />
              <Button type="submit">{tr("保存")}</Button>
              {editor.isActive("link") && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    chain().extendMarkRange("link").unsetLink().run();
                    show("");
                  }}
                >
                  {tr("移除链接")}
                </Button>
              )}
            </form>
          ) : (
            <EmbedPicker
              items={items.filter((r) => r.id !== item.id)}
              insert={embed}
              createTable={(title) => {
                const table = create("table", item.parent, title);
                saveResource(table, { op: "create", initial: table });
                embed({ target: table.id, title: table.title });
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
