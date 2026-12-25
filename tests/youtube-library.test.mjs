import test from 'node:test';
import assert from 'node:assert/strict';
import { toSavedReference, refreshed, remoteURL, isYouTube, officialThumb, YT_STORAGE } from '../web/youtube-library.js';
import { MediaRouter, stageRect } from '../web/media-router.js';
import { createLoader, classify, explain } from '../web/playback.js';
import { createPlayer, parseVideoId, toTrack } from '../web/youtube-official.js';
import { createYoutubeUI } from '../web/youtube-ui.js';

const ID = 'dQw4w9WgXcQ';
const found = toTrack({ videoId: ID, title: 'Canción', channelTitle: 'Zoé - Topic', channelId: 'UC' + 'a'.repeat(22),
  thumbnails: { high: { url: `https://i.ytimg.com/vi/${ID}/hqdefault.jpg` } }, durationSec: 213 });

test('guardar deja solo la referencia: sin archivo, miniatura oficial y artista limpio', () => {
  const t = toSavedReference({ ...found, audio: 'no', blob: 1 });
  assert.equal(t.id, 'youtube_official:' + ID); assert.equal(t.storage, YT_STORAGE); assert.ok(t.onlineOnly && isYouTube(t));
  assert.equal(t.artist, 'Zoé'); assert.equal(t.size, 0); assert.ok(!('audio' in t) && !('blob' in t));
  assert.equal(remoteURL(t), 'isyyt:' + ID); assert.equal(remoteURL({ id: 'x', storage: 'opfs' }), null);
  assert.equal(toSavedReference({ videoId: 'no-es-id' }), null);
  assert.equal(toSavedReference({ canonicalUrl: `https://evil.example/watch?v=${ID}` }), null);
});
test('miniatura que no es de YouTube no se guarda', () => {
  assert.equal(officialThumb('https://ytimg.com.evil.example/x.jpg'), null); assert.equal(officialThumb('http://i.ytimg.com/x.jpg'), null);
  assert.equal(toSavedReference({ ...found, artworkUrl: 'https://otro.example/x.jpg' }).hasCover, false);
});
test('parsea enlaces de YouTube y YouTube Music', () => {
  for (const url of [`https://www.youtube.com/watch?v=${ID}`, `https://music.youtube.com/watch?v=${ID}&list=RDAMVM${ID}`, `https://youtu.be/${ID}?t=3`, `https://www.youtube.com/shorts/${ID}`]) assert.equal(parseVideoId(url), ID, url);
});
test('renovar la ficha conserva lo tuyo, y si YouTube ya no la tiene queda marcada', () => {
  const mine = { ...toSavedReference(found, 1), fav: true, plays: 7 };
  const next = refreshed(mine, { ...found, title: 'Nuevo título' }, 99);
  assert.deepEqual([next.title, next.fav, next.plays, next.addedAt, next.fetchedAt], ['Nuevo título', true, 7, 1, 99]);
  assert.equal(refreshed(mine, undefined, 99).gone, true);
});
test('en los resultados se guarda con un toque y se ve cuál ya está en la biblioteca', async () => {
  const have = new Set(), ui = createYoutubeUI({ library: { has: (v) => have.has(v), save: async (t) => { have.add(t.videoId); return true; }, remove: async (v) => { have.delete(v); } } });
  ui.state.items = [found];
  assert.match(ui.renderPanel(), /Guardar en la biblioteca: Canción/); assert.match(ui.renderPanel(), /yt-logo/);
  const el = { dataset: { yt: 'save', vid: ID } };
  assert.equal(ui.handleClick({ target: { closest: () => el } }), true); await new Promise((r) => setTimeout(r));
  assert.ok(have.has(ID)); assert.match(ui.renderPanel(), /En tu biblioteca: Canción/);
  assert.doesNotMatch(createYoutubeUI().renderPanel(), /biblioteca:/);
});

// ---------- reproductor ----------
class Inner extends EventTarget {
  src = ''; paused = true; ended = false; duration = 100; readyState = 4; currentTime = 0; error = null; calls = [];
  play() { this.calls.push('play'); this.paused = false; this.dispatchEvent(new Event('play')); return Promise.resolve(); }
  pause() { this.calls.push('pause'); if (!this.paused) { this.paused = true; this.dispatchEvent(new Event('pause')); } }
  removeAttribute() { this.src = ''; } load() {}
}
function setup({ online = true, silent = false } = {}) {
  const inner = new Inner(), stage = { log: [], host: () => ({ isConnected: true }), show() { this.log.push('show'); }, hide() { this.log.push('hide'); }, hint(m) { if (m) this.log.push(m); } };
  const yt = { made: 0, cmds: [], state: -1, time: 0 };
  const loadApi = async () => ({ Player: class { constructor(el, o) { yt.made++; yt.o = o; yt.id = o.videoId; setTimeout(() => o.events.onReady()); } playVideo() { yt.cmds.push('play'); if (!silent) yt.set(1); } pauseVideo() { yt.cmds.push('pause'); yt.set(2); } seekTo(t) { yt.time = t; yt.cmds.push('seek ' + t); } getCurrentTime() { return yt.time; } getDuration() { return 213; } getPlayerState() { return yt.state; } destroy() { yt.cmds.push('destroy'); } } });
  yt.set = (n) => { yt.state = n; yt.o.events.onStateChange({ data: n }); };
  const media = new MediaRouter({ inner, loadApi, stage, online: () => online }), events = [];
  for (const e of ['loadedmetadata', 'play', 'playing', 'pause', 'ended', 'error']) media.addEventListener(e, () => events.push(e));
  return { inner, stage, yt, media, events, loader: createLoader({ media, remote: remoteURL, readFile: async () => new Blob(['x']), createURL: () => 'blob:' + Math.random(), revokeURL() {} }) };
}
const saved = toSavedReference(found), local = { id: 'l', storage: 'opfs', title: 'L' };

