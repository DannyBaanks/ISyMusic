import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseVideoId, parseDuration, toTrack, createDataApi, mapPlayerState, mapPlayerError,
  createPlayer, YtError, officialUrl, PROVIDER,
} from '../web/youtube-official.js';

const ID = 'dQw4w9WgXcQ';
const CH = 'UC' + 'a'.repeat(22);

test('parseVideoId: ids, URLs y rechazos', () => {
  assert.equal(parseVideoId(ID), ID);
  assert.equal(parseVideoId(`https://www.youtube.com/watch?v=${ID}&t=3`), ID);
  assert.equal(parseVideoId(`https://music.youtube.com/watch?v=${ID}`), ID);
  assert.equal(parseVideoId(`https://youtu.be/${ID}?si=x`), ID);
  assert.equal(parseVideoId(`https://m.youtube.com/shorts/${ID}`), ID);
  assert.equal(parseVideoId('https://evil.com/watch?v=' + ID), null);
  assert.equal(parseVideoId('https://youtube.com.evil.com/watch?v=' + ID), null);
  assert.equal(parseVideoId('corto'), null);
  assert.equal(parseVideoId(null), null);
});

test('parseDuration ISO-8601', () => {
  assert.equal(parseDuration('PT3M33S'), 213);
  assert.equal(parseDuration('PT1H2M3S'), 3723);
  assert.equal(parseDuration('PT45S'), 45);
  assert.equal(parseDuration('P0D'), null);
  assert.equal(parseDuration('PT'), null);
  assert.equal(parseDuration(5), null);
});

test('toTrack: canal sustituye artista, namespaced, sin archivo local', () => {
  const t = toTrack({ videoId: ID, title: 'T', channelTitle: 'Canal', channelId: CH, thumbnails: { high: { url: 'https://i.ytimg.com/x.jpg' } }, durationSec: 10 });
  assert.equal(t.id, `${PROVIDER}:${ID}`);
  assert.equal(t.artist, 'Canal');
  assert.deepEqual(t.channel, { id: CH, title: 'Canal' });
  assert.equal(t.storage, null);
  assert.equal(t.artworkUrl, 'https://i.ytimg.com/x.jpg');
  assert.equal(toTrack({ videoId: 'mal' }), null);
  assert.equal(toTrack({ videoId: ID, channelId: 'x' }).channel.id, null);
});

const okJson = (body) => async () => ({ ok: true, status: 200, json: async () => body });
const status = (n) => async () => ({ ok: false, status: n, json: async () => ({}) });

test('Data API: sin clave ni OAuth no llama a la red; con OAuth usa Authorization Bearer', async () => {
  let calls = 0;
  const api = createDataApi({ getKey: () => null, getToken: () => null, fetchFn: async () => { calls++; } });
  assert.equal(api.available, false);
  await assert.rejects(api.search('x'), (e) => e.code === 'NO_AUTH');
  assert.equal(calls, 0);

  let seenAuth = null, seenUrl = '';
  const oauthApi = createDataApi({
    getToken: () => 'oauth-tok',
    fetchFn: async (u, opts) => { seenUrl = u; seenAuth = opts?.headers?.Authorization; return { ok: true, status: 200, json: async () => ({ items: [] }) }; },
  });
  assert.equal(oauthApi.available, true);
  await oauthApi.search('jazz');
  assert.equal(seenAuth, 'Bearer oauth-tok');
  assert.doesNotMatch(seenUrl, /[?&]key=/);
});

test('Data API: search normaliza y filtra ids inválidos; la clave va por query', async () => {
  let url = '';
  const api = createDataApi({
    getKey: () => 'K',
    fetchFn: async (u) => { url = u; return { ok: true, status: 200, json: async () => ({
      nextPageToken: 'N',
      items: [
        { id: { videoId: ID }, snippet: { title: 'A', channelTitle: 'C', channelId: CH, thumbnails: {} } },
        { id: { videoId: 'roto' }, snippet: { title: 'B' } },
        { id: {}, snippet: {} },
      ] }) }; },
  });
  const r = await api.search('  lofi  ');
  assert.equal(r.items.length, 1);
  assert.equal(r.nextPageToken, 'N');
  assert.match(url, /\/search\?/);
  assert.match(url, /q=lofi(&|$)/);
  assert.match(url, /key=K/);
  assert.deepEqual((await api.search('   ')).items, []);
});

test('Data API: errores tipados 403/400/500/red', async () => {
  const mk = (f) => createDataApi({ getKey: () => 'K', fetchFn: f });
  await assert.rejects(mk(status(403)).search('x'), (e) => e instanceof YtError && e.code === 'QUOTA_OR_FORBIDDEN');
  await assert.rejects(mk(status(400)).search('x'), (e) => e.code === 'BAD_REQUEST');
  await assert.rejects(mk(status(500)).search('x'), (e) => e.code === 'HTTP' && e.status === 500);
  await assert.rejects(mk(async () => { throw new TypeError('fail'); }).search('x'), (e) => e.code === 'NETWORK');
});

