import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { db } from '../web/db.js';
import { metadata, parsePair } from '../web/private-sync.js';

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
