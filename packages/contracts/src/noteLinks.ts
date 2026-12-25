import { z } from "zod";
import type { Block, Resource } from "./index";
import type { NoteResource } from "./document";
import { plainText } from "./document";
import { HOME_BOARD_ID } from "./homeId";
import { isMapId } from "./noteMap";
import {
  libraryPath,
  matchesNoteTag,
  noteLibrary,
  noteMeta,
} from "./noteLibrary";
import { normalizeSearch } from "./search";

const id = z
  .string()
  .regex(/^[\w-]{1,160}$/)
  .refine((v) => !["__proto__", "constructor", "prototype"].includes(v));
export const noteRelationsSchema = z
  .array(id)
  .max(500)
  .refine((ids) => new Set(ids).size === ids.length);
export const noteLinkSchema = z.strictObject({
  target: id,
  targetBlock: id.optional(),
});
export type NoteLink = z.infer<typeof noteLinkSchema>;
export type NoteEdge = {
  source: string;
  target: string;
  kind: "link" | "embed" | "manual";
  sourceBlock?: string;
  targetBlock?: string;
  text: string;
  context: string;
};
export type MentionPassage = {
  source: string;
  blockId?: string;
  text: string;
  unlinked: string;
};
export type NoteMention = {
  source: string;
  blockId?: string;
  text: string;
  matched: string;
};
export type NoteRelationshipSource = "all" | "body" | "manual";
export const relationSourceSchema = z.enum(["all", "body", "manual"]);

export const isOrdinaryNote = (r?: Resource): r is NoteResource =>
  !!r &&
  r.kind === "note" &&
  !r.detailOf &&
  !r.deleted &&
  !r.purged &&
  r.id !== HOME_BOARD_ID &&
  !isMapId(r.id);

export function visibleNoteIds(items: Resource[]) {
  const byId = new Map(items.map((r) => [r.id, r]));
  const resolved = new Map<string, boolean>();
  function visible(r: Resource) {
    let current: Resource | undefined = r;
    const path: Resource[] = [];
    const seen = new Set<string>();
    let ok = false;
    while (current) {
      if (resolved.has(current.id)) {
        ok = resolved.get(current.id)!;
        break;
      }
      if (current.deleted || current.purged || seen.has(current.id)) break;
      seen.add(current.id);
      path.push(current);
      if (!current.parent) {
        ok = true;
        break;
      }
      current = byId.get(current.parent);
    }
    path.forEach((x) => resolved.set(x.id, ok));
    return ok;
  }
  return new Set(
    items.filter((r) => isOrdinaryNote(r) && visible(r)).map((r) => r.id),
  );
}

export function findNoteBlock(note: NoteResource, blockId: string) {
  const stack = [...(note.doc.content ?? [])].reverse();
  for (let b = stack.pop(); b; b = stack.pop()) {
    if (b.type !== "text" && b.attrs?.block_id === blockId) return b;
    if (b.content) stack.push(...b.content.slice().reverse());
  }
}

const textBlock = (b: Block) =>
  ["paragraph", "heading", "detailsSummary"].includes(b.type ?? "");
const excerpt = (v: string, limit = 300) =>
  v.replace(/\s+/g, " ").trim().slice(0, limit);

