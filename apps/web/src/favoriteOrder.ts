import { arrayMove } from "@dnd-kit/sortable";
import type { Resource } from "@luma/contracts";

export function byFavoriteOrder(a: Resource, b: Resource) {
  return (a.favoriteOrder ?? Infinity) - (b.favoriteOrder ?? Infinity);
}

export function moveFavorite<T extends { id: string }>(
  items: T[],
  source: string,
  target: string,
) {
  const from = items.findIndex((r) => r.id === source);
  const to = items.findIndex((r) => r.id === target);
  if (from < 0 || to < 0 || from === to) return;
  return arrayMove(items, from, to);
}
