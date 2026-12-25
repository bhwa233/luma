import type { Block, Resource, Field } from "./index";
import { plainText } from "./document";
import { cellText, initialFields } from "./cells";
import { inferField } from "./inferField";

export type PageAction = "format" | "tasks" | "table" | "note";
const prefix = /^\s*(?:[-*+]\s+|\d+[.、)]\s*)?\[([ xX])\]\s*/;
function marker(node: Block) {
  const first = node.content?.[0];
  return first?.text?.match(prefix);
}
function checklist(block: Block, force: boolean): Block {
  const list = ["orderedList", "bulletList"].includes(block.type ?? "");
  const entries = list
    ? (block.content ?? [])
    : [{ type: "listItem", content: [block] }];
  const paragraphs = entries.map((item) => item.content?.[0]);
  if (
    !paragraphs.every((p) => p?.type === "paragraph") ||
    (!force && !paragraphs.some((p) => marker(p!)))
  )
    return block;
  return {
    type: "taskList",
    attrs: list ? block.attrs : { block_id: crypto.randomUUID() },
    content: entries.map((item) => {
      const p = item.content![0],
        m = marker(p);
      if (m) {
        const first = p.content![0];
        first.text = first.text!.slice(m[0].length);
        if (!first.text) p.content!.shift();
      }
      return {
        ...item,
        type: "taskItem",
        attrs: {
          ...item.attrs,
          block_id: item.attrs?.block_id ?? crypto.randomUUID(),
          checked: m?.[1].toLowerCase() === "x",
        },
      };
    }),
  };
}
function lines(doc: Block) {
  const out: { text: string; checked?: boolean }[] = [];
  function visit(b: Block, checked?: boolean) {
    if (b.type === "taskItem") checked = !!b.attrs?.checked;
    if (b.type === "paragraph" || b.type === "heading") {
      for (const text of plainText(b).split("\n")) {
        const m = text.match(prefix),
          value = text.replace(prefix, "").trim();
        if (value)
          out.push({
            text: value,
            checked: m ? m[1].toLowerCase() === "x" : checked,
          });
      }
    } else b.content?.forEach((x) => visit(x, checked));
  }
  visit(doc);
  return out;
}
export function transformPage(
  source: Resource,
  action: PageAction,
  id: string,
) {
  if (
    source.deleted ||
    (source.kind === "note" &&
      (source.pageStyle?.locked ||
        source.detailOf ||
        source.pageStyle?.board ||
        source.pageStyle?.noteMap))
  )
    throw Error("transform");
  const base = { id, parent: source.parent, title: source.title, revision: 0 };
  if (action === "note" && source.kind === "table") {
    const fields = source.fields ?? initialFields;
    const text = source.rows.map((row) =>
      fields
        .map((f) => f.title + "：" + cellText(f, row.cells[f.id] ?? ""))
        .join("  ·  "),
    );
    if (!text.length) throw Error("transform");
    const next: Resource = {
      ...base,
      kind: "note",
      doc: {
        type: "doc",
        content: text.map((text) => ({
          type: "paragraph",
          attrs: { block_id: crypto.randomUUID() },
          content: [{ type: "text", text }],
        })),
      },
    };
    return {
      next,
      labels: [
        "创建笔记 · " +
          source.title +
          "（保留原表，包含全部字段及 " +
          text.length +
          " 条记录）\n" +
          text.join("\n"),
      ],
    };
  }
  if (source.kind !== "note") throw Error("transform");
  if (action === "table") {
    const values = lines(source.doc);
    if (!values.length) throw Error("transform");
    const split = values.map((x) =>
      x.text
        .replace(/^\||\|$/g, "")
        .split(/\t|\|/)
        .map((v) => v.trim()),
    );
    const names = split[0];
    const columns =
      names.length > 1 &&
      names.length <= 100 &&
      names.every(Boolean) &&
      new Set(names).size === names.length &&
      split.length > 1 &&
      split.every((r) => r.length === names.length);
    const data = columns
      ? split.slice(1).filter((r) => !r.every((v) => /^:?-+:?$/.test(v)))
      : values.map((x) => [x.text, x.checked ? "1" : ""]);
    if (!data.length) throw Error("transform");
    const fields: Field[] = columns
      ? names.map((title, i) =>
          inferField(
            title,
            data.map((r) => r[i]),
            "col" + i,
          ),
        )
      : [
          { id: "name", title: "事项", type: "text" },
          { id: "done", title: "已完成", type: "check" },
        ];
    const next: Resource = {
      ...base,
      kind: "table",
      fields,
      rows: data.map((r, i) => ({
        id: id + "-" + i,
        cells: Object.fromEntries(fields.map((f, i) => [f.id, r[i]])),
      })),
    };
    return {
      next,
      labels: [
        "创建独立多维表格 · " +
          source.title +
          "（保留原笔记）\n" +
          fields.map((f) => f.title).join(" | ") +
          "\n" +
          data
            .map((r) => (columns ? r.join(" | ") : (r[1] ? "☑ " : "☐ ") + r[0]))
            .join("\n"),
      ],
    };
  }
  if (action !== "tasks" && action !== "format") throw Error("transform");
  const next = structuredClone(source);
  const tasks = action === "tasks" || /待办|任务|todo/i.test(source.title);
  const blocks = next.doc.content ?? [];
  next.doc.content = blocks.map((b) => {
    if (
      b.type === "paragraph" &&
      b.content?.length === 1 &&
      b.content[0].text
    ) {
      const t = b.content[0].text.trim();
      if (t) b.content[0].text = t;
    }
    return checklist(b, tasks && !!plainText(b).trim());
  });
  if (JSON.stringify(next.doc) === JSON.stringify(source.doc))
    throw Error("unchanged");
  return {
    next,
    labels: [
      "整理笔记格式 · " +
        source.title +
        "\n" +
        plainText(source.doc) +
        "\n→\n" +
        lines(next.doc)
          .map(
            (x) =>
              (x.checked === undefined ? "" : x.checked ? "☑ " : "☐ ") + x.text,
          )
          .join("\n"),
    ],
  };
}
