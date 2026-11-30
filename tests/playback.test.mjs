// Errores tipados, detección de contenedor y concurrencia del cargador (resoluciones fuera de orden).
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sniffContainer, effectiveMime, classify, explain, buildDiagnostic, formatDiagnostic, pushBounded, createLoader, PlaybackError, CODES } from '../web/playback.js';

const dir = mkdtempSync(join(tmpdir(), 'isym-pb-'));
const ff = (...a) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a]);
const head = (p) => new Uint8Array(readFileSync(p).subarray(0, 16));

test('sniff: contenedores reales generados con ffmpeg', () => {
  const cases = { 'a.m4a': ['-c:a', 'aac'], 'a.mp3': [], 'a.flac': [], 'a.wav': [], 'a.ogg': ['-c:a', 'libvorbis'] };
  const want = { 'a.m4a': ['m4a', 'mp4'], 'a.mp3': ['mp3'], 'a.flac': ['flac'], 'a.wav': ['wav'], 'a.ogg': ['ogg'] };
  for (const [n, extra] of Object.entries(cases)) {
    const p = join(dir, n);
    try { ff('-f', 'lavfi', '-i', 'sine=d=0.5', ...extra, p); } catch { continue; } // códec ausente en este ffmpeg
    assert.ok(want[n].includes(sniffContainer(head(p))), `${n} -> ${sniffContainer(head(p))}`);
  }
  const raw = join(dir, 'raw.mp3'); ff('-f', 'lavfi', '-i', 'sine=d=0.5', '-id3v2_version', '0', '-write_xing', '0', raw);
  assert.equal(sniffContainer(head(raw)), 'mp3', 'MP3 sin ID3 (frame sync)');
  assert.equal(sniffContainer(new Uint8Array([1, 2, 3, 4, 5])), 'unknown');
  assert.equal(sniffContainer(null), 'unknown');
});

test('MIME efectivo: el contenedor manda sobre el tipo declarado o ausente (OPFS)', () => {
  assert.equal(effectiveMime({ declared: '', container: 'mp3', ext: 'mp3' }), 'audio/mpeg');
  assert.equal(effectiveMime({ declared: 'audio/mp4', container: 'mp3' }), 'audio/mpeg', 'MP3 mal declarado como mp4');
  assert.equal(effectiveMime({ declared: 'audio/x-m4a', container: 'unknown' }), 'audio/x-m4a');
  assert.equal(effectiveMime({ declared: '', container: 'unknown', ext: 'flac' }), 'audio/flac');
  assert.equal(effectiveMime({}), 'audio/mp4');
});

test('classify: cada fuente de error tiene su código', () => {
  for (let c = 1; c <= 4; c++) assert.equal(classify({ mediaError: { code: c } }), CODES[c - 1]);
  assert.equal(classify({ error: { name: 'NotAllowedError' } }), 'AUTOPLAY_BLOCKED');
  assert.equal(classify({ error: { name: 'AbortError' } }), 'SUPERSEDED');
  assert.equal(classify({ error: { name: 'NotSupportedError' } }), 'MEDIA_ERR_SRC_NOT_SUPPORTED');
  assert.equal(classify({ error: { name: 'NotFoundError' } }), 'FILE_MISSING');
  assert.equal(classify({ error: new PlaybackError('STORAGE_ERROR') }), 'STORAGE_ERROR');
  assert.equal(classify({ error: { name: 'X' }, phase: 'context' }), 'AUDIO_CONTEXT');
  assert.equal(classify({ error: { name: 'TypeError' } }), 'UNKNOWN');
});

test('explain: mensaje humano, modo directo solo con DSP, sin "formato" genérico para todo', () => {
  const a = explain('MEDIA_ERR_DECODE', { dsp: true }), b = explain('MEDIA_ERR_DECODE', { dsp: false });
  assert.ok(a.actions.includes('direct')); assert.ok(!b.actions.includes('direct'));
  assert.ok(a.actions.includes('retry') && a.actions.includes('copy'));
  assert.equal(explain('FILE_MISSING').actions.includes('retry'), false);
  const titles = new Set(CODES.filter((c) => c !== 'SUPERSEDED').map((c) => explain(c).title));
  assert.equal(titles.size, CODES.length - 1, 'cada código tiene su propio título');
});

