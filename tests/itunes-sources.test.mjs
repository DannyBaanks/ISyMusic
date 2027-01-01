import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { itunesIdentify, fetchItunesCover, artworkUrl, storeCountry, ITUNES_LIMIT } from '../web/itunes.js';
import { createIdentifier, createCoverFetcher, acceptCached } from '../web/sources.js';
import { fetchCover, mergeMatch, isFetchedCover } from '../web/enrich.js';
import { REMOTE_ARTWORK_MAX_BYTES } from '../web/cover-safety.js';
import { cachedIdentify } from '../web/mb-cache.js';

ITUNES_LIMIT.gapMs = 0;
const ART = 'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/8b/81/ba/x/886446097428.jpg/100x100bb.jpg';
// Forma real de la respuesta de itunes.apple.com/search (recortada), 2026-12-02.
const song = (o) => ({ kind: 'song', trackId: 1, collectionId: 2, trackName: 'Cheap Thrills', artistName: 'Sia', collectionName: 'This Is Acting (Deluxe Version)', trackTimeMillis: 211667, artworkUrl100: ART, releaseDate: '2015-12-17T12:00:00Z', primaryGenreName: 'Pop', ...o });
const fakeFetch = (results, seen = []) => async (url) => { seen.push(url); return { ok: true, status: 200, json: async () => ({ resultCount: results.length, results }) }; };

test('iTunes: coincidencia clara -> match con álbum, año, género y portada 600', async () => {
  const seen = [];
  const r = await itunesIdentify({ title: 'Cheap Thrills', artist: 'Sia', duration: 212 }, undefined, fakeFetch([song({ trackName: 'Cheap Thrills (Remix)' }), song()], seen), 'mx');
  assert.equal(r.status, 'match');
  assert.equal(r.data.album, 'This Is Acting (Deluxe Version)');
  assert.equal(r.data.year, '2015'); assert.equal(r.data.genre, 'Pop'); assert.equal(r.data.source, 'itunes');
  assert.match(r.data.artwork, /\/600x600bb\.jpg$/);
  assert.match(seen[0], /^https:\/\/itunes\.apple\.com\/search\?term=Sia%20Cheap%20Thrills&media=music&entity=song&limit=15&country=mx$/);
});

test('iTunes: remix, duración distinta o artista distinto no se asignan solos', async () => {
  const t = { title: 'Cheap Thrills', artist: 'Sia', duration: 212 };
  for (const bad of [song({ trackName: 'Cheap Thrills (Remix)' }), song({ trackTimeMillis: 300000 }), song({ artistName: 'Otro' })]) {
    const r = await itunesIdentify(t, undefined, fakeFetch([bad]), 'us');
    assert.equal(r.status, 'ambiguous');
    assert.equal(r.candidates[0].source, 'itunes');
  }
  assert.equal((await itunesIdentify(t, undefined, fakeFetch([]), 'us')).status, 'none');
});

test('iTunes: prefiere el álbum frente al sencillo', async () => {
  const r = await itunesIdentify({ title: 'Cheap Thrills', artist: 'Sia', duration: 212 }, undefined,
    fakeFetch([song({ collectionName: 'Cheap Thrills - Single', releaseDate: '2015-01-01T00:00:00Z' }), song()]), 'us');
  assert.equal(r.data.album, 'This Is Acting (Deluxe Version)');
});

test('iTunes: errores HTTP y límite se reportan; artworkUrl solo acepta mzstatic', async () => {
  await assert.rejects(itunesIdentify({ title: 'a', artist: 'b' }, undefined, async () => ({ ok: false, status: 403 }), 'us'), /límite/);
  assert.equal(artworkUrl('https://evil.example/100x100bb.jpg'), '');
  assert.equal(artworkUrl(ART, 600), ART.replace('100x100bb', '600x600bb'));
  assert.equal(storeCountry('es-MX'), 'mx'); assert.equal(storeCountry('es'), 'us'); assert.equal(storeCountry(''), 'us');
});

