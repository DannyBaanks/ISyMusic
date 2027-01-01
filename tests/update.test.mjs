// Identidad del build, política de actualización y Service Worker (estático + simulado).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdtempSync, cpSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { createHash, webcrypto } from 'node:crypto';
import { busyReason, describeUpdate, createUpdater, CHECK_TIMEOUT_MSG } from '../web/update.js';
import { BUILD } from '../web/build-info.js';

const sw = readFileSync('web/sw.js', 'utf8');
const SHELL = JSON.parse(sw.match(/const SHELL = (\[[^\]]*\]);/)[1].replace(/'/g, '"'));

test('build-info del repo es el valor de desarrollo (CI lo estampa)', () => {
  assert.equal(BUILD.sha, 'dev'); assert.equal(BUILD.version, JSON.parse(readFileSync('package.json', 'utf8')).version);
});

test('precache: todos los archivos existen y todo módulo importado por app.js está precacheado', () => {
  for (const p of SHELL) assert.ok(existsSync(join('web', p)), p);
  const app = readFileSync('web/app.js', 'utf8');
  const imports = [...app.matchAll(/from '\.\/([^']+)'/g)].map((m) => m[1]);
  for (const f of new Set(imports)) assert.ok(SHELL.includes(f), `app.js importa ${f} y no está en SHELL`);
  for (const f of ['cover-fx.js', 'cover-palette.js', 'dsp-route.js', 'playback.js', 'update.js', 'ipa-link.js', 'index.html', 'app.css']) assert.ok(SHELL.includes(f), f);
  for (const m of [...readFileSync('web/index.html', 'utf8').matchAll(/(?:src|href)="([^":]+)"/g)].map((x) => x[1]))
    assert.ok(SHELL.includes(m), `index.html referencia ${m} fuera del precache`);
});

test('stamp-build: SHA, fecha y caché por build coherentes en sw.js, build-info.js y build.json', () => {
  const d = mkdtempSync(join(tmpdir(), 'isym-stamp-'));
  cpSync('web', join(d, 'web'), { recursive: true }); cpSync('package.json', join(d, 'package.json'));
  execFileSync('node', [join(process.cwd(), 'scripts/stamp-build.mjs'), '--sha', 'ABCDEF1234567890abcdef1234567890abcdef12', '--date', '2026-11-30T00:00:00.000Z'], { cwd: d });
  const bj = JSON.parse(readFileSync(join(d, 'web/build.json'), 'utf8'));
  assert.equal(bj.sha, 'abcdef1234567890abcdef1234567890abcdef12'); assert.equal(bj.short, 'abcdef1');
  assert.equal(bj.cache, `isymusic-shell-${bj.version}-abcdef1`);
  assert.ok(readFileSync(join(d, 'web/sw.js'), 'utf8').includes(`const BUILD = ${JSON.stringify(bj)};`));
  assert.ok(readFileSync(join(d, 'web/build-info.js'), 'utf8').includes(`export const BUILD = ${JSON.stringify(bj)};`));
  // Simula un checkout de Windows: ambos marcadores deben funcionar con CRLF.
  for (const name of ['sw.js', 'build-info.js']) {
    const path = join(d, 'web', name);
    writeFileSync(path, readFileSync(path, 'utf8').replace(/\r?\n/g, '\r\n'));
  }
  execFileSync('node', [join(process.cwd(), 'scripts/stamp-build.mjs'), '--sha', 'ABCDEF1234567890abcdef1234567890abcdef12', '--date', '2026-11-30T00:00:00.000Z'], { cwd: d });
  assert.ok(readFileSync(join(d, 'web/sw.js'), 'utf8').includes(`const BUILD = ${JSON.stringify(bj)};`));
  assert.ok(readFileSync(join(d, 'web/sw.js'), 'utf8').includes('const INTEGRITY = {'));
  assert.ok(readFileSync(join(d, 'web/build-info.js'), 'utf8').includes(`export const BUILD = ${JSON.stringify(bj)};`));
  assert.throws(() => execFileSync('node', [join(process.cwd(), 'scripts/stamp-build.mjs'), '--sha', 'nope'], { cwd: d, stdio: 'pipe' }));
});

test('CI valida el build aislado y Pages solo publica la retirada', () => {
  const wf = readFileSync('.github/workflows/pages.yml', 'utf8');
  assert.match(wf, /node scripts\/build-dedicated.mjs dist\/ISyMusic/);
  assert.match(wf, /name: isymusic-vercel-.*\s+path: dist\//);
  assert.match(wf, /upload-pages-artifact@v3\s+with: \{ path: legacy-pages \}/);
  const config = JSON.parse(readFileSync('vercel.json', 'utf8'));
  assert.equal(config.outputDirectory, 'dist');
  assert.match(config.buildCommand, /VERCEL_GIT_COMMIT_SHA .*build-dedicated.mjs dist\/ISyMusic/);
  assert.doesNotMatch(readFileSync('legacy-pages/index.html','utf8'), /<script/i);
  assert.match(readFileSync('legacy-pages/sw.js','utf8'), /registration.unregister/);
});

test('busyReason y describeUpdate', () => {
  assert.equal(busyReason({}), null);
  assert.equal(busyReason({ playing: true }), 'playing');
  assert.equal(busyReason({ playing: true, importing: true }), 'importing');
  const act = { sha: 'aaa1111' };
  assert.equal(describeUpdate({ supported: false }, act).status, 'unsupported');
  assert.equal(describeUpdate({ supported: true, waiting: true, waitingBuild: { sha: 'bbb2222', short: 'bbb2222' } }, act).canApply, true);
  assert.equal(describeUpdate({ supported: true, serverBuild: { sha: 'bbb2222' } }, act).status, 'published');
  assert.equal(describeUpdate({ supported: true, serverBuild: { sha: 'aaa1111' }, lastCheck: 1 }, act).status, 'current');
});

// --------- updater con un Service Worker falso ---------
class FakeWorker extends EventTarget { constructor(build) { super(); this.build = build; this.msgs = []; }
  postMessage(m, ports) { this.msgs.push(m.type); if (m.type === 'GET_BUILD') ports[0].postMessage(this.build); } }
function fakeSW() {
  const reg = new EventTarget(); reg.installing = null; reg.waiting = null; reg.update = async () => {};
  const sw = new EventTarget(); sw.controller = new FakeWorker({ sha: 'old' }); sw.register = async () => reg;
  return { sw, reg };
}

test('updater: no aplica si hay trabajo en curso; aplica tras persistir y recarga solo al cambiar de controlador', async () => {
  const { sw, reg } = fakeSW(); let busy = 'importing', persisted = 0, reloaded = 0;
  const u = createUpdater({ build: { sha: 'old' }, sw, isBusy: () => busy, beforeApply: async () => { persisted++; }, reload: () => reloaded++ });
  await u.register();
  assert.deepEqual(await u.apply(), { ok: false, reason: 'none' });
  reg.waiting = new FakeWorker({ sha: 'new', short: 'new' }); await u.refresh();
  assert.equal(u.st.waiting, true); assert.equal(u.st.waitingBuild.sha, 'new');
  assert.deepEqual(await u.apply(), { ok: false, reason: 'importing' }); assert.equal(persisted, 0);
  sw.dispatchEvent(new Event('controllerchange')); assert.equal(reloaded, 0, 'cambio de controlador ajeno (p. ej. primera instalación) no recarga');
  busy = null;
  assert.deepEqual(await u.apply(), { ok: true }); assert.equal(persisted, 1);
  assert.deepEqual(reg.waiting.msgs.slice(-1), ['SKIP_WAITING']);
  sw.dispatchEvent(new Event('controllerchange')); assert.equal(reloaded, 1);
});

// --------- Service Worker real en un sandbox vm ---------
function loadSW({ build, served, keys = [], broken = null }) {
  const files = Object.fromEntries(SHELL.map((p) => [p, p === 'build.json' ? JSON.stringify(served) : `file:${p}`]));
  const hashes = Object.fromEntries(Object.entries(files).map(([p, content]) => [p, createHash('sha256').update(content).digest('hex')]));
  const listeners = {}, caches = new Map(), deleted = [];
  let skipped = 0, claimed = 0;
  const mkCache = (n) => { if (!caches.has(n)) caches.set(n, new Map()); const m = caches.get(n);
    return { put: async (k, r) => m.set(String(k), r), match: async (k) => m.get(typeof k === 'string' ? k : new URL(k.url).pathname.split('/').pop()) }; };
  for (const k of keys) caches.set(k, new Map());
  const ctx = {
    URL, crypto: webcrypto, Request: class { constructor(u, o) { this.url = 'https://x.test/ISyMusic/' + u; this.cache = o?.cache; } }, console,
    self: { registration: { scope: 'https://x.test/ISyMusic/' }, addEventListener: (k, f) => (listeners[k] = f), skipWaiting: () => skipped++, clients: { claim: async () => claimed++ } },
    caches: { open: async (n) => mkCache(n), keys: async () => [...caches.keys()], delete: async (k) => { deleted.push(k); return caches.delete(k); } },
    fetch: async (req) => { assert.equal(req.cache, 'reload', 'precache sin caché HTTP'); const name = req.url.split('/ISyMusic/')[1];
      if (broken?.network === name) throw new Error('network');
      const content = broken?.asset === name ? 'altered' : files[name];
      return { ok: broken?.missing !== name, status: 404, clone() { return this; }, json: async () => JSON.parse(content), arrayBuffer: async () => new TextEncoder().encode(content).buffer, name }; },
  };
  vm.runInNewContext(sw.replace(/\/\/ @@BUILD_START@@\r?\n[\s\S]*?\/\/ @@BUILD_END@@/, `const BUILD = ${JSON.stringify(build)};`).replace(/\/\/ @@INTEGRITY_START@@\r?\n[\s\S]*?\/\/ @@INTEGRITY_END@@/, `const INTEGRITY = ${JSON.stringify(hashes)};`), ctx);
  const run = async (k) => { let p; listeners[k]({ waitUntil: (x) => (p = x) }); await p; };
  return { run, caches, deleted, get skipped() { return skipped; }, get claimed() { return claimed; } };
}
const B2 = { version: '2.0.0', sha: 'b2b2b2b', short: 'b2b2b2b', cache: 'isymusic-shell-2.0.0-b2b2b2b' };

test('SW install: rechaza un build mixto (servidor con otro SHA)', async () => {
  const s = loadSW({ build: B2, served: { sha: 'a1a1a1a' } });
  await assert.rejects(s.run('install'), /build mixto/);
  assert.equal(s.caches.get(B2.cache)?.size || 0, 0, 'nada se escribe si el build no coincide');
});

test('SW install: precachea todo el shell; sin skipWaiting salvo migración v1..v7', async () => {
  const s = loadSW({ build: B2, served: B2 });
  await s.run('install'); assert.equal(s.caches.get(B2.cache).size, SHELL.length); assert.equal(s.skipped, 0);
  const m = loadSW({ build: B2, served: B2, keys: ['isymusic-shell-v7'] });
  await m.run('install'); assert.equal(m.skipped, 1);
});

test('SW activate: borra solo cachés isymusic-shell-* antiguas; nunca otras ni el audio', async () => {
  const s = loadSW({ build: B2, served: B2, keys: ['isymusic-shell-v7', 'isymusic-shell-2.0.0-a1a1a1a', 'otro-proyecto-v1', 'workbox-precache'] });
  await s.run('activate');
  assert.deepEqual(s.deleted.sort(), ['isymusic-shell-2.0.0-a1a1a1a', 'isymusic-shell-v7']);
  assert.equal(s.claimed, 1);
  assert.doesNotMatch(sw, /indexedDB|getDirectory|removeEntry/, 'el SW no toca IndexedDB ni OPFS');
});

test('SW fetch: ignora otros proyectos del mismo origen, POST y el sondeo de build', async () => {
  const listeners = {};
  vm.runInNewContext(sw, { URL, console, caches: { open: async () => ({ match: async () => ({}) }) }, fetch: async () => ({}), self: { registration: { scope: 'https://x.test/ISyMusic/' }, addEventListener: (k, f) => (listeners[k] = f) } });
  const hit = (url, method = 'GET', mode = 'cors') => { let used = false; listeners.fetch({ request: { url, method, mode }, respondWith: () => { used = true; } }); return used; };
  assert.equal(hit('https://x.test/OtroProyecto/app.js'), false);
  assert.equal(hit('https://x.test/ISyMusicOtro/app.js'), false);
  assert.equal(hit('https://musicbrainz.org/ws/2/recording'), false);
  assert.equal(hit('https://x.test/ISyMusic/app.js', 'POST'), false);
  assert.equal(hit('https://x.test/ISyMusic/build.json?probe=1'), false);
  assert.equal(hit('https://x.test/ISyMusic/app.js'), true);
});

test('updater falla cerrado en error de persistencia y permite reintentar, incluso forzado', async () => {
  const { sw, reg } = fakeSW(); let fail = true;
  const u = createUpdater({ build: { sha: 'old' }, sw, isBusy: () => 'playing', beforeApply: async () => { if (fail) throw new Error('quota'); } });
  await u.register(); reg.waiting = new FakeWorker({ sha: 'new' });
  assert.equal((await u.apply({ force: true })).reason, 'persistence');
  assert.ok(!reg.waiting.msgs.includes('SKIP_WAITING')); assert.match(u.st.error, /quota/);
  fail = false; assert.equal((await u.apply({ force: true })).ok, true);
  assert.ok(reg.waiting.msgs.includes('SKIP_WAITING'));
});

test('updater comprueba actividad otra vez tras persistir y fuerza solo reproducción', async () => {
  const { sw, reg } = fakeSW(); let busy = null, release;
  const u = createUpdater({ build: { sha: 'old' }, sw, isBusy: () => busy, beforeApply: () => new Promise((r) => { release = r; }) });
  await u.register(); reg.waiting = new FakeWorker({ sha: 'new' });
  const p = u.apply(); busy = 'enriching'; release();
  assert.equal((await p).reason, 'enriching'); assert.ok(!reg.waiting.msgs.includes('SKIP_WAITING'));
  assert.equal((await u.apply({ force: true })).reason, 'enriching');
  busy = 'importing'; assert.equal((await u.apply({ force: true })).reason, 'importing');
});


test('SW install: rechaza assets antiguos, alterados, ausentes y fallos de red; permite reintento', async () => {
  for (const broken of [{ asset: 'app.js' }, { asset: 'app.css' }, { missing: 'meta.js' }, { network: 'app.js' }]) {
    const s = loadSW({ build: B2, served: B2, keys: ['isymusic-shell-old'], broken });
    await assert.rejects(s.run('install'));
    assert.ok(s.caches.has('isymusic-shell-old'));
    assert.equal(s.caches.get(B2.cache)?.size || 0, 0);
  }
  const s = loadSW({ build: B2, served: B2, keys: ['isymusic-shell-old'] });
  await s.run('install'); assert.equal(s.caches.get(B2.cache).size, SHELL.length);
});

test('updater: una red sin internet no deja «Buscando» para siempre (tope de la búsqueda)', async () => {
  const { sw, reg } = fakeSW(); reg.update = () => new Promise(() => {}); // nunca responde
  const realFetch = globalThis.fetch; globalThis.fetch = () => new Promise(() => {});
  try {
    const u = createUpdater({ build: { sha: 'old' }, sw, checkTimeoutMs: 60 });
    await u.register();
    const st = await u.check();
    assert.equal(st.checking, false);
    assert.equal(st.error, CHECK_TIMEOUT_MSG);
    assert.equal(describeUpdate(st, { sha: 'old' }).status, 'error');
  } finally { globalThis.fetch = realFetch; }
});
