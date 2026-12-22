import { useEffect, useRef, useState } from "react";
import {
  EditorView,
  keymap,
  Decoration,
  MatchDecorator,
  ViewPlugin,
} from "@codemirror/view";
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
} from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { linter } from "@codemirror/lint";
import { type Field, type Resource } from "@luma/contracts";
import {
  functions,
  encodeFormula,
  inspectFormula,
  refName,
  formulaError,
  samples,
  type Sheet,
} from "./derived";
import { tr } from "./i18n";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";

const tokens = new MatchDecorator({
  regexp: /\{[^{}\n]+\}|[A-Za-z_]+(?=\s*\()|"(?:[^"\\]|\\.)*"/g,
  decoration: (m) =>
    Decoration.mark({
      class:
        m[0][0] === "{"
          ? "rounded bg-muted text-primary font-bold"
          : m[0][0] === '"'
            ? "text-muted-foreground"
            : "text-[var(--blue)]",
    }),
});
const colors = ViewPlugin.fromClass(
  class {
    decorations;
    constructor(view: EditorView) {
      this.decorations = tokens.createDeco(view);
    }
    update(change: import("@codemirror/view").ViewUpdate) {
      this.decorations = tokens.updateDeco(change, this.decorations);
    }
  },
  { decorations: (v) => v.decorations },
);

export default function FormulaEditor({
  table,
  items,
  self,
  initial,
  save,
  close,
}: {
  table: Sheet;
  items: Resource[];
  self?: string;
  initial: string;
  save: (v: string) => void;
  close: () => void;
}) {
  const fields = table.fields ?? [];
  const [value, set] = useState(initial);
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const editor = useRef<EditorView>();
  const available = fields.filter((f) => f.id !== self);
  const expr = encodeFormula(value, fields);
  const report = inspectFormula(expr, fields, self);
  const preview = report.error ? [] : samples(table, items, expr, self);
  useEffect(() => {
    if (!host) return;
    const options = [
      ...available.map((f) => ({ label: refName(f), type: "variable" })),
      ...Object.entries(functions).map(([name, args]) => ({
        label: name,
        type: "function",
        detail: "(" + args + ")",
        apply: name + (args ? "(" : "()"),
      })),
    ];
    const view = new EditorView({
      parent: host,
      doc: initial,
      extensions: [
        EditorView.contentAttributes.of({ "aria-label": tr("编辑公式") }),
        EditorView.lineWrapping,
        colors,
        history(),
        closeBrackets(),
        autocompletion({
          override: [
            (ctx) => {
              const word = ctx.matchBefore(/\{[^{}\n]*|[A-Za-z_]+/);
              return word || ctx.explicit
                ? { from: word?.from ?? ctx.pos, options }
                : null;
            },
          ],
        }),
        keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...historyKeymap]),
        linter((view) => {
          const raw = view.state.doc.toString(),
            result = inspectFormula(encodeFormula(raw, fields), fields, self);
          const from = Math.max(0, Math.min(result.position, raw.length));
          return result.error
            ? [
                {
                  from,
                  to: Math.min(raw.length, from + 1),
                  severity: "error",
                  message: formulaError(result.error),
                },
              ]
            : [];
        }),
        EditorView.updateListener.of((u) => {
          if (u.docChanged) set(u.state.doc.toString());
        }),
        EditorView.theme({
          "&": { fontSize: "14px" },
          ".cm-content": { minHeight: "100px", caretColor: "var(--ink)" },
          ".cm-tooltip": {
            background: "var(--paper)",
            color: "var(--ink)",
            zIndex: "100",
          },
          ".cm-scroller": { maxHeight: "26vh" },
        }),
      ],
    });
    editor.current = view;
    view.focus();
    return () => view.destroy();
  }, [host]);
  function insert(text: string, replace = false) {
    const view = editor.current;
    if (!view) return;
    const range = view.state.selection.main;
    const from = replace ? 0 : range.from;
    view.dispatch({
      changes: {
        from,
        to: replace ? view.state.doc.length : range.to,
        insert: text,
      },
      selection: { anchor: from + text.length },
    });
    view.focus();
  }
  const date = available.find((f) => f.type === "date");
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <DialogContent
        className="sm:max-w-2xl max-h-[90dvh] overflow-auto grid-cols-[minmax(0,1fr)]"
        onKeyDown={(e) => e.stopPropagation()}
      >
        <DialogTitle>{tr("编辑公式")}</DialogTitle>
        <div className="flex flex-wrap gap-1 max-h-24 overflow-auto">
          {available.map((f) => (
            <Button
              key={f.id}
              size="xs"
              variant="outline"
              onClick={() => insert(refName(f))}
            >
              {f.title}
            </Button>
          ))}
        </div>
        <div ref={setHost} className="rounded-lg border border-border p-2" />
        {report.error && value && (
          <small role="alert">{formulaError(report.error)}</small>
        )}
        <div className="flex gap-2 items-center flex-wrap">
          <span className="text-muted-foreground text-xs">
            {tr("公式模板")}
          </span>
          {date && (
            <Button
              variant="secondary"
              size="xs"
              onClick={() =>
                insert("DATE_DIFF(" + refName(date) + ", TODAY())", true)
              }
            >
              {tr("剩余天数")}
            </Button>
          )}
          {available[0] && (
            <Button
              variant="secondary"
              size="xs"
              onClick={() =>
                insert("ISBLANK(" + refName(available[0]) + ")", true)
              }
            >
              {tr("判断空值")}
            </Button>
          )}
          <Button
            variant="secondary"
            size="xs"
            onClick={() => insert("TODAY()", true)}
          >
            {tr("今天")}
          </Button>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="max-h-36 overflow-auto">
            {Object.entries(functions).map(([key, args]) => (
              <Button
                className="w-full justify-start font-mono text-xs"
                key={key}
                variant="ghost"
                size="sm"
                onClick={() => insert(key + (args ? "(" : "()"))}
              >
                {key}({args})
              </Button>
            ))}
          </div>
          <div className="min-w-0 rounded-lg bg-muted p-3">
            <small>
              {tr("结果预览")} ·{" "}
              {tr(
                {
                  number: "数字",
                  date: "日期",
                  text: "文本",
                  boolean: "布尔值",
                  list: "列表",
                  unknown: "自动",
                }[report.type],
              )}
            </small>
            {preview.map((v, i) => (
              <div key={i} className="truncate py-1" title={v}>
                {i + 1} · {v || "—"}
              </div>
            ))}
          </div>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={close}>
            {tr("取消")}
          </Button>
          <Button disabled={!!report.error} onClick={() => save(value)}>
            {tr("应用公式")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
