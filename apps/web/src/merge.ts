import { archiveDailyIdentity } from "@luma/contracts";
import {
  HOME_BOARD_ID,
  detailId,
  digest,
  initialFields,
  patches,
  type Resource,
  type Entry,
  type Block,
} from "@luma/contracts";
import type { Backup } from "@luma/repository";

// Preserve common history by hash. A diverged graph gets its own namespace
// so links inside a local copy never point into the unrelated remote graph.
export function mergeHistory(local: Backup, remote: Entry[]) {
  const hashes = new Set(remote.map((e) => e.hash));
  const heads = new Map(remote.map((e) => [e.resourceId, e]));
  const skipHome =
    heads.has(HOME_BOARD_ID) &&
    local.resources.some((r) => r.id === HOME_BOARD_ID && r.revision === 0);
  const missing = local.history.filter(
    (e) => !hashes.has(e.hash) && !(skipHome && e.resourceId === HOME_BOARD_ID),
  );
  const fork = missing.some((e) => {
    const head = heads.get(e.resourceId);
    return head && e.revision <= head.revision;
  });
  if (!fork) return { events: missing, marks: local.annotations };
  const namespace = digest(local.history.map((e) => e.hash));
  const copy = (id: string) => "copy-" + digest([namespace, id]).slice(0, 32);
  const ids = new Map(local.resources.map((r) => [r.id, copy(r.id)]));
  for (const r of local.resources)
    if (r.detailOf)
      ids.set(r.id, detailId(copy(r.detailOf.table), r.detailOf.row));
  const ref = (id: string) => ids.get(id) ?? id;
  function block(b: Block) {
    if (b.type === "resourceEmbed" && typeof b.attrs?.target === "string")
      b.attrs.target = ref(b.attrs.target);
    for (const mark of b.marks ?? [])
      if (mark.type === "noteLink" && typeof mark.attrs?.target === "string")
        mark.attrs.target = ref(mark.attrs.target);
    b.content?.forEach(block);
  }
  function remap(r: Resource) {
    r.id = ref(r.id);
    if (r.parent) r.parent = ref(r.parent);
    if (r.detailOf) r.detailOf.table = ref(r.detailOf.table);
    for (const flow of r.workflows ?? []) {
      flow.enabled = false;
      for (const def of [
        flow.live,
        flow.draft,
        ...(flow.history ?? []).map((h) => h.definition),
      ])
        for (const step of def?.actions ?? [])
          if (step.resource) step.resource = ref(step.resource);
    }
    if (r.kind === "shortcut") r.target = ref(r.target);
    if (r.kind === "note") {
      block(r.doc);
      if (r.noteRelations) r.noteRelations = r.noteRelations.map(ref);
      for (const s of r.pageStyle?.board?.sources ?? []) s.table = ref(s.table);
      for (const t of r.pageStyle?.board?.tiles ?? [])
        if (t.target) t.target = ref(t.target);
    }
    if (r.kind === "table" && r.mapOrigin)
      r.mapOrigin.note = ref(r.mapOrigin.note);
    if (r.kind === "table") {
      for (const t of r.recordTemplates ?? []) {
        delete t.schedule;
        t.sourceTable = ref(t.sourceTable);
        if (t.doc) block(t.doc);
        for (const [id, type] of Object.entries(t.types)) {
          if (type === "note" && t.cells[id]) t.cells[id] = ref(t.cells[id]);
        }
      }
      for (const f of r.fields ?? initialFields) {
        if (f.targetTable) f.targetTable = ref(f.targetTable);
        if (f.type === "note") {
          if (f.defaultValue) f.defaultValue = ref(f.defaultValue);
          for (const row of r.rows)
            if (row.cells[f.id]) row.cells[f.id] = ref(row.cells[f.id]);
        }
      }
    }
    return archiveDailyIdentity(r);
  }
  const prior = new Map<
    string,
    { original: Resource; value: Resource; head: Entry }
  >();
  const events = local.history
    .filter((e) => !skipHome || e.resourceId !== HOME_BOARD_ID)
    .map((e) => {
      const prev = prior.get(e.resourceId);
      const original =
        e.snapshot ??
        (patches.patch(prev!.original, structuredClone(e.delta)) as Resource);
      const value = remap(structuredClone(original));
      const { hash, ...data } = e;
      const next = {
        ...data,
        id: copy(e.id),
        resourceId: value.id,
        parent: prev?.head.hash ?? null,
        restoredFrom: e.restoredFrom ? copy(e.restoredFrom) : undefined,
        beforeHash: prev?.head.afterHash ?? "",
        afterHash: digest(value),
        snapshot: e.snapshot ? value : undefined,
        delta: prev ? patches.diff(prev.value, value) : undefined,
      };
      const head = { ...next, hash: digest(next) };
      prior.set(e.resourceId, { original, value, head });
      return head;
    });
  return {
    events,
    marks: local.annotations.map((m) => ({ ...m, id: copy(m.id) })),
  };
}
