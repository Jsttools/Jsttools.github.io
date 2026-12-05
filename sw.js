const CACHE = "lectern-pages-v12";
const ASSETS = ["./", "./index.html", "./app.css", "./app.js", "./extract.js", "./favicon.svg", "./manifest.webmanifest", "./vendor/fonts.css", "./vendor/mammoth.browser.min.js", "./vendor/pdf.min.js", "./vendor/pdf.worker.min.js", "./vendor/fonts/newsreader-italic-latin-ext.woff2", "./vendor/fonts/newsreader-italic-latin.woff2", "./vendor/fonts/newsreader-latin-ext.woff2", "./vendor/fonts/newsreader-latin.woff2", "./vendor/fonts/outfit-latin-ext.woff2", "./vendor/fonts/outfit-latin.woff2"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(request, { cache: "no-cache" })
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() =>
        caches.match(request).then((hit) => hit || caches.match("./index.html") || caches.match("./"))
      ),
  );
});
