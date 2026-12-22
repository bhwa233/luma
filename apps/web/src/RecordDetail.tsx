import { RecordComments } from "./RecordComments";
import { RichCell, richValue } from "./RichFields";
import { optionColor } from "./optionColors";
import { AssetLink } from "./Attachment";
import { ids } from "./derived";
import { plainText, primaryField } from "@luma/contracts";
import { tr, locale } from "./i18n";
import { readSheet } from "@luma/contracts";
import { LinkedCell } from "./LinkedCell";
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
import { Input } from "./ui/input";
import { Picker } from "./TableControls";
import { DateCell } from "./DateCell";
import { ChoicePicker, type ChoiceSave } from "./ChoicePicker";
import { parseValue } from "./field-values";
import Versions from "./Versions";
export function DetailValue({
  field: f,
  value,
  update,
}: {
  field: Field;
  value: string;
  update: ChoiceSave;
}) {
  const { items } = useContext(Workspace);
  const [editing, edit] = useState(false);
  const [invalid, warn] = useState(false);
  if (f.type === "location" || f.display)
    return <RichCell field={f} value={value} save={update} />;
  if (f.type === "button" || f.system)
    return <span>{richValue(f, value)}</span>;
  if (f.multiline)
    return (
      <textarea
        className="border border-border rounded-lg p-2 min-h-28"
        aria-label={f.title}
        defaultValue={value}
        onBlur={(e) => update(e.target.value)}
      />
    );
  if (f.inverse || f.system || f.type === "formula" || f.type === "lookup")
    return <span>{value}</span>;
  if (f.type === "relation" || f.type === "attachment")
    return <LinkedCell field={f} value={value} save={update} />;
  if (f.type === "date" || f.type === "multi" || f.type === "choice") {
    const props = {
      anchor: { inset: 0, width: "100%", height: "100%" },
      save: update,
      value,
      close: () => edit(false),
    };
    return (
      <div className="relative">
        <Button
          variant="ghost"
          className="justify-start w-full"
          aria-label={f.title}
          onClick={() => edit(true)}
        >
          {value && f.type === "choice" && f.options?.includes(value) && (
            <span
              className="size-2 shrink-0 rounded-full"
              style={{
                backgroundColor: optionColor(f, f.options.indexOf(value)),
              }}
            />
          )}
          {value || tr("未填写")}
        </Button>
        {editing &&
          (f.type === "date" ? (
            <DateCell label={f.title} {...props} />
          ) : (
            <ChoicePicker field={f} {...props} />
          ))}
      </div>
    );
  }
  if (f.type === "note")
    return (
      <Picker
        label={f.title}
        value={value}
        change={update}
        options={[
          { value: "", label: tr("未填写") },
          ...items
            .filter((n) => n.kind === "note")
            .map((n) => ({ label: n.title || tr("未命名"), value: n.id })),
        ]}
      />
    );
  if (f.type === "check")
    return (
      <Button
        aria-pressed={!!value}
        variant="ghost"
        onClick={() => update(value ? "" : "1")}
      >
        {value ? tr("已勾选") : tr("未勾选")}
      </Button>
    );
  return (
    <div>
      <Input
        aria-label={f.title}
        defaultValue={value}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing)
            e.currentTarget.blur();
        }}
        onBlur={(e) => {
          const v = parseValue(f, e.target.value, items);
          warn(v === undefined);
          if (v !== undefined) update(v);
          else e.target.value = value;
        }}
      />
      {invalid && <small role="alert">{tr("输入格式有误，已保留原值")}</small>}
    </div>
  );
}
function RowHistory({
  table,
  row,
  fields,
}: {
  table: string;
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
          const before = i
            ? structuredClone(readSheet(state).rows.find((r) => r.id === row))
            : undefined;
          if (i)
            state = patches.patch(state, structuredClone(e.delta)) as Resource;
          if (state.kind !== "table") break;
          const after = readSheet(state).rows.find((r) => r.id === row);
          if (!before && !after) continue;
          const keys = new Set([
            ...Object.keys(before?.cells ?? {}),
            ...Object.keys(after?.cells ?? {}),
          ]);
          const changes = [...keys]
            .filter((k) => before?.cells[k] !== after?.cells[k])
            .map(
              (k) =>
                (fields.find((f) => f.id === k)?.title ?? k) +
                " " +
                (before?.cells[k] || "—") +
                " → " +
                (after?.cells[k] || "—"),
            );
          if (changes.length || !before || !after)
            result.unshift(
              new Date(e.createdAt).toLocaleString(locale) +
                " · " +
                tr(e.summary) +
                " · " +
                changes.join("，"),
            );
        }
        set(result);
      })
      .catch((e) => set([tr(e.message)]));
  }, [table, row, db, fields]);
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
  comment,
  close,
}: {
  table: Extract<Resource, { kind: "table" }>;
  fields: Field[];
  row: Row;
  readOnly?: boolean;
  runButton: (f: Field) => void;
  comment: (list: NonNullable<Row["comments"]>) => void;
  write: (id: string, key: string, value: string, updated?: Field) => void;
  close: () => void;
}) {
  const { all, save, db } = useContext(Workspace);
  const [draft] = useState(() => detail(table.id, row.id));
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
    !readOnly && table.kind === "table" && table.detailMode !== "off";
  const stored = all.find((r) => r.id === detailId(table.id, row.id));
  const doc = stored?.kind === "note" ? stored : draft;
  const [mode, tab] = useState("");
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <DialogContent
        className={
          "mobile-detail max-h-[85vh] overflow-auto p-6 " +
          (mode === tr("正文历史") ? "sm:max-w-5xl" : "sm:max-w-xl")
        }
      >
        <DialogTitle>
          {row.cells[primaryField(table).id] || tr("记录详情")}
        </DialogTitle>
        <div className="flex gap-1">
          {[
            tr("详情"),
            tr("记录历史"),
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
        </div>
        {mode === tr("正文历史") ? (
          <Versions db={db} item={doc} save={save} close={() => tab("")} />
        ) : mode === tr("记录历史") ? (
          <RowHistory table={table.id} row={row.id} fields={fields} />
        ) : (
          <>
            <div className="grid grid-cols-[105px_1fr] gap-2 items-center">
              {fields.map((f) => (
                <div className="contents" key={f.id}>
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
              ))}
            </div>
            <RecordComments
              comments={row.comments}
              save={readOnly ? undefined : comment}
            />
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
