import test from 'node:test';
import assert from 'node:assert/strict';
import { createNative, readMusicItem, withMusicSelection } from '../web/native.js';

function fakePicker(chunks = ['AAEC', 'AwQ=']) {
  const calls = [];
  const call = async (m, a) => {
    calls.push(m);
    if (m === 'music.pick') return { session: 'a', tracks: [{ id: '18446744073709551614', title: 'A/B' }] };
    assert.equal(a.session, 'a');
    if (m === 'music.export') {
      assert.equal(a.index, 0);
      return { artist: 'Artista', album: 'Disco', size: 5, cover: 'AQI=', id: 'ignore', storage: 'opfs' };
    }
    if (m === 'music.read') return chunks.shift();
    assert.equal(m, 'music.close');
  };
  return { calls, call };
}

test('imports selected audio in order with artwork, tags and a precise persistent ID', async () => {
  const native = fakePicker();
  await withMusicSelection(native, async ([item]) => {
    assert.equal(item.id, '18446744073709551614');
    const { file, meta } = await readMusicItem(native, item);
    assert.equal(file.name, 'A_B.m4a');
    assert.equal(file.type, 'audio/mp4');
    assert.deepEqual([...new Uint8Array(await file.arrayBuffer())], [0, 1, 2, 3, 4]);
    assert.equal(meta.title, 'A/B');
    assert.equal(meta.artist, 'Artista');
    assert.equal(meta.album, 'Disco');
    assert.equal(meta.cover.size, 2);
    assert.equal(meta.storage, undefined);
    assert.equal(meta.id, undefined);
  });
  assert.deepEqual(native.calls, ['music.pick', 'music.export', 'music.read', 'music.read', 'music.close']);
});

test('short, malformed and oversized copies fail closed and release the selection', async () => {
  for (const chunks of [['AAEC', ''], ['AAECAwQF'], ['!']]) {
    const native = fakePicker(chunks);
    await assert.rejects(withMusicSelection(native, ([item]) => readMusicItem(native, item)));
    assert.equal(native.calls.at(-1), 'music.close');
  }
});

test('cancelling does not start a batch, and denied access retains its error code', async () => {
  await withMusicSelection({ call: async m => {
    assert.equal(m, 'music.pick'); return { tracks: [] };
  } }, assert.fail);
  const native = createNative({ webkit: { messageHandlers: { isymusic: {
    postMessage: async () => { throw new Error('PERMISSION|Permite el acceso'); },
  } } } });
  await assert.rejects(withMusicSelection(native, assert.fail), { code: 'PERMISSION' });
});

test('a failed storage transaction also closes the native selection', async () => {
  const native = fakePicker();
  await assert.rejects(withMusicSelection(native, () => { throw new Error('quota'); }), /quota/);
  assert.deepEqual(native.calls, ['music.pick', 'music.close']);
});
