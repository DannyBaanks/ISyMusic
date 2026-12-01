import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { db, transactionDone } from '../web/db.js';

test('IndexedDB: éxito de solicitud seguido de aborto no confirma la transacción', async () => {
  const r = indexedDB.open('abort-test', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('items');
  const database = await new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
  const tx = database.transaction('items', 'readwrite'); const done = transactionDone(tx);
  const put = tx.objectStore('items').put('value', 'key');
  put.onsuccess = () => tx.abort();
  await assert.rejects(done, { name: 'AbortError' });
  const read = database.transaction('items').objectStore('items').get('key');
  assert.equal(await new Promise((resolve) => { read.onsuccess = () => resolve(read.result); }), undefined);
  database.close();
});

test('actualización condicional de track no lo recrea tras borrarlo', async () => {
  await db.put('tracks', { id: 'removed', title: 'before' });
  await db.del('tracks', 'removed');
  assert.equal(await db.changeTrack('removed', (t) => ({ ...t, title: 'after' })), null);
  assert.equal(await db.get('tracks', 'removed'), undefined);
});

test('fallos OPFS limpian archivo nuevo y conservan archivo existente', async () => {
  const files = new Map([['existing', 'safe']]); let failure = '';
  const dir = {
    async getFileHandle(id, opts) {
      if (!files.has(id) && !opts?.create) throw new DOMException('missing', 'NotFoundError');
      if (!files.has(id)) files.set(id, 'created');
      return { async createWritable() { if (failure === 'open' && id !== '.probe') throw new Error('open'); return {
        async write() { if (failure === 'write' && id !== '.probe') throw new Error('quota'); },
        async close() { if (failure === 'close' && id !== '.probe') throw new Error('close'); }, async abort() {},
      }; } };
    }, async removeEntry(id) { files.delete(id); },
  };
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { storage: { getDirectory: async () => ({ getDirectoryHandle: async () => dir }) } } });
  const { saveAudio } = await import('../web/db.js?opfs-test');
  for (const stage of ['open', 'write', 'close']) {
    failure = stage;
    await assert.rejects(saveAudio('new-' + stage, new Blob(['test'])));
    assert.equal(files.has('new-' + stage), false);
  }
  failure = '';
  await assert.rejects(saveAudio('existing', new Blob(['other'])), /already exists/);
  assert.equal(files.get('existing'), 'safe');
});
