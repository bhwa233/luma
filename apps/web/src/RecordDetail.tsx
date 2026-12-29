import { DetailValue } from "./DetailValue";
import { FieldSelect } from "./BoardSelect";
import { DetailFields, LayoutSettings, modes } from "./DetailLayout";
import { SaveRecordTemplate } from "./RecordTemplates";
import { RecordComments } from "./RecordComments";
import { richValue } from "./RichFields";
import { AssetLink } from "./Attachment";
import { ids } from "./derived";
import { initialFields, plainText, primaryField } from "@luma/contracts";
import { tr, locale } from "./i18n";
import { historyChange, historyMask, historySummary } from "./table-history";
import { useContext, useState, useEffect } from "react";
import {
  type Field,
  type Row,
  type Resource,
  replay,
  patches,
  detailId,
} from "@luma/contracts";
import { Note } from "./Note";
import { Workspace } from "./References";
import { detail } from "./data";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import { Button } from "./ui/button";
import { Picker } from "./TableControls";
import Versions from "./Versions";
function RowHistory({
  table,
  title,
  row,
  fields,
}: {
  table: string;
  title: string;
  row: string;
  fields: Field[];
}) {
  const { db } = useContext(Workspace);
  const [lines, set] = useState<string[]>([]);
  useEffect(() => {
    db.history(table)
      .then(({ log }) => {
        let state = replay(log, 0);
        const result: string[] = [];
        for (const [i, e] of log.entries()) {
          if (state.kind !== "table") break;
          const priorTitle = state.title;
          const priorFields = structuredClone(state.fields ?? initialFields);
          const before = i
            ? structuredClone(state.rows.find((r) => r.id === row))
            : undefined;
          if (i)
            state = patches.patch(state, structuredClone(e.delta)) as Resource;
          if (state.kind !== "table") break;
          const after = state.rows.find((r) => r.id === row);
          if (!before && !after) continue;
          const keys = new Set([
            ...Object.keys(before?.cells ?? {}),
            ...Object.keys(after?.cells ?? {}),
          ]);
          const nextFields = state.fields ?? initialFields;
          const mask = historyMask(
            [title, priorTitle, state.title],
            fields,
            priorFields,
            nextFields,
          );
          const changes = [...keys]
            .filter((k) => before?.cells[k] !== after?.cells[k])
            .map((k) => {
              const left = priorFields.find((f) => f.id === k),
                right = nextFields.find((f) => f.id === k);
              return (
                (right?.title ?? left?.title ?? tr("字段")) +
                " · " +
                historyChange(
                  left,
                  right,
                  before?.cells[k],
                  after?.cells[k],
                  mask(k),
                  tr,
                )
              );
            });
          if (changes.length || !before || !after)
            result.unshift(
              new Date(e.createdAt).toLocaleString(locale) +
                " · " +
                historySummary(e.summary, tr) +
                " · " +
                changes.join("，"),
            );
        }
        set(result);
      })
      .catch((e) => set([tr(e.message)]));
  }, [table, title, row, db, fields]);
  return (
    <div className="grid gap-2">
      {lines.map((s, i) => (
        <div key={i} className="break-words border-b border-border py-2">
          {s}
        </div>
      ))}
    </div>
  );
}
export function RecordDetail({
  table,
  fields,
  row,
  write,
  readOnly,
  runButton,
  parentChange,
  navigate,
  comment,
  close,
}: {
  table: Extract<Resource, { kind: "table" }>;
  fields: Field[];
  row: Row;
  readOnly?: boolean;
  runButton: (f: Field) => void;
  parentChange?: (id: string | null) => void;
  navigate: (id: string) => void;
  comment: (list: NonNullable<Row["comments"]>) => void;
  write: (id: string, key: string, value: string, updated?: Field) => void;
  close: () => void;
}) {
  const workspace = useContext(Workspace);
  const { all, save, guest } = workspace;
  const [draft] = useState(() => detail(table.id, row.id));
  const children = new Map<string, string[]>();
  if (parentChange)
    for (const r of table.rows)
      if (r.parentId) {
        if (!children.has(r.parentId)) children.set(r.parentId, []);
        children.get(r.parentId)!.push(r.id);
      }
  const excludedParents = new Set([row.id]);
  for (const id of excludedParents)
    for (const child of children.get(id) ?? []) excludedParents.add(child);
  function attachments(field: Field) {
    const files = ids(
      table.rows.find((r) => r.id === row.id)?.cells[field.id] ?? "",
    );
    const gallery = files.filter((_, i) => i % 2 === 0);
    return (
      <div className="grid gap-2">
        {gallery.map((id, i) => (
          <AssetLink
            key={i}
            id={id}
            title={files[2 * i + 1]}
            gallery={gallery}
          />
        ))}
      </div>
    );
  }
  const allowNote =
    !guest && !readOnly && table.kind === "table" && table.detailMode !== "off";
  const stored = all.find((r) => r.id === detailId(table.id, row.id));
  const doc = stored?.kind === "note" ? stored : draft;
  useEffect(() => {
    if (!allowNote) return;
    const openAI = (e: Event) => {
      if ((e as CustomEvent).detail?.id !== doc.id) return;
      if (!stored) void save(doc, { op: "create", initial: doc });
      close();
    };
    window.addEventListener("luma-ai", openAI);
    return () => window.removeEventListener("luma-ai", openAI);
  }, [allowNote, doc, stored, save, close]);
  const [mode, tab] = useState("");
  const [config, configure] = useState(false);
  const [override, choose] = useState<keyof typeof modes>();
  const display = override ?? table.detailLayout?.mode ?? "dialog";
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <DialogContent
        data-mode={display}
        showCloseButton={mode !== tr("正文历史")}
        className={
          mode === tr("正文历史") ? "version-shell h-dvh" : "mobile-detail content-start grid-cols-[minmax(0,1fr)] overflow-auto p-6 " +
          (display === "full"
            ? "w-screen max-w-none sm:max-w-none h-dvh rounded-none"
            : display === "side"
              ? "left-auto right-0 translate-x-0 h-dvh rounded-none sm:max-w-2xl"
              : "max-h-[85vh] " +
                (table.detailLayout?.columns === 2
                  ? "sm:max-w-5xl"
                  : "sm:max-w-xl"))
        }
      >
        <DialogTitle className={mode === tr("正文历史") ? "sr-only" : undefined}>
          {row.cells[primaryField(table).id] || tr("记录详情")}
        </DialogTitle>
        <div className={mode === tr("正文历史") ? "hidden" : "flex flex-wrap gap-1"}>
          {[
            tr("详情"),
            ...(!guest ? [tr("记录历史")] : []),
            ...(allowNote ? [tr("正文历史")] : []),
          ].map((t) => (
            <Button
              key={t}
              size="sm"
              variant="ghost"
              aria-pressed={(mode || tr("详情")) === t}
              disabled={!stored && t === tr("正文历史")}
              onClick={() => tab(t)}
            >
              {t}
            </Button>
          ))}
          <FieldSelect
            aria-label={tr("打开方式")}
            value={display}
            change={(nextValue) => choose(nextValue as keyof typeof modes)}
          >
            {Object.entries(modes).map(([key, label]) => (
              <option key={key} value={key}>
                {tr(label)}
              </option>
            ))}
          </FieldSelect>
          {!guest && !readOnly && (
            <Button variant="ghost" size="sm" onClick={() => configure(true)}>
              {tr("详情布局")}
            </Button>
          )}
          {config && (
            <LayoutSettings
              table={table}
              done={() => {
                configure(false);
                choose(undefined);
              }}
            />
          )}
          {!guest && !readOnly && (
            <SaveRecordTemplate table={table} rowId={row.id} />
          )}
        </div>
        {mode === tr("正文历史") ? (
          <Versions
            db={workspace.db}
            item={doc}
            save={save}
            close={() => tab("")}
          />
        ) : mode === tr("记录历史") ? (
          <RowHistory
            title={table.title}
            table={table.id}
            row={row.id}
            fields={fields}
          />
        ) : (
          <>
            {parentChange && (
              <div className="grid gap-2 border-b pb-3 border-border">
                {!readOnly && (
                  <label className="flex gap-2 items-center">
                    <span className="shrink-0">{tr("父记录")}</span>
                    <Picker
                      label={tr("父记录")}
                      value={row.parentId ?? ""}
                      change={(v) => parentChange(v || null)}
                      options={[
                        { value: "", label: tr("顶层记录") },
                        ...table.rows
                          .filter((r) => !excludedParents.has(r.id))
                          .map((r) => ({
                            value: r.id,
                            label:
                              r.cells[primaryField(table).id] ||
                              tr("未命名记录"),
                          })),
                      ]}
                    />
                  </label>
                )}
                {table.rows
                  .filter((r) => r.id === row.parentId || r.parentId === row.id)
                  .map((r) => (
                    <Button
                      key={r.id}
                      size="sm"
                      variant="ghost"
                      className="justify-start"
                      onClick={() => navigate(r.id)}
                    >
                      <span className="truncate">
                        {tr(r.id === row.parentId ? "父记录" : "子记录")} ·{" "}
                        {r.cells[primaryField(table).id] || tr("未命名记录")}
                      </span>
                    </Button>
                  ))}
              </div>
            )}
            <DetailFields
              table={table}
              fields={fields}
              row={row}
              navigate={navigate}
              render={(f) => (
                <div className="record-field contents" key={f.id}>
                  <span className="text-muted-foreground truncate">
                    {f.title}
                  </span>
                  {readOnly && f.type === "attachment" ? (
                    attachments(f)
                  ) : readOnly ? (
                    <span>{richValue(f, row.cells[f.id] ?? "")}</span>
                  ) : f.type === "button" ? (
                    <Button variant="outline" onClick={() => runButton(f)}>
                      {richValue(f, "")}
                    </Button>
                  ) : (
                    <DetailValue
                      recordId={row.id}
                      tableId={table.id}
                      field={f}
                      value={
                        (!f.inverse &&
                        ["attachment", "relation"].includes(f.type)
                          ? table.rows.find((r) => r.id === row.id)
                          : row
                        )?.cells[f.id] ?? ""
                      }
                      update={(v, updated) => write(row.id, f.id, v, updated)}
                    />
                  )}
                </div>
              )}
            />
            {!guest && (
              <RecordComments
                comments={row.comments}
                save={readOnly ? undefined : comment}
              />
            )}
            {readOnly &&
              stored?.kind === "note" &&
              !stored.deleted &&
              table.detailMode !== "off" && (
                <div className="whitespace-pre-wrap border-t border-border pt-3">
                  {plainText(stored.doc)}
                </div>
              )}
            {allowNote && (
              <div className="border-t border-border pt-3">
                <small>{tr("详情正文")}</small>
                <Note item={doc} save={save} compact />
              </div>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
