import { useContext, useState, type CSSProperties } from "react";
import { Workspace, AssetLink } from "./References";
import { ids, type Sheet } from "./derived";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import type { Field } from "@luma/contracts";
import { initialFields } from "./table-adapter";
export function LinkedCell({
  field,
  value,
  save,
  anchor,
  close,
}: {
  field: Field;
  value: string;
  save: (value: string) => void;
  anchor?: CSSProperties;
  close?: () => void;
}) {
  const { items, db } = useContext(Workspace);
  const target = items.find(
    (t): t is Sheet => t.kind === "table" && t.id === field.targetTable,
  );
  const [selected, set] = useState(ids(value));
  const [open, toggle] = useState(!!anchor);
  const [query, search] = useState("");
  const [error, warn] = useState("");
  function done(v: string) {
    save(v);
    toggle(false);
    close?.();
  }
  const title = target ? (target.fields ?? initialFields)[0].id : "task";
  const file = field.type === "attachment";
  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        toggle(o);
        if (o) set(ids(value));
        else close?.();
      }}
    >
      <PopoverTrigger
        style={anchor}
        className={anchor ? "absolute opacity-0" : ""}
        render={<Button variant="outline" size="sm" />}
      >
        {file ? ids(value)[1] || "上传附件" : "关联记录 · " + ids(value).length}
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="grid gap-2 max-h-80 overflow-auto"
      >
        {file ? (
          <>
            {selected[0] && <AssetLink id={selected[0]} title={selected[1]} />}
            <Input
              type="file"
              aria-label="上传表格附件"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (file)
                  try {
                    const a = await db.putAsset(file);
                    done(JSON.stringify([a.id, a.name]));
                  } catch (e) {
                    warn(String(e));
                  }
              }}
            />
            {error && <small role="alert">{error}</small>}
          </>
        ) : (
          <>
            <Input
              placeholder="搜索关联记录"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            {target?.rows
              .filter((r) => (r.cells[title] ?? "").includes(query))
              .map((r) => (
                <Button
                  key={r.id}
                  variant="ghost"
                  className="justify-start"
                  aria-pressed={selected.includes(r.id)}
                  onClick={() =>
                    set(
                      selected.includes(r.id)
                        ? selected.filter((id) => id !== r.id)
                        : [...selected, r.id],
                    )
                  }
                >
                  {selected.includes(r.id) ? "✓ " : ""}
                  {r.cells[title] || "未命名记录"}
                </Button>
              ))}
            <Button
              onClick={() =>
                done(selected.length ? JSON.stringify(selected) : "")
              }
            >
              保存关联
            </Button>
          </>
        )}
        <Button variant="ghost" onClick={() => done("")}>
          清空
        </Button>
      </PopoverContent>
    </Popover>
  );
}
