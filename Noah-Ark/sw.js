/* Offline shell for Before the Deluge.
   Scope follows wherever this file is served: / on the app host, /Noah-Ark/ on GitHub Pages.
   Navigations and unhashed files are network-first, then cache.
   Hashed /assets/ files are cache-first. A new sw.js drops every older cache. */
const VERSION = "deluge-v3";
const BASE = new URL(self.registration.scope).pathname;
const SHELL = [
  BASE,
  `${BASE}favicon.svg`,
  `${BASE}icons/icon-192.png`,
  `${BASE}icons/icon-512.png`,
  `${BASE}icons/icon-512-maskable.png`,
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== VERSION).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

function isFont(url) {
  return url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com";
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  if (sameOrigin && url.pathname === `${BASE}sw.js`) return;
  if (!sameOrigin && !isFont(url)) return;

  const hashed = sameOrigin && url.pathname.startsWith(`${BASE}assets/`);

  event.respondWith(
    (async () => {
      const cache = await caches.open(VERSION);
      if (hashed) {
        const hit = await cache.match(req);
        if (hit) return hit;
      }
      try {
        const res = await fetch(req);
        const font = isFont(url);
        if (res.ok || (font && res.type === "opaque")) {
          await cache.put(req.mode === "navigate" ? BASE : req, res.clone());
        }
        return res;
      } catch (err) {
        const hit = (await cache.match(req)) || (req.mode === "navigate" ? await cache.match(BASE) : undefined);
        if (hit) return hit;
        throw err;
      }
    })(),
  );
});