test('iTunes: portada descargada solo si es imagen real', async () => {
  const img = new Response(new Uint8Array(5000), { headers: { 'Content-Type': 'image/jpeg' } });
  const c = await fetchItunesCover({ artwork: ART, itunesCollectionId: 2 }, undefined, async () => img);
  assert.equal(c.source, 'itunes:2'); assert.ok(isFetchedCover(c.source));
  assert.equal(await fetchItunesCover({ artwork: ART }, undefined, async () => new Response('<svg/>', { headers: { 'Content-Type': 'image/svg+xml' } })), null);
  assert.equal(await fetchItunesCover({ artwork: ART }, undefined, async () => new Response('', {
    headers: { 'Content-Type': 'image/jpeg', 'Content-Length': String(REMOTE_ARTWORK_MAX_BYTES + 1) },
  })), null);
  assert.equal(await fetchItunesCover({ artwork: 'https://evil.example/x.jpg' }, undefined, async () => img), null);
});

test('Cover Art Archive aplica el mismo límite de descarga que iTunes', async () => {
  let requested = '';
  const cover = await fetchCover({ releaseId: 'release-id' }, undefined, async (url) => {
    requested = url;
    return new Response(new Uint8Array(1200), { headers: { 'Content-Type': 'image/webp' } });
  });
  assert.equal(requested, 'https://coverartarchive.org/release/release-id/front-500');
  assert.equal(cover.blob.size, 1200); assert.equal(cover.blob.type, 'image/webp');
  assert.equal(await fetchCover({ releaseId: 'release-id' }, undefined, async () => new Response('', {
    headers: { 'Content-Type': 'image/jpeg', 'Content-Length': String(REMOTE_ARTWORK_MAX_BYTES + 1) },
  })), null);
});

test('fuentes: MusicBrainz manda; iTunes solo si MB no encuentra; desactivable', async () => {
  const mbMatch = async () => ({ status: 'match', data: { source: 'musicbrainz' } });
  const mbNone = async () => ({ status: 'none', candidates: [] });
  const mbAmb = async () => ({ status: 'ambiguous', candidates: [{ id: 'mb1' }] });
  let itCalls = 0;
  const itMatch = async () => { itCalls++; return { status: 'match', data: { source: 'itunes' } }; };
  const itAmb = async () => ({ status: 'ambiguous', candidates: [{ id: 'itunes:1' }] });
  assert.equal((await createIdentifier({ mb: mbMatch, itunes: itMatch })({})).data.source, 'musicbrainz');
  assert.equal(itCalls, 0, 'con coincidencia de MusicBrainz no se consulta a Apple');
  const r = await createIdentifier({ mb: mbNone, itunes: itMatch })({});
  assert.equal(r.data.source, 'itunes'); assert.deepEqual(r.via, ['musicbrainz', 'itunes']);
  const amb = await createIdentifier({ mb: mbAmb, itunes: itAmb })({});
  assert.equal(amb.status, 'ambiguous'); assert.deepEqual(amb.candidates.map((c) => c.id), ['mb1', 'itunes:1']);
  itCalls = 0;
  const off = await createIdentifier({ mb: mbNone, itunes: itMatch, useItunes: () => false })({});
  assert.equal(off.status, 'none'); assert.equal(itCalls, 0, 'desactivado: no se consulta a Apple');
  // MusicBrainz caído: iTunes sigue funcionando.
  const down = await createIdentifier({ mb: async () => { throw new Error('MB 503'); }, itunes: itMatch })({});
  assert.equal(down.data.source, 'itunes');
});

test('fuentes: sin portada en Cover Art Archive se busca en iTunes', async () => {
  const cover = { blob: 'b', source: 'itunes:9' };
  const clean = async (blob) => blob;
  const f = createCoverFetcher({ caa: async () => null, itunes: async () => ({ status: 'match', data: { artwork: ART } }), itunesCover: async () => cover, sanitize: clean });
  assert.deepStrictEqual(await f({ title: 'X', artist: 'Y', releaseId: 'r' }), cover);
  const caa = { blob: 'c', source: 'coverartarchive:release/r' };
  assert.deepStrictEqual(await createCoverFetcher({ caa: async () => caa, itunes: async () => { throw new Error('no'); }, sanitize: clean })({ title: 'X' }), caa);
  assert.equal(await createCoverFetcher({ caa: async () => null, useItunes: () => false, sanitize: clean })({ title: 'X' }), null);
});

