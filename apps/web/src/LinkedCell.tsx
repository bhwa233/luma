import { primaryField } from "@luma/contracts";
import { tr } from "./i18n";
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
  const { items, db, open: openTable } = useContext(Workspace);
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
  async function upload(file: File[]) {
    if (file.length)
      try {
        const uploaded = await Promise.all(file.map((f) => db.putAsset(f)));
        done(
          JSON.stringify([
            ...selected,
            ...uploaded.flatMap((a) => [a.id, a.name]),
          ]),
        );
      } catch (e) {
        warn(e instanceof Error ? tr(e.message) : String(e));
      }
  }
  const title = target ? primaryField(target).id : "task";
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
        {file
          ? ids(value)
              .filter((_, i) => i % 2)
              .join(" · ") || tr("上传附件")
          : tr("关联记录 · ") + ids(value).length}
      </PopoverTrigger>
      <PopoverContent
        onDragOver={(e) => {
          if (file) e.preventDefault();
        }}
        onDrop={(e) => {
          if (file) {
            e.preventDefault();
            e.stopPropagation();
            void upload(Array.from(e.dataTransfer.files));
          }
        }}
        onPaste={(e) => {
          if (file && e.clipboardData.files.length) {
            e.preventDefault();
            e.stopPropagation();
            void upload(Array.from(e.clipboardData.files));
          }
        }}
        align="start"
        className="grid gap-2 max-h-80 overflow-auto"
      >
        {file ? (
          <>
            {selected.map((v, i) =>
              i % 2 ? null : (
                <div className="flex items-center gap-1" key={i}>
                  <AssetLink
                    gallery={selected.filter((_, j) => j % 2 === 0)}
                    id={v}
                    title={selected[i + 1]}
                  />
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => {
                      const list = selected.filter(
                        (_, j) => j !== i && j !== i + 1,
                      );
                      done(list.length ? JSON.stringify(list) : "");
                    }}
                  >
                    {tr("移除")}
                  </Button>
                </div>
              ),
            )}
            <small className="text-muted-foreground">
              {tr("拖入或粘贴文件，每个最多 200 MB")}
            </small>
            <Input
              type="file"
              multiple
              aria-label={tr("上传表格附件")}
              onChange={async (e) => {
                const file = Array.from(e.target.files ?? []);
                await upload(file);
              }}
            />
            {error && <small role="alert">{error}</small>}
          </>
        ) : (
          <>
            <Input
              placeholder={tr("搜索关联记录")}
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            {target && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => openTable(target)}
              >
                {tr("打开关联表")}
              </Button>
            )}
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
                        : field.single
                          ? [r.id]
                          : [...selected, r.id],
                    )
                  }
                >
                  {selected.includes(r.id) ? "✓ " : ""}
                  {r.cells[title] || tr("未命名记录")}
                </Button>
              ))}
            <Button
              onClick={() =>
                done(selected.length ? JSON.stringify(selected) : "")
              }
            >
              {tr("保存关联")}
            </Button>
          </>
        )}
        <Button variant="ghost" onClick={() => done("")}>
          {tr("清空")}
        </Button>
      </PopoverContent>
    </Popover>
  );
}
