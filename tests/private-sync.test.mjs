import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { db } from '../web/db.js';
import { metadata, parsePair, fetchAudio, AUDIO_CHUNK, MAX_AUDIO } from '../web/private-sync.js';

test('solo metadatos de la canción, sin ruta, portada, audio ni claves', () => {
  const track = { id: 'a', title: 'Música', artist: 'Artista', addedAt: 123 };
  assert.deepEqual(metadata({ ...track, fileName: 'private', storage: 'private', cover: 'private', apiKey: 'private' }), track);
});
test('vinculación limitada al HTTPS privado sin credenciales en URL', () => {
  const url = 'https://demo.example.ts.net:10443', key = 'a'.repeat(64);
  assert.deepEqual(parsePair(url + ' ' + key), { url, key });
  for (const invalid of ['http://demo.example.ts.net:10443','https://demo.ts.net.other:10443',url+'/?query=1','https://a@demo.ts.net:10443'])
    assert.equal(parsePair(invalid + ' ' + key), null);
});
test('la cola conserva escuchas pendientes por separado y solo quita las confirmadas', async () => {
  await db.put('kv', {example:true}, 'musicSync.v1');
  await db.put('kv', 'device', 'musicSync.device');
  for (const event of ['a','b']) await db.put('kv', {event}, 'musicPlay|' + event);
  assert.equal((await db.pendingPlays()).length, 2);
  await db.ackPlays(['a']);
  await db.ackPlays(['a']);
  assert.deepEqual(await db.pendingPlays(), [{ event:'b' }]);
  await db.dropMusicSync();
  assert.deepEqual(await db.pendingPlays(), []);
  assert.equal(await db.get('kv','musicSync.v1'), undefined);
  assert.equal(await db.get('kv','musicSync.device'), 'device');
});

test('fetchAudio: pide tramos, reintenta un corte y sigue desde lo ya recibido', async () => {
  const id = '11111111-2222-4333-8444-555555555555', data = Buffer.alloc(AUDIO_CHUNK * 2 + 5, 7), asked = [];
  data.write('ftyp', 4); let fail = () => false;
  const real = globalThis.fetch;
  globalThis.fetch = async (url, o) => {
    asked.push(o.headers.Range);
    assert.equal(url, 'https://pc/audio/' + id); assert.equal(o.headers.Authorization, 'Bearer k');
    if (fail(asked.length)) throw TypeError('Load failed');
    const [, a, b] = /bytes=(\d+)-(\d+)/.exec(o.headers.Range).map(Number);
    return new Response(data.subarray(a, b + 1), { status: 206 });
  };
  const get = (part, extra) => fetchAudio({ url: 'https://pc', headers: { Authorization: 'Bearer k' }, delivery: { id, bytes: data.length }, part, allowed: () => true, wait: 0, ...extra });
  try {
    fail = (n) => n === 2; // un corte suelto se reintenta
    assert.deepEqual(Buffer.from(await (await get({ chunks: [], size: 0 })).arrayBuffer()), data);
    assert.equal(asked.length, 4);
    asked.length = 0; const part = { chunks: [], size: 0 };
    fail = (n) => n > 1; // sin red: falla, pero conserva el primer tramo
    await assert.rejects(get(part)); assert.equal(part.size, AUDIO_CHUNK);
    asked.length = 0; fail = () => false;
    assert.deepEqual(Buffer.from(await (await get(part)).arrayBuffer()), data);
    assert.equal(asked[0], `bytes=${AUDIO_CHUNK}-${2 * AUDIO_CHUNK - 1}`);
    asked.length = 0; await assert.rejects(get({ chunks: [], size: 0 }, { allowed: () => false }), /PAUSED/); assert.equal(asked.length, 0);
    for (const bad of [{ id: '../sync', bytes: 99 }, { id, bytes: MAX_AUDIO + 1 }, { id, bytes: 1.5 }])
      assert.equal(await get({ chunks: [], size: 0 }, { delivery: bad }), null);
    globalThis.fetch = async () => new Response(data.subarray(0, 10), { status: 206 });
    await assert.rejects(get({ chunks: [], size: 0 }), /SHORT/);
  } finally { globalThis.fetch = real; }
});
