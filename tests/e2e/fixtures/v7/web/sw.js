// Cache del shell de la app (el audio vive en OPFS/IndexedDB, no aquí).
// Solo caché del shell. Prefijo propio: nunca toca cachés de otros proyectos en el mismo origen
// (dannybaanks.github.io) ni el audio (OPFS/IndexedDB). Sube V en cada release.
const P = 'isymusic-shell-';
const V = P + 'v7';
const SHELL = ['./', 'index.html', 'app.css', 'app.js', 'db.js', 'meta.js', 'enrich.js', 'discovery.js', 'orb.js', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith(P) && k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // stale-while-revalidate
  e.respondWith(caches.open(V).then(async (c) => {
    const hit = await c.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request).then((r) => { if (r.ok) c.put(e.request, r.clone()); return r; }).catch(() => hit);
    return hit || net;
  }));
});
