// The startup preview only needs IDs. Resolve titles from the current directory.
export const recentLimit = 5;
export function recentIds(prefix: string): string[] {
  try {
    const ids: unknown = JSON.parse(
      sessionStorage.getItem(prefix + "recent-notes") ?? "[]",
    );
    return Array.isArray(ids)
      ? ids
          .filter((id): id is string => typeof id === "string")
          .slice(0, recentLimit)
      : [];
  } catch {
    return [];
  }
}
