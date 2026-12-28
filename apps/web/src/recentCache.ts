// Keep the workbench's ID order. Older visits have no recorded timestamp.
export const recentLimit = 5;
export const recentKey = (prefix: string) => prefix + "board-recent";

export function recentIds(prefix: string): string[] {
  try {
    const ids: unknown = JSON.parse(
      localStorage.getItem(recentKey(prefix)) ?? "[]",
    );
    return Array.isArray(ids)
      ? [
          ...new Set(ids.filter((id): id is string => typeof id === "string")),
        ].slice(0, 20)
      : [];
  } catch {
    return [];
  }
}

export function recentVisits(prefix: string) {
  const visits = new Map<string, number>();
  let times: Record<string, unknown> = {};
  try {
    times = JSON.parse(localStorage.getItem(prefix + "opened-at") ?? "{}");
  } catch {}
  for (const id of recentIds(prefix)) {
    const time = times?.[id];
    visits.set(
      id,
      typeof time === "number" && time > 0 && time <= 8.64e15 ? time : 0,
    );
  }
  return visits;
}

export function recordVisit(prefix: string, id: string) {
  const previous = recentVisits(prefix);
  previous.delete(id);
  const visits = new Map([[id, Date.now()] as const, ...previous].slice(0, 20));
  try {
    localStorage.setItem(
      prefix + "opened-at",
      JSON.stringify(Object.fromEntries(visits)),
    );
    localStorage.setItem(recentKey(prefix), JSON.stringify([...visits.keys()]));
  } catch {}
  return visits;
}
