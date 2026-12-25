import { clientsClaim } from "workbox-core";
import {
  cleanupOutdatedCaches,
  PrecacheController,
  PrecacheRoute,
} from "workbox-precaching";
import { NavigationRoute, registerRoute } from "workbox-routing";

self.importScripts("/push.js");
const precache = new PrecacheController();
precache.addToCacheList(self.__WB_MANIFEST);
const entries = [...precache.getURLsToCacheKeys()];
let completed = 0;
const progress = () => ({
  type: "LUMA_INSTALL",
  completed,
  total: entries.length,
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") event.waitUntil(self.skipWaiting());
  if (event.data?.type === "LUMA_PROGRESS")
    event.source?.postMessage(progress());
});

// Keep Workbox's revision keys, redirected response handling and cache cleanup.
// Its stock installer awaits each file sequentially, including lazy chunks.
async function install(event) {
  const clients = await self.clients.matchAll({
    type: "window",
    includeUncontrolled: true,
  });
  let cursor = 0,
    failed = false;
  async function load() {
    while (!failed && cursor < entries.length) {
      const [url, cacheKey] = entries[cursor++];
      for (let attempt = 0; attempt < 2; attempt++) {
        const abort = new AbortController();
        const timeout = setTimeout(() => abort.abort(), 45000);
        try {
          const request = new Request(url, {
            cache: cacheKey === url && !attempt ? "default" : "reload",
            credentials: "same-origin",
            signal: abort.signal,
          });
          await Promise.all(
            precache.strategy.handleAll({
              request,
              event,
              params: { cacheKey },
            }),
          );
          break;
        } catch (error) {
          if (attempt || error.name === "QuotaExceededError") {
            failed = true;
            throw error;
          }
        } finally {
          clearTimeout(timeout);
        }
      }
      completed++;
      if (completed % 5 === 0 || completed === entries.length)
        for (const client of clients) client.postMessage(progress());
    }
  }
  await Promise.all(Array.from({ length: 6 }, load));
}
self.addEventListener("install", (event) => event.waitUntil(install(event)));
self.addEventListener("activate", precache.activate);
cleanupOutdatedCaches();
clientsClaim();
registerRoute(new PrecacheRoute(precache));
registerRoute(
  new NavigationRoute(precache.createHandlerBoundToURL("/index.html"), {
    allowlist: [/^\/(?:index\.html)?(?:\?.*)?$/],
  }),
);
