const CACHE_NAME = "sa-shell-sa-ux-instagram-scroll-brand-20270102-v2";
const SHELL_FILES = [
  "./",
  "./index.html",
  "./styles.css?v=sa-ux-instagram-scroll-brand-20261230-v1",
  "./app.js?v=sa-app-ux-instagram-scroll-brand-20270102-v2",
  "./pwa.js?v=sa-pwa-ux-instagram-scroll-brand-20270102-v2",
  "./config.js?v=sa-ux-instagram-scroll-brand-20261230-v1",
  "./repository.js?v=sa-ux-instagram-scroll-brand-20261230-v1",
  "./api-repository.js?v=sa-ux-instagram-scroll-brand-20261230-v1",
  "./demo-repository.js?v=sa-ux-instagram-scroll-brand-20261230-v1",
  "./manifest.webmanifest",
  "./icons/salas-brand.jpg",
  "./icons/salas-192.png",
  "./icons/salas-512.png",
  "./icons/apple-touch-icon.png",
  "./bermuda-bg.svg",
  "./island-bay.svg"
];
const SHELL_NAMES = new Set([
  "", "index.html", "styles.css", "app.js", "pwa.js", "config.js",
  "repository.js", "api-repository.js", "demo-repository.js",
  "manifest.webmanifest", "icons/icon.svg", "icons/salas-logo.svg", "icons/salas-brand.jpg", "icons/salas-192.png", "icons/salas-512.png",
  "icons/apple-touch-icon.png", "bermuda-bg.svg", "island-bay.svg"
]);

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await Promise.allSettled(SHELL_FILES.map(async (file) => {
      const request = new Request(new URL(file, self.registration.scope), {cache:"reload"});
      const response = await fetch(request);
      if (response.ok && response.type === "basic") await cache.put(request, response);
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith("sa-shell-") && key !== CACHE_NAME)
      .map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  const scopeUrl = new URL(self.registration.scope);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(scopeUrl.pathname)) return;

  const relativePath = url.pathname.slice(scopeUrl.pathname.length);
  if (request.mode !== "navigate" && !SHELL_NAMES.has(relativePath)) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    if (request.mode === "navigate") {
      try {
        const response = await fetch(request);
        if (response.ok) {
          await cache.put(new URL("./index.html", self.registration.scope), response.clone());
        }
        return response;
      } catch {
        return (await cache.match(new URL("./", self.registration.scope))) ||
          (await cache.match(new URL("./index.html", self.registration.scope))) ||
          new Response("Salas Argentina necesita conexión para cargar esta pantalla.", {
            status:503, headers:{"Content-Type":"text/plain; charset=utf-8"}
          });
      }
    }

    let cached = await cache.match(request);
    // A versioned module request must never fall back to an older unversioned cache entry.
    if (!cached && !url.search) cached = await cache.match(new URL("./" + relativePath, self.registration.scope));
    if (cached) return cached;

    try {
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone());
      return response;
    } catch {
      const fallback = !url.search ? await cache.match(new URL("./" + relativePath, self.registration.scope)) : null;
      return fallback || new Response("Este recurso no está disponible sin conexión.", {
        status:503, headers:{"Content-Type":"text/plain; charset=utf-8"}
      });
    }
  })());
});