test('Data API: videos completa duración y deduplica; channel valida id', async () => {
  const api = createDataApi({ getKey: () => 'K', fetchFn: okJson({ items: [
    { id: ID, snippet: { title: 'A', channelTitle: 'C', channelId: CH }, contentDetails: { duration: 'PT1M' } },
  ] }) });
  const [t] = await api.videos([ID, ID, 'roto']);
  assert.equal(t.duration, 60);
  assert.deepEqual(await api.videos(['roto']), []);
  await assert.rejects(api.channel('no'), (e) => e.code === 'BAD_ID');
  const ch = createDataApi({ getKey: () => 'K', fetchFn: okJson({ items: [{ snippet: { title: 'Canal', description: 'd', thumbnails: {} } }] }) });
  const c = await ch.channel(CH);
  assert.equal(c.title, 'Canal');
  assert.equal(c.officialUrl, `https://www.youtube.com/channel/${CH}`);
  const none = createDataApi({ getKey: () => 'K', fetchFn: okJson({ items: [] }) });
  await assert.rejects(none.channel(CH), (e) => e.code === 'NOT_FOUND');
});

test('IFrame API: estados y errores mapeados; 101/150 = EMBED_BLOCKED', () => {
  assert.equal(mapPlayerState(1), 'playing');
  assert.equal(mapPlayerState(-1), 'unstarted');
  assert.equal(mapPlayerState(99), 'unknown');
  assert.equal(mapPlayerError(101).code, 'EMBED_BLOCKED');
  assert.equal(mapPlayerError(150).code, 'EMBED_BLOCKED');
  assert.equal(mapPlayerError(100).code, 'NOT_FOUND');
  assert.equal(mapPlayerError(7).code, 'PLAYER');
  assert.equal(officialUrl(ID), `https://www.youtube.com/watch?v=${ID}`);
  assert.equal(officialUrl('x'), null);
});

test('createPlayer: carga una vez, reutiliza, reenvía eventos y destruye', async () => {
  const log = [];
  let handlers;
  class FakeYT { constructor(el, opts) { log.push(['new', opts.videoId, opts.playerVars.playsinline]); handlers = opts.events; }
    loadVideoById(id) { log.push(['load', id]); } playVideo() { log.push(['play']); }
    pauseVideo() { log.push(['pause']); } seekTo(s) { log.push(['seek', s]); }
    getCurrentTime() { return 12.5; } destroy() { log.push(['destroy']); } }
  const states = [], errors = [];
  const p = createPlayer({ loadApi: async () => ({ Player: FakeYT }), container: {}, onState: (s) => states.push(s), onError: (e) => errors.push(e.code) });
  await assert.rejects(p.load('mal'), (e) => e.code === 'BAD_ID');
  await p.load(ID);
  await p.load('abcdefghijk');
  p.play(); p.pause(); p.seek(30); p.seek(-1); p.seek(NaN);
  handlers.onStateChange({ data: 2 });
  handlers.onError({ data: 150 });
  assert.equal(p.position(), 12.5);
  p.destroy();
  assert.deepEqual(log, [['new', ID, 1], ['load', 'abcdefghijk'], ['play'], ['pause'], ['seek', 30], ['destroy']]);
  assert.deepEqual(states, ['paused']);
  assert.deepEqual(errors, ['EMBED_BLOCKED']);
  assert.equal(p.position(), null);
});

test('youtube-ui: defaultKey permite buscar sin cuenta y cachea consultas repetidas', async () => {
  const { createYoutubeUI } = await import('../web/youtube-ui.js');
  let searchCalls = 0;
  const fetchFn = async (url) => {
    const u = new URL(url);
    assert.equal(u.searchParams.get('key'), 'PUBLIC_REFERRER_KEY');
    if (u.pathname.endsWith('/search')) {
      searchCalls += 1;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          items: [{ id: { videoId: 'dQw4w9WgXcQ' }, snippet: { title: 'Demo Song', channelTitle: 'DemoCh', channelId: 'UCuAXFkgsw1L7xaCfnd5JJOw' } }],
        }),
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        items: [{ id: 'dQw4w9WgXcQ', snippet: { title: 'Demo Song', channelTitle: 'DemoCh', channelId: 'UCuAXFkgsw1L7xaCfnd5JJOw' }, contentDetails: { duration: 'PT3M33S' } }],
      }),
    };
  };
  const ui = createYoutubeUI({ defaultKey: 'PUBLIC_REFERRER_KEY', fetchFn });
  await ui.runSearch('Demo Song');
  assert.equal(ui.state.items.length, 1);
  assert.equal(ui.state.items[0].duration, 213);
  assert.equal(searchCalls, 1);

  // Consulta repetida (case-insensitive) usa caché y no gasta cuota
  await ui.runSearch('demo song');
  assert.equal(searchCalls, 1);
  assert.equal(ui.state.items.length, 1);
});
