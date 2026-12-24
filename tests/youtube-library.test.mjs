import test from 'node:test';
import assert from 'node:assert/strict';
import { createYoutubeLibrary, toSavedReference, youtubePlaybackState, YT_LIBRARY_KEY } from '../web/youtube-library.js';
import { parseVideoId, toTrack } from '../web/youtube-official.js';
import { createYoutubeUI } from '../web/youtube-ui.js';

const memdb = () => { const m = new Map(); return { get: async (s, k) => structuredClone(m.get(k)), put: async (s, v, k) => { m.set(k, structuredClone(v)); }, m }; };
const track = toTrack({ videoId: 'dQw4w9WgXcQ', title: 'Canción', channelTitle: 'Canal', channelId: 'UC' + 'a'.repeat(22),
  thumbnails: { high: { url: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg' } }, durationSec: 213 });

test('guardar deja solo la referencia en línea: sin archivo, con logo de origen y miniatura oficial', async () => {
  const db = memdb(), lib = createYoutubeLibrary(db);
  const ref = await lib.save({ ...track, audio: 'no debe guardarse', blob: 123 });
  assert.equal(ref.onlineOnly, true); assert.equal(ref.storage, null);
  assert.equal(ref.id, 'youtube_official:dQw4w9WgXcQ');
  assert.equal(ref.artworkUrl, 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
  const stored = db.m.get(YT_LIBRARY_KEY);
  assert.equal(stored.length, 1); assert.ok(!('audio' in stored[0]) && !('blob' in stored[0]));
  assert.deepEqual((await lib.list()).map((t) => t.videoId), ['dQw4w9WgXcQ']);
  assert.equal(await lib.has('dQw4w9WgXcQ'), true);
});

test('guardar dos veces no duplica; borrar quita solo esa; ids inválidos no entran', async () => {
  const lib = createYoutubeLibrary(memdb());
  await lib.save(track); await lib.save({ ...track, title: 'Otro título' });
  assert.equal((await lib.list()).length, 1);
  assert.equal((await lib.list())[0].title, 'Otro título');
  assert.equal(await lib.save({ videoId: 'no-es-id' }), null);
  assert.equal(toSavedReference({ canonicalUrl: 'https://evil.example/watch?v=dQw4w9WgXcQ' }), null);
  await lib.remove('dQw4w9WgXcQ');
  assert.deepEqual(await lib.list(), []);
});

test('miniatura que no es de YouTube no se guarda', () => {
  const ref = toSavedReference({ ...track, artworkUrl: 'https://ytimg.com.evil.example/x.jpg' });
  assert.equal(ref.artworkUrl, null); assert.equal(ref.hasCover, false);
});

test('parsea enlaces de YouTube y YouTube Music (video e imagen/miniatura oficial)', () => {
  for (const url of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ',
                     'https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=RDAMVMdQw4w9WgXcQ',
                     'https://youtu.be/dQw4w9WgXcQ?t=3', 'https://www.youtube.com/shorts/dQw4w9WgXcQ'])
    assert.equal(parseVideoId(url), 'dQw4w9WgXcQ', url);
});

test('sin conexión no se reproduce y se dice claro; con conexión sí', () => {
  const off = youtubePlaybackState(false);
  assert.equal(off.ok, false); assert.equal(off.code, 'OFFLINE');
  assert.match(off.message, /necesita conexión/); assert.match(off.message, /no está descargada/);
  assert.deepEqual(youtubePlaybackState(true), { ok: true });
});

test('la biblioteca guardada se ve con su logo y, sin conexión, avisa que necesita internet', async () => {
  const lib = createYoutubeLibrary(memdb());
  await lib.save(track);
  const ui = createYoutubeUI({ library: lib });
  await ui.refreshSaved();
  let html = ui.renderPanel();
  assert.match(html, /Guardadas de YouTube · solo con conexión/);
  assert.match(html, /yt-logo/); assert.match(html, /guardada, solo en línea/);
  const real = globalThis.navigator;
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: false }, configurable: true });
  try {
    html = ui.renderPanel();
    assert.match(html, /Guardadas de YouTube/);           // la ficha sigue visible
    assert.match(html, /necesitan internet: no están descargadas/);
    ui.selectTrack('dQw4w9WgXcQ');
    await ui.startPlayback();                              // no monta reproductor sin conexión
    assert.equal(ui.state.playing, false);
    assert.equal(ui.state.playerError.code, 'OFFLINE');
    assert.match(ui.renderPanel(), /Quitar de la biblioteca/);
    assert.match(ui.renderPanel(), /ecualizador de ISyMusic no le hace efecto/);
  } finally { Object.defineProperty(globalThis, 'navigator', { value: real, configurable: true }); }
});