test('diagnóstico: incluye evidencia disponible y omite lo que no existe', () => {
  const d = buildDiagnostic({ code: 'MEDIA_ERR_SRC_NOT_SUPPORTED', mediaError: { code: 4, message: 'MEDIA_ELEMENT_ERROR: Format error' },
    track: { id: 'abc', title: 'Testarudo Y Al Rescate', artist: 'Tino El Pingüino', fileName: 't.mp3', mime: '', format: 'mp3', size: 4200000, storage: 'idb' },
    media: { readyState: 0, networkState: 3, currentTime: 0, duration: NaN }, dsp: true, context: 'running',
    build: { version: '2.0.0', sha: 'abcdef1234' }, container: 'mp3', mime: 'audio/mpeg', now: 0 });
  assert.equal(d.nativeCode, 4); assert.equal(d.nativeMessage, 'MEDIA_ELEMENT_ERROR: Format error');
  assert.equal(d.readyState, 0); assert.equal(d.networkState, 3); assert.equal(d.duration, undefined);
  assert.equal(d.engine, 'webaudio-dsp'); assert.equal(d.build, '2.0.0+abcdef1'); assert.equal(d.at, '1970-01-01T00:00:00.000Z');
  const txt = formatDiagnostic(d);
  assert.match(txt, /container\s+mp3/); assert.match(txt, /storage\s+idb/); assert.doesNotMatch(txt, /declaredMime/, 'MIME vacío se omite');
});

test('historial de errores acotado y más reciente primero', () => {
  let log = []; for (let i = 0; i < 50; i++) log = pushBounded(log, { i }, 30);
  assert.equal(log.length, 30); assert.equal(log[0].i, 49); assert.equal(log[29].i, 20);
});

// ---------- concurrencia ----------
function deferred() { let res, rej; const p = new Promise((a, b) => { res = a; rej = b; }); return { p, res, rej }; }
function fakeMedia() {
  const m = { src: '', currentTime: 0, plays: 0, listeners: {}, playImpl: () => Promise.resolve(),
    play() { m.plays++; return m.playImpl(); },
    addEventListener(k, f) { (m.listeners[k] ||= []).push(f); }, fire(k) { const l = m.listeners[k] || []; m.listeners[k] = []; l.forEach((f) => f()); } };
  return m;
}
function setup() {
  const media = fakeMedia(), reads = {}, created = [], revoked = [];
  const loader = createLoader({ media,
    readFile: (t) => (reads[t.id] = deferred()).p,
    createURL: (b) => { const u = `blob:${created.length}:${b.track}`; created.push(u); return u; },
    revokeURL: (u) => revoked.push(u), sniff: async () => 'mp3' });
  return { media, reads, created, revoked, loader };
}
const blob = (id) => Object.assign(new Blob(['x'], { type: 'audio/mpeg' }), { track: id });

test('fuera de orden: A lento, B rápido -> gana B; A nunca crea URL ni toca src', async () => {
  const { media, reads, created, loader } = setup();
  const A = { id: 'A' }, B = { id: 'B' };
  const pa = loader.load(A), pb = loader.load(B);
  reads.B.res(blob('B')); const rb = await pb;
  reads.A.res(blob('A')); const ra = await pa;
  assert.equal(rb.status, 'ok'); assert.equal(ra.status, 'stale');
  assert.equal(loader.loadedId, 'B'); assert.equal(media.src, created[0]);
  assert.equal(created.length, 1, 'la carga obsoleta no crea Object URL');
  assert.equal(media.plays, 1, 'solo la intención vigente llama a play()');
});

test('un error de una carga obsoleta no contamina el resultado', async () => {
  const { reads, loader } = setup();
  const pa = loader.load({ id: 'A' }), pb = loader.load({ id: 'B' });
  reads.A.rej(Object.assign(new Error('boom'), { name: 'NotReadableError' }));
  reads.B.res(blob('B'));
  assert.equal((await pa).status, 'stale'); assert.equal((await pb).status, 'ok');
});

test('la URL anterior se revoca solo tras asignar la nueva; la vigente nunca', async () => {
  const { media, reads, created, revoked, loader } = setup();
  const p1 = loader.load({ id: 'A' }); reads.A.res(blob('A')); await p1;
  const p2 = loader.load({ id: 'B' }); reads.B.res(blob('B')); await p2;
  assert.deepEqual(revoked, [created[0]]); assert.equal(media.src, created[1]);
  loader.reset(); assert.deepEqual(revoked, [created[0], created[1]]);
});

