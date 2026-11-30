// Edición de título/artista: escritura de etiquetas en el archivo, recálculo de SHA y migración.
// Requiere ffmpeg/ffprobe: los archivos editados se validan con un lector independiente y se
// comprueba que el audio decodificado es idéntico bit a bit (md5 del PCM).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, openAsBlob, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readMeta } from '../web/meta.js';
import { sniffContainer } from '../web/playback.js';
import { writeTags, applyLibraryEdit, remapIds, rehashTrack, resumeRehash } from '../web/tag-write.js';
import { mergeMatch } from '../web/enrich.js';

const dir = mkdtempSync(join(tmpdir(), 'isymusic-tags-'));
const ff = (...a) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a]);
const file = async (p, n) => new File([await openAsBlob(p)], n || p.split('/').pop());
const container = async (f) => sniffContainer(new Uint8Array(await f.slice(0, 16).arrayBuffer()));
const save = async (blob, name) => { const p = join(dir, name); writeFileSync(p, new Uint8Array(await blob.arrayBuffer())); return p; };
const probe = (p) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format_tags:format=duration', '-of', 'json', p])).format;
const pcm = (p) => createHash('md5').update(execFileSync('ffmpeg', ['-v', 'error', '-i', p, '-map', '0:a', '-f', 's16le', '-'])).digest('hex');
const tag = (fmt, k) => { const t = fmt.tags || {}; return t[k] ?? t[k.toUpperCase()]; };
const NEW = { title: 'Testarudo Y Al Rescate', artist: 'Tino El Pingüino' };

async function roundTrip(src, name, tags = NEW) {
  const f = await file(src, name);
  const r = await writeTags(f, tags, await container(f));
  assert.ok(r.blob, `se esperaba blob, motivo: ${r.skip}`);
  const out = await save(r.blob, 'out-' + name);
  return { r, out, f };
}

test('MP3 ID3v2.4: título/artista nuevos, otras etiquetas y audio intactos', async () => {
  const p = join(dir, 'a.mp3');
  ff('-f', 'lavfi', '-i', 'sine=d=2', '-metadata', 'title=Viejo', '-metadata', 'artist=Alguien', '-metadata', 'album=Disco', '-metadata', 'genre=Pop', p);
  const { out, r } = await roundTrip(p, 'a.mp3', { ...NEW, albumArtist: NEW.artist });
  assert.equal(r.format, 'id3');
  assert.equal((await readMeta(await file(out))).albumArtist, NEW.artist);
  const m = await readMeta(await file(out));
  assert.equal(m.title, NEW.title); assert.equal(m.artist, NEW.artist); assert.equal(m.album, 'Disco'); assert.equal(m.genre, 'Pop');
  const fmt = probe(out);
  assert.equal(tag(fmt, 'title'), NEW.title); assert.equal(tag(fmt, 'artist'), NEW.artist); assert.equal(tag(fmt, 'album'), 'Disco');
  assert.equal(pcm(out), pcm(p), 'audio decodificado idéntico');
});

test('MP3 ID3v2.3 con portada: UTF-16, portada conservada', async () => {
  const p = join(dir, 'b.mp3');
  ff('-f', 'lavfi', '-i', 'sine=d=2', '-i', 'web/icons/icon-180.png', '-map', '0', '-map', '1', '-c:v', 'png', '-id3v2_version', '3',
    '-metadata', 'title=Old', '-metadata', 'artist=Who', p);
  const { out } = await roundTrip(p, 'b.mp3', { title: 'Ñandú — «Prueba»', artist: 'Árbol 日本' });
  const m = await readMeta(await file(out));
  assert.equal(m.title, 'Ñandú — «Prueba»'); assert.equal(m.artist, 'Árbol 日本');
  assert.ok(m.cover && m.cover.size > 1000, 'APIC conservado');
  assert.equal(probe(out).tags.title, 'Ñandú — «Prueba»');
  assert.equal(pcm(out), pcm(p));
});

