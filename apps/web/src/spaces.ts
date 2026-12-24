export type Profile = { userId: string; name: string; email: string };
const publicGrid = location.pathname.startsWith("/s/links/");
export const profile: Profile | null = publicGrid
  ? null
  : JSON.parse(localStorage.getItem("luma-profile") || "null");
export const online = !!profile && localStorage.cloud === profile.userId;
export const databaseName = (id: string) => "luma:personal:" + id;
export async function clearAccountDatabases(userId: string) {
  const name = databaseName(userId);
  for (const key of [name + ":ai", name]) {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase(key);
      request.onblocked = () => reject(Error("请关闭其他 Luma 标签页后重试"));
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve();
    });
  }
}
export const space = profile ? databaseName(profile.userId) : "luma";
export const prefix = profile ? space + ":" : "";
export function switchSpace(user: Profile | null, sync = false) {
  localStorage.removeItem("cloud");
  if (user) {
    const { name, userId, email } = user;
    const value = JSON.stringify({ name, userId, email });
    localStorage.setItem("luma-profile", value);
    localStorage.setItem("luma-last", value);
    if (sync) localStorage.cloud = userId;
  } else localStorage.removeItem("luma-profile");
  location.reload();
}
if (!publicGrid)
  window.addEventListener("storage", (event) => {
    if (!event.key || ["cloud", "luma-profile"].includes(event.key))
      location.reload();
  });
