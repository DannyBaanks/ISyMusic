// Importación consistente, caché de MusicBrainz y preservación de metadatos del usuario.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createExclusive, commitTrack, hasSpace, repairAudio } from '../web/importer.js';
import { createMbCache, cachedIdentify, mbKey, TTL } from '../web/mb-cache.js';
import { mergeMatch, sleep, mbFetch, identify } from '../web/enrich.js';

const memStore = () => { const m = new Map(); return { m, get: async (k) => m.get(k), set: async (k, v) => { m.set(k, v); }, del: async (k) => { m.delete(k); } }; };

test('importación: exclusión mutua (la segunda no corre en paralelo)', async () => {
  const ex = createExclusive(); let release; const gate = new Promise((r) => (release = r));
  const a = ex.run(() => gate.then(() => 'a'));
  assert.equal(ex.busy, true); assert.equal(await ex.run(() => 'b'), null);
  release(); assert.equal(await a, 'a'); assert.equal(ex.busy, false);
  assert.equal(await ex.run(() => 'c'), 'c');
});

function deps(failAt) {
  const s = { audio: new Map(), covers: new Map(), tracks: new Map() };
  const maybe = (k) => { if (failAt === k) throw new Error('fallo ' + k); };
  return { s, d: {
    saveAudio: async (id, f) => { maybe('audio'); s.audio.set(id, f); return 'idb'; },
    removeAudio: async (id) => { s.audio.delete(id); },
    putCover: async (id, b) => { maybe('cover'); s.covers.set(id, b); },
    delCover: async (id) => { s.covers.delete(id); },
    putTrack: async (t) => { maybe('track'); s.tracks.set(t.id, t); },
  } };
}
test('importación: commit audio -> portada -> catálogo y reversión ante fallo parcial', async () => {
  for (const failAt of [null, 'audio', 'cover', 'track']) {
    const { s, d } = deps(failAt);
    const p = commitTrack({ id: 'x', file: 'F', meta: { cover: 'C' }, deps: d, build: (storage) => ({ id: 'x', storage }) });
    if (!failAt) { assert.equal((await p).storage, 'idb'); assert.equal(s.audio.size + s.covers.size + s.tracks.size, 3); continue; }
    await assert.rejects(p, new RegExp(failAt));
    assert.equal(s.audio.size, 0, `${failAt}: sin audio huérfano`); assert.equal(s.covers.size, 0); assert.equal(s.tracks.size, 0);
  }
});

test('reimportar recupera el audio perdido o cortado y no toca el que está bien', async () => {
  const file = { size: 10 };
  const run = async (load, extra = {}) => {
    const log = [];
    const st = await repairAudio({ id: 'x', storage: 'opfs' }, file, { loadAudio: load, removeAudio: async (id, s) => { log.push('quita ' + s); }, saveAudio: async (id) => { log.push('guarda ' + id); return 'idb'; }, ...extra });
    return { st, log };
  };
  const missing = async () => { throw Object.assign(new Error(), { name: 'NotFoundError' }); };
  const fixed = { st: 'idb', log: ['quita opfs', 'quita idb', 'guarda x'] };
  assert.deepEqual(await run(async () => ({ size: 10 })), { st: null, log: [] });
  assert.deepEqual(await run(missing), fixed);
  assert.deepEqual(await run(async () => undefined), fixed);
  assert.deepEqual(await run(async () => ({ size: 4 })), fixed);
  assert.equal(await repairAudio(undefined, file, {}), null); // solo se conoce por un SHA anterior
  await assert.rejects(run(async () => { throw new Error('bloqueado'); }), /bloqueado/); // un fallo pasajero no borra nada
  await assert.rejects(run(missing, { room: async () => false }), /insuficiente/);
});

test('caché MB: clave normalizada (acentos, mayúsculas, signos, duración en cubetas)', () => {
  assert.equal(mbKey({ title: 'Testarudo Y Al Rescate', artist: 'Tino El Pingüino', duration: 181 }), mbKey({ title: 'testarudo y al rescate!', artist: 'TINO EL PINGUINO', duration: 179 }));
  assert.notEqual(mbKey({ title: 'A', artist: 'B', duration: 100 }), mbKey({ title: 'A', artist: 'B', duration: 200 }));
});

