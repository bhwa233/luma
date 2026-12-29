import type { Row } from "@luma/contracts";
import type { project } from "./projection";

type DisplayRow = ReturnType<typeof project>[number];
type Position = Pick<DisplayRow, "__group" | "__subgroup"> & { index: number };

// Keep only placement metadata. Values and access always come from the current sheet.
export function capturePositions(
  before: Row[],
  after: Row[],
  displayed: DisplayRow[],
  held: Map<string, Position>,
  sorted = false,
) {
  const previous = new Map(before.map((row) => [row.id, row]));
  const changed = new Set<string>();
  const added = new Set<string>();
  for (const row of after) {
    const old = previous.get(row.id);
    if (!old) added.add(row.id);
    else if (
      old.cells !== row.cells &&
      JSON.stringify(old.cells) !== JSON.stringify(row.cells)
    )
      changed.add(row.id);
  }
  if (!changed.size && !added.size) return held;
  const positions = new Map<string, Position>();
  const slots = new Map(displayed.map((row) => [row.id, row]));
  // Insert above/below follows source order. Appends in a sorted grid stay at the end.
  const order =
    added.size && !sorted
      ? after.filter((row) => slots.has(row.id) || added.has(row.id))
      : [...displayed, ...Array.from(added, (id) => ({ id }))];
  order.forEach(({ id }, index) => {
    if (changed.has(id) || held.has(id) || added.has(id)) {
      const row = slots.get(id);
      positions.set(id, {
        index,
        __group: row?.__group,
        __subgroup: row?.__subgroup,
      });
    }
  });
  return positions;
}

export function placeRows(
  current: DisplayRow[],
  source: Row[],
  positions: Map<string, Position>,
) {
  const hidden = new Set<string>();
  if (!positions.size) return { rows: current, hidden, count: 0 };
  const values = new Map(source.map((row) => [row.id, row.cells]));
  const visible = new Map(current.map((row) => [row.id, row]));
  const rest = current.filter((row) => !positions.has(row.id));
  const rows: DisplayRow[] = [];
  let cursor = 0;
  for (const [id, place] of positions) {
    const cells = values.get(id);
    if (!cells) continue;
    while (cursor < rest.length && rows.length < place.index)
      rows.push(rest[cursor++]);
    const live = visible.get(id);
    if (!live) hidden.add(id);
    rows.push({
      ...cells,
      id,
      __group: place.__group ?? live?.__group,
      __subgroup: place.__subgroup ?? live?.__subgroup,
    });
  }
  while (cursor < rest.length) rows.push(rest[cursor++]);
  let count = hidden.size;
  let index = 0;
  for (const row of rows) {
    if (hidden.has(row.id)) continue;
    const live = visible.get(row.id)!;
    if (
      positions.has(row.id) &&
      (current[index].id !== row.id ||
        live.__group !== row.__group ||
        live.__subgroup !== row.__subgroup)
    )
      count++;
    index++;
  }
  return { rows: count ? rows : current, hidden, count };
}
