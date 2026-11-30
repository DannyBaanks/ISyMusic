// Service worker propio del catálogo, con scope /ipa/catalog/.
// Aislado a propósito: el SW del reproductor cachea solo el shell y no debe
// cargar 2 MB de artefactos experimentales.
//
// Precachea lo que el publicador enumere en precache.json (catálogo, worker y
// los wasm invocables). Cache-first: estos artefactos están versionados por hash.
const CACHE = "isywebkit-catalog-v1";

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const res = await fetch("./precache.json", { cache: "no-cache" });
    const list = await res.json();
    const c = await caches.open(CACHE);
    await c.addAll(list.urls);
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith("isywebkit-catalog-") && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request)));
});
