import type { Row, TableView } from "./index";

export function treeEnabled(view: TableView) {
  return !!view.tree && !view.group && (!view.layout || view.layout === "grid");
}

// Resolve depth iteratively so a long chain never consumes the call stack.
export function hierarchy(rows: Row[]) {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const depth = new Map<string, number>();
  const children = new Map<string, Row[]>();
  for (const row of rows) {
    if (row.parentId) {
      const list = children.get(row.parentId) ?? [];
      list.push(row);
      children.set(row.parentId, list);
    }
    if (depth.has(row.id)) continue;
    const chain: Row[] = [];
    let current: Row | undefined = row;
    while (current && !depth.has(current.id)) {
      depth.set(current.id, -1);
      chain.push(current);
      if (current.parentId && !byId.has(current.parentId))
        throw Error("Unknown parent record");
      current = current.parentId ? byId.get(current.parentId) : undefined;
    }
    if (current && depth.get(current.id) === -1)
      throw Error("Circular record hierarchy");
    let level = current ? depth.get(current.id)! + 1 : 0;
    while (chain.length) depth.set(chain.pop()!.id, level++);
  }
  return { byId, depth, children };
}

export function setParent(rows: Row[], id: string, parentId: string | null) {
  if (!rows.some((r) => r.id === id)) throw Error("Unknown record");
  const next = rows.map((r) => {
    if (r.id !== id) return r;
    const row = { ...r };
    if (parentId) row.parentId = parentId;
    else delete row.parentId;
    return row;
  });
  hierarchy(next);
  return next;
}

// Promote descendants to the nearest surviving ancestor on batch deletion.
export function removeRows(rows: Row[], removed: Set<string>) {
  const { byId } = hierarchy(rows);
  const parents = new Map<string, string | undefined>();
  return rows
    .filter((r) => !removed.has(r.id))
    .map((row) => {
      if (!row.parentId || !removed.has(row.parentId)) return row;
      let id: string | undefined = row.parentId;
      const path: string[] = [];
      while (id && removed.has(id) && !parents.has(id)) {
        path.push(id);
        id = byId.get(id)?.parentId;
      }
      if (id && parents.has(id)) id = parents.get(id);
      for (const key of path) parents.set(key, id);
      const next = { ...row };
      if (id) next.parentId = id;
      else delete next.parentId;
      return next;
    });
}

export function treeRows(
  rows: Row[],
  matches: Row[],
  collapsed: ReadonlySet<string> = new Set(),
) {
  const { byId } = hierarchy(rows);
  const included = new Set<string>();
  for (let row of matches) {
    while (!included.has(row.id)) {
      included.add(row.id);
      if (!row.parentId) break;
      row = byId.get(row.parentId)!;
    }
  }
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    if (!included.has(row.id)) continue;
    const key = row.parentId ?? "";
    const siblings = groups.get(key) ?? [];
    siblings.push(row);
    groups.set(key, siblings);
  }
  const out: Row[] = [];
  const pending = (groups.get("") ?? []).reverse();
  while (pending.length) {
    const row = pending.pop()!;
    out.push(row);
    const list = groups.get(row.id);
    if (!list || collapsed.has(row.id)) continue;
    for (let i = list.length - 1; i >= 0; i--) pending.push(list[i]);
  }
  return out;
}

// Sum/average only leaf values, excluding intermediate task totals.
export function treeStats(rows: Row[], field?: string, average = false) {
  const stats = new Map<
    string,
    { descendants: number; sum: number; count: number; value?: number }
  >();
  const ordered = treeRows(rows, rows);
  for (const row of ordered.reverse()) {
    const current = stats.get(row.id) ?? { descendants: 0, sum: 0, count: 0 };
    const raw = field ? row.cells[field] : undefined;
    if (!current.descendants && raw?.trim() && Number.isFinite(Number(raw))) {
      current.sum = Number(raw);
      current.count = 1;
    }
    if (current.count)
      current.value = average ? current.sum / current.count : current.sum;
    stats.set(row.id, current);
    if (row.parentId) {
      const parent = stats.get(row.parentId) ?? {
        descendants: 0,
        sum: 0,
        count: 0,
      };
      parent.descendants += current.descendants + 1;
      parent.sum += current.sum;
      parent.count += current.count;
      stats.set(row.parentId, parent);
    }
  }
  return stats;
}
