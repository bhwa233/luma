import { useConsent } from "./AIConsent";
import {
  settings,
  stream,
  serviceName,
  problem,
  formulaInstruction,
  unfence,
  saveRound,
  policy,
} from "./ai-client";
import { Input } from "./ui/input";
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
  insertCompletionText,
  type Completion,
  closeBrackets,
  closeBracketsKeymap,
} from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { formulaOffset } from "@luma/formula";
import { linter } from "@codemirror/lint";
import { initialFields, type Field, type Resource } from "@luma/contracts";
import {
  functions,
  displayFormula,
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
  const { confirm, dialog } = useConsent();
  const fields = table.fields ?? initialFields;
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
      ...available.map((f): Completion => ({
        label: refName(f),
        type: "variable",
        apply(view, c, from, to) {
          const end = view.state.sliceDoc(to, to + 1) === "}" ? to + 1 : to;
          view.dispatch(insertCompletionText(view.state, c.label, from, end));
        },
      })),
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
          const from = result.error ? formulaOffset(raw, fields, self) : 0;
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
          "&.cm-focused": { outline: "none" },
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
  const [question, ask] = useState(""),
    [progress, status] = useState(""),
    [busy, wait] = useState(false);
  const cancel = useRef<AbortController>();
  useEffect(() => () => cancel.current?.abort(), []);
  async function writeFormula() {
    wait(true);
    status("");
    const at = Date.now(),
      id = crypto.randomUUID();
    let answer = "";
    try {
      const service = await settings();
      if (
        !(await confirm(
          tr("发送问题和字段定义至") + " " + serviceName(service) + "?",
        ))
      )
        return;
      cancel.current = new AbortController();
      let error = "";
      try {
        await stream(
          service,
          JSON.stringify({
            question,
            fields: available.map(({ id, title, type }) => ({
              id,
              title,
              type,
            })),
          }),
          formulaInstruction,
          cancel.current.signal,
          (t) => (answer += t),
        );
        const raw = unfence(answer).replace(/^=/, "");
        const text = inspectFormula(raw, fields, self).error
          ? raw
          : displayFormula(raw, fields);
        if (inspectFormula(encodeFormula(text, fields), fields, self).error)
          throw Error();
        insert(text, true);
      } catch (e) {
        error = cancel.current.signal.aborted ? tr("已停止") : problem(e);
        status(error);
      }
      await saveRound({
        id,
        thread: id,
        at,
        duration: Date.now() - at,
        question,
        answer,
        intent: { id: table.id, mode: "formula" },
        sources: [{ id: table.id, title: table.title }],
        model: serviceName(service),
        status: cancel.current.signal.aborted
          ? "stopped"
          : error
            ? "error"
            : "done",
        tools: [
          {
            name: "preview_formula",
            status: cancel.current.signal.aborted
              ? "stopped"
              : error
                ? "error"
                : "done",
          },
        ],
        message: error,
      });
    } catch (e) {
      status(problem(e));
    } finally {
      wait(false);
    }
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
        className="studio formula-config sm:max-w-2xl max-h-[90dvh] overflow-auto grid-cols-[minmax(0,1fr)]"
        onKeyDown={(e) => e.stopPropagation()}
      >
        {dialog} <DialogTitle>{tr("编辑公式")}</DialogTitle>
        {policy() !== "read" && (
          <div className="flex gap-2">
            <Input
              placeholder={tr("描述你想计算的内容")}
              value={question}
              onChange={(e) => ask(e.target.value)}
            />
            <Button
              variant="outline"
              disabled={!busy && !question.trim()}
              onClick={() => (busy ? cancel.current?.abort() : writeFormula())}
            >
              {tr(busy ? "停止" : "用 AI 写公式")}
            </Button>
          </div>
        )}
        {progress && <small role="alert">{progress}</small>}
        <div
          ref={setHost}
          className="rounded-lg border border-border p-2 focus-within:border-ring"
        />
        {report.error && value && (
          <small role="alert">{formulaError(report.error)}</small>
        )}
        <div className="grid grid-cols-2 border border-border rounded-lg overflow-hidden">
          <div className="border-r border-border p-2 min-w-0">
            <small className="px-2 text-muted-foreground">{tr("字段")}</small>
            <div className="max-h-40 overflow-auto">
              {available.map((f) => (
                <Button
                  key={f.id}
                  size="xs"
                  variant="ghost"
                  className="w-full justify-start truncate"
                  onClick={() => insert(refName(f))}
                >
                  {f.title}
                </Button>
              ))}
            </div>
          </div>
          <div className="min-w-0 p-2">
            <small className="px-2 text-muted-foreground">{tr("函数")}</small>
            <div className="max-h-40 overflow-auto">
              {Object.entries(functions).map(([key, args]) => (
                <Button
                  className="w-full justify-start font-mono text-xs"
                  key={key}
                  variant="ghost"
                  size="sm"
                  onClick={() => insert(key + (args ? "(" : "()"))}
                >
                  <span className="truncate">
                    {key}({args})
                  </span>
                </Button>
              ))}
            </div>
          </div>
        </div>
        <div className="max-h-28 overflow-auto">
          <div className="min-w-0 flex items-center flex-wrap gap-x-4 rounded-lg bg-muted py-2 px-3">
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
              <div key={i} className="truncate max-w-40 text-xs py-1" title={v}>
                {i + 1} · {v || "—"}
              </div>
            ))}
          </div>
        </div>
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