test('una canción de YouTube suena en su reproductor visible y la local se calla', async () => {
  const t = setup(); await t.loader.load(local); assert.equal(t.media.source, 'library'); t.events.length = 0;
  const r = await t.loader.load(saved);
  assert.equal(r.status, 'ok'); assert.equal(t.media.source, 'youtube'); assert.equal(t.yt.id, ID); assert.ok(t.inner.paused && !t.inner.src);
  assert.deepEqual(t.stage.log, ['show']); assert.deepEqual(t.events, ['pause', 'loadedmetadata', 'play', 'playing']);
  assert.equal(t.media.duration, 213); assert.equal(t.media.paused, false); assert.ok(t.loader.owns(saved.id));
  t.media.pause(); assert.equal(t.media.paused, true); assert.equal(t.events.at(-1), 'pause');
  t.media.currentTime = 40; assert.equal(t.media.currentTime, 40);
  await t.loader.load(local); assert.equal(t.media.source, 'library'); assert.equal(t.stage.log.at(-1), 'hide'); assert.equal(t.yt.cmds.at(-1), 'destroy');
});
test('sigue mandando aunque YouTube cambie el contenedor por su iframe', async () => {
  const box = { isConnected: true }, frame = { isConnected: true }, cmds = [];
  const p = createPlayer({ container: box, loadApi: async () => ({ Player: class { constructor(el, o) { box.isConnected = false; setTimeout(() => o.events.onReady()); } getIframe() { return frame; } playVideo() { cmds.push('play'); } destroy() {} } }) });
  await p.load(ID); await new Promise((r) => setTimeout(r, 5));
  assert.equal(p.play().ok, true); assert.deepEqual(cmds, ['play']);
  frame.isConnected = false; assert.equal(p.play().ok, false);
});
test('al terminar avisa una vez, para que siga la cola', async () => {
  const t = setup(); await t.loader.load(saved); t.events.length = 0; t.yt.set(0); t.yt.set(0);
  assert.deepEqual(t.events, ['pause', 'ended']); t.media.removeAttribute('src');
});
test('sin internet no monta nada y lo explica', async () => {
  const t = setup({ online: false }), r = await t.loader.load(saved);
  assert.equal(r.status, 'error'); assert.equal(r.code, 'OFFLINE'); assert.equal(t.yt.made, 0); assert.match(explain('OFFLINE').detail, /YouTube/);
});
test('un video que no se deja ver aquí se explica y ofrece abrirlo en YouTube', async () => {
  const t = setup({ silent: true }), p = t.loader.load(saved); await new Promise((r) => setTimeout(r, 10));
  t.yt.o.events.onError({ data: 150 }); const r = await p;
  assert.equal(r.code, 'YOUTUBE'); assert.equal(classify({ mediaError: t.media.error }), 'YOUTUBE'); assert.ok(explain('YOUTUBE').actions.includes('youtube')); t.media.removeAttribute('src');
});
test('cambiar de canción mientras carga YouTube no deja nada sonando', async () => {
  const t = setup({ silent: true }), a = t.loader.load(saved); await new Promise((r) => setTimeout(r, 5));
  const b = t.loader.load(local); assert.equal((await b).status, 'ok'); assert.equal((await a).status, 'stale'); assert.equal(t.media.source, 'library');
});
test('el video nunca mide menos de 200×200 ni se sale de la pantalla', () => {
  const view = { width: 390, height: 844 }, art = { left: 25, top: 120, width: 340, height: 340 };
  for (const o of [{ art }, { art, cover: true }, { art: null, bottom: 150 }, { art: { ...art, width: 0, height: 0 } }, { art: null, bottom: 60, view: { width: 700, height: 320 } }]) {
    const v = o.view || view, r = stageRect({ view, ...o });
    assert.ok(r.width >= 200 && r.height >= 200 && r.left >= 0 && r.top >= 0 && r.left + r.width <= v.width && r.top + r.height <= v.height, JSON.stringify(r));
  }
});
