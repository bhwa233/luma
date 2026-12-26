import { TaskItem } from "@tiptap/extension-list";
import { Plugin } from "@tiptap/pm/state";
import { transitionTask, type Block } from "@luma/contracts";

// Retain typed task metadata in the actual document; never render it into
// public HTML or expose it as a separate table. Direct editor checkbox changes
// and unified task updates use the same transition/repeat rule.
export const DailyTaskItem = TaskItem.extend({
  addAttributes() {
    return { ...this.parent?.(), taskMeta: { default: null, rendered: false } };
  },
  addProseMirrorPlugins() {
    const inherited = this.parent?.() ?? [];
    const editor = this.editor;
    return [
      ...inherited,
      new Plugin({
        appendTransaction(transactions, oldState, state) {
          if (
            !transactions.some((t) => t.docChanged) ||
            typeof editor.options.editorProps.attributes !== "object" ||
            editor.options.editorProps.attributes?.["data-task-meta"] !== "true"
          )
            return null;
          const prior = new Map<string, Block>(),
            present = new Set<string>();
          oldState.doc.descendants((n) => {
            if (n.type.name === "taskItem" && n.attrs.block_id)
              prior.set(n.attrs.block_id, n.toJSON());
          });
          const changes: { position: number; size: number; block: Block }[] =
            [];
          state.doc.descendants((n, p) => {
            if (n.type.name !== "taskItem" || !n.attrs.block_id) return;
            present.add(n.attrs.block_id);
            const before = prior.get(n.attrs.block_id);
            if (before && !!before.attrs?.checked !== !!n.attrs.checked)
              changes.push({
                position: p,
                size: n.nodeSize,
                block: {
                  ...n.toJSON(),
                  attrs: { ...n.attrs, checked: !!before.attrs?.checked },
                },
              });
          });
          if (!changes.length) return null;
          const tr = state.tr;
          for (const change of changes.reverse()) {
            const checked = !change.block.attrs?.checked;
            try {
              const result = transitionTask(
                change.block,
                { completed: checked },
                new Date(),
              );
              tr.setNodeMarkup(change.position, undefined, result.block.attrs);
              if (
                result.successor &&
                !present.has(String(result.successor.attrs?.block_id))
              ) {
                tr.insert(
                  change.position + change.size,
                  state.schema.nodeFromJSON(result.successor),
                );
                present.add(String(result.successor.attrs?.block_id));
              }
            } catch {
              /* Invalid legacy data stays intact rather than overwriting the task metadata. */
            }
          }
          return tr.docChanged ? tr : null;
        },
      }),
    ];
  },
});
