// Inlined by Vite before the application bundle. Keep React and the editor out of this bundle.
import { databaseVersion } from "@luma/repository/schema";
import type { DirectoryItem } from "@luma/repository";
import { pageRoute } from "./page-route";
import { renderPreview } from "./preview";
import { paintDirectory } from "./bootDirectory";
import type { Resource } from "@luma/contracts";

type Snapshot = {
  space: string;
  epoch: string;
  path: Resource[];
  tree?: HTMLElement;
};
declare global {
  interface Window {
    lumaInitialController?: ServiceWorker | null;
    lumaStartup?: Promise<Snapshot | undefined>;
  }
}

function paint(page: Resource, scroll: number) {
  const shell = document.querySelector(".boot");
  if (!shell) return;
  const snapshot = document.createElement("div");
  snapshot.className = "boot-page";
  const title = document.createElement("div");
  title.textContent = page.title;
  snapshot.appendChild(title);
  if (page.kind === "note") {
    const meta = page.noteMetadata;
    const count =
      (meta?.aliases?.length ?? 0) +
      (meta?.tagIds?.length ?? 0) +
      Object.keys(meta?.properties ?? page.pageStyle?.noteProperties ?? {})
        .length;
    if (count && !page.pageStyle?.board) {
      const props = document.createElement("div");
      props.className = "boot-properties";
      props.textContent =
        (document.documentElement.lang === "en"
          ? "Note properties"
          : "笔记属性") +
        " · " +
        count;
      snapshot.appendChild(props);
    }
    const body = document.createElement("div");
    body.className = "boot-body";
    body.innerHTML = renderPreview(page.doc, scroll);
    snapshot.appendChild(body);
  } else if (page.kind === "table") {
    const fields = document.createElement("div");
    fields.textContent =
      page.fields
        ?.slice(0, 8)
        .map((f) => f.title)
        .join("　 ·　 ") ?? "";
    snapshot.appendChild(fields);
  }
  const viewport = document.createElement("div");
  viewport.className = "boot-viewport";
  viewport.appendChild(snapshot);
  shell.appendChild(viewport);
  viewport.scrollTop = scroll;
}

// The resources store is itself an atomic snapshot of the last saved version.
// Do not duplicate private text in Web Storage, HTML or the service worker.
async function start(): Promise<Snapshot | undefined> {
  const profile = localStorage.getItem("luma-profile");
  const space = profile
    ? "luma:personal:" + JSON.parse(profile).userId
    : "luma";
  const prefix = profile ? space + ":" : "";
  const hash = location.hash;
  const id = pageRoute(hash);
  if (
    id.startsWith("/") ||
    !(await indexedDB.databases()).some(
      (d) => d.name === space && d.version === databaseVersion,
    )
  )
    return;
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(space);
    req.onupgradeneeded = () => req.transaction?.abort();
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
  });
  try {
    const tx = db.transaction(["control", "resources", "history", "directory"]);
    function read<T>(request: IDBRequest<T>) {
      return new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    }
    const path: Resource[] = [];
    let key: string | null = id;
    while (key) {
      const item: Resource | undefined = await read(
        tx.objectStore("resources").get(key),
      );
      if (
        !item ||
        item.deleted ||
        item.detailOf ||
        path.some((r) => r.id === item.id)
      )
        return;
      if (
        path.length
          ? item.kind !== "folder" && item.kind !== "note"
          : item.kind !== "note" && item.kind !== "table"
      )
        return;
      path.unshift(item);
      key = item.parent;
    }
    const page = path.at(-1)!;
    if (
      !page ||
      !(await read(tx.objectStore("history").count([id, page.revision])))
    )
      return;
    const epoch = (await read(tx.objectStore("control").get("epoch"))) ?? "";
    if (
      profile !== localStorage.getItem("luma-profile") ||
      hash !== location.hash
    )
      return;
    const directory = read<DirectoryItem[]>(
      tx.objectStore("directory").getAll(),
    );
    const scroll =
      Number(sessionStorage.getItem(prefix + "reading:" + id)) || 0;
    try {
      paint(page, scroll);
    } catch {
      /* Editor handles unsupported documents. */
    }
    const rows = await directory;
    if (
      profile !== localStorage.getItem("luma-profile") ||
      hash !== location.hash
    )
      return;
    const rail = document.querySelector<HTMLElement>(".boot > div:first-child");
    const tree = rail ? paintDirectory(rail, rows, id, prefix) : undefined;
    return { space, epoch, path, tree };
  } finally {
    db.close();
  }
}
// The normal workspace listener isn't installed yet if the main bundle is delayed.
function clearPreview() {
  document
    .querySelectorAll(".boot-viewport,.boot-menu,.boot-tree")
    .forEach((el) => el.remove());
}
window.addEventListener("storage", (event) => {
  if (!event.key || event.key === "luma-profile") clearPreview();
});
window.addEventListener("hashchange", clearPreview);
// Another tab may activate a new worker while the main bundle loads.
window.lumaInitialController = navigator.serviceWorker?.controller;
window.lumaStartup = start().catch(() => undefined);
