// Guarda la interfaz para que abra rápido y sin conexión.
// El audio en vivo NUNCA se guarda: siempre va directo a la emisora.
const CACHE = "radio-v8";
const SHELL = [
  "./",
  "index.html",
  "css/style.css",
  "js/app.js",
  "js/config.js",
  "js/escena.js",
  "img/agua-normales.jpg",
  "img/atardecer-ancho.jpg",
  "img/atardecer-alto.jpg",
  "fonts/cormorant.woff2",
  "fonts/cormorant-italic.woff2",
  "fonts/hanken-grotesk.woff2",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "manifest.webmanifest",
];

self.addEventListener("install", (e) => {
  // cache: "reload" evita copiar archivos viejos de la memoria del navegador
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: "reload" }))))
      .then(() => self.skipWaiting())
  );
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
    // "no-cache": siempre pregunta al servidor si hay una versión nueva
    fetch(e.request.url, { cache: "no-cache", credentials: "same-origin" })
      .then((res) => {
        if (!res.ok) return res;
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request))
  );
});