test('MP3 sin ID3v2 (con ID3v1): se crea v2.3 y se actualiza v1', async () => {
  const p = join(dir, 'c.mp3');
  ff('-f', 'lavfi', '-i', 'sine=d=2', '-id3v2_version', '0', p);
  const v1 = new Uint8Array(128); v1.set(Buffer.from('TAGV1')); v1.set(Buffer.from('Uno'), 33); v1[127] = 255;
  writeFileSync(p, Buffer.concat([readFileSync(p), v1]));
  const f = await file(p); assert.notEqual(new TextDecoder().decode(await f.slice(0, 3).arrayBuffer()), 'ID3');
  const { out } = await roundTrip(p, 'c.mp3');
  const m = await readMeta(await file(out)); assert.equal(m.title, NEW.title);
  const b = new Uint8Array(await (await file(out)).arrayBuffer()); const tail = new TextDecoder('latin1').decode(b.subarray(b.length - 128, b.length - 98));
  assert.match(tail, /^TAGTestarudo Y Al Rescate/);
  assert.equal(pcm(out), pcm(p));
});

test('MP3: si cabe en el relleno, el audio no se desplaza', async () => {
  const p = join(dir, 'd.mp3');
  ff('-f', 'lavfi', '-i', 'sine=d=1', '-metadata', 'title=Un título bastante largo para dejar sitio', '-metadata', 'artist=Artista larguísimo de prueba', p);
  const first = await roundTrip(p, 'd.mp3', { title: 'Corto', artist: 'A' });
  const second = await writeTags(await file(first.out), { title: 'Otro', artist: 'B' }, 'mp3');
  assert.equal(second.audioOffset.from, second.audioOffset.to);
});

test('M4A (moov al inicio, faststart): ilst reescrito y offsets de chunks desplazados', async () => {
  const p = join(dir, 'e.m4a');
  ff('-f', 'lavfi', '-i', 'sine=d=3', '-i', 'web/icons/icon-180.png', '-map', '0', '-map', '1', '-c:a', 'aac', '-c:v', 'png', '-disposition:v', 'attached_pic',
    '-metadata', 'title=HIS Heart', '-metadata', 'artist=Kensuke', '-metadata', 'album=Álbum', '-movflags', '+faststart', p);
  const { out, r } = await roundTrip(p, 'e.m4a');
  assert.equal(r.format, 'mp4'); assert.notEqual(r.delta, 0, 'cambia el tamaño del moov');
  const m = await readMeta(await file(out));
  assert.equal(m.title, NEW.title); assert.equal(m.artist, NEW.artist); assert.equal(m.album, 'Álbum');
  assert.ok(m.cover && m.cover.size > 1000); assert.ok(Math.abs(m.duration - 3) < 0.2);
  assert.equal(probe(out).tags.title, NEW.title);
  assert.equal(pcm(out), pcm(p), 'si los offsets estuvieran mal el PCM cambiaría o fallaría');
});

test('M4A (moov al final) y M4A sin udta/meta: se crea la estructura', async () => {
  const p = join(dir, 'f.m4a'), q = join(dir, 'g.m4a');
  ff('-f', 'lavfi', '-i', 'sine=d=2', '-c:a', 'aac', '-metadata', 'title=X', p);
  ff('-f', 'lavfi', '-i', 'sine=d=2', '-c:a', 'aac', '-map_metadata', '-1', '-fflags', '+bitexact', '-movflags', '+faststart', q);
  for (const src of [p, q]) {
    const { out } = await roundTrip(src, src.split('/').pop());
    const m = await readMeta(await file(out)); assert.equal(m.title, NEW.title); assert.equal(m.artist, NEW.artist);
    assert.equal(pcm(out), pcm(src));
  }
});

