import {
  cellText,
  initialFields,
  primaryField,
  noteMeta,
  type Resource,
  type Block,
  type AssistantStep,
} from "@luma/contracts";
import type { Round } from "./ai-client";
import { api } from "./sync";
type Plan = NonNullable<Round["plan"]>;
export function conversation(messages: Round[]) {
  let left = 6500;
  const entries: unknown[] = [];
  for (const m of messages.slice().reverse()) {
    if (m.status !== "done" || left < 150 || (m.plan && !m.plan.state))
      continue;
    const outcome = m.plan
      ? (m.plan.state ?? "pending")
      : m.proposals?.some((p) => p.state === "applied")
        ? "applied"
        : m.proposals
          ? "pending"
          : "answer";
    const entry = {
      question: m.question.slice(0, 400),
      outcome,
      results: m.plan?.receipts?.map(({ id, revision }) => ({ id, revision })),
      answer: m.answer.slice(
        0,
        Math.min(left, entries.length < 3 ? 1000 : 220),
      ),
      changes: m.plan?.steps
        .slice(0, 6)
        .map(({ op, target }) => ({ op, target })),
    };
    left -= JSON.stringify(entry).length;
    entries.unshift(entry);
  }
  return entries;
}
function hasReference(n: Block, id: string): boolean {
  return (
    n.attrs?.target === id ||
    !!n.marks?.some((m) => m.attrs?.target === id || String(m.attrs?.href).includes(id)) ||
    !!n.content?.some((b) => hasReference(b, id))
  );
}
export function inspection(note: Resource, items: Resource[]) {
  if (note.kind !== "note" || note.detailOf || note.pageStyle?.locked)
    throw Error("请先选择可编辑的资源");
  const content = note.doc.content ?? [];
  const other =
    content.some(
      (n) =>
        (n.type !== "resourceEmbed" &&
          (n.type !== "paragraph" || n.content?.length)) ||
        (n.type === "resourceEmbed" &&
          !!(n.attrs?.record || n.attrs?.asset || n.attrs?.sourceBlock)),
    ) || content.filter((n) => n.type === "resourceEmbed").length !== 1;
  const linked = items.some(
    (x) =>
      !x.deleted &&
      x.id !== note.id &&
      (x.parent === note.id ||
        (x.kind === "note" && (hasReference(x.doc,note.id)||x.noteRelations?.includes(note.id)||Object.values(noteMeta(x).properties??{}).some(v=>v===note.id))) ||
        (x.kind === "shortcut" && x.target === note.id) ||
        (x.kind === "table" &&
          x.rows.some((row) => Object.values(row.cells).includes(note.id)))),
  );
  return (
    other ||
    linked ||
    !!note.workflows?.length ||
    !!note.reminders?.length ||
    !!note.pageStyle?.board ||
    !!note.noteLibraryConfig ||
    !!note.dailyDate ||
    !!note.dailyConfig ||
    !!note.noteRelations?.length ||
    !!note.webClips?.length ||
    !!noteMeta(note).tagIds?.length ||
    !!noteMeta(note).aliases?.length ||
    !!Object.keys(noteMeta(note).properties ?? {}).length
  );
}
export function promotion(
  note: Resource,
  table: Resource,
  items: Resource[],
  keep = inspection(note, items),
): Plan {
  const steps: AssistantStep[] = [
    { op: "rename", target: table.id, text: note.title },
  ];
  if (!keep) steps.push({ op: "trash", target: note.id });
  return {
    steps,
    versions: { [note.id]: note.revision, [table.id]: table.revision },
    conversion: { note: note.id, table: table.id, keep },
  };
}
export function promote(plan: Plan, items: Resource[]) {
  const c = plan.conversion!;
  const note = items.find((r) => r.id === c.note),
    table = items.find((r) => r.id === c.table);
  if (
    note?.kind !== "note" ||
    table?.kind !== "table" ||
    note.deleted ||
    table.deleted ||
    note.revision !== plan.versions[note.id] ||
    table.revision !== plan.versions[table.id] ||
    !hasReference(note.doc, table.id) ||
    !note.title ||
    table.workflows?.some((w) => w.enabled)
  )
    throw Error("内容已变更");
  if (inspection(note, items) && !c.keep)
    throw Error("原笔记含其他内容或引用，请保留原笔记");
  const next: Resource[] = [];
  const labels = [
    "独立多维表格 · " +
      note.title +
      "\n" +
      table.title +
      " → " +
      note.title +
      "\n保留原表全部 " +
      table.rows.length +
      " 条记录、字段和视图" +
      (table.parent !== note.parent ? "，移动至笔记所在目录" : ""),
  ];
  if (table.title !== note.title || table.parent !== note.parent)
    next.push({ ...table, title: note.title, parent: note.parent });
  if (!c.keep) {
    next.push({ ...note, deleted: true });
    labels.push("移到回收站 · " + note.title);
  } else labels[0] += "\n保留原笔记";
  return { next, labels, row: undefined };
}
export function duplicates(plan: Plan, items: Resource[]) {
  const conflicts = new Map<number, string[]>();
  const seen = new Set<string>();
  plan.steps.forEach((s, j) => {
    if (s.op !== "insert") return;
    const table = items.find((t) => t.id === s.target);
    if (table?.kind !== "table") return;
    const fields = table.fields ?? initialFields;
    const norm = (x: string) =>
      x.trim().normalize("NFKC").toLowerCase().replace(/\/$/, "");
    const matches = new Set<string>();
    for (const value of s.values ?? []) {
      const f = fields.find(
        (f) => f.id === value.field || f.title === value.field,
      );
      if (
        !f ||
        (f.id !== primaryField(table).id && f.type !== "url") ||
        !norm(value.value)
      )
        continue;
      const key = JSON.stringify([table.id, f.id, norm(value.value)]);
      if (seen.has(key)) matches.add("");
      seen.add(key);
      for (const row of table.rows)
        if (norm(cellText(f, row.cells[f.id] ?? "")) === norm(value.value))
          matches.add(row.id);
    }
    if (matches.size && !plan.duplicatesAllowed?.includes(j))
      conflicts.set(j, [...matches]);
  });
  return conflicts;
}
export async function waitForPlan(id: string, signal: AbortSignal) {
  for (let i = 0; i < 120; i++) {
    signal.throwIfAborted();
    const result = await api<{
      status: string;
      output?: { answer?: string; error?: string };
    }>("ai/plan", "POST", { id, action: "status" });
    if (result.status === "complete" && result.output?.answer)
      return result.output.answer;
    if (["complete", "errored", "terminated"].includes(result.status))
      throw Error(result.output?.error ?? "model");
    await new Promise((resolve) => setTimeout(resolve, 1200));
  }
  throw Error("interrupted");
}
