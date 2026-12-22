export function availableTitle(base: string, items: { title: string }[]) {
  const used = new Set(items.map((item) => item.title.trim()));
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(base + " " + n)) n++;
  return base + " " + n;
}
