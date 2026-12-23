import { useMemo, useState } from "react";
import { primaryField, readSheet, type Resource } from "@luma/contracts";
import {
  ChevronLeft,
  ChevronRight,
  Table2,
  FileText,
  Plus,
  Search,
  Rows3,
} from "lucide-react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { tr } from "./i18n";

export function EmbedPicker({
  items,
  insert,
  createTable,
}: {
  items: Resource[];
  insert: (attrs: Record<string, string>) => void;
  createTable: (title: string) => void;
}) {
  const [kind, setKind] = useState<"table" | "note">("table");
  const [selected, select] = useState<string>();
  const [query, search] = useState("");
  const source = items.find((r) => r.id === selected);
  const table = useMemo(
    () => (source?.kind === "table" ? readSheet(source) : undefined),
    [source],
  );
  const title = query.trim();
  const matches = (s: string) => s.toLowerCase().includes(title.toLowerCase());
  const list = items.filter(
    (r) => r.kind === kind && matches(r.title || tr("未命名")),
  );
  const label = table
    ? tr("搜索视图或记录")
    : kind === "table"
      ? tr("搜索多维表格")
      : tr("搜索笔记");
  const views = (
    table?.views?.length ? table.views : [{ id: "", title: tr("默认视图") }]
  ).filter((v) => matches(v.title));
  const field = table ? primaryField(table).id : "";
  const records =
    table?.rows.filter((row) => matches(row.cells[field] || tr("未命名"))) ??
    [];
  const rowClass =
    "w-full min-w-0 justify-start gap-3 h-9 px-2 [&_svg]:text-muted-foreground";
  const heading = "text-xs text-muted-foreground px-2 py-2";
  return (
    <>
      <div className="flex gap-4 border-b border-border">
        {table ? (
          <Button
            variant="ghost"
            className="min-w-0 mb-1"
            onClick={() => {
              select(undefined);
              search("");
            }}
          >
            <ChevronLeft aria-label={tr("返回")} />
            <span className="truncate">{table.title || tr("未命名")}</span>
          </Button>
        ) : (
          (["table", "note"] as const).map((k) => (
            <Button
              key={k}
              variant="ghost"
              aria-pressed={kind === k}
              className="rounded-none px-0 border-0 border-b-2 text-muted-foreground aria-pressed:border-current aria-pressed:text-foreground hover:bg-transparent"
              onClick={() => {
                setKind(k);
                search("");
              }}
            >
              {k === "table" ? tr("多维表格") : tr("笔记")}
            </Button>
          ))
        )}
      </div>
      <div className="relative">
        <Search className="absolute top-2.5 left-3 size-4 text-muted-foreground pointer-events-none" />
        <Input
          key={selected ?? kind}
          autoFocus
          aria-label={label}
          placeholder={label}
          value={query}
          onChange={(e) => search(e.target.value)}
          className="h-9"
          style={{ paddingLeft: 36, boxShadow: "none" }}
        />
      </div>
      {!table && kind === "table" && (
        <div className="border-b border-border pb-2">
          <Button
            variant="ghost"
            className={rowClass}
            onClick={() => createTable(title || tr("未命名"))}
          >
            <Plus />
            {tr("新建多维表格")}
            {title && (
              <span className="truncate text-muted-foreground">{title}</span>
            )}
          </Button>
        </div>
      )}
      <div
        key={selected ?? kind}
        className="embed-results min-h-0 overflow-y-auto overscroll-contain -mx-1 px-1"
      >
        {table ? (
          <>
            {views.length > 0 && <div className={heading}>{tr("视图")}</div>}
            {views.map((v) => (
              <Button
                variant="ghost"
                className={rowClass}
                key={v.id}
                onClick={() =>
                  insert({
                    target: table.id,
                    ...(v.id ? { view: v.id } : {}),
                    title: table.title + " · " + v.title,
                  })
                }
              >
                <Table2 />
                <span className="truncate">{v.title}</span>
              </Button>
            ))}
            <div className={heading}>{tr("选择记录")}</div>
            {records.map((row) => (
              <Button
                variant="ghost"
                className={rowClass}
                key={row.id}
                onClick={() =>
                  insert({
                    target: table.id,
                    record: row.id,
                    title: row.cells[field] || tr("记录"),
                  })
                }
              >
                <Rows3 />
                <span className="truncate">
                  {row.cells[field] || tr("未命名")}
                </span>
              </Button>
            ))}
            {!records.length && (
              <div className={heading}>
                {title ? tr("没有匹配结果") : tr("暂无记录")}
              </div>
            )}
          </>
        ) : (
          <>
            {kind === "table" && (
              <div className={heading}>{tr("关联已有表格")}</div>
            )}
            {list.map((r) => (
              <div key={r.id} className="flex items-center">
                <Button
                  variant="ghost"
                  className={rowClass + " flex-1"}
                  onClick={() => insert({ title: r.title, target: r.id })}
                >
                  {kind === "table" ? <Table2 /> : <FileText />}
                  <span className="truncate">{r.title || tr("未命名")}</span>
                </Button>
                {kind === "table" && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="text-muted-foreground"
                    aria-label={tr("选择视图或记录") + " · " + r.title}
                    title={tr("选择视图或记录")}
                    onClick={() => {
                      select(r.id);
                      search("");
                    }}
                  >
                    <ChevronRight />
                  </Button>
                )}
              </div>
            ))}
            {!list.length && (
              <div className={heading}>{tr("没有匹配结果")}</div>
            )}
          </>
        )}
      </div>
    </>
  );
}
