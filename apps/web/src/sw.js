import { receiveShare } from "../../share-target";
import { clientsClaim } from "workbox-core";
import {
  cleanupOutdatedCaches,
  PrecacheController,
  PrecacheRoute,
} from "workbox-precaching";
import { NavigationRoute, registerRoute } from "workbox-routing";

self.importScripts("/push.js");
// During a rollout the SPA fallback can briefly serve HTML with a 200
// for a new chunk. Reject it on both download and reuse of a prior cache.
async function usable(request, response, event) {
  if (!response?.ok) return null;
  const type = response.headers.get("Content-Type") || "";
  if (new URL(request.url).pathname.endsWith(".html")) {
    if (!/text\/html/i.test(type)) return null;
    // The edge can still serve the preceding shell while the new worker
    // is already available. Never bind that shell to a new revision key.
    if (event.type === "install") {
      const html = await response.clone().text();
      for (const [, path] of html.matchAll(
        /(?:src|href)=["'](\/assets\/[^"']+\.(?:js|css))["']/g,
      )) {
        if (!precache.getCacheKeyForURL(path)) return null;
      }
    }
  } else if (/text\/html/i.test(type)) return null;
  return response;
}
const precache = new PrecacheController({
  plugins: [
    {
      cacheWillUpdate: async ({ request, response, event }) =>
        usable(request, response, event),
      cachedResponseWillBeUsed: async ({ request, cachedResponse, event }) =>
        usable(request, cachedResponse, event),
    },
  ],
});
precache.addToCacheList(self.__WB_MANIFEST);
const entries = [...precache.getURLsToCacheKeys()].sort(
  ([a], [b]) => Number(a.endsWith(".html")) - Number(b.endsWith(".html")),
);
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
          if (attempt)
            await new Promise((resolve) => setTimeout(resolve, 1200));
          const request = new Request(url, {
            cache: "reload",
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
registerRoute(
  ({ url, request }) =>
    request.mode === "navigate" &&
    url.origin === self.location.origin &&
    url.pathname === "/share-target",
  ({ request }) => receiveShare(request),
  "POST",
);
registerRoute(new PrecacheRoute(precache));
registerRoute(
  new NavigationRoute(precache.createHandlerBoundToURL("/index.html"), {
    allowlist: [/^\/(?:index\.html)?(?:\?.*)?$/],
  }),
);
