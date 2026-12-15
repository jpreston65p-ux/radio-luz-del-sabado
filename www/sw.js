// Guarda la página en el teléfono para que abra rápido aunque el internet sea malo, o sin él.
// El audio en vivo NUNCA se guarda: siempre va directo a la emisora.
const CACHE = "radio-v9";

// Lo justo para abrir la página. El paisaje 3D y las fotos se guardan la primera vez que se usan,
// así la primera visita con internet lento no descarga nada de más.
const SHELL = [
  "./",
  "index.html",
  "css/style.css",
  "js/app.js",
  "js/config.js",
  "fonts/cormorant.woff2",
  "fonts/hanken-grotesk.woff2",
  "icons/icon-192.png",
  "manifest.webmanifest",
];

// La página, sus estilos y su código (pocos KB): se pide la versión nueva, para que siempre
// vayan juntos, pero si la red no contesta en 4 segundos se usa la guardada
const FRESH = ["", "index.html", "css/style.css", "js/app.js", "js/config.js", "manifest.webmanifest"];
const WAIT_MS = 4000;
// Si la red acaba de fallar, durante un rato se usa la copia guardada sin esperar otra vez
const SLOW_FOR_MS = 30000;
let netFailedAt = 0;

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

function fromNetwork(req) {
  return fetch(req.url, { cache: "no-cache", credentials: "same-origin" }).then((res) => {
    if (res.ok) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy));
    }
    return res;
  });
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;
  const path = url.pathname.slice(self.registration.scope.length - location.origin.length);

  if (req.mode === "navigate" || FRESH.includes(path)) {
    // Primero la red, con tiempo límite; si tarda o falla, la copia guardada
    e.respondWith(new Promise((resolve) => {
      let done = false;
      const useCache = () => caches.match(req, { ignoreSearch: true }).then((hit) => {
        if (hit && !done) { done = true; resolve(hit); }
        return hit;
      });
      const recentFail = Date.now() - netFailedAt < SLOW_FOR_MS;
      const timer = setTimeout(() => { netFailedAt = Date.now(); useCache(); }, recentFail ? 0 : WAIT_MS);
      const net = fromNetwork(req)
        .then((res) => { clearTimeout(timer); netFailedAt = 0; if (!done) { done = true; resolve(res); } })
        .catch(() => {
          clearTimeout(timer);
          netFailedAt = Date.now();
          return useCache().then((hit) => { if (!hit && !done) { done = true; resolve(Response.error()); } });
        });
      e.waitUntil(net.catch(() => {}));
    }));
    return;
  }

  // Lo demás (estilos, letras, fotos, paisaje 3D): al instante desde la copia guardada,
  // y por detrás se baja la versión nueva para la próxima vez
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => {
      const update = fromNetwork(req).catch(() => hit);
      if (hit) { e.waitUntil(update.then(() => {}, () => {})); return hit; }
      return update.then((res) => res || Response.error());
    })
  );
});
