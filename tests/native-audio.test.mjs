import test from 'node:test';
import assert from 'node:assert/strict';
import { createNative } from '../web/native.js';
import { NativeAudio, buildWindow, CHUNK } from '../web/native-audio.js';
import { createLoader, sniffContainer } from '../web/playback.js';

globalThis.FileReader ??= class {
  readAsDataURL(blob) { blob.arrayBuffer().then((b) => { this.result = 'data:;base64,' + Buffer.from(b).toString('base64'); this.onload(); }); }
};
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const song = (id, extra = {}) => ({ id, title: `T-${id}`, artist: 'A', album: 'B', ...extra });
const mp3 = (n) => new Blob([new Uint8Array([0x49, 0x44, 0x33, 4]), new Uint8Array(n)]);
const ogg = () => new Blob([new Uint8Array([0x4f, 0x67, 0x67, 0x53]), new Uint8Array(50)]);

/** La app, de mentira: guarda pedazos, carga y toca con su propio reloj. */
function fakeApp() {
  const files = new Map(), partial = new Map(), calls = []; let cur = null, playing = false, pos = 0, latency = 0.2;
  const state = () => ({ ...(cur && { id: cur.id, qi: cur.qi, duration: 100 }), playing, position: pos, latency, listened: 0, at: Date.now(), rev: 1 });
  const app = {
    files, calls, state, fail: null,
    names: () => calls.map((c) => c.m),
    postMessage: async ({ m, a }) => {
      calls.push({ m, a });
      if (app.fail?.[m]) throw new Error(app.fail[m]);
      switch (m) {
        case 'audio.has': return files.has(a.id);
        case 'audio.put': {
          const got = Buffer.concat([a.offset ? partial.get(a.id) : Buffer.alloc(0), Buffer.from(a.data, 'base64')]);
          partial.set(a.id, got);
          if (got.length === a.size) { files.set(a.id, { ext: a.ext, bytes: got }); return true; }
          return false;
        }
        case 'audio.load': if (!files.has(a.item.id)) throw new Error('MISSING|Falta'); cur = a.item; playing = false; pos = a.at || 0; return { duration: 100 };
        case 'audio.play': playing = true; return state();
        case 'audio.pause': playing = false; return state();
        case 'audio.seek': pos = a.to; return state();
        case 'audio.unload': cur = null; playing = false; return null;
        default: return null;
      }
    },
    /** La app cambia sola de canción, como con la pantalla bloqueada. */
    moveTo(item) { cur = item; playing = true; pos = 3; return state(); },
    set(p) { playing = p; return state(); },
  };
  return app;
}
class FakeWeb extends EventTarget {
  paused = true; ended = false; duration = NaN; readyState = 0; currentTime = 0; seeking = false; error = null; src = '';
  async play() { this.paused = false; this.dispatchEvent(new Event('playing')); }
  pause() { this.paused = true; } load() {} removeAttribute() { this.src = ''; }
}
function setup(library) {
  const app = fakeApp(), scope = { webkit: { messageHandlers: { isymusic: app } } };
  const native = createNative(scope), web = new FakeWeb(), blobs = new Map(Object.entries(library));
  const audio = new NativeAudio({ native, web, read: async (t) => blobs.get(t.id) });
  const events = []; for (const e of ['loadedmetadata', 'play', 'playing', 'pause', 'seeked', 'ended', 'error']) audio.addEventListener(e, () => events.push(e));
  const loader = createLoader({ media: audio, readFile: async (t) => blobs.get(t.id), createURL: (b, t) => audio.createURL(b, t), revokeURL: (u) => audio.revokeURL(u),
    sniff: async (f) => sniffContainer(new Uint8Array(await f.slice(0, 16).arrayBuffer())) });
  return { app, scope, native, web, audio, loader, events };
}

