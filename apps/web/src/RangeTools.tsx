import { FieldSelect } from "./BoardSelect";
import { useMemo, useState } from "react";
import Papa from "papaparse";
import {
  editRange,
  copyRange,
  writableCell,
  type SheetResource,
  type Field,
  type Row,
  type RangeOperation,
} from "@luma/contracts";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import { tr } from "./i18n";
const tools = {
  replace: "查找替换",
  set: "多字段修改",
  sequence: "序列填充",
  paste: "高级粘贴",
  copy: "复制选项",
  locate: "定位记录",
};
export type RangeTarget = {
  kind: keyof typeof tools;
  ids: string[];
  fields: string[];
};
export default function RangeTools({
  table,
  rows,
  columns,
  initial,
  readOnly,
  close,
  apply,
  locate,
}: {
  table: SheetResource;
  rows: Row[];
  columns: Field[];
  initial: RangeTarget;
  readOnly?: boolean;
  close: () => void;
  apply: (table: SheetResource, label: string) => void;
  locate: (id: string, field: string) => void;
}) {
  const [kind, choose] = useState(
    readOnly && initial.kind !== "locate" ? "copy" : initial.kind,
  );
  const [selection, select] = useState(initial.ids.length > 0);
  const [restrict, restrictFields] = useState(initial.fields.length > 0);
  const [key, field] = useState(
    columns.find((f) => initial.fields.includes(f.id) && writableCell(f))?.id ??
      columns.find(writableCell)?.id ??
      columns[0].id,
  );
  const [find, query] = useState(""),
    [replacement, replace] = useState("");
  const [exact, match] = useState(false),
    [matchCase, respect] = useState(false);
  const [start, seed] = useState(""),
    [step, increment] = useState("1");
  const [values, change] = useState<Record<string, string>>({});
  const [format, setFormat] = useState<"tsv" | "csv" | "json">("tsv");
  const [header, include] = useState(true),
    [copied, report] = useState("");
  const [text, paste] = useState(""),
    [skipEmpty, skip] = useState(true),
    [transpose, flip] = useState(false),
    [headers, align] = useState(false),
    [append, extend] = useState(false);
  const [revision] = useState(table.revision);
  const ids = selection ? initial.ids : rows.map((r) => r.id);
  const fields = restrict
    ? columns.filter((f) => initial.fields.includes(f.id))
    : columns;
  const scope = { recordIds: ids, fieldIds: fields.map((f) => f.id) };
  const preview = useMemo(() => {
    try {
      if (kind === "copy")
        return { text: copyRange(rows, columns, scope, format, header) };
      if (kind === "locate") {
        const needle = find.trim().toLowerCase();
        return {
          matches: rows.flatMap((r, i) => {
            const field = columns.find((f) =>
              (r.cells[f.id] ?? "").toLowerCase().includes(needle),
            );
            return !field && r.id !== find && String(i + 1) !== find
              ? []
              : [
                  {
                    id: r.id,
                    index: i + 1,
                    field: field?.id ?? columns[0].id,
                    value: r.cells[field?.id ?? columns[0].id],
                  },
                ];
          }),
        };
      }
      let op: RangeOperation;
      if (kind === "replace") {
        if (!find) return {};
        op = { kind, find, replacement, matchCase, exact };
      } else if (kind === "set") {
        if (!Object.keys(values).length) return {};
        op = { kind, values };
        scope.fieldIds = Object.keys(values);
      } else if (kind === "sequence") {
        if (!start || !step) return {};
        op = { kind, start, step: Number(step) };
        scope.fieldIds = [key];
      } else {
        if (!text) return {};
        const parsed = Papa.parse<string[]>(text.replace(/\r?\n$/, ""), {
          delimiter: text.includes("\t") ? "\t" : ",",
        });
        if (parsed.errors.length) throw Error("剪贴板内容格式错误");
        op = {
          kind,
          matrix: parsed.data,
          headers,
          skipEmpty,
          transpose,
          append,
        };
        if (!headers)
          scope.fieldIds = columns
            .slice(columns.findIndex((f) => f.id === key))
            .map((f) => f.id);
        else scope.fieldIds = columns.map((f) => f.id);
      }
      return { plan: editRange(table.rows, columns, scope, op) };
    } catch (e) {
      return { error: tr((e as Error).message) };
    }
  }, [
    kind,
    selection,
    restrict,
    table,
    rows,
    columns,
    find,
    replacement,
    matchCase,
    exact,
    values,
    start,
    step,
    key,
    format,
    header,
    text,
    headers,
    skipEmpty,
    transpose,
    append,
  ]);
  const plan = preview.plan;
  const labels = new Map(columns.map((f) => [f.id, f.title]));
  const positions = new Map(rows.map((r, i) => [r.id, i + 1]));
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <DialogContent className="studio range-config sm:max-w-3xl grid-cols-[minmax(0,1fr)] max-h-[88dvh] overflow-auto">
        <DialogTitle>{tr("选区工具")}</DialogTitle>
        <div className="flex flex-wrap gap-1">
          {(Object.keys(tools) as (keyof typeof tools)[]).map((k) => (
            <Button
              key={k}
              size="sm"
              aria-pressed={kind === k}
              variant="ghost"
              onClick={() => {
                choose(k);
                report("");
              }}
              disabled={readOnly && k !== "copy" && k !== "locate"}
            >
              {tr(tools[k])}
            </Button>
          ))}
        </div>
        {kind !== "locate" && (
          <div className="flex flex-wrap items-center gap-3 text-muted-foreground">
            <span>
              {tr("记录数")} · {ids.length}
            </span>
            {initial.ids.length > 0 && (
              <label>
                <input
                  type="checkbox"
                  checked={selection}
                  onChange={(e) => select(e.target.checked)}
                />{" "}
                {tr("仅选中行")}
              </label>
            )}
            {!!initial.fields.length && ["copy", "replace"].includes(kind) && (
              <label>
                <input
                  type="checkbox"
                  checked={restrict}
                  onChange={(e) => restrictFields(e.target.checked)}
                />{" "}
                {tr("仅选中列")}
              </label>
            )}
          </div>
        )}
        {kind === "locate" && (
          <>
            <Input
              autoFocus
              placeholder={tr("输入行号、记录 ID 或内容")}
              value={find}
              onChange={(e) => query(e.target.value)}
            />
            <div className="grid gap-1 max-h-72 overflow-auto">
              {preview.matches?.slice(0, 100).map((r) => (
                <Button
                  key={r.id}
                  variant="ghost"
                  className="justify-start"
                  onClick={() => locate(r.id, r.field)}
                >
                  <span className="truncate">
                    {r.index} · {labels.get(r.field)} · {r.value}
                  </span>
                </Button>
              ))}
            </div>
          </>
        )}
        {kind === "replace" && (
          <>
            <div className="grid grid-cols-2 gap-2">
              <Input
                autoFocus
                aria-label={tr("查找内容")}
                placeholder={tr("查找内容")}
                value={find}
                onChange={(e) => query(e.target.value)}
              />
              <Input
                placeholder={tr("替换为")}
                aria-label={tr("替换为")}
                value={replacement}
                onChange={(e) => replace(e.target.value)}
              />
            </div>
            <div className="flex gap-3">
              <label>
                <input
                  type="checkbox"
                  checked={exact}
                  onChange={(e) => match(e.target.checked)}
                />{" "}
                {tr("完整匹配")}
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={matchCase}
                  onChange={(e) => respect(e.target.checked)}
                />{" "}
                {tr("区分大小写")}
              </label>
            </div>
          </>
        )}
        {kind === "set" && (
          <div className="grid gap-2">
            {columns.filter(writableCell).map((f) => (
              <div className="flex gap-2 items-center" key={f.id}>
                <label className="w-36 truncate">
                  <input
                    type="checkbox"
                    checked={Object.hasOwn(values, f.id)}
                    onChange={(e) => {
                      const next = { ...values };
                      if (e.target.checked) next[f.id] = "";
                      else delete next[f.id];
                      change(next);
                    }}
                  />{" "}
                  {f.title}
                </label>
                <Input
                  aria-label={f.title}
                  disabled={!Object.hasOwn(values, f.id)}
                  placeholder={tr("留空清除")}
                  value={values[f.id] ?? ""}
                  onChange={(e) =>
                    change({ ...values, [f.id]: e.target.value })
                  }
                />
              </div>
            ))}
          </div>
        )}
        {(kind === "sequence" || (kind === "paste" && !headers)) && (
          <label>
            {tr("起始字段")}{" "}
            <FieldSelect value={key} change={(nextValue) => field(nextValue)}>
              {columns.map((f) => (
                <option key={f.id} disabled={!writableCell(f)} value={f.id}>
                  {f.title}
                </option>
              ))}
            </FieldSelect>
          </label>
        )}
        {kind === "sequence" && (
          <div className="grid grid-cols-2 gap-2">
            <label>
              {tr("起始值")}
              <Input
                value={start}
                placeholder="A001"
                onChange={(e) => seed(e.target.value)}
              />
            </label>
            <label>
              {tr("步长")}
              <Input
                type="number"
                value={step}
                onChange={(e) => increment(e.target.value)}
              />
            </label>
          </div>
        )}
        {kind === "paste" && (
          <>
            <textarea
              className="border rounded-lg p-3 min-h-28"
              placeholder={tr("粘贴 TSV 或 CSV")}
              value={text}
              onChange={(e) => paste(e.target.value)}
            />
            <div className="flex gap-3 flex-wrap">
              {[
                [tr("按表头匹配"), headers, align],
                [tr("转置"), transpose, flip],
                [tr("跳过空值"), skipEmpty, skip],
                [tr("允许追加新行"), append, extend],
              ].map(([label, value, toggle]) => (
                <label key={String(label)}>
                  <input
                    type="checkbox"
                    checked={!!value}
                    onChange={(e) =>
                      (toggle as (b: boolean) => void)(e.target.checked)
                    }
                  />{" "}
                  {String(label)}
                </label>
              ))}
            </div>
          </>
        )}
        {kind === "copy" && (
          <>
            <div className="flex items-center gap-3">
              <FieldSelect
                aria-label={tr("复制格式")}
                value={format}
                change={(nextValue) => setFormat(nextValue as typeof format)}
              >
                <option value="tsv">TSV</option>
                <option value="csv">CSV</option>
                <option value="json">JSON</option>
              </FieldSelect>
              <label>
                <input
                  type="checkbox"
                  checked={header}
                  onChange={(e) => include(e.target.checked)}
                />{" "}
                {tr("包含字段名")}
              </label>
            </div>
            <textarea
              readOnly
              className="min-h-36 rounded-lg p-2 border"
              value={preview.text ?? ""}
            />
            <Button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(preview.text ?? "");
                  report(tr("已复制"));
                } catch {
                  report(tr("请手动复制"));
                }
              }}
            >
              {copied || tr("复制选区")}
            </Button>
          </>
        )}
        {preview.error && <p role="alert">{preview.error}</p>}
        {plan && (
          <>
            <p>
              {tr("变更单元格")} · {plan.changes.length}　{tr("新增行")} ·{" "}
              {plan.added.length}
            </p>
            <div className="change-preview max-h-52 overflow-auto grid gap-1">
              {plan.changes.slice(0, 100).map((c, i) => (
                <Button
                  key={i}
                  size="sm"
                  variant="ghost"
                  className="justify-start"
                  disabled={!positions.has(c.recordId)}
                  onClick={() => locate(c.recordId, c.fieldId)}
                >
                  <span className="truncate">
                    {positions.get(c.recordId) ?? "+"} · {labels.get(c.fieldId)}
                  </span>
                  <del className="truncate" title={c.before}>
                    {c.before || "—"}
                  </del>
                  <span>→</span>
                  <strong className="truncate" title={c.after}>
                    {c.after || "—"}
                  </strong>
                </Button>
              ))}
            </div>
            {revision !== table.revision && (
              <p role="alert">{tr("数据已更新，请重新选择")}</p>
            )}
            <Button
              disabled={
                readOnly ||
                revision !== table.revision ||
                (!plan.changes.length && !plan.added.length)
              }
              onClick={() =>
                apply({ ...table, rows: plan.rows }, tr(tools[kind]))
              }
            >
              {tr("应用修改")}
            </Button>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