test('Formatos sin escritor (FLAC/WAV/OGG) -> skip, nunca un archivo a medias', async () => {
  for (const [ext, args] of [['flac', []], ['wav', []], ['ogg', ['-c:a', 'libvorbis']]]) {
    const p = join(dir, 'h.' + ext);
    try { ff('-f', 'lavfi', '-i', 'sine=d=1', ...args, p); } catch { continue; }
    const f = await file(p);
    const r = await writeTags(f, NEW, await container(f));
    assert.ok(!r.blob && r.skip, ext);
  }
  const junk = new File([new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112, 77, 52, 65, 32, 0, 0, 0, 0, 0, 0, 0, 255])], 'x.m4a');
  assert.ok((await writeTags(junk, NEW, 'm4a')).skip, 'MP4 corrupto -> skip');
});

test('Edición en biblioteca: guarda original una vez y MusicBrainz forzado no la pisa', () => {
  const t = { id: 'a', title: 'testarudo', artist: '', album: 'X' };
  applyLibraryEdit(t, { title: '  Testarudo Y Al Rescate ', artist: 'Tino El Pingüino' });
  assert.equal(t.title, 'Testarudo Y Al Rescate'); assert.equal(t.userEdited, true); assert.deepEqual(t.orig, { title: 'testarudo', artist: '', album: 'X', year: undefined, albumArtist: undefined });
  applyLibraryEdit(t, { title: 'Otro' }); assert.equal(t.orig.title, 'testarudo', 'el original no se sobreescribe');
  applyLibraryEdit(t, { title: '' }); assert.equal(t.title, 'testarudo', 'título vacío vuelve al original');
  mergeMatch(t, { title: 'MB', artist: 'MB', album: 'MBA', year: '2000' }, { force: true });
  assert.equal(t.artist, 'Tino El Pingüino');
  const u = { id: 'b', title: 'S', artist: 'Viejo', albumArtist: 'Viejo' }; applyLibraryEdit(u, { artist: 'Nuevo' });
  assert.equal(u.albumArtist, 'Nuevo', 'el agrupado por artista sigue al artista editado');
  const v = { id: 'c', title: 'S', artist: 'Solista', albumArtist: 'Various Artists' }; applyLibraryEdit(v, { artist: 'Otro' });
  assert.equal(v.albumArtist, 'Various Artists', 'un albumArtist distinto no se toca');
});

test('remapIds: cola, historial, playlists y enriquecimiento; idempotente y sin duplicados', () => {
  const st = { queue: ['x', 'old', 'y', 'old'], qi: 1, history: ['old', 'y', 'new', 'old'], playlists: [{ id: 'p1', trackIds: ['old', 'z'] }, { id: 'p2', trackIds: ['z'] }, { id: 'p3', trackIds: ['new', 'old'] }],
    enrich: { queue: ['old'], review: [{ id: 'old', candidates: [] }] } };
  const r = remapIds(st, 'old', 'new');
  assert.deepEqual(r.queue, ['x', 'new', 'y', 'new']); assert.equal(r.qi, 1);
  assert.deepEqual(r.history, ['new', 'y']);
  assert.deepEqual(r.playlists[0].trackIds, ['new', 'z']); assert.strictEqual(r.playlists[1], st.playlists[1]); assert.deepEqual(r.playlists[2].trackIds, ['new']);
  assert.deepEqual(r.changedPlaylists, ['p1', 'p3']);
  assert.deepEqual(r.enrich.queue, ['new']); assert.equal(r.enrich.review[0].id, 'new');
  assert.deepEqual(remapIds(r, 'old', 'new').queue, r.queue, 'idempotente');
});