test('sin la app instalada no hay puente: la PWA sigue con su <audio>', () => {
  assert.equal(createNative({}), null);
});
test('los errores de la app llegan con su código', async () => {
  const { app, native } = setup({}); app.fail = { hello: 'SESSION|iOS no dejó iniciar el audio' };
  await assert.rejects(native.call('hello'), (e) => e.code === 'SESSION' && /iOS/.test(e.message));
});
test('manda la canción completa por pedazos, la carga y suena', async () => {
  const blob = mp3(CHUNK * 2 + 17), { app, loader, audio, events } = setup({ a: blob });
  const r = await loader.load(song('a'), { autoplay: true });
  assert.equal(r.status, 'ok');
  assert.equal(app.calls.filter((c) => c.m === 'audio.put').length, 3);
  assert.deepEqual(app.files.get('a').bytes, Buffer.from(await blob.arrayBuffer()));
  assert.equal(app.files.get('a').ext, 'mp3');
  assert.equal(audio.paused, false); assert.equal(audio.duration, 100); assert.equal(audio.engine, 'native');
  assert.deepEqual(events, ['play', 'loadedmetadata', 'playing']);
  await tick(30);
  assert.ok(audio.currentTime > 0.02, 'el reloj avanza entre avisos');
  assert.equal(audio.latency, 0.2);
  audio.pause(); await tick();
  assert.equal(audio.paused, true); assert.equal(app.state().playing, false);
  audio.pause();
});
test('ogg suena en la página, sin ecualizador, y no se intenta de nuevo en la app', async () => {
  const { app, loader, audio, web } = setup({ o: ogg() });
  await loader.load(song('o'), { autoplay: true });
  assert.equal(audio.engine, 'web'); assert.equal(web.paused, false); assert.equal(web.src, audio.src);
  assert.ok(audio.playsInPage('o'));
  assert.ok(!app.names().includes('audio.load'));
});
test('la última canción elegida gana aunque la anterior siga copiándose', async () => {
  const { loader, audio } = setup({ a: mp3(CHUNK * 3), b: mp3(10) });
  const first = loader.load(song('a')), second = loader.load(song('b'));
  assert.equal((await first).status, 'stale'); assert.equal((await second).status, 'ok');
  assert.equal(audio.trackId, 'b'); audio.pause();
});
test('pausa y play desde la pantalla bloqueada se reflejan en la página', async () => {
  const { app, scope, loader, audio, events } = setup({ a: mp3(10) });
  await loader.load(song('a')); events.length = 0;
  await scope.__isyNative({ type: 'state', state: app.set(false) });
  assert.equal(audio.paused, true); assert.deepEqual(events, ['pause']);
  await scope.__isyNative({ type: 'state', state: app.set(true) });
  assert.equal(audio.paused, false); assert.deepEqual(events, ['pause', 'play', 'playing']); audio.pause();
});
test('cuando la app ya avanzó, la página toma esa canción sin volver a cargarla', async () => {
  const { app, loader, audio, events } = setup({ a: mp3(10), b: mp3(10) });
  await loader.load(song('a')); app.calls.length = 0; events.length = 0;
  const state = app.moveTo({ id: 'b', qi: 1 }), t = song('b'), next = audio.adopt(t, state);
  loader.adopt(t, next.url); next.start();
  assert.ok(loader.owns('b')); assert.equal(audio.paused, false); assert.ok(audio.currentTime >= 3);
  assert.deepEqual(events, ['loadedmetadata', 'play', 'playing']);
  assert.ok(!app.names().includes('audio.load')); audio.pause();
});
test('mover la barra y terminar', async () => {
  const { app, loader, audio, events } = setup({ a: mp3(10) });
  await loader.load(song('a')); events.length = 0;
  audio.currentTime = 40; assert.ok(audio.currentTime >= 40); await tick();
  assert.equal(app.state().position, 40); assert.deepEqual(events, ['seeked']); assert.equal(audio.seeking, false);
  assert.equal(audio.finish({ id: 'otra' }), false);
  assert.equal(audio.finish(app.state()), true);
  assert.equal(audio.ended, true); assert.deepEqual(events, ['seeked', 'pause', 'ended']);
});
test('editar etiquetas cambia el id sin cortar la música', async () => {
  const { app, loader, audio } = setup({ a: mp3(10) });
  await loader.load(song('a')); loader.rename('a', 'nuevo'); audio.rename('a', 'nuevo');
  assert.equal(audio.trackId, 'nuevo'); assert.equal(audio.idOf('a'), 'nuevo');
  audio.refresh(app.set(false)); assert.equal(audio.paused, true);
});

const lib = new Map(['a', 'b', 'c', 'yt'].map((id) => [id, song(id)]));
const win = (o) => buildWindow({ repeat: 'off', track: (id) => lib.get(id), ...o });
test('tramo de la cola: orden, lugar y fin', () => {
  const w = win({ queue: ['a', 'b', 'c'], qi: 1 });
  assert.deepEqual(w.items.map((x) => [x.id, x.qi]), [['a', 0], ['b', 1], ['c', 2]]);
  assert.equal(w.index, 1); assert.equal(w.more, false);
});
test('con «repetir cola» el tramo da la vuelta para que siga sonando con la pantalla bloqueada', () => {
  const w = win({ queue: ['a', 'b'], qi: 1, repeat: 'all' });
  assert.deepEqual(w.items.slice(0, 5).map((x) => x.id), ['a', 'b', 'a', 'b', 'a']);
  assert.equal(w.more, true); assert.ok(w.items.length <= 71);
});
test('una canción borrada se omite, lo de YouTube va marcado y una cola vacía no se cicla', () => {
  const w = win({ queue: ['a', 'nada', 'yt'], qi: 0, playsInPage: (t) => t.id === 'yt' });
  assert.deepEqual(w.items.map((x) => [x.id, x.external]), [['a', false], ['yt', true]]);
  assert.deepEqual(win({ queue: ['nada'], qi: 0, repeat: 'all' }).items, []);
  assert.deepEqual(win({ queue: [], qi: -1 }).items, []);
});
test('prepara las que siguen y avisa si alguna no cabe en la app', async () => {
  const { app, audio } = setup({ a: mp3(10), b: mp3(10), c: ogg() });
  let again = 0; audio.onWindow = () => again++;
  await audio.setWindow({ queue: ['a', 'b', 'c'], qi: 0, repeat: 'off', track: (id) => lib.get(id) }); await tick(20);
  assert.ok(app.files.has('b')); assert.ok(!app.files.has('c')); assert.ok(audio.playsInPage('c')); assert.equal(again, 1);
  const n = app.names().filter((m) => m === 'audio.window').length;
  await audio.setWindow({ queue: ['a', 'b', 'c'], qi: 0, repeat: 'off', track: (id) => lib.get(id) });
  await audio.setWindow({ queue: ['a', 'b', 'c'], qi: 0, repeat: 'off', track: (id) => lib.get(id) });
  assert.equal(app.names().filter((m) => m === 'audio.window').length, n + 1, 'solo se manda si cambió');
});
test('una canción sin portada suena igual (encontrado con la app simulada en el navegador)', async () => {
  const { native, web, app } = setup({}), audio = new NativeAudio({ native, web, read: async () => mp3(20), cover: () => null });
  audio.src = audio.createURL(mp3(20), song('a')); await audio.play();
  assert.equal(audio.paused, false); assert.equal(audio.error, null); assert.ok(app.names().includes('audio.play')); audio.src = '';
});