test('fuentes: toda portada se sanea y un rechazo de CAA permite probar iTunes', async () => {
  const seen = [];
  const sanitize = async (blob) => { seen.push(blob); return blob === 'bad' ? null : `safe:${blob}`; };
  const f = createCoverFetcher({
    caa: async () => ({ blob: 'bad', source: 'coverartarchive:release/r' }),
    itunes: async () => ({ status: 'match', data: { artwork: ART } }),
    itunesCover: async () => ({ blob: 'apple', source: 'itunes:9' }),
    sanitize,
  });
  assert.deepEqual(await f({ title: 'X', artist: 'Y', releaseId: 'r' }), { blob: 'safe:apple', source: 'itunes:9' });
  const direct = createCoverFetcher({
    itunesCover: async () => ({ blob: 'direct', source: 'itunes:10' }), sanitize,
  });
  assert.deepEqual(await direct({ source: 'itunes' }), { blob: 'safe:direct', source: 'itunes:10' });
  assert.deepEqual(seen, ['bad', 'apple', 'direct']);
});

test('caché: un "sin resultados" de antes de iTunes no bloquea la búsqueda nueva', async () => {
  const store = new Map();
  const cache = { get: async () => store.get('k'), set: async (_t, v) => store.set('k', v) };
  store.set('k', { status: 'none', candidates: [] }); // cacheado solo con MusicBrainz
  let calls = 0;
  const id = cachedIdentify(async () => { calls++; return { status: 'match', data: {}, via: ['musicbrainz', 'itunes'] }; }, cache, acceptCached(() => true));
  assert.equal((await id({})).status, 'match'); assert.equal(calls, 1);
  assert.equal((await id({})).cached, true, 'el resultado nuevo sí se reutiliza');
});

test('mergeMatch: álbum editado por el usuario no lo pisa una búsqueda forzada; rellena género', () => {
  const t = { title: 'T', artist: 'A', album: 'Mi álbum', userEdited: true };
  mergeMatch(t, { title: 'T', artist: 'A', album: 'Otro', year: '2015', genre: 'Pop' }, { force: true });
  assert.equal(t.album, 'Mi álbum'); assert.equal(t.genre, 'Pop');
  const u = { title: 'T', artist: 'A', album: '' };
  mergeMatch(u, { title: 'T', artist: 'A', album: 'Nuevo' });
  assert.equal(u.album, 'Nuevo');
  const v = { title: 'T', hasCover: true, coverSource: 'itunes:2' };
  assert.equal(mergeMatch(v, { album: 'x' }, { force: true }).needsCover, true, 'una portada de iTunes se puede renovar al forzar');
});

test('UI: enlaces de artista/álbum, campo álbum, iTunes en ajustes, módulos precacheados, barra inferior', () => {
  const app = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../web/app.css', import.meta.url), 'utf8');
  const sw = readFileSync(new URL('../web/sw.js', import.meta.url), 'utf8');
  assert.match(app, /link\(t\.artist, 'goArtist'/); assert.match(app, /link\(t\.album, 'goAlbum'/);
  assert.match(app, /b\.textContent = text/, 'texto de enlaces con textContent, no HTML');
  assert.match(app, /<label>Álbum<input name="album"/);
  assert.match(app, /saveEdit\(t, \{ title, artist, album \}/);
  assert.match(app, /data-act="enrichItunes"/);
  for (const m of ['itunes.js', 'sources.js', 'cover-safety.js']) assert.ok(sw.includes(`'${m}'`), `${m} en el shell del SW`);
  assert.match(css, /--tb:max\(6px,calc\(var\(--sb\) - 16px\)\)/);
  assert.match(css, /#tabs\{[^}]*padding-bottom:var\(--tb\)\}/);
  assert.doesNotMatch(css, /#mini\{[^}]*var\(--sb\)/, 'el mini reproductor se apoya en la barra, no en el safe area entero');
});
