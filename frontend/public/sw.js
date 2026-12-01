// Minimal service worker: cache the app shell so the crew app opens offline. API calls go to the network.
const CACHE = "gpc-shell-v1";
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(["/", "/icon.svg"]))); self.skipWaiting(); });
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
const TILES = "gpc-tiles-v1";
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.hostname === "tile.openstreetmap.org") {  // tiles you have viewed stay available offline
    e.respondWith(caches.open(TILES).then(async (c) => {
      const hit = await c.match(e.request);
      const net = fetch(e.request).then((r) => { if (r.ok) c.put(e.request, r.clone()); return r; }).catch(() => hit);
      return hit || net;
    }));
    return;
  }
  if (e.request.method !== "GET" || url.pathname.startsWith("/api")) return;
  e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; })
    .catch(() => caches.match(e.request).then((r) => r || caches.match("/"))));
});
