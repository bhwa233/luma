import { NoteLinkMark } from "./NoteLinkMark";
import { Group, Cell } from "./BlockBatch";
import { NoteWidget } from "./NoteWidget";
import { PlaceMap } from "./PlaceMap";
import { createBlockMarkdownSpec, Node, mergeAttributes } from "@tiptap/react";
import { TableKit } from "@tiptap/extension-table";
import {
  Details,
  DetailsSummary,
  DetailsContent,
} from "@tiptap/extension-details";
import { FindMarks } from "./FindText";
import Highlight from "@tiptap/extension-highlight";
import Placeholder from "@tiptap/extension-placeholder";
import { contributions } from "./contributions";
import { tr } from "./i18n";
import { initialFields, detailId } from "@luma/contracts";
import { ResourceEmbed } from "./References";
import { Markdown } from "@tiptap/markdown";
import { createLowlight, common } from "lowlight";
import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight";
import type { Resource, Block } from "@luma/contracts";
import { UniqueID, generateUniqueIds } from "@tiptap/extension-unique-id";
import StarterKit from "@tiptap/starter-kit";
import { TaskList } from "@tiptap/extension-list";
import { DailyTaskItem } from "./DailyTaskItem";
const Callout = Node.create({
  name: "callout",
  group: "block",
  content: "block+",
  defining: true,
  parseHTML() {
    return [{ tag: 'div[data-type="callout"]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, { "data-type": "callout" }),
      0,
    ];
  },
  ...createBlockMarkdownSpec({ nodeName: "callout", content: "block" }),
  addKeyboardShortcuts() {
    return {
      Enter: () =>
        this.editor.isActive(this.name) &&
        this.editor.state.selection.$from.parent.content.size === 0 &&
        this.editor.commands.lift(this.name),
    };
  },
});
contributions.install(
  {
    id: "luma.documents",
    permissions: ["editor:extend"],
    editor: [
      StarterKit.configure({
        trailingNode: {
          notAfter: [
            "heading",
            "bulletList",
            "orderedList",
            "taskList",
            "blockquote",
            "codeBlock",
            "resourceEmbed",
            "horizontalRule",
          ],
        },
        codeBlock: false,
      }),
      Markdown,
      Highlight,
      TableKit.configure({
        table: { renderWrapper: true, allowTableNodeSelection: true },
      }),
      Callout,
      Details.configure({
        persist: true,
        openWithoutDelay: true,
        renderToggleButton({ element, isOpen }) {
          element.setAttribute("aria-expanded", String(isOpen));
          element.setAttribute(
            "aria-label",
            tr(isOpen ? "收起内容" : "展开内容"),
          );
        },
      }),
      DetailsSummary,
      DetailsContent,
      FindMarks,
      Placeholder.configure({
        placeholder: tr("输入正文，或输入 / 插入内容"),
        showOnlyWhenEditable: true,
        showOnlyCurrent: true,
      }),
      Group,
      Cell,
      NoteWidget,
      ResourceEmbed,
      NoteLinkMark,
      CodeBlockLowlight.configure({ lowlight: createLowlight(common) }),
      TaskList,
      DailyTaskItem.configure({ nested: true }),
      UniqueID.configure({ attributeName: "block_id", types: "all" }),
    ],
  },
  ["editor:extend"],
);
contributions.install(
  { id: "luma.maps", permissions: ["editor:extend"], editor: [PlaceMap] },
  ["editor:extend"],
);
export const extensions = contributions.editor;
const text = (text: string, strong = false) => ({
  type: "text",
  text,
  marks: strong ? [{ type: "bold" }] : [],
});
const p = (s: string) => ({ type: "paragraph", content: s ? [text(s)] : [] });
export const doc = (content: Block[]) =>
  generateUniqueIds({ type: "doc", content }, extensions);
export function create(
  kind: Exclude<Resource["kind"], "shortcut">,
  parent: string | null,
  title: string,
  id: string = crypto.randomUUID(),
): Resource {
  const meta = { id, parent, title, revision: 0 };
  if (kind === "note") return { ...meta, kind, doc: doc([p("")]) };
  if (kind === "table")
    return {
      ...meta,
      kind,
      fields: [{ id: "name", title: tr("名称"), type: "text" }],
      rows: [],
    };
  return { ...meta, kind };
}

export function taskFields() {
  return initialFields.map((f) => ({
    ...f,
    title: tr(f.title),
    ...(f.options ? { options: f.options.map(tr) } : {}),
  }));
}
export function seed(): Resource[] {
  const note = create("note", "luma", tr("产品设计原则"), "intro");
  if (note.kind === "note")
    note.doc = doc([
      p(tr("从目录打开一篇笔记，光标就能落在上次停下的位置。")),
      { type: "heading", attrs: { level: 2 }, content: [text(tr("减少切换"))] },
      {
        type: "orderedList",
        attrs: { start: 1 },
        content: [
          [
            tr("保持上下文连续"),
            tr("编辑与阅读在同一画布内完成，避免弹窗打断思路。"),
          ],
          [
            tr("结构与内容共生"),
            tr("多维表与长文笔记共享同一套目录与快捷键体系，按需切换视图。"),
          ],
        ].map(([a, b]) => ({
          type: "listItem",
          content: [
            { type: "paragraph", content: [text(a, true), text("——" + b)] },
          ],
        })),
      },
      { type: "heading", attrs: { level: 4 }, content: [text(tr("验收清单"))] },
      {
        type: "taskList",
        content: [
          tr("目录点击后直接定位到上次编辑光标位置"),
          tr("支持 ⌘K 全局快速跳转笔记与多维表"),
          tr("离线编辑冲突自动合并与状态提示"),
          tr("表格视图与文档视图之间保持双向引用同步"),
        ].map((s, i) => ({
          type: "taskItem",
          attrs: { checked: i < 2 },
          content: [p(s)],
        })),
      },
    ]);
  const table = create("table", "luma", tr("迭代计划"), "plan");
  if (table.kind === "table") {
    table.fields = taskFields();
    table.rows = [
      tr("完成多维表视图切换交互"),
      tr("优化编辑器大纲快捷键响应"),
      tr("接入本地离线缓存与增量同步"),
      tr("设计深色模式色彩 Token 映射"),
      tr("修复表格列宽拖拽边界抖动"),
      tr("完善 Markdown 粘贴格式转换"),
      tr("整理第一批内测用户访谈反馈"),
      tr("发布 v0.4.2 桌面端构建版本"),
    ].map((task, i) => ({
      id: crypto.randomUUID(),
      cells: {
        task,
        status: initialFields[1].optionIds![[2, 1, 1, 0, 0, 2, 2, 0][i]],
        priority: "priority" + [0, 0, 1, 2, 1, 1, 2, 0][i],
        due:
          "2025-" +
          [
            "05-12",
            "05-18",
            "05-24",
            "06-02",
            "05-20",
            "05-10",
            "05-08",
            "05-30",
          ][i],
        note: [
          "intro",
          "intro",
          "",
          "intro",
          "interview",
          "interview",
          "interview",
          "",
        ][i],
      },
    }));
  }
  return [
    create("folder", null, tr("工作项目"), "work"),
    create("folder", "work", "Luma", "luma"),
    note,
    table,
    create("note", "luma", tr("用户访谈"), "interview"),
    create("folder", null, tr("灵感创作"), "ideas"),
    create("folder", null, tr("生活手记"), "life"),
  ];
}

export function detail(
  table: string,
  row: string,
): Extract<Resource, { kind: "note" }> {
  return {
    kind: "note",
    title: tr("记录详情"),
    id: detailId(table, row),
    parent: null,
    revision: 0,
    detailOf: { table, row },
    doc: doc([p("")]),
  };
}
