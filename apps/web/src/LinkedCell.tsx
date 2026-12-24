import {
  selectRows,
  readSheet,
  initialFields,
  assignRecord,
  primaryField,
  incomingIds,
  replaceIncoming,
} from "@luma/contracts";
import { tr } from "./i18n";
import { useMemo, useContext, useState, type CSSProperties } from "react";
import { AssetLink } from "./Attachment";
import { Workspace } from "./workspace-context";
import { calculate, ids, type Sheet } from "./derived";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import type { Field } from "@luma/contracts";

export function LinkedCell({
  recordId,
  tableId,
  field,
  value,
  save,
  anchor,
  close,
}: {
  field: Field;
  recordId?: string;
  tableId?: string;
  value: string;
  save: (value: string) => void;
  anchor?: CSSProperties;
  close?: () => void;
}) {
  const {
    items,
    db,
    open: openTable,
    save: commit,
    saveLinked,
  } = useContext(Workspace);
  const target = items.find(
    (t): t is Sheet => t.kind === "table" && t.id === field.targetTable,
  );
  const sourceField = target?.fields?.find((f) => f.id === field.inverse);
  const destination = items.find(
    (r): r is Sheet => r.kind === "table" && r.id === tableId,
  );
  const current = () =>
    field.inverse
      ? target && sourceField?.type === "relation" && recordId
        ? incomingIds(target, sourceField, recordId)
        : []
      : ids(value);
  const [selected, set] = useState(current);
  const [version, remember] = useState(target?.revision);
  const [open, toggle] = useState(!!anchor);
  const [query, search] = useState("");
  const [error, warn] = useState("");
  const [created, stage] = useState<Sheet["rows"]>([]);
  const [original, baseline] = useState(value);
  async function done(v: string) {
    const additions = created.filter((r) => ids(v).includes(r.id));
    if (original !== value) return warn(tr("关联表已变化，请重新打开"));
    if (
      additions.length &&
      (!target || version !== target.revision || !destination || !recordId)
    )
      return warn(tr("关联表已变化，请重新打开"));

    if (field.inverse) {
      if (!target || !destination || !recordId || version !== target.revision)
        return warn(tr("关联表已变化，请重新打开"));
      try {
        const apply = (allow = false) =>
          replaceIncoming(
            { ...target, rows: [...target.rows, ...additions] },
            field.inverse!,
            destination,
            recordId,
            ids(v),
            allow,
          );
        let next;
        try {
          next = apply();
        } catch (e) {
          if (!(e instanceof Error) || e.message !== "Reassignment required")
            throw e;
          if (!window.confirm(tr("部分记录已有单选关联，确定替换原关联？")))
            return;
          next = apply(true);
        }
        if (next.rows.some((row, i) => row !== target.rows[i]))
          commit(next, { op: "command", label: tr("编辑反向关联") });
      } catch {
        return warn(tr("关联表已变化，请重新打开"));
      }
    } else if (additions.length && destination && target && recordId) {
      try {
        const linked = { ...target, rows: [...target.rows, ...additions] };
        const source = structuredClone(
          target.id === destination.id ? linked : destination,
        );
        assignRecord(source, recordId, { [field.id]: v }, false);
        const ok = await (target.id === source.id
          ? commit(source, { op: "command", label: tr("新建关联记录") })
          : saveLinked(source, linked));
        if (!ok) return warn(tr("关联表已变化，请重新打开"));
      } catch {
        return warn(tr("关联表已变化，请重新打开"));
      }
    } else save(v);
    stage([]);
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
  const candidates = useMemo(() => {
    if (!target || !open || file) return [];
    const sheet = readSheet(target);
    const rows = calculate(sheet, items);
    if (!field.candidateView) return [...rows, ...created];
    const view = sheet.views?.find((v) => v.id === field.candidateView);
    const visible = view
      ? selectRows(
          rows,
          sheet.fields ?? initialFields,
          view,
          (r, id) => r.cells[id] ?? "",
        )
      : [];
    const allowed = new Set(visible.map((r) => r.id));
    const existing = new Set(current());
    return [
      ...visible,
      ...rows.filter((r) => existing.has(r.id) && !allowed.has(r.id)),
    ];
  }, [target, open, file, items, field, value, recordId, created]);
  function createCandidate() {
    if (!target || target.revision !== version)
      return warn(tr("关联表已变化，请重新打开"));
    try {
      const next = { ...target, rows: [...target.rows] };
      const id = crypto.randomUUID();
      assignRecord(next, id, { [title]: query.trim() }, true);
      stage([...created, next.rows.at(-1)!]);
      set(field.single && !field.inverse ? [id] : [...selected, id]);
      search("");
      warn("");
    } catch {
      warn(tr("请按主字段格式输入"));
    }
  }
  return (
    <Popover
      open={open}
      onOpenChange={(o, details) => {
        if (
          !o &&
          !file &&
          details.reason === "outside-press" &&
          JSON.stringify(selected) !== JSON.stringify(current())
        ) {
          void done(selected.length ? JSON.stringify(selected) : "");
          return;
        }
        toggle(o);
        if (o) {
          stage([]);
          baseline(value);
          set(current());
          remember(target?.revision);
          warn("");
        } else close?.();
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
          : tr("关联记录 · ") + current().length}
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
        className="relation-picker grid gap-2 max-h-80 overflow-auto"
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
              onPaste={(e) => {
                if (field.single) return;
                const names = [
                  ...new Set(
                    e.clipboardData
                      .getData("text/plain")
                      .split(/[，,、;；\n\t]+/)
                      .map((s) => s.trim())
                      .filter(Boolean),
                  ),
                ];
                if (names.length < 2) return;
                e.preventDefault();
                const found = names.map((name) =>
                  candidates.filter((r) => r.cells[title] === name),
                );
                const skipped = names.filter((_, i) => found[i].length !== 1);
                set([
                  ...new Set([
                    ...selected,
                    ...found.flatMap((rs) =>
                      rs.length === 1 ? [rs[0].id] : [],
                    ),
                  ]),
                ]);
                search("");
                warn(
                  skipped.length
                    ? "未找到或重名，已跳过：" + skipped.join("、")
                    : "",
                );
              }}
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            {error && <small role="alert">{error}</small>}
            {target && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => openTable(target)}
              >
                {tr("打开关联表")}
              </Button>
            )}
            {target &&
              !field.candidateView &&
              query.trim() &&
              !candidates.some((r) => r.cells[title] === query.trim()) && (
                <Button size="sm" variant="outline" onClick={createCandidate}>
                  {tr("立即新建并选中")} · {query.trim()}
                </Button>
              )}
            {field.candidateView &&
              !target?.views?.some((v) => v.id === field.candidateView) && (
                <small role="alert">
                  {tr("候选视图已删除，请修改字段设置")}
                </small>
              )}
            {candidates
              .filter(
                (r) =>
                  [
                    r.cells[title],
                    field.candidateLabel && r.cells[field.candidateLabel],
                  ].some((s) =>
                    s
                      ?.toLocaleLowerCase()
                      .includes(query.trim().toLocaleLowerCase()),
                  ) || !query.trim(),
              )
              .sort(
                (a, b) =>
                  (selected.indexOf(a.id) + 1 || Infinity) -
                  (selected.indexOf(b.id) + 1 || Infinity),
              )
              .map((r) => (
                <Button
                  key={r.id}
                  variant="ghost"
                  className="justify-start"
                  aria-pressed={selected.includes(r.id)}
                  draggable={!field.single && selected.includes(r.id)}
                  onDragStart={(e) =>
                    e.dataTransfer.setData("application/x-luma-relation", r.id)
                  }
                  onDragOver={(e) => {
                    if (selected.includes(r.id)) e.preventDefault();
                  }}
                  onDrop={(e) => {
                    const from = selected.indexOf(
                        e.dataTransfer.getData("application/x-luma-relation"),
                      ),
                      to = selected.indexOf(r.id);
                    if (from < 0 || to < 0 || from === to) return;
                    e.preventDefault();
                    e.stopPropagation();
                    const next = [...selected];
                    next.splice(to, 0, ...next.splice(from, 1));
                    set(next);
                  }}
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
                  {field.candidateLabel && (
                    <small className="truncate text-muted-foreground">
                      {r.cells[field.candidateLabel]}
                    </small>
                  )}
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
