import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { db, deleteAudio, wipeLibraryData } from '../web/db.js';
import { commitTrack } from '../web/importer.js';
import { rehashTrack, resumeRehash } from '../web/tag-write.js';

test('C02: commitTrack recupera audio huérfano verificado y rechaza si pertenece a transacción pendiente', async () => {
  const blobs = new Map([['orphan1', 'old-bytes'], ['busy1', 'in-flight']]);
  const tracks = new Map();
  const makeDeps = (reclaimable) => ({
    async saveAudio(id, file) {
      if (blobs.has(id)) throw new Error('Audio already exists');
      blobs.set(id, file);
      return 'opfs';
    },
    async removeAudio(id) { blobs.delete(id); },
    async putCover() {},
    async delCover() {},
    async putTrack(t) { tracks.set(t.id, t); },
    canReclaimOrphan: async (id) => reclaimable.has(id),
  });

  // Control negativo: no reclama si no está autorizado (p. ej. transacción pendiente)
  await assert.rejects(
    commitTrack({ id: 'busy1', file: 'new', meta: {}, build: (s) => ({ id: 'busy1', storage: s }), deps: makeDeps(new Set()) }),
    /already exists/,
  );
  assert.equal(blobs.get('busy1'), 'in-flight');

  // Recuperación legítima de huérfano verificado
  const t = await commitTrack({
    id: 'orphan1', file: 'fresh-bytes', meta: {}, build: (s) => ({ id: 'orphan1', storage: s }),
    deps: makeDeps(new Set(['orphan1'])),
  });
  assert.equal(t.id, 'orphan1');
  assert.equal(blobs.get('orphan1'), 'fresh-bytes');
  assert.equal(tracks.get('orphan1').storage, 'opfs');
});

test('C04: deleteAudio borra tracks+covers atómicamente y reporta error de borrado OPFS sin silenciarlo', async () => {
  const dir = {
    async removeEntry() { throw new DOMException('locked', 'NoModificationAllowedError'); },
  };
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { storage: { getDirectory: async () => ({ getDirectoryHandle: async () => dir }) } },
  });
  await db.put('tracks', { id: 'del-err', title: 'T', storage: 'opfs' });
  await db.put('covers', new Blob(['img']), 'del-err');
  const res = await deleteAudio({ id: 'del-err', storage: 'opfs' });
  assert.equal(res.ok, false);
  assert.equal(res.audioError?.name, 'NoModificationAllowedError');
  assert.equal(await db.get('tracks', 'del-err'), undefined);
  assert.equal(await db.get('covers', 'del-err'), undefined);
});

test('C05: rehashTrack ante fallo post-commit en migrateRefs devuelve partial y resumeRehash completa idempotente', async () => {
  const tracks = new Map([['old', { id: 'old', title: 'A', storage: 'idb', hasCover: false }]]);
  const audio = new Map([['old', 'bytes-old']]);
  let pending = null;
  let migrated = false;

  const baseDeps = {
    async saveAudio(id, b) { audio.set(id, b); return 'idb'; },
    async removeAudio(id) { audio.delete(id); },
    async getCover() { return null; },
    async putCover() {},
    async delCover() {},
    async getTrack(id) { return tracks.get(id); },
    async putTrack(t) { tracks.set(t.id, t); },
    async delTrack(id) { tracks.delete(id); },
    async setPending(p) { pending = p; },
    async dropOld({ oldId }) { tracks.delete(oldId); audio.delete(oldId); },
  };

  // Fault injection: migrateRefs falla DESPUÉS del commit de newId
  let caught = null;
  await assert.rejects(async () => {
    try {
      await rehashTrack({
        track: tracks.get('old'),
        blob: new Blob(['bytes-new']),
        newId: 'new',
        deps: {
          ...baseDeps,
          async migrateRefs() { throw new Error('IDB transient failure'); },
        },
      });
    } catch (e) { caught = e; throw e; }
  }, /IDB transient failure/);
  assert.equal(caught?.rehashCommitted, true, 'error post-commit debe marcar rehashCommitted');
  assert.equal(caught?.newId, 'new');
  assert.ok(tracks.has('new'), 'newId debe permanecer persistido tras commit boundary');
  assert.ok(pending && pending.newId === 'new', 'pending debe permanecer para recuperación');

  // Reanudación idempotente al arrancar
  const resumed = await resumeRehash(pending, {
    ...baseDeps,
    async migrateRefs(oldId, newId) { migrated = (oldId === 'old' && newId === 'new'); },
  });
  assert.equal(resumed, 'completed');
  assert.equal(migrated, true);
  assert.equal(pending, null);
  assert.equal(tracks.has('old'), false);
  assert.equal(tracks.has('new'), true);
});

test('C06: audioBackend comparte una única promesa ante llamadas concurrentes', async () => {
  let probeCreates = 0;
  const files = new Map();
  const dir = {
    async getFileHandle(name, opts) {
      if (opts?.create) { probeCreates++; files.set(name, ''); }
      return {
        async createWritable() {
          return {
            async write(v) { files.set(name, v); },
            async close() {},
          };
        },
      };
    },
    async removeEntry(name) { files.delete(name); },
  };
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { storage: { getDirectory: async () => ({ getDirectoryHandle: async () => dir }) } },
  });
  const { audioBackend } = await import('../web/db.js?concurrent-probe');
  const [a, b, c] = await Promise.all([audioBackend(), audioBackend(), audioBackend()]);
  assert.equal(a, 'opfs');
  assert.equal(b, 'opfs');
  assert.equal(c, 'opfs');
  assert.equal(probeCreates, 1, 'solo debe ejecutarse un probe concurrente');
});

test('C08: wipeLibraryData limpia biblioteca y huérfanos OPFS pero preserva credenciales en kv', async () => {
  const opfsFiles = new Map([['orphan-opfs', 'bytes']]);
  const dir = {
    async *keys() { for (const k of opfsFiles.keys()) yield k; },
    async removeEntry(k) { opfsFiles.delete(k); },
  };
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { storage: { getDirectory: async () => ({ getDirectoryHandle: async () => dir }) } },
  });
  await db.put('tracks', { id: 't1', title: 'Song' });
  await db.put('blobs', new Blob(['x']), 'orphan-idb');
  await db.put('playlists', { id: 'pl_1', name: 'P', trackIds: ['t1'] });
  await db.put('kv', { key: 'kept-secret' }, 'discovery');
  await db.put('kv', { queue: ['t1'], qi: 0 }, 'state');

  await wipeLibraryData();

  assert.deepEqual(await db.all('tracks'), []);
  assert.deepEqual(await db.all('blobs'), []);
  assert.deepEqual(await db.all('playlists'), []);
  assert.equal(await db.get('kv', 'state'), undefined);
  assert.equal(opfsFiles.size, 0, 'huérfanos OPFS eliminados');
  assert.deepEqual(await db.get('kv', 'discovery'), { key: 'kept-secret' }, 'credenciales preservadas');
});
