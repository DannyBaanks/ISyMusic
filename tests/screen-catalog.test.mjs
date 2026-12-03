import test from 'node:test';
import assert from 'node:assert/strict';
import { SCREEN_CATALOG, CATALOG_SCHEMA_VERSION, mapScreen } from '../web/screen-catalog.js';

const VID = 'dQw4w9WgXcQ';
const CH = 'UC' + 'b'.repeat(22);
const PL = 'PL1234567890abcdef';

test('M3 catálogo: las 5 pantallas tienen metadatos versionados y marcas BLOCKED_BY_PROVIDER', () => {
  assert.deepEqual(Object.keys(SCREEN_CATALOG).sort(), ['channel', 'home', 'player', 'playlist', 'search']);
  for (const [id, spec] of Object.entries(SCREEN_CATALOG)) {
    assert.equal(spec.schema_version, CATALOG_SCHEMA_VERSION);
    assert.equal(spec.screen_id, id);
    assert.equal(spec.validation_status, 'synthetic_fixture');
    assert.ok(Array.isArray(spec.allowed_fields) && spec.allowed_fields.length > 0);
  }
  assert.equal(SCREEN_CATALOG.player.capabilities.hidden_player, false);
  assert.equal(SCREEN_CATALOG.player.blocked_capabilities.background_audio, 'BLOCKED_BY_PROVIDER');
});

test('M3 mapScreen: mapea las 5 pantallas desde objetos oficiales de Data API / IFrame API', () => {
  const sampleItem = { id: { videoId: VID }, snippet: { title: 'Canción Japón 日本語', channelTitle: 'Canal Oficial', channelId: CH, thumbnails: { high: { url: 'https://i.ytimg.com/a.jpg' } } }, contentDetails: { duration: 'PT4M12S' } };

  const home = mapScreen('home', { sections: ['Recientes'], items: [sampleItem] });
  assert.equal(home.drift.degraded, false);
  assert.equal(home.data.items[0].durationSec, 252);

  const search = mapScreen('search', { query: 'city pop', items: [sampleItem], nextPageToken: 'P2' });
  assert.equal(search.drift.degraded, false);
  assert.equal(search.data.nextPageToken, 'P2');

  const player = mapScreen('player', { videoId: VID, title: 'Tema', channelId: CH, channelTitle: 'Canal', playerState: 1, positionSec: 12, durationSec: 200 });
  assert.equal(player.data.state, 'playing');
  assert.equal(player.data.visible, true);

  const channel = mapScreen('channel', { id: CH, snippet: { title: 'Canal Oficial', description: 'Bio' }, items: [sampleItem] });
  assert.equal(channel.data.officialUrl, `https://www.youtube.com/channel/${CH}`);

  const playlist = mapScreen('playlist', { id: PL, snippet: { title: 'Mix', channelId: CH, channelTitle: 'Canal' }, items: [sampleItem] });
  assert.equal(playlist.data.officialUrl, `https://www.youtube.com/playlist?list=${PL}`);
});

test('M3 drift y privacidad: detecta campos ausentes, filtra cookies/DOM inesperados y degrada sin romper', () => {
  const drifted = mapScreen('search', {
    items: [{ id: { videoId: 'invalido' } }],
    cookie: 'SID=secret',
    rawDomHtml: '<html>...</html>',
  });
  assert.equal(drifted.drift.degraded, true);
  assert.ok(drifted.drift.missing.includes('query'));
  assert.ok(drifted.drift.unknown.includes('cookie'));
  assert.ok(drifted.drift.unknown.includes('rawDomHtml'));
  assert.equal('cookie' in drifted.data, false);
  assert.equal('rawDomHtml' in drifted.data, false);
  assert.deepEqual(drifted.data.items, []);

  const emptyChannel = mapScreen('channel', {});
  assert.equal(emptyChannel.drift.degraded, true);
  assert.equal(emptyChannel.data.title, 'Canal de YouTube');
  assert.equal(emptyChannel.data.officialUrl, null);
});