/** Derived document index; source IDs and user-authored text remain authoritative. */
export function noteLinkParts(note: NoteResource): {
  edges: NoteEdge[];
  passages: MentionPassage[];
} {
  const edges: NoteEdge[] = [],
    passages: MentionPassage[] = [];
  const seen = new Set<string>();
  function add(
    target: unknown,
    kind: NoteEdge["kind"],
    sourceBlock: string | undefined,
    targetBlock: unknown,
    text: string,
    context: string,
  ) {
    const parsed = noteLinkSchema.safeParse({
      target,
      ...(targetBlock ? { targetBlock } : {}),
    });
    if (!parsed.success) return;
    const key = JSON.stringify([kind, sourceBlock, target, targetBlock]);
    if (seen.has(key)) return;
    seen.add(key);
    edges.push({
      source: note.id,
      ...parsed.data,
      sourceBlock,
      kind,
      text: excerpt(text),
      context: excerpt(context),
    });
  }
  function visit(b: Block, ancestor?: string) {
    const blockId =
      typeof b.attrs?.block_id === "string" ? b.attrs.block_id : ancestor;
    if (b.type === "resourceEmbed") {
      add(
        b.attrs?.target,
        "embed",
        blockId,
        b.attrs?.sourceBlock,
        String(b.attrs?.title ?? ""),
        String(b.attrs?.title ?? ""),
      );
      return;
    }
    if (b.type === "codeBlock") return;
    if (textBlock(b)) {
      const text = plainText(b);
      let unlinked = "";
      function inline(n: Block) {
        if (n.type === "hardBreak") unlinked += "\n";
        if (n.text !== undefined) {
          let linked = false;
          for (const m of n.marks ?? []) {
            if (m.type === "noteLink") {
              linked = true;
              add(
                m.attrs?.target,
                "link",
                blockId,
                m.attrs?.targetBlock,
                n.text,
                text,
              );
            }
          }
          // Separate text around hyperlinks so a mention can't span linked text.
          unlinked +=
            linked ||
            n.marks?.some((m) => m.type === "link" || m.type === "code")
              ? "\u0000"
              : n.text;
        }
        n.content?.forEach(inline);
      }
      (b.content ?? []).forEach(inline);
      if (text.trim() && unlinked.trim())
        passages.push({
          source: note.id,
          blockId,
          text,
          unlinked: normalizeSearch(unlinked),
        });
      return;
    }
    b.content?.forEach((n) => visit(n, blockId));
  }
  visit(note.doc);
  for (const target of note.noteRelations ?? [])
    add(target, "manual", undefined, undefined, "", "");
  return { edges, passages };
}

/** Cache immutable note resources (including the relation list) in the browser.
 * SQL maintains an equivalent per-resource derived projection on the server. */
const cache = new WeakMap<NoteResource, ReturnType<typeof noteLinkParts>>();
export function cachedNoteLinkParts(note: NoteResource) {
  let parts = cache.get(note);
  if (!parts) {
    parts = noteLinkParts(note);
    cache.set(note, parts);
  }
  return parts;
}
export function noteTargets(
  items: Resource[],
  query: string,
  exclude?: string,
  limit = 30,
) {
  const visible = visibleNoteIds(items),
    byId = new Map(items.map((r) => [r.id, r]));
  const q = normalizeSearch(query.trim());
  return items
    .flatMap((r) => {
      if (!isOrdinaryNote(r) || !visible.has(r.id) || r.id === exclude)
        return [];
      const path = libraryPath(r, byId),
        title = normalizeSearch(r.title);
      const alias = noteMeta(r).aliases?.find(
        (a) => q && normalizeSearch(a).includes(q),
      );
      const score = !q
        ? 3
        : title === q
          ? 0
          : title.startsWith(q)
            ? 1
            : title.includes(q)
              ? 2
              : alias
                ? 3
                : normalizeSearch(path + " / " + r.title).includes(q)
                  ? 4
                  : 99;
      return score === 99 ? [] : [{ note: r, path, alias, score }];
    })
    .sort(
      (a, b) =>
        a.score - b.score ||
        a.note.title.localeCompare(b.note.title) ||
        a.path.localeCompare(b.path) ||
        a.note.id.localeCompare(b.note.id),
    )
    .slice(0, limit);
}

export function noteBlockTargets(note: NoteResource, query = "", limit = 30) {
  const blocks: { id: string; title: string }[] = [];
  function visit(b: Block) {
    if (textBlock(b) && typeof b.attrs?.block_id === "string") {
      const title = excerpt(plainText(b), 140);
      if (
        title &&
        normalizeSearch(title).includes(normalizeSearch(query.trim()))
      )
        blocks.push({ id: b.attrs.block_id, title });
    } else if (b.type !== "codeBlock") b.content?.forEach(visit);
  }
  visit(note.doc);
  return blocks.slice(0, limit);
}

