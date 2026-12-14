// Guarda la interfaz para que abra rápido y sin conexión.
// El audio en vivo NUNCA se guarda: siempre va directo a la emisora.
const CACHE = "radio-v2";
const SHELL = [
  "./",
  "index.html",
  "css/style.css",
  "js/app.js",
  "js/config.js",
  "fonts/cormorant.woff2",
  "fonts/cormorant-italic.woff2",
  "fonts/figtree.woff2",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "manifest.webmanifest",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  // Primero la red (para ver cambios al momento), y si no hay conexión, la copia guardada
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request))
  );
});