// ---------- migración con almacenamiento en memoria y fallos inyectados ----------
function world() {
  const s = { audio: new Map([['old', 'A0']]), covers: new Map([['old', 'C0']]), tracks: new Map([['old', { id: 'old', title: 'T', fav: true, plays: 7, hasCover: true, storage: 'idb' }]]), pending: null,
    refs: { queue: ['old'], qi: 0, history: ['old'], playlists: [{ id: 'p', trackIds: ['old'] }] } };
  const fails = new Set();
  const f = (k) => { if (fails.has(k)) throw new Error('fallo ' + k); };
  const deps = {
    saveAudio: async (id, b) => { f('audio'); s.audio.set(id, b); return 'idb'; }, removeAudio: async (id) => { s.audio.delete(id); },
    getCover: async (id) => s.covers.get(id), putCover: async (id, c) => { f('cover'); s.covers.set(id, c); }, delCover: async (id) => { s.covers.delete(id); },
    getTrack: async (id) => s.tracks.get(id), putTrack: async (t) => { f('track'); s.tracks.set(t.id, t); }, delTrack: async (id) => { s.tracks.delete(id); },
    setPending: async (p) => { s.pending = p && { ...p }; },
    migrateRefs: async (o, n) => { f('refs'); Object.assign(s.refs, remapIds(s.refs, o, n)); },
    dropOld: async ({ oldId }) => { f('drop'); s.tracks.delete(oldId); s.covers.delete(oldId); s.audio.delete(oldId); },
  };
  return { s, deps, fails };
}
const blob = { size: 10 };

test('rehash: éxito migra favoritos, reproducciones, portada y referencias', async () => {
  const { s, deps } = world();
  const r = await rehashTrack({ track: s.tracks.get('old'), blob, newId: 'new', deps });
  assert.equal(r.status, 'ok');
  assert.deepEqual([...s.tracks.keys()], ['new']); const t = s.tracks.get('new');
  assert.equal(t.fav, true); assert.equal(t.plays, 7); assert.deepEqual(t.prevIds, ['old']); assert.equal(t.size, 10);
  assert.equal(s.covers.get('new'), 'C0'); assert.ok(!s.audio.has('old')); assert.equal(s.pending, null);
  assert.deepEqual(s.refs.playlists[0].trackIds, ['new']); assert.deepEqual(s.refs.history, ['new']); assert.deepEqual(s.refs.queue, ['new']);
});

test('rehash: fallo antes de guardar el registro nuevo -> todo como antes, sin restos', async () => {
  for (const k of ['audio', 'cover', 'track']) {
    const { s, deps, fails } = world(); fails.add(k);
    const r = await rehashTrack({ track: s.tracks.get('old'), blob, newId: 'new', deps });
    assert.equal(r.status, 'error', k);
    assert.deepEqual([...s.tracks.keys()], ['old']); assert.deepEqual([...s.audio.keys()], ['old']); assert.deepEqual([...s.covers.keys()], ['old']);
    assert.equal(s.pending, null); assert.deepEqual(s.refs.playlists[0].trackIds, ['old']);
  }
});

test('rehash: interrupción tras guardar el nuevo -> resumeRehash completa al arrancar', async () => {
  for (const k of ['refs', 'drop']) {
    const { s, deps, fails } = world(); fails.add(k);
    await assert.rejects(rehashTrack({ track: s.tracks.get('old'), blob, newId: 'new', deps }));
    assert.ok(s.pending, 'marcador persistido'); assert.ok(s.tracks.has('new'), 'el nuevo existe'); assert.ok(s.tracks.has('old') || k === 'drop');
    fails.clear();
    assert.equal(await resumeRehash(s.pending, deps), 'completed');
    assert.deepEqual([...s.tracks.keys()], ['new']); assert.deepEqual(s.refs.playlists[0].trackIds, ['new']); assert.equal(s.pending, null);
  }
});

test('rehash: interrupción antes del registro nuevo -> resumeRehash descarta restos y no toca el viejo', async () => {
  const { s, deps } = world();
  s.pending = { oldId: 'old', newId: 'new', oldStorage: 'idb' }; s.audio.set('new', 'A1');
  assert.equal(await resumeRehash(s.pending, deps), 'discarded');
  assert.deepEqual([...s.audio.keys()], ['old']); assert.ok(s.tracks.has('old')); assert.equal(s.pending, null);
});

test('rehash: colisión con una pista existente -> no se toca nada', async () => {
  const { s, deps } = world(); s.tracks.set('new', { id: 'new' });
  assert.equal((await rehashTrack({ track: s.tracks.get('old'), blob, newId: 'new', deps })).status, 'collision');
  assert.ok(s.audio.has('old') && s.tracks.has('old') && s.pending === null);
});
