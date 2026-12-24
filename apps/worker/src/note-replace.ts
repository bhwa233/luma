import type { Block, NoteResource } from "@luma/contracts";
import type { Command } from "./operations";

type Request = Extract<
  Command,
  { action: "preview_note_replace" | "replace_note_text" }
>;

// A match may span consecutive runs with different marks, but never a block,
// hard break or embedded object. New text inherits the first run's marks.
export function replaceNoteText(note: NoteResource, q: Request) {
  if (note.pageStyle?.board) throw Error("board");
  const preview = q.action === "preview_note_replace";
  const offset = preview ? q.offset : 0,
    limit = preview ? q.limit : 0;
  const matches: {
    occurrence: number;
    path: number[];
    from: number;
    text: string;
  }[] = [];
  const pattern = new RegExp(
    q.query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
    q.caseSensitive ? "gu" : "giu",
  );
  let total = 0,
    changed = 0,
    growth = 0;
  function visit(node: Block, path: number[]): Block {
    if (!node.content?.length) return node;
    const content: Block[] = [];
    for (let i = 0; i < node.content.length;) {
      const first = node.content[i];
      if (first.type !== "text") {
        content.push(visit(first, [...path, i++]));
        continue;
      }
      const start = i;
      let text = "";
      while (node.content[i]?.type === "text")
        text += node.content[i++].text ?? "";
      let pos = 0,
        run = start,
        base = 0;
      function consume(end: number, keep: boolean) {
        while (pos < end && run < i) {
          const part = node.content![run],
            raw = part.text ?? "";
          const to = Math.min(end, base + raw.length);
          if (keep && to > pos)
            content.push({ ...part, text: raw.slice(pos - base, to - base) });
          pos = to;
          if (to === base + raw.length) {
            base = to;
            run++;
          }
        }
      }
      for (const m of text.matchAll(pattern)) {
        total++;
        if (q.occurrence !== undefined && q.occurrence !== total) continue;
        if (
          ++changed > 100000 ||
          (growth += Math.max(0, q.replacement.length - m[0].length)) > 1000000
        )
          throw Error("replace limit");
        if (changed > offset && matches.length < limit)
          matches.push({
            occurrence: total,
            path: [...path, start],
            from: m.index!,
            text: m[0],
          });
        consume(m.index!, true);
        if (q.replacement)
          content.push({ ...node.content[run], text: q.replacement });
        consume(m.index! + m[0].length, false);
      }
      consume(text.length, true);
    }
    return { ...node, content };
  }
  const doc = visit(note.doc, []);
  if (q.occurrence && !changed) throw Error("occurrence");
  if (preview)
    return {
      revision: note.revision,
      total,
      changed,
      matches,
      replacement: q.replacement,
    };
  if (!changed || note.pageStyle?.locked) throw Error("no editable match");
  note.doc = doc;
  return { total, changed };
}
