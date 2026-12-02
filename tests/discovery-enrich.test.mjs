import { test } from 'node:test';
import assert from 'node:assert/strict';
import { escapeLucene, parseRetryAfter, mbFetch } from '../web/enrich.js';
import { runDiscovery } from '../web/discovery.js';

test('E03: escapeLucene escapa comillas, barras invertidas y caracteres de control', () => {
  assert.equal(escapeLucene('Rock "Classic" \\ Live\n'), 'Rock \\"Classic\\" \\\\ Live');
  assert.equal(escapeLucene('normal'), 'normal');
});

test('E05: parseRetryAfter soporta segundos, HTTP-date, fechas pasadas, basura y techo', () => {
  const now = Date.UTC(2026, 11, 1, 12, 0, 0);
  assert.equal(parseRetryAfter('4', now), 4000);
  assert.equal(parseRetryAfter('1.5', now), 1500);
  assert.equal(parseRetryAfter('999', now, 60_000), 60_000);
  assert.equal(parseRetryAfter('Tue, 01 Dec 2026 12:00:05 GMT', now), 5000);
  assert.equal(parseRetryAfter('Tue, 01 Dec 2026 11:59:00 GMT', now), 0);
  assert.equal(parseRetryAfter('not-a-date', now), 0);
  assert.equal(parseRetryAfter('', now), 0);
  assert.equal(parseRetryAfter(null, now), 0);
  assert.ok(Number.isFinite(parseRetryAfter('invalid', now)));
});

test('E04: mbFetch serializa llamadas concurrentes respetando el espaciado de MusicBrainz', async () => {
  const times = [];
  const fakeFetch = async () => {
    times.push(Date.now());
    return { ok: true, status: 200, headers: new Headers(), json: async () => ({ ok: true }) };
  };
  await Promise.all([
    mbFetch('/recording?query=a', undefined, fakeFetch),
    mbFetch('/recording?query=b', undefined, fakeFetch),
  ]);
  assert.equal(times.length, 2);
  assert.ok(times[1] - times[0] >= 1000, `llamadas concurrentes muy juntas: ${times[1] - times[0]}ms`);
});

test('E01/E02: recommend acepta kind=library solo con consentimiento y normaliza MBID contra seen', async () => {
  const mbid = '11111111-2222-3333-4444-555555555555';
  let step = 0;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const s = String(url);
    if (s.includes('musicbrainz.org')) {
      return {
        ok: true, status: 200, headers: new Headers(),
        json: async () => ({ recordings: [{ id: mbid, title: 'Seen Song', 'artist-credit': [{ name: 'Band' }], releases: [] }] }),
      };
    }
    step++;
    if (step === 1) {
      return {
        ok: true, status: 200, headers: new Headers(),
        json: async () => ({ choices: [{ message: { tool_calls: [{ id: 'tc1', function: { name: 'catalog_search', arguments: JSON.stringify({ kind: 'recording', query: 'Seen Song' }) } }] } }] }),
      };
    }
    return {
      ok: true, status: 200, headers: new Headers(),
      json: async () => ({
        choices: [{
          message: {
            tool_calls: [{
              id: 'tc2',
              function: {
                name: 'recommend',
                arguments: JSON.stringify({
                  items: [
                    // Mismo MBID en MAYÚSCULAS que está en ctx.seen -> debe filtrarse
                    { section: 'Para ti', kind: 'recording', title: 'Seen Song', artist: 'Band', mbid: mbid.toUpperCase(), reason: 'duplicada' },
                    // Biblioteca real (con capitalización distinta -> devuelve canónica)
                    { section: 'Redescubre tu biblioteca', kind: 'library', title: 'mi cancion', artist: 'mi artista', reason: 'olvidada' },
                    // Biblioteca inventada -> debe filtrarse
                    { section: 'Redescubre tu biblioteca', kind: 'library', title: 'Inventada', artist: 'Nadie', reason: 'falsa' },
                  ],
                }),
              },
            }],
          },
        }],
      }),
    };
  };
  try {
    const tracks = [{ id: 'tr1', title: 'Mi Canción', artist: 'Mi Artista', album: 'Disco' }];
    // Con consentimiento: acepta solo la real con metadatos canónicos, descarta MBID visto en mayúsculas e inventada
    const r1 = await runDiscovery(
      { key: 'nvapi-test-key-0000', relay: 'https://relay.example/nim' },
      { tracks, history: [], consent: { library: true, stats: false }, explore: 0.5, feedback: {}, seen: new Set([mbid]) },
      { onStep: () => {} },
    );
    assert.equal(r1.items.length, 1);
    assert.equal(r1.items[0].kind, 'library');
    assert.equal(r1.items[0].title, 'Mi Canción');
    assert.equal(r1.items[0].artist, 'Mi Artista');
    assert.equal(r1.items[0].evidence, 'Biblioteca local');

    // Sin consentimiento: rechaza también kind='library'
    step = 0;
    const r2 = await runDiscovery(
      { key: 'nvapi-test-key-0000', relay: 'https://relay.example/nim' },
      { tracks, history: [], consent: { library: false, stats: false }, explore: 0.5, feedback: {}, seen: new Set([mbid]) },
      { onStep: () => {} },
    );
    assert.equal(r2.items.length, 0);
  } finally {
    globalThis.fetch = origFetch;
  }
});
