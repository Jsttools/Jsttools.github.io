/* Caching for The Ten Plagues.
   A normal browser tab stays network-first.
   An installed PWA precaches the art, serves pictures stale-while-revalidate,
   and waits two seconds for the network before falling back to cache. */
const VERSION = "plagues-v4";
const BASE = new URL(self.registration.scope).pathname;
const ART = [
  "nile.jpg",
  "blood.jpg",
  "frogs.jpg",
  "gnats.jpg",
  "flies.jpg",
  "livestock.jpg",
  "boils.jpg",
  "hail.jpg",
  "locusts.jpg",
  "darkness.jpg",
  "door.jpg",
  "exodus.jpg",
];
const SHELL = [
  BASE,
  `${BASE}favicon.svg`,
  `${BASE}manifest.webmanifest`,
  `${BASE}icons/icon-192.png`,
  `${BASE}icons/icon-512.png`,
  `${BASE}icons/icon-512-maskable.png`,
];
const pwaClients = new Set();
let artCached = false;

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

self.addEventListener("message", (event) => {
  if (event.data?.type !== "pwa") return;
  if (event.source?.id) pwaClients.add(event.source.id);
  event.waitUntil(precacheArt());
});

function isFont(url) {
  return url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com";
}

function isArt(url) {
  return url.pathname.startsWith(`${BASE}art/`);
}

function isPwaRequest(event, url) {
  if (url.searchParams.get("source") === "pwa") return true;
  const id = event.clientId || event.resultingClientId;
  return Boolean(id && pwaClients.has(id));
}

async function precacheArt() {
  if (artCached) return;
  const cache = await caches.open(VERSION);
  await cache.addAll(ART.map((name) => `${BASE}art/${name}`));
  artCached = true;
}

async function staleWhileRevalidate(req, cache) {
  const hit = await cache.match(req);
  const refresh = fetch(req)
    .then(async (res) => {
      if (res.ok) await cache.put(req, res.clone());
      return res;
    })
    .catch(() => null);
  if (hit) return hit;
  const res = await refresh;
  if (res) return res;
  throw new Error("offline");
}

async function networkFirst(req, cache, waitMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), waitMs);
  try {
    const res = await fetch(req, { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok || (isFont(new URL(req.url)) && res.type === "opaque")) {
      await cache.put(req.mode === "navigate" ? BASE : req, res.clone());
    }
    return res;
  } catch {
    clearTimeout(timer);
    const hit = (await cache.match(req)) || (req.mode === "navigate" ? await cache.match(BASE) : undefined);
    if (hit) return hit;
    throw new Error("offline");
  }
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  if (sameOrigin && url.pathname === `${BASE}sw.js`) return;
  if (!sameOrigin && !isFont(url)) return;

  const pwa = sameOrigin && isPwaRequest(event, url);
  const hashed = sameOrigin && url.pathname.startsWith(`${BASE}assets/`);

  event.respondWith(
    (async () => {
      const cache = await caches.open(VERSION);
      if (pwa && (req.mode === "navigate" || isArt(url))) event.waitUntil(precacheArt());
      if (hashed) {
        const hit = await cache.match(req);
        if (hit) return hit;
      }
      if (pwa && isArt(url)) return staleWhileRevalidate(req, cache);
      if (pwa) return networkFirst(req, cache, 2000);
      return networkFirst(req, cache, 8000);
    })(),
  );
});