export function noteMentionTerms(note: Resource) {
  return [
    ...new Set(
      [note.title, ...(noteMeta(note).aliases ?? [])]
        .map((x) => x.trim())
        .filter((x) => Array.from(x).length >= 2),
    ),
  ]
    .sort((a, b) => b.length - a.length)
    .slice(0, 51);
}
export function noteMention(
  passage: MentionPassage,
  terms: string[],
): NoteMention | undefined {
  for (const term of terms) {
    const normalized = normalizeSearch(term);
    const at = passage.unlinked.indexOf(normalized);
    if (at < 0) continue;
    const source = normalizeSearch(passage.text);
    const start = Math.max(0, source.indexOf(normalized) - 70);
    return {
      source: passage.source,
      blockId: passage.blockId,
      text: excerpt(passage.text.slice(start, start + 300)),
      matched: term,
    };
  }
}
export function noteConnections(items: Resource[], id: string) {
  const visible = visibleNoteIds(items),
    byId = new Map(items.map((r) => [r.id, r])),
    note = byId.get(id);
  const outgoing: NoteEdge[] = [],
    incoming: NoteEdge[] = [],
    mentions: NoteMention[] = [];
  if (!isOrdinaryNote(note) || !visible.has(id))
    return { outgoing, incoming, mentions };
  const terms = noteMentionTerms(note);
  for (const r of items) {
    if (!isOrdinaryNote(r) || !visible.has(r.id)) continue;
    const { edges, passages } = cachedNoteLinkParts(r);
    for (const edge of edges) {
      if (
        edge.source === id &&
        (edge.kind !== "embed" ||
          byId.get(edge.target)?.kind === "note" ||
          !byId.has(edge.target))
      )
        outgoing.push(edge); // keep unavailable targets for restoration
      if (edge.target === id && edge.source !== id) incoming.push(edge);
    }
    if (r.id !== id && mentions.length < 200) {
      for (const passage of passages) {
        const found = noteMention(passage, terms);
        if (found) mentions.push(found);
        if (mentions.length >= 200) break;
      }
    }
  }
  return { outgoing, incoming, mentions };
}

/** Manual edges are authored data (not canvas layout or folder parent). */
export function setNoteRelation(
  source: Resource,
  target: Resource | undefined,
  targetId: string,
  linked: boolean,
) {
  if (
    !isOrdinaryNote(source) ||
    source.pageStyle?.locked ||
    source.id === targetId
  )
    throw Error("note relation");
  if (linked && (!isOrdinaryNote(target) || target.id !== targetId))
    throw Error("note relation target");
  const ids = new Set(source.noteRelations ?? []);
  if (linked) ids.add(targetId);
  else ids.delete(targetId);
  return { ...source, noteRelations: noteRelationsSchema.parse([...ids]) };
}
export function insertNoteLink(
  source: Resource,
  target: Resource | undefined,
  link: NoteLink,
  label?: string,
  sourceBlock?: string,
) {
  if (
    !isOrdinaryNote(source) ||
    !isOrdinaryNote(target) ||
    source.pageStyle?.locked ||
    target.id !== link.target ||
    (link.targetBlock && !findNoteBlock(target, link.targetBlock))
  )
    throw Error("note link");
  const parsed = noteLinkSchema.parse(link);
  const text = (label?.trim() || target.title || target.id).slice(0, 500);
  const mark = { type: "noteLink", attrs: parsed };
  const content: Block = { type: "text", text, marks: [mark] };
  const next = structuredClone(source);
  if (sourceBlock) {
    const b = findNoteBlock(next, sourceBlock);
    if (!b || !textBlock(b)) throw Error("note link block");
    b.content = [
      ...(b.content ?? []),
      ...(plainText(b) ? [{ type: "text", text: " " }] : []),
      content,
    ];
  } else {
    sourceBlock = crypto.randomUUID();
    (next.doc.content ??= []).push({
      type: "paragraph",
      attrs: { block_id: sourceBlock },
      content: [content],
    });
  }
  return { note: next, sourceBlock };
}

/** Note Base relationship scope: direct incoming or outgoing document/manual
 * relations between ordinary visible notes. Stable IDs survive rename/move. */
