import {
  isOrdinaryNote,
  libraryPath,
  noteLinkParts,
  noteMention,
  noteMentionTerms,
  relationshipGraphFromNeighbors,
  visibleNoteIds,
  normalizeSearch,
  type Resource,
  type NoteEdge,
  type MentionPassage,
  type NoteRelationshipSource,
} from "@luma/contracts";

/** Account-private derived index on the workspace Durable Object, not D1.
 * Source documents/relations and their revision history stay authoritative. */
export class NoteLinkIndex {
  constructor(private sql: SqlStorage) {
    sql.exec(`
      CREATE TABLE IF NOT EXISTS note_link_index_state(id INTEGER PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS note_link_edges(source TEXT NOT NULL,target TEXT NOT NULL,body TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS note_link_source ON note_link_edges(source);
      CREATE INDEX IF NOT EXISTS note_link_target ON note_link_edges(target);
      CREATE TABLE IF NOT EXISTS note_link_passages(source TEXT NOT NULL,unlinked TEXT NOT NULL,body TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS note_link_passage_source ON note_link_passages(source);
    `);
  }
  ready() {
    return !!this.sql
      .exec("SELECT 1 FROM note_link_index_state WHERE id=1")
      .toArray().length;
  }
  backfill(items: Resource[]) {
    if (this.ready()) return;
    this.sql.exec("DELETE FROM note_link_edges");
    this.sql.exec("DELETE FROM note_link_passages");
    for (const item of items) this.store(item);
    this.sql.exec("INSERT INTO note_link_index_state VALUES(1)");
  }
  store(item: Resource) {
    this.sql.exec("DELETE FROM note_link_edges WHERE source=?", item.id);
    this.sql.exec("DELETE FROM note_link_passages WHERE source=?", item.id);
    if (!isOrdinaryNote(item)) return;
    const { edges, passages } = noteLinkParts(item);
    for (const edge of edges)
      this.sql.exec(
        "INSERT INTO note_link_edges VALUES(?,?,?)",
        item.id,
        edge.target,
        JSON.stringify(edge),
      );
    for (const p of passages) {
      // Keep matched text, but bound one row to a readable passage size.
      // Break very long paragraphs into windows so ordinary terms remain searchable.
      const window = 16000;
      for (let i = 0; i < p.unlinked.length; i += window - 512) {
        const unlinked = p.unlinked
          .slice(i, i + window)
          .replaceAll("\u0000", "\ufffc");
        const text =
          p.text.length > window ? p.text.slice(i, i + window) : p.text;
        this.sql.exec(
          "INSERT INTO note_link_passages VALUES(?,?,?)",
          item.id,
          unlinked,
          JSON.stringify({ ...p, text, unlinked }),
        );
        if (i + window >= p.unlinked.length) break;
      }
    }
  }
  edges(id: string, direction: "outgoing" | "incoming"): NoteEdge[] {
    return this.sql
      .exec<{ body: string }>(
        direction === "outgoing"
          ? "SELECT body FROM note_link_edges WHERE source=? ORDER BY rowid"
          : "SELECT body FROM note_link_edges WHERE target=? ORDER BY source,rowid",
        id,
      )
      .toArray()
      .map((row) => JSON.parse(row.body));
  }
  query(
    items: Resource[],
    id: string,
    direction: "outgoing" | "incoming" | "mentions",
    offset: number,
    limit: number,
  ) {
    const byId = new Map(items.map((r) => [r.id, r])),
      visible = visibleNoteIds(items),
      note = byId.get(id);
    if (!isOrdinaryNote(note) || !visible.has(id)) return undefined;
    const info = (id: string) =>
      visible.has(id)
        ? { title: byId.get(id)!.title, path: libraryPath(byId.get(id)!, byId) }
        : undefined;
    if (direction !== "mentions") {
      const rows = this.edges(id, direction)
        .filter(
          (r) =>
            visible.has(r.source) &&
            (direction === "outgoing" || r.source !== id) &&
            (r.kind !== "embed" ||
              byId.get(r.target)?.kind === "note" ||
              !byId.has(r.target)),
        )
        .map((r) => ({
          ...r,
          sourceNote: info(r.source),
          targetNote: info(r.target),
        }));
      return {
        revision: note.revision,
        total: rows.length,
        rows: rows.slice(offset, offset + limit),
      };
    }
    const terms = noteMentionTerms(note);
    if (!terms.length) return { revision: note.revision, total: 0, rows: [] };
    // An explicit mention query scans only normalized passage summaries with an SQL
    // substring match. Do not export or fetch every full note; deleted ancestors
    // are filtered against the lightweight catalog before returning any content.
    const matches = this.sql.exec<{ body: string }>(
      "SELECT body FROM note_link_passages WHERE source<>? AND (" +
        terms.map(() => "instr(unlinked,?)>0").join(" OR ") +
        ") ORDER BY source,rowid",
      id,
      ...terms.map(normalizeSearch),
    );
    const rows: Array<
      ReturnType<typeof noteMention> & { sourceNote: ReturnType<typeof info> }
    > = [];
    const unique = new Set<string>();
    for (const row of matches) {
      const p = JSON.parse(row.body) as MentionPassage;
      if (!visible.has(p.source)) continue;
      const hit = noteMention(p, terms);
      if (!hit) continue;
      const key = JSON.stringify([hit.source, hit.blockId ?? hit.text]);
      if (unique.has(key)) continue;
      unique.add(key);
      rows.push({ ...hit, sourceNote: info(hit.source) });
      if (rows.length >= 2000) break;
    }
    return {
      revision: note.revision,
      total: rows.length,
      truncated: rows.length >= 2000,
      rows: rows.slice(offset, offset + limit),
    };
  }
  graph(
    items: Resource[],
    id: string,
    hops: 1 | 2,
    source: NoteRelationshipSource,
    tagId?: string,
  ) {
    if (!visibleNoteIds(items).has(id)) return undefined;
    return relationshipGraphFromNeighbors(
      items,
      id,
      (current) => [
        ...this.edges(current, "outgoing"),
        ...this.edges(current, "incoming"),
      ],
      hops,
      source,
      tagId,
      80,
    );
  }
}
