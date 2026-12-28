import { pageIcon } from "./pageIcon";
import { container } from "./pages";
import type { Resource } from "./index";

export type ResourcePatch =
  | { favorite: boolean }
  | { icons: { id: string; icon: string }[] }
  | { parent: string | null }
  | { deleted: boolean }
  | { reorder: true }
  | { readThrough: number }
  | { undoImport: string }
  | { purge: true };

export function purgeTargets(items: Resource[], all: Resource[]) {
  const ids = new Set(items.map((p) => p.id));
  let previous = 0;
  while (ids.size !== previous) {
    previous = ids.size;
    for (const p of all)
      if (
        !p.purged &&
        ((p.parent && ids.has(p.parent)) ||
          (p.detailOf && ids.has(p.detailOf.table)))
      )
        ids.add(p.id);
  }
  return all.filter((p) => ids.has(p.id) && !p.purged);
}
export function tombstone(p: Resource): Resource {
  const base = {
    id: p.id,
    revision: p.revision,
    parent: p.parent,
    title: "",
    deleted: true,
    purged: true,
    detailOf: p.detailOf,
  };
  switch (p.kind) {
    case "table":
      return { ...base, kind: "table", rows: [] };
    case "note":
      return { ...base, kind: "note", doc: { type: "doc", content: [] } };
    case "folder":
      return { ...base, kind: "folder" };
    case "shortcut":
      return { ...base, kind: "shortcut", target: p.target };
  }
}

export function patchResources(
  items: Resource[],
  patch: ResourcePatch,
  all: Resource[],
) {
  const restore = "deleted" in patch && !patch.deleted;
  const selected = new Set(items.map((p) => p.id));
  const byId = new Map(all.map((p) => [p.id, p]));
  function available(parent: string | null, destination = false) {
    while (parent) {
      const folder = byId.get(parent);
      if (
        !container(folder) ||
        (destination && selected.has(parent)) ||
        folder.purged ||
        (folder.deleted && !(restore && selected.has(parent)))
      )
        return false;
      parent = folder.parent;
    }
    return true;
  }
  if (
    !items.length ||
    selected.size !== items.length ||
    items.some((p) => p.purged)
  )
    throw Error("资源不可用");
  if ("icons" in patch) {
    const updates = new Map(patch.icons.map(({ id, icon }) => [id, icon]));
    if (updates.size !== items.length || updates.size !== patch.icons.length)
      throw Error("资源不可用");
    return items.map((item) => {
      if (
        item.kind === "shortcut" ||
        item.detailOf ||
        item.deleted ||
        !available(item.parent) ||
        !updates.has(item.id) ||
        (item.kind === "note" && item.pageStyle?.locked)
      )
        throw Error("资源不可用");
      const icon = pageIcon.parse(updates.get(item.id));
      return {
        ...item,
        pageStyle: { ...item.pageStyle, icon },
        revision: item.revision + 1,
      };
    });
  }
  if ("undoImport" in patch) {
    const safe = undoableImport(all, patch.undoImport);
    if (safe.length !== items.length || safe.some((r) => !selected.has(r.id)))
      throw Error("资源不可用");
    return items.map((r) => ({
      ...r,
      revision: r.revision + 1,
      deleted: true,
    }));
  }
  if ("purge" in patch) {
    const targets = purgeTargets(
      items.filter((p) => p.deleted && !p.detailOf),
      all,
    );
    if (
      targets.length !== items.length ||
      targets.some((p) => !selected.has(p.id))
    )
      throw Error("资源不可用");
    return items.map((p) => tombstone({ ...p, revision: p.revision + 1 }));
  }
  if (
    items.some(
      (p) =>
        p.detailOf ||
        !!p.deleted !== restore ||
        (!restore &&
          (!available(p.parent) ||
            (p.kind !== "note" && p.kind !== "table"))) ||
        ("reorder" in patch && !p.favorite),
    )
  )
    throw Error("资源不可用");
  let order = 0;
  if ("parent" in patch) {
    if (!available(patch.parent, true)) throw Error("资源不可用");
    order = all.reduce(
      (max, p) =>
        p.parent === patch.parent ? Math.max(max, (p.order ?? 0) + 1) : max,
      0,
    );
  }
  return items.map((p, i) => ({
    ...p,
    ...("readThrough" in patch
      ? {
          reminders: p.reminders?.map((m) =>
            m.due <= patch.readThrough && !m.cancelled
              ? { ...m, read: true }
              : m,
          ),
        }
      : "reorder" in patch
        ? { favoriteOrder: i }
        : patch),
    ...("parent" in patch
      ? { order: order + i }
      : restore && !available(p.parent)
        ? { parent: null }
        : {}),
    revision: p.revision + 1,
  }));
}

export function importSelection(
  resources: Resource[],
  existing: Resource[],
  excluded: string[] = [],
) {
  const used = new Map(existing.map((r) => [r.id, r]));
  const skipped = new Set(excluded);
  return resources.filter((r) => {
    const prev = used.get(r.id);
    if (
      skipped.has(r.id) ||
      (r.parent && skipped.has(r.parent)) ||
      (prev && (prev.deleted || prev.parent !== r.parent))
    ) {
      skipped.add(r.id);
      return false;
    }
    return !prev;
  });
}
export function undoableImport(all: Resource[], batch: string) {
  const candidates = new Set(
    all
      .filter((r) => r.importBatch === batch && !r.deleted && r.revision === 0)
      .map((r) => r.id),
  );
  for (const r of all) {
    if (candidates.has(r.id)) continue;
    let parent = r.detailOf?.table ?? r.parent;
    while (parent && candidates.delete(parent))
      parent = all.find((x) => x.id === parent)?.parent ?? null;
  }
  return all.filter((r) => candidates.has(r.id));
}
