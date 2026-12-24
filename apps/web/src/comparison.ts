import type { TYPES } from "@visactor/vtable";

// Assign each member of a run the same VTable span for constant-time lookup
// when scrolling into the middle of a merged region.
export function adjacentMerge(
  values: string[],
  field: number,
  transpose: boolean,
): TYPES.CustomMergeCellFunc {
  const spans = new Map<number, TYPES.CustomMerge>();
  const at = (i: number) =>
    transpose ? { col: i + 1, row: field } : { col: field, row: i + 1 };
  for (let i = 0; i < values.length;) {
    const text = values[i];
    let end = i + 1;
    while (end < values.length && values[end] === text) end++;
    if (text.trim() && end > i + 1) {
      const span = { text, range: { start: at(i), end: at(end - 1) } };
      for (let j = i; j < end; j++) spans.set(j + 1, span);
    }
    i = end;
  }
  return (col, row) =>
    (transpose ? row : col) === field
      ? spans.get(transpose ? col : row)
      : undefined;
}