test('restaurar posición pertenece a la fuente correcta', async () => {
  const { media, reads, loader } = setup();
  const p1 = loader.load({ id: 'A' }, { autoplay: false, at: 42 }); reads.A.res(blob('A')); await p1;
  const p2 = loader.load({ id: 'B' }, { autoplay: false }); reads.B.res(blob('B')); await p2;
  media.fire('loadedmetadata');
  assert.equal(media.currentTime, 0, 'el seek de A no se aplica sobre B');
  const p3 = loader.load({ id: 'C' }, { autoplay: false, at: 17 }); reads.C.res(blob('C')); await p3;
  media.fire('loadedmetadata'); assert.equal(media.currentTime, 17);
});

test('play() interrumpido (AbortError) por una carga nueva = stale; NotAllowed = blocked; NotSupported = error tipado', async () => {
  const { media, reads, loader } = setup();
  const gate = deferred(); media.playImpl = () => gate.p;
  const pa = loader.load({ id: 'A' }); reads.A.res(blob('A')); await new Promise((r) => setTimeout(r, 0));
  media.playImpl = () => Promise.resolve();
  const pb = loader.load({ id: 'B' }); reads.B.res(blob('B'));
  gate.rej(Object.assign(new Error('interrupted'), { name: 'AbortError' }));
  assert.equal((await pa).status, 'stale'); assert.equal((await pb).status, 'ok');
  media.playImpl = () => Promise.reject(Object.assign(new Error('gesture'), { name: 'NotAllowedError' }));
  loader.invalidate(); const pc = loader.load({ id: 'B' }); reads.B.res(blob('B'));
  assert.equal((await pc).status, 'blocked');
  media.playImpl = () => Promise.reject(Object.assign(new Error('no'), { name: 'NotSupportedError' }));
  loader.invalidate(); const pd = loader.load({ id: 'B' }); reads.B.res(blob('B'));
  const rd = await pd; assert.equal(rd.status, 'error'); assert.equal(rd.code, 'MEDIA_ERR_SRC_NOT_SUPPORTED');
});

test('archivo inexistente y fallo de almacenamiento son tipados', async () => {
  const { reads, loader } = setup();
  const p1 = loader.load({ id: 'A' }); reads.A.res(undefined);
  assert.equal((await p1).code, 'FILE_MISSING');
  const p2 = loader.load({ id: 'B' }); reads.B.rej(Object.assign(new Error('x'), { name: 'NotFoundError' }));
  assert.equal((await p2).code, 'FILE_MISSING');
  const p3 = loader.load({ id: 'C' }); reads.C.rej(Object.assign(new Error('io'), { name: 'UnknownError' }));
  assert.equal((await p3).code, 'STORAGE_ERROR');
});

test('owns(): eventos de audio de una fuente reemplazada no pertenecen a la vigente', async () => {
  const { media, reads, loader } = setup();
  const p1 = loader.load({ id: 'A' }); reads.A.res(blob('A')); await p1;
  assert.equal(loader.owns('A'), true);
  const p2 = loader.load({ id: 'B' }); // aún leyendo B: el elemento sigue con A
  assert.equal(loader.owns('B'), false);
  reads.B.res(blob('B')); await p2;
  assert.equal(loader.owns('A'), false); assert.equal(loader.owns('B'), true);
  media.src = 'blob:otra'; assert.equal(loader.owns('B'), false);
});

test('ráfaga de 50 selecciones con resoluciones aleatorias: siempre gana la última', async () => {
  const { media, reads, loader, created } = setup();
  const ps = []; for (let i = 0; i < 50; i++) ps.push(loader.load({ id: 'T' + i }));
  const order = [...Array(50).keys()].sort(() => Math.random() - 0.5);
  for (const i of order) reads['T' + i].res(blob('T' + i));
  const rs = await Promise.all(ps);
  assert.equal(rs.filter((r) => r.status === 'ok').length, 1); assert.equal(rs[49].status, 'ok');
  assert.equal(loader.loadedId, 'T49'); assert.equal(created.length, 1); assert.match(media.src, /T49$/);
});
