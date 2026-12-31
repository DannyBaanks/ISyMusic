import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BACKUP_LIMITS, readCatalogBackup, validateCatalogBackup } from '../web/backup.js';
import { META_LIMITS, readMeta } from '../web/meta.js';
import { MEDIA_LIMITS, Sha256, sha256File } from '../web/sha256.js';

test('SHA-256 incremental conserva los hashes estándar', () => {
  const bytes = new TextEncoder().encode('abc');
  const hash = new Sha256().update(bytes.subarray(0, 1)).update(bytes.subarray(1)).hex();
  assert.equal(hash, 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(new Sha256().hex(), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
});

test('hash de medios rechaza el exceso antes de leer o crear un worker', async () => {
  let read = false, workers = 0;
  const file = { size: MEDIA_LIMITS.maxBytes + 1, slice() { read = true; throw new Error('no debe leer'); } };
  class FakeWorker { constructor() { workers++; } }
  await assert.rejects(sha256File(file, { WorkerClass: FakeWorker }), /demasiado grande/);
  assert.equal(read, false); assert.equal(workers, 0);
});

test('hash de medios lee un solo bloque acotado por turno', async () => {
  const reads = [];
  const file = {
    size: MEDIA_LIMITS.hashChunkBytes * 2 + 7,
    slice(start, end) { reads.push([start, end]); return new Blob([new Uint8Array(end - start)]); },
  };
  class InlineWorker {
    postMessage(message) {
      queueMicrotask(() => {
        if (message.type === 'start') { this.hash = new Sha256(); this.onmessage({ data: { type: 'ready' } }); }
        else if (message.type === 'chunk') { this.hash.update(message.chunk); this.onmessage({ data: { type: 'accepted' } }); }
        else this.onmessage({ data: { type: 'digest', hex: this.hash.hex() } });
      });
    }
    terminate() {}
  }
  assert.match(await sha256File(file, { WorkerClass: InlineWorker }), /^[a-f0-9]{64}$/);
  assert.deepEqual(reads.map(([a, b]) => b - a), [MEDIA_LIMITS.hashChunkBytes, MEDIA_LIMITS.hashChunkBytes, 7]);
});

test('respaldo sobre el límite se rechaza antes de abrir su stream', async () => {
  let opened = false;
  class ObservedBlob extends Blob { stream() { opened = true; return super.stream(); } }
  const file = new ObservedBlob([new Uint8Array(BACKUP_LIMITS.maxBytes + 1)]);
  await assert.rejects(readCatalogBackup(file), /demasiado grande/);
  assert.equal(opened, false);
});

test('respaldo normal se decodifica y conserva la validación existente', async () => {
  const raw = JSON.stringify({ app: 'isymusic', version: 1, tracks: [], playlists: [], history: [] });
  const text = await readCatalogBackup(new Blob([raw], { type: 'application/json' }));
  assert.equal(text, raw);
  assert.equal(validateCatalogBackup(text).version, 1);
});

test('cabeceras de metadatos sobredimensionadas no provocan lecturas proporcionales', async () => {
  const declared = META_LIMITS.maxAtomOrTagBytes + 1;
  const syncsafe = [(declared >>> 21) & 127, (declared >>> 14) & 127, (declared >>> 7) & 127, declared & 127];
  const header = new Uint8Array([0x49,0x44,0x33,4,0,0,...syncsafe]);
  const reads = [];
  const file = {
    name: 'grande.mp3', type: 'audio/mpeg', size: 10 + declared,
    slice(start, end) { reads.push([start, end]); return new Blob([header.subarray(start, end)]); },
  };
  await assert.rejects(readMeta(file), /ID3 demasiado grande/);
  assert.deepEqual(reads, [[0, 10]]);
});

test('átomo MP4 sobredimensionado se rechaza leyendo solo sus cabeceras', async () => {
  const declared = META_LIMITS.maxAtomOrTagBytes + 1;
  const header = new Uint8Array(16);
  header.set([declared >>> 24, declared >>> 16, declared >>> 8, declared, 0x6d, 0x6f, 0x6f, 0x76]);
  const reads = [];
  const file = {
    name: 'grande.m4a', type: 'audio/mp4', size: declared,
    slice(start, end) { reads.push([start, end]); return new Blob([header.subarray(start, end)]); },
  };
  await assert.rejects(readMeta(file), /MP4 demasiado grandes/);
  assert.deepEqual(reads, [[0, 10], [0, 16]]);
});

test('la PWA precachea los módulos y workers de importación', () => {
  const sw = readFileSync(new URL('../web/sw.js', import.meta.url), 'utf8');
  const shell = JSON.parse(sw.match(/const SHELL = (\[[^\]]*\]);/)[1].replace(/'/g, '"'));
  for (const file of ['sha256.js', 'hash-worker.js', 'meta.js', 'meta-worker.js']) assert.ok(shell.includes(file));
});
