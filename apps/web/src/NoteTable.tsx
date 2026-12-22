import type { Editor } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import {
  ArrowUpToLine,
  ArrowLeftToLine,
  Rows3,
  Columns3,
  Table2,
  Trash2,
  ArrowDownToLine,
  ArrowRightToLine,
} from "lucide-react";
import { Button } from "./ui/button";
import { tr } from "./i18n";

export function NoteTable({ editor }: { editor: Editor }) {
  const actions = [
    [ArrowUpToLine, "上方插入行", "addRowBefore"],
    [ArrowDownToLine, "下方插入行", "addRowAfter"],
    [ArrowLeftToLine, "左侧插入列", "addColumnBefore"],
    [ArrowRightToLine, "右侧插入列", "addColumnAfter"],
    [Rows3, "删除行", "deleteRow"],
    [Columns3, "删除列", "deleteColumn"],
    [Table2, "切换表头", "toggleHeaderRow"],
    [Trash2, "删除表格", "deleteTable"],
  ] as const;
  return (
    <BubbleMenu
      editor={editor}
      pluginKey="note-table"
      updateDelay={0}
      shouldShow={({ state }) =>
        editor.isFocused && state.selection.empty && editor.isActive("table")
      }
      getReferencedVirtualElement={() => {
        const { node } = editor.view.domAtPos(editor.state.selection.from);
        const table = (
          node instanceof Element ? node : node.parentElement
        )?.closest("table");
        return table
          ? {
              getBoundingClientRect: () => table.getBoundingClientRect(),
              contextElement: table,
            }
          : null;
      }}
      options={{ placement: "top-start", offset: 6, flip: true, shift: true }}
      className="z-20 flex bg-popover rounded-lg p-1 ring-1 ring-border shadow-sm max-w-[95vw] overflow-x-auto"
    >
      {actions.map(([Icon, label, action]) => (
        <Button
          key={action}
          variant="ghost"
          size="sm"
          title={tr(label)}
          aria-label={tr(label)}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => editor.chain().focus()[action]().run()}
        >
          <Icon />
          {!action.endsWith("Before") && action !== "deleteTable" && (
            <span className="hidden md:inline">{tr(label)}</span>
          )}
        </Button>
      ))}
    </BubbleMenu>
  );
}
