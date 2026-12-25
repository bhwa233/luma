import { Transform } from "@tiptap/pm/transform";
import {
  cellText,
  cellWire,
  scalar,
  plainText,
  initialFields,
  definitionSchema,
  type Resource,
} from "@luma/contracts";
import { validateFlow, writable } from "@luma/automation";
import { getSchema } from "@tiptap/react";
import { MarkdownManager } from "@tiptap/markdown";
import { doc } from "./data";
import type { Block } from "@luma/contracts";
import { extensions } from "./data";
import { calculate, samples, inspectFormula, encodeFormula } from "./derived";
import {
  formulaInstruction,
  unfence,
  type Intent,
  type Round,
  type Proposal,
} from "./ai-client";
import { tr } from "./i18n";
function rowIds(intent: Intent, rows: { id: string }[]) {
  if (intent.mode === "fill" && intent.cells?.length)
    return intent.cells
      .filter((c) => intent.field && c.columns.includes(intent.field))
      .map((c) => c.row);
  return intent.rows ?? rows.map((row) => row.id);
}
export function source(r: Resource, intent: Intent, items: Resource[]) {
  const base = { id: r.id, title: r.title };
  if (r.kind === "note")
    return {
      ...base,
      text: intent.selection?.text ?? plainText(r.doc).slice(0, 18000),
    };
  if (r.kind !== "table") return base;
  const all = r.fields ?? initialFields;
  const byId = new Map(all.map((f) => [f.id, f]));
  const fields = intent.columns
    ? intent.columns.flatMap((id) => byId.get(id) ?? [])
    : all;
  const rows = new Map(calculate(r, items).map((row) => [row.id, row]));
  const order = rowIds(intent, r.rows);
  return {
    ...base,
    fields: fields.map(
      ({ id, title, type, formula, options, targetTable }) => ({
        id,
        title,
        type,
        formula,
        options,
        targetTable,
      }),
    ),
    view: intent.view,
    selectedCells: intent.cells?.length
      ? intent.cells.filter((c) => order.includes(c.row))
      : undefined,
    total:
      intent.mode === "fill"
        ? order.length
        : (intent.view?.total ?? order.length),
    rows: order.slice(0, 50).map((id) => ({
      id,
      values: fields.map((f) =>
        cellText(f, rows.get(id)?.cells[f.id] ?? "").slice(0, 300),
      ),
    })),
  };
}
export function instruction(i: Intent) {
  switch (i.mode) {
    case "formula":
      return formulaInstruction;
    case "workflow":
      return 'Only return JSON workflow draft {"name":"...","trigger":"manual"|"daily"|"create"|"change","watch":"fieldId","hour":9,"condition":"optional formula","actions":[{"kind":"set"|"notify"|"note","field":"fieldId","value":"literal string"}]}. Omit unused keys. Use field IDs. For HTTP or report workflows use trigger manual or daily (optional interval minutes) and exactly one action {"kind":"http","value":"summary instruction","external":{"connection":"provided connection id","inputs":[{"key":"allowed parameter name","field":"source field ID"}],"outputs":[{"path":"$.price","field":"writable field ID"}],"summary":{"path":"$.report","field":"note field ID","notify":true}}}. Only include summary for a report, path $ for PDF. Never supply URLs or headers.';
    case "fill":
      return (
        'Only return JSON array [{"row":"rowId","value":"string"}], one per provided row, for field ' +
        i.field
      );
    case "replace":
    case "title":
    case "append":
      return "Only output the requested final plain text, no introductory text or code fences.";
    default:
      return "Answer in Markdown. Cite only known sources as [title](#memo=id). For tables, focus on selectedCells when present. Match row and column IDs to rows and fields. Values are in fields order. Do not treat sampled rows as the complete view.";
  }
}
function plainDocument(block: Block): boolean {
  return (
    [
      "doc",
      "heading",
      "paragraph",
      "text",
      "hardBreak",
      "bulletList",
      "orderedList",
      "listItem",
    ].includes(block.type ?? "") &&
    !block.marks?.length &&
    (block.content?.every(plainDocument) ?? true)
  );
}
export function propose(
  r: Resource,
  i: Intent,
  answer: string,
  items: Resource[],
): Proposal[] | undefined {
  const after = unfence(answer);
  if (!after) throw Error();
  const one = (label: string, before = "", value = after) => [
    { label: tr(label), before, after: value },
  ];
  if (i.mode === "chat" || !i.mode) return;
  if (i.readonly) throw Error();
  if (i.mode === "title" && after.length <= 500 && !after.includes("\n"))
    return one("标题", r.title);
  if (i.mode === "workflow") {
    const d = definitionSchema.parse(JSON.parse(after));
    if (validateFlow(d, r, items)) throw Error();
    return one("工作流草稿", "", JSON.stringify(d, null, 2));
  }
  if (r.kind === "note") {
    if (
      i.mode === "replace" &&
      i.selection &&
      i.selection.revision === r.revision
    )
      return one("替换选区", i.selection.text);
    if (i.mode === "replace" && !i.selection) {
      const original = plainText(r.doc);
      if (
        original.length > 18000 ||
        !original.trim() ||
        !plainDocument(r.doc) ||
        r.pageStyle?.locked ||
        r.pageStyle?.board ||
        r.pageStyle?.noteMap
      )
        throw Error("rich");
      markdownBlocks(after);
      return one("改写全文", original);
    }
    if (i.mode === "append") return one("追加到笔记");
  }
  if (r.kind === "table") {
    const fields = r.fields ?? initialFields;
    if (i.mode === "formula") {
      const expr = encodeFormula(after.replace(/^=/, ""), fields);
      if (expr.length > 1024 || inspectFormula(expr, fields).error)
        throw Error();
      return one(
        tr("公式草稿") +
          " · " +
          samples({ ...r, fields }, items, expr).join(" / "),
        "",
        expr,
      );
    }
    if (i.mode === "fill") {
      const f = writable(r).find(
          (f) => f.id === i.field && f.type !== "button",
        ),
        values = JSON.parse(after);
      const allowed = new Set(rowIds(i, r.rows).slice(0, 50));
      if (!f || !Array.isArray(values) || !values.length || values.length > 50)
        throw Error();
      return values.map((v) => {
        const row = r.rows.find((row) => row.id === v.row);
        if (
          !row ||
          !allowed.delete(row.id) ||
          typeof v.value !== "string" ||
          v.value.length > 8192
        )
          throw Error();
        return {
          row: row.id,
          label: f.title + " · " + row.id.slice(0, 8),
          before: cellText(f, row.cells[f.id] ?? ""),
          after: scalar(f, v.value),
        };
      });
    }
  }
  throw Error();
}
export function apply(
  r: Resource,
  round: Round,
  parts: Proposal[],
  items: Resource[],
) {
  const next = structuredClone(r),
    i = round.intent,
    after = parts[0].after;
  if (i.mode === "title") next.title = after;
  else if (i.mode === "workflow") {
    const draft = definitionSchema.parse(JSON.parse(after));
    if (validateFlow(draft, r, items)) throw Error();
    (next.workflows ??= []).push({
      id: crypto.randomUUID(),
      version: 0,
      enabled: false,
      draft,
    });
  } else if (next.kind === "note" && i.mode === "append") {
    (next.doc.content ??= []).push(...markdownBlocks(after));
  } else if (next.kind === "note" && i.mode === "replace" && !i.selection) {
    if (plainText(next.doc) !== parts[0].before) throw Error();
    next.doc = doc(markdownBlocks(after));
  } else if (next.kind === "note" && i.mode === "replace" && i.selection) {
    const schema = getSchema(extensions),
      node = schema.nodeFromJSON(next.doc),
      { from, to, text } = i.selection;
    if (node.textBetween(from, to, "\n") !== text) throw Error();
    const replacement = schema.text(after, node.resolve(from).marks());
    const result = new Transform(node).replaceRangeWith(
      from,
      to,
      replacement,
    ).doc;
    result.check();
    next.doc = result.toJSON();
  } else if (next.kind === "table" && i.mode === "formula") {
    if (inspectFormula(after, next.fields ?? initialFields).error)
      throw Error();
    (next.formulaDrafts ??= []).push({
      id: crypto.randomUUID(),
      title: round.question.slice(0, 100),
      formula: after,
    });
  } else if (next.kind === "table" && i.mode === "fill") {
    const f = writable(next).find((f) => f.id === i.field)!;
    for (const part of parts)
      next.rows.find((row) => row.id === part.row)!.cells[f.id] = cellWire(
        f,
        scalar(f, part.after),
      );
  } else throw Error();
  return next;
}

export function markdownBlocks(text: string) {
  const parsed = new MarkdownManager({ extensions }).parse(text);
  function check(n: Block) {
    if (
      ["resourceEmbed", "noteWidget", "image", "placeMap"].includes(
        n.type ?? "",
      )
    )
      throw Error();
    n.content?.forEach(check);
  }
  check(parsed);
  getSchema(extensions).nodeFromJSON(parsed).check();
  return doc(parsed.content ?? []).content ?? [];
}
