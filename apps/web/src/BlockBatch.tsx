import { closeHistory } from "@tiptap/pm/history";
import { useState } from "react";
import { Node, type Editor } from "@tiptap/react";
import { batchBlocks, plainText, type BlockAction } from "@luma/contracts";
import { ListChecks } from "lucide-react";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import { tr } from "./i18n";

export const Group = Node.create({
  name: "columnGroup",
  group: "block",
  content: "columnCell{2,4}",
  isolating: true,
  renderHTML: () => ["div", { "data-columns": "" }, 0],
  parseHTML: () => [{ tag: "div[data-columns]" }],
  renderMarkdown: (n, h) => h.renderChildren(n.content ?? [], "\n\n") + "\n\n",
});
export const Cell = Node.create({
  name: "columnCell",
  content: "block+",
  isolating: true,
  renderHTML: () => ["div", { "data-column": "" }, 0],
  parseHTML: () => [{ tag: "div[data-column]" }],
  renderMarkdown: (n, h) => h.renderChildren(n.content ?? [], "\n\n"),
});
const labels: Record<BlockAction, string> = {
  columns: "并排分栏",
  unstack: "取消分栏",
  top: "移到开头",
  bottom: "移到末尾",
  duplicate: "复制所选块",
  delete: "删除所选块",
};
export function BlockBatch({ editor }: { editor: Editor }) {
  const [picked, pick] = useState<string[]>();
  const [error, fail] = useState("");
  const blocks = picked ? (editor.getJSON().content ?? []) : [];
  function apply(action: BlockAction) {
    if (!picked) return;
    try {
      const next = batchBlocks(editor.getJSON().content ?? [], picked, action);
      const doc = editor.schema.nodeFromJSON({ type: "doc", content: next });
      doc.check();
      editor.view.dispatch(
        closeHistory(editor.state.tr)
          .replaceWith(0, editor.state.doc.content.size, doc.content)
          .setMeta("luma-batch", true),
      );
      pick(undefined);
    } catch (e) {
      fail(tr((e as Error).message));
    }
  }
  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={tr("多选块")}
        onClick={() => {
          fail("");
          const selected: string[] = [];
          const { from, to, empty } = editor.state.selection;
          if (!empty)
            editor.state.doc.forEach((n, pos) => {
              if (pos < to && pos + n.nodeSize > from)
                selected.push(n.attrs.block_id);
            });
          pick(selected);
        }}
      >
        <ListChecks />
      </Button>
      <Dialog
        open={!!picked}
        onOpenChange={(v) => {
          if (!v) pick(undefined);
        }}
      >
        <DialogContent className="studio block-list sm:max-w-xl">
          <DialogTitle>
            {tr("多选块")} · {picked?.length}
          </DialogTitle>
          <div className="grid gap-2 max-h-[52vh] overflow-auto">
            {blocks.map((b, i) => {
              const id = String(b.attrs?.block_id);
              return (
                <label className="flex gap-2 items-center min-w-0" key={id}>
                  <input
                    type="checkbox"
                    checked={picked?.includes(id) ?? false}
                    onChange={(e) =>
                      pick(
                        e.target.checked
                          ? [...picked!, id]
                          : picked!.filter((k) => k !== id),
                      )
                    }
                  />
                  <span className="truncate">
                    {i + 1}. {plainText(b) || b.type}
                  </span>
                </label>
              );
            })}
          </div>
          {error && <p role="alert">{error}</p>}
          <div className="flex gap-1 flex-wrap">
            {(Object.keys(labels) as BlockAction[]).map((action) => (
              <Button
                variant="outline"
                size="sm"
                key={action}
                disabled={
                  !picked?.length ||
                  (action === "columns" &&
                    (picked.length < 2 || picked.length > 4)) ||
                  (action === "unstack" &&
                    !blocks.some(
                      (b) =>
                        b.type === "columnGroup" &&
                        picked.includes(b.attrs?.block_id),
                    ))
                }
                onClick={() => apply(action)}
              >
                {tr(labels[action])}
              </Button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
