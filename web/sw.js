// ISyMusic — Service Worker V2: una caché atómica por build.
//
// Reglas:
// - El shell se precachea completo desde la red (cache: 'reload', sin caché HTTP intermedia) y se
//   verifica el SHA de build.json y los hashes de cada recurso declarados en este worker.
//   Un fallo de descarga o integridad impide instalar el nuevo worker y permite reintentar.
// - Solo intercepta GET dentro del scope de ISyMusic. Otros proyectos del mismo origen
//   (dannybaanks.github.io/<otro>) y peticiones externas pasan sin tocar.
// - El audio vive en OPFS/IndexedDB; este archivo jamás lo toca. Solo borra cachés `isymusic-shell-*`.
// - No hay skipWaiting automático: la página decide cuándo es seguro (sin reproducción, importación
//   ni edición). Excepción única: migrar desde las cachés v1..v7 (sin UI de actualización).
// @@BUILD_START@@
const BUILD = { version: '2.0.0', sha: 'dev', builtAt: '', cache: 'isymusic-shell-2.0.0-dev' };
// @@BUILD_END@@
// @@INTEGRITY_START@@
const INTEGRITY = {};
// @@INTEGRITY_END@@
const P = 'isymusic-shell-';
const V = BUILD.cache;
const SHELL = ['index.html', 'app.css', 'app.js', 'album-card.js', 'settings.js', 'private-sync.js', 'catalog-sync.js', 'pair-camera.js', 'pair-qr-worker.js', 'vendor/jsQR.js', 'vendor/jsQR-LICENSE.txt', 'backup.js', 'build-info.js', 'build.json', 'db.js', 'meta.js', 'meta-worker.js', 'sha256.js', 'hash-worker.js', 'enrich.js', 'discovery.js', 'isychat.js', 'chat.js', 'model-chat.js', 'chat-fault.js', 'answers.js', 'vendor/isymcp-album.html', 'cover-palette.js', 'cover-safety.js', 'smoke-sim.js', 'dsp-route.js', 'features.js', 'viewport.js', 'playback.js', 'native.js', 'native-audio.js', 'media-router.js', 'mb-cache.js', 'itunes.js', 'sources.js', 'wave.js', 'pulse.js', 'choreo.js', 'update.js', 'importer.js', 'tag-write.js', 'ipa-link.js', 'longpress.js', 'queue-ops.js', 'dupes.js', 'youtube-official.js', 'youtube-ui.js', 'youtube-library.js', 'companion-m0b.js', 'screen-catalog.js', 'lifecycle-diag.js', 'visual-identity.js', 'stage-modes.js', 'stage-shader.js', 'stage-2d.js', 'cover-field.js', 'constellation3d.js', 'seek-ribbon.js', 'cover-program.js', 'cover-fx.js', 'cover-relief.js', 'player-fps.js', 'photo-smoke.js', 'manifest.webmanifest', 'guia-discovery.html', 'guide/discovery-conectar.png', 'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/malbolgato.webp', 'icons/isymcp.webp'];
const SCOPE = new URL(self.registration.scope);
const inScope = (u) => u.origin === SCOPE.origin && u.pathname.startsWith(SCOPE.pathname);
const LEGACY = /^isymusic-shell-v\d+$/;

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const got = await Promise.all(SHELL.map(async (p) => {
      const r = await fetch(new Request(p, { cache: 'reload' }));
      if (!r.ok) throw new Error(`precache ${p}: HTTP ${r.status}`);
      return [p, r];
    }));
    if (BUILD.sha !== 'dev') {
      const served = await got.find(([p]) => p === 'build.json')[1].clone().json();
      if (served.sha !== BUILD.sha) throw new Error(`build mixto: sw=${BUILD.sha} servidor=${served.sha}`);
    }
    if (BUILD.sha !== 'dev') {
      if (Object.keys(INTEGRITY).length !== SHELL.length) throw new Error('integridad incompleta');
      await Promise.all(got.map(async ([p, r]) => {
        const bytes = await r.clone().arrayBuffer();
        const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
        if (!INTEGRITY[p] || INTEGRITY[p] !== hash) throw new Error(`integridad inválida: ${p}`);
      }));
    }
    try {
      const c = await caches.open(V);
      await Promise.all(got.map(([p, r]) => c.put(p, r)));
    } catch (err) { await caches.delete(V); throw err; }
    // Migración desde v1..v7: esas versiones no saben pedir la activación; su página ya recarga
    // al cambiar de controlador solo cuando el audio está en pausa.
    if ((await caches.keys()).some((k) => LEGACY.test(k))) self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const ks = await caches.keys();
    await Promise.all(ks.filter((k) => k.startsWith(P) && k !== V).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (e) => {
  const m = e.data || {};
  if (m.type === 'SKIP_WAITING') self.skipWaiting();
  else if (m.type === 'GET_BUILD') e.ports[0]?.postMessage({ ...BUILD });
});

const SHELL_SET = new Set(SHELL);
const cacheableRuntimePath = (rel, search) => !search && (SHELL_SET.has(rel) || (rel.startsWith('ipa/') && !rel.includes('..')));
const canStoreResponse = (r) => {
  if (!r || !r.ok || r.type !== 'basic') return false;
  const cc = (r.headers?.get?.('cache-control') || '').toLowerCase();
  if (cc.includes('no-store') || cc.includes('private')) return false;
  return true;
};

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (!inScope(url)) return;
  const rel = url.pathname.slice(SCOPE.pathname.length);
  // Sondeo explícito del build publicado: siempre red, nunca caché.
  if (rel === 'build.json' && url.searchParams.has('probe')) return;
  if (req.mode === 'navigate' && (rel === '' || rel === 'index.html')) {
    e.respondWith(caches.open(V).then(async (c) => (await c.match('index.html')) || fetch(req)));
    return;
  }
  e.respondWith((async () => {
    const c = await caches.open(V);
    const hit = await c.match(req, { ignoreSearch: false }) || (url.search ? null : await c.match(rel));
    if (hit) return hit;
    // Fuera del precache: red primero, y solo guarda rutas explícitamente permitidas (sin query ni no-store).
    try {
      const r = await fetch(req);
      if (cacheableRuntimePath(rel, url.search) && canStoreResponse(r)) {
        c.put(req, r.clone()).catch(() => {});
      }
      return r;
    } catch (err) {
      const any = await c.match(req, { ignoreSearch: true });
      if (any) return any;
      throw err;
    }
  })());
});
