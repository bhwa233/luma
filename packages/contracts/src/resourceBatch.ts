import type { Resource } from "./index";

export type ResourcePatch =
  | { favorite: boolean }
  | { parent: string | null }
  | { deleted: boolean }
  | { reorder: true }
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
  function available(parent: string | null) {
    while (parent) {
      const folder = byId.get(parent);
      if (
        folder?.kind !== "folder" ||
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
    if (!available(patch.parent)) throw Error("资源不可用");
    order = all.reduce(
      (max, p) =>
        p.parent === patch.parent ? Math.max(max, (p.order ?? 0) + 1) : max,
      0,
    );
  }
  return items.map((p, i) => ({
    ...p,
    ...("reorder" in patch ? { favoriteOrder: i } : patch),
    ...("parent" in patch
      ? { order: order + i }
      : restore && !available(p.parent)
        ? { parent: null }
        : {}),
    revision: p.revision + 1,
  }));
}
