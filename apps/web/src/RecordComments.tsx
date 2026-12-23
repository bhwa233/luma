import { useState } from "react";
import type { RecordComment } from "@luma/contracts";
import { Button } from "./ui/button";
import { tr } from "./i18n";
import { ownerName } from "./RichFields";
export function RecordComments({
  comments = [],
  save,
}: {
  comments?: RecordComment[];
  save?: (list: RecordComment[]) => void;
}) {
  const [text, set] = useState(""),
    [editing, edit] = useState("");
  function reset() {
    edit("");
    set("");
  }
  return (
    <div className="record-thread grid gap-3 border-t border-border pt-3">
      <strong>
        {tr("记录备注")} · {comments.length}
      </strong>
      {comments.map((c) => (
        <div key={c.id} className="rounded-lg bg-muted p-3">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span>{ownerName()}</span>
            <time className="flex-1">
              {new Date(c.updatedAt ?? c.createdAt).toLocaleString()}
            </time>
            {save && (
              <>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => {
                    edit(c.id);
                    set(c.text);
                  }}
                >
                  {tr("编辑")}
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => {
                    save(comments.filter((x) => x !== c));
                    if (editing === c.id) reset();
                  }}
                >
                  {tr("删除")}
                </Button>
              </>
            )}
          </div>
          <p className="whitespace-pre-wrap break-all">{c.text}</p>
        </div>
      ))}
      {save && (
        <>
          <textarea
            className="rounded-lg p-2 bg-transparent border border-border"
            placeholder={tr("添加备注")}
            rows={2}
            maxLength={5000}
            value={text}
            onChange={(e) => set(e.target.value)}
          />
          <div className="flex gap-2 justify-end">
            {editing && (
              <Button size="sm" variant="ghost" onClick={reset}>
                {tr("取消")}
              </Button>
            )}
            <Button
              size="sm"
              disabled={!text.trim() || (!editing && comments.length >= 500)}
              onClick={() => {
                const now = new Date().toISOString();
                save(
                  editing
                    ? comments.map((c) =>
                        c.id === editing
                          ? { ...c, text: text.trim(), updatedAt: now }
                          : c,
                      )
                    : [
                        ...comments,
                        {
                          id: crypto.randomUUID(),
                          text: text.trim(),
                          createdAt: now,
                          author: "owner",
                        },
                      ],
                );
                reset();
              }}
            >
              {tr("保存备注")}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