export function relatedNoteIds(
  items: Resource[],
  center: string,
  incident?: NoteEdge[],
) {
  const visible = visibleNoteIds(items);
  const result = new Set<string>();
  if (!visible.has(center)) return result;
  const edges =
    incident ??
    items.flatMap((r) =>
      isOrdinaryNote(r) && visible.has(r.id)
        ? cachedNoteLinkParts(r).edges
        : [],
    );
  for (const e of edges) {
    const id =
      e.source === center
        ? e.target
        : e.target === center
          ? e.source
          : undefined;
    if (id && id !== center && visible.has(id)) result.add(id);
  }
  return result;
}
/** Local BFS with an incident-edge provider: browser uses cached edges; the
 * Durable Object uses indexed source/target lookups. Both follow stable order. */
export function relationshipGraphFromNeighbors(
  items: Resource[],
  center: string,
  neighbors: (id: string) => NoteEdge[],
  hops: 1 | 2 = 1,
  source: NoteRelationshipSource = "all",
  tagId?: string,
  limit = 80,
) {
  const visible = visibleNoteIds(items),
    byId = new Map(items.map((r) => [r.id, r])),
    config = noteLibrary(items);
  const matches = (id: string) => {
    const r = byId.get(id);
    return (
      visible.has(id) &&
      !!r &&
      (!tagId || id === center || matchesNoteTag(r, config, tagId))
    );
  };
  if (!matches(center))
    return {
      nodes: [] as { id: string; title: string; path: string; depth: number }[],
      edges: [] as NoteEdge[],
      truncated: false,
    };
  const key = (e: NoteEdge) =>
    JSON.stringify([
      e.source,
      e.target,
      e.kind === "manual" ? "manual" : "body",
    ]);
  const compare = (a: NoteEdge, b: NoteEdge) =>
    key(a).localeCompare(key(b)) ||
    a.kind.localeCompare(b.kind) ||
    (a.sourceBlock ?? "").localeCompare(b.sourceBlock ?? "") ||
    (a.targetBlock ?? "").localeCompare(b.targetBlock ?? "");
  const cache = new Map<string, NoteEdge[]>();
  const adjacent = (id: string) => {
    const remembered = cache.get(id);
    if (remembered) return remembered;
    const unique = new Set<string>();
    const edges = neighbors(id)
      .filter(
        (e) =>
          (e.source === id || e.target === id) &&
          e.source !== e.target &&
          matches(e.source) &&
          matches(e.target) &&
          (source === "all" || (source === "manual") === (e.kind === "manual")),
      )
      .sort(compare)
      .filter((e) => {
        const k = key(e);
        if (unique.has(k)) return false;
        unique.add(k);
        return true;
      });
    cache.set(id, edges);
    return edges;
  };
  const seen = new Map([[center, 0]]);
  let frontier = [center],
    truncated = false;
  for (let depth = 1; depth <= hops; depth++) {
    const next: string[] = [];
    for (const id of frontier) {
      for (const e of adjacent(id)) {
        const other = e.source === id ? e.target : e.source;
        if (seen.has(other)) continue;
        if (seen.size >= limit) {
          truncated = true;
          continue;
        }
        seen.set(other, depth);
        next.push(other);
      }
    }
    frontier = next;
  }
  const unique = new Set<string>();
  const included = [...seen.keys()]
    .flatMap(adjacent)
    .filter((e) => seen.has(e.source) && seen.has(e.target))
    .sort(compare)
    .filter((e) => {
      const k = key(e);
      if (unique.has(k)) return false;
      unique.add(k);
      return true;
    });
  if (included.length > 200) truncated = true;
  return {
    nodes: [...seen].map(([id, depth]) => ({
      id,
      depth,
      title: byId.get(id)!.title,
      path: libraryPath(byId.get(id)!, byId),
    })),
    edges: included.slice(0, 200),
    truncated,
  };
}
export function relationshipGraph(
  items: Resource[],
  center: string,
  edges: NoteEdge[],
  hops: 1 | 2 = 1,
  source: NoteRelationshipSource = "all",
  tagId?: string,
  limit = 80,
) {
  const index = new Map<string, NoteEdge[]>();
  for (const edge of edges) {
    for (const id of new Set([edge.source, edge.target])) {
      const list = index.get(id) ?? [];
      list.push(edge);
      index.set(id, list);
    }
  }
  return relationshipGraphFromNeighbors(
    items,
    center,
    (id) => index.get(id) ?? [],
    hops,
    source,
    tagId,
    limit,
  );
}