test('caché MB: hit evita la red, TTL caduca, errores no se cachean, límite LRU', async () => {
  let now = 1e12; const st = memStore(); const cache = createMbCache({ store: st, max: 3, now: () => now });
  let calls = 0; const ident = cachedIdentify(async (t) => { calls++; if (t.title === 'err') throw new Error('503'); return { status: t.title === 'none' ? 'none' : 'match', data: { title: t.title } }; }, cache);
  const t = { title: 'Uno', artist: 'X', duration: 60 };
  await ident(t); const r2 = await ident({ ...t, title: 'uno' });
  assert.equal(calls, 1); assert.equal(r2.cached, true);
  now += TTL.match + 1; await ident(t); assert.equal(calls, 2, 'caducado -> red');
  await assert.rejects(ident({ title: 'err' })); await assert.rejects(ident({ title: 'err' })); assert.equal(calls, 4, 'errores no se cachean');
  await ident({ title: 'none' }); now += TTL.none + 1; await ident({ title: 'none' }); assert.equal(calls, 6);
  for (const n of ['a', 'b', 'c', 'd']) { now++; await ident({ title: n }); }
  assert.equal(await cache.size(), 3);
  await cache.flush(); assert.ok(st.m.get('mbcache-index'), 'índice persistido');
});

test('enriquecimiento: tags del archivo y portada del usuario se preservan', () => {
  const data = { title: 'MB T', artist: 'MB A', album: 'MB Album', year: '1999', releaseId: 'r' };
  const t = { title: 'Mine', artist: 'Me', album: 'Mi Álbum', year: '', hasCover: true, coverSource: 'user' };
  const r = mergeMatch(t, data);
  assert.equal(t.title, 'Mine'); assert.equal(t.album, 'Mi Álbum'); assert.equal(t.year, '1999'); assert.equal(r.needsCover, false);
  const forced = { title: 'Mine', artist: 'Me', album: '', hasCover: true, coverSource: 'user' };
  assert.equal(mergeMatch(forced, data, { force: true }).needsCover, false, 'ni forzando se reemplaza la portada del usuario');
  assert.equal(forced.title, 'MB T');
  const edited = { title: 'Corregido', artist: 'Yo', userEdited: true };
  mergeMatch(edited, data, { force: true }); assert.equal(edited.title, 'Corregido');
  assert.equal(mergeMatch({ hasCover: false }, data).needsCover, true);
  assert.equal(mergeMatch({ hasCover: true, coverSource: 'coverartarchive:release/x' }, data, { force: true }).needsCover, true);
  const o = { title: 'O', artist: 'A' }; mergeMatch(o, data); assert.deepEqual(o.orig, { title: 'O', artist: 'A', album: undefined, year: undefined });
});

test('enriquecimiento: la espera del rate limit se cancela al instante', async () => {
  const c = new AbortController(); const t0 = Date.now();
  const p = sleep(10_000, c.signal); setTimeout(() => c.abort(), 20);
  await assert.rejects(p, { name: 'AbortError' }); assert.ok(Date.now() - t0 < 1000);
});

test('enriquecimiento: respeta 1 req/s y Retry-After en 503', async () => {
  const times = []; let n = 0;
  const f = async () => { times.push(Date.now()); n++; return n === 1 ? { status: 503, ok: false, headers: { get: () => '1' } } : { status: 200, ok: true, json: async () => ({ recordings: [] }) }; };
  const r = await identify({ title: 'x', artist: 'y' }, undefined, f);
  assert.equal(r.status, 'none'); assert.equal(times.length, 2);
  assert.ok(times[1] - times[0] >= 2900, `reintento esperó ${times[1] - times[0]} ms`);
  const t0 = Date.now(); await mbFetch('/x', undefined, async () => ({ ok: true, status: 200, json: async () => ({}) }));
  assert.ok(Date.now() - t0 >= 1000, 'separación mínima entre peticiones');
});

test('la cuota opcional no bloquea IndexedDB y respeta el margen cuando hay datos', async () => {
  for (const storage of [undefined, {}, { estimate: async () => { throw new Error('denegado'); } }]) {
    assert.equal(await hasSpace(storage, 100), true);
  }
  const storage = { estimate: async () => ({ usage: 900, quota: 1000 }) };
  assert.equal(await hasSpace(storage, 100), false);
  assert.equal(await hasSpace(storage, 90), true);
});
