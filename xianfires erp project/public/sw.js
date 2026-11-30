// Service worker for the installable app. Pages and APIs always go to the network (the ledger must be live
// and private); only static files are cached, and a cached offline page shows when there is no connection.
const CACHE_PREFIX = "djs-accounting-";
const VERSION = CACHE_PREFIX + "v2";
const OFFLINE_URL = "/offline.html";
const PRECACHE = [OFFLINE_URL, "/css/admin.css", "/js/admin.js", "/images/djs-logo.svg", "/images/app/icon-192.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== VERSION).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

const isStatic = (url) => /^\/(css|js|images|fonts)\//.test(url.pathname);

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    // Network only for pages; never store signed-in pages on the device.
    event.respondWith(fetch(request).catch(() => caches.match(OFFLINE_URL)));
    return;
  }
  if (isStatic(url)) {
    // Prefer the current assets after a deploy, with cached copies for offline use.
    event.respondWith(
      caches.open(VERSION).then(async (cache) => {
        try {
          const response = await fetch(request);
          if (response.ok) await cache.put(request, response.clone()).catch(() => {});
          return response;
        } catch {
          return (await cache.match(request)) || Response.error();
        }
      })
    );
  }
});
