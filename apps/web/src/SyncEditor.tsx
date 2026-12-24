import { useEditor, EditorContent } from "@tiptap/react";
import { useState } from "react";
import { extensions } from "./data";
import type { Block } from "@luma/contracts";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import { tr } from "./i18n";

export default function SyncEditor({
  initial,
  apply,
  close,
}: {
  initial: Block;
  apply: (block: Block) => boolean;
  close: () => void;
}) {
  const [error, setError] = useState("");
  const editor = useEditor({
    extensions: extensions.map((ext) =>
      ext.name === "starterKit" ? ext.configure({ trailingNode: false }) : ext,
    ),
    content: { type: "doc", content: [initial] },
    autofocus: "end",
    editorProps: { attributes: { "aria-label": tr("同步块内容") } },
  });
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <DialogContent className="studio sync-editor sm:max-w-xl max-h-[85dvh] overflow-auto">
        <DialogTitle>{tr("编辑同步块")}</DialogTitle>
        <EditorContent editor={editor} className="border rounded-md p-3" />
        {error && <p role="alert">{error}</p>}
        <Button
          onClick={() => {
            const nodes = editor?.getJSON().content ?? [];
            if (nodes.length !== 1 || nodes[0].type === "resourceEmbed")
              return setError(tr("请保留一个正文块"));
            if (
              !apply({
                ...nodes[0],
                attrs: { ...nodes[0].attrs, block_id: initial.attrs?.block_id },
              })
            )
              return setError(tr("原块已变化，请重新打开"));
            close();
          }}
        >
          {tr("保存到原块")}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
