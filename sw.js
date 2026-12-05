// The service worker: makes the reader installable, lets its own page open without a connection,
// and marks it "cross-origin isolated" (headers a static host can't set), which lets the Kokoro
// voice use several processor cores. Only the reader's own files are kept; never the book.
const CACHE = "reader-1";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE), key = url.origin + url.pathname;
    let r;
    try {
      r = await fetch(e.request, { cache: "no-cache" });  // the latest version whenever online
      if (r.ok) await cache.put(key, r.clone());
    } catch (err) {
      r = await cache.match(key);
      if (!r) throw err;
    }
    if (!r.status) return r;
    const headers = new Headers(r.headers);
    headers.set("Cross-Origin-Opener-Policy", "same-origin");
    headers.set("Cross-Origin-Embedder-Policy", "credentialless");
    return new Response(r.body, { status: r.status, statusText: r.statusText, headers });
  })());
});
