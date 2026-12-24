// Vyom service worker. It caches only build assets and offline.html, never pages, data or shop details:
// a shared device must not keep one shop's pages for the next user.
// The version comes from this file's address (sw.js?v=<build>), set by the registrar. Each deploy gets its own
// cache, and activation removes the others, so old files do not pile up on a device.
const VERSION = new URL(self.location.href).searchParams.get("v") || "dev";
const CACHE = `vyom-static-${VERSION}`;
const OFFLINE = "/offline.html";

// No skipWaiting or clients.claim: a new worker waits until the open tabs of the old one close. A page therefore
// never mixes files from two versions and no open form is reloaded.
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.add(OFFLINE)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))),
  );
});

// Only a plain, successful answer is kept. A redirect or an HTML page under an asset path is not a build file.
const storable = (response) =>
  response.status === 200 && !response.redirected && !(response.headers.get("content-type") || "").includes("text/html");

self.addEventListener("fetch", (event) => {
  const { request } = event;
  // Only same-origin GETs are considered. Everything else, including /api/*, manifests, logos and client-side
  // navigation data, is not answered here and goes to the network untouched.
  if (request.method !== "GET") return;
  if (new URL(request.url).origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    // A page that cannot be loaded shows the neutral offline page. The page itself is never stored.
    event.respondWith(fetch(request).catch(() => caches.match(OFFLINE).then((cached) => cached || Response.error())));
    return;
  }

  const { pathname } = new URL(request.url);
  if (pathname.startsWith("/_next/static/")) {
    // Hashed file names never change, so a cached copy is always the right one.
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (storable(response)) {
            // The copy is taken now, before the page reads the body; a body that was read cannot be cloned.
            const copy = response.clone();
            // waitUntil keeps the worker alive until the write ends. A refused write is caught, so the page never sees it.
            event.waitUntil(caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {}));
          }
          return response;
        });
      }),
    );
  }
});
