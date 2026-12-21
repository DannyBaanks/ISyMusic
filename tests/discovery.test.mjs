// Harness con modelo SIMULADO (mock de fetch). Prueba la lógica del runtime, no la calidad del modelo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
globalThis.performance ??= { now: Date.now };
const { runDiscovery, POLICY } = await import('../web/discovery.js');

function mock(script) {
  const sent = [];
  globalThis.fetch = async (url, o) => {
    if (String(url).includes('musicbrainz')) return new Response(JSON.stringify({ recordings: [{ id: '123e4567-e89b-42d3-a456-426614174000', title: 'Real Song', 'artist-credit': [{ name: 'Real Artist' }] }] }), { status: 200 });
    const body = JSON.parse(o.body); sent.push(body);
    const step = script.shift(); return new Response(JSON.stringify({ choices: [{ finish_reason: 'tool_calls', message: { content: '', tool_calls: step } }] }), { status: 200 });
  };
  return sent;
}
const tc = (id, name, args) => ({ id, type: 'function', function: { name, arguments: JSON.stringify(args) } });
const ctx = () => ({ tracks: [{ id: 'a', title: 'Wildcat', artist: 'Ratatat', plays: 3 }], history: [], consent: { library: true, stats: true }, explore: 0.3, feedback: {}, seen: new Set() });
const cfg = { key: 'nvapi-test-key-not-real', relay: 'https://relay.example' };

test('herramienta desconocida y args inválidos se rechazan; tool_call_id se conserva; mbid no visto se descarta', async () => {
  const sent = mock([
    [tc('c1', 'execute_shell', { cmd: 'rm -rf /' }), tc('c2', 'library_query', { group_by: 'nope' })],
    [tc('c3', 'catalog_search', { kind: 'recording', query: 'x' })],
    [tc('c4', 'recommend', { items: [
      { section: 'Para ti', title: 'Real Song', artist: 'Real Artist', mbid: '123e4567-e89b-42d3-a456-426614174000', kind: 'recording', reason: 'ok' },
      { section: 'Para ti', title: 'Inventada', artist: 'Nadie', mbid: '123e4567-e89b-42d3-a456-426614174001', kind: 'recording', reason: 'alucinada' }] })],
  ]);
  const r = await runDiscovery(cfg, ctx(), { onStep: () => {} });
  assert.deepEqual(r.items.map((x) => x.mbid), ['123e4567-e89b-42d3-a456-426614174000']); assert.equal(r.dropped, 1);
  const toolMsgs = sent[1].messages.filter((m) => m.role === 'tool');
  assert.deepEqual(toolMsgs.map((m) => m.tool_call_id), ['c1', 'c2']);
  assert.match(toolMsgs[0].content, /UNKNOWN_TOOL/); assert.match(toolMsgs[1].content, /bad group_by/);
});

test('consulta por género y perfil agrupan las etiquetas como la constelación', async () => {
  const sent = mock([[tc('q', 'library_query', { group_by: 'genre' }), tc('t', 'library_query', { group_by: 'track', query: 'electronica' }), tc('p', 'taste_profile', {})], [tc('r', 'recommend', { items: [] })]]);
  const c = ctx();
  c.tracks = [{ title: 'Uno', genre: 'House; Electrónica' }, { title: 'Dos', genre: 'HOUSE' }];
  await runDiscovery(cfg, c, { onStep: () => {} });
  const [genres, tracks, profile] = sent[1].messages.filter((m) => m.role === 'tool').map((m) => JSON.parse(m.content));
  assert.deepEqual(genres.items, [{ name: 'House', tracks: 2 }, { name: 'Electrónica', tracks: 1 }]);
  assert.equal(tracks.total, 1);
  assert.deepEqual(profile.favorite_genres, ['House', 'Electrónica']);
});

test('sin consentimiento no se leen biblioteca ni estadísticas', async () => {
  const sent = mock([[tc('c1', 'library_query', { group_by: 'artist' }), tc('c2', 'taste_profile', {})], [tc('c3', 'recommend', { items: [] })]]);
  const c = ctx(); c.consent = { library: false, stats: false };
  await runDiscovery(cfg, c, { onStep: () => {} });
  const tm = sent[1].messages.filter((m) => m.role === 'tool');
  assert.ok(tm.every((m) => m.content.includes('sin consentimiento') && !m.content.includes('Wildcat')));
});

test('presupuesto de herramientas efectivo; recommend exento', async () => {
  const many = Array.from({ length: 14 }, (_, i) => tc('q' + i, 'library_query', { group_by: 'artist' }));
  const sent = mock([many, [tc('r', 'recommend', { items: [] })]]);
  const r = await runDiscovery(cfg, ctx(), { onStep: () => {} });
  const tm = sent[1].messages.filter((m) => m.role === 'tool');
  assert.equal(tm.filter((m) => m.content.includes('BUDGET_EXCEEDED')).length, 2); assert.equal(r.items.length, 0);
});

test('la clave nunca va en mensajes al modelo y la política es inmutable', async () => {
  const sent = mock([[tc('r', 'recommend', { items: [] })]]);
  await runDiscovery(cfg, ctx(), { onStep: () => {} });
  assert.ok(!JSON.stringify(sent).includes(cfg.key));
  assert.throws(() => { 'use strict'; POLICY.EXECUTE_SHELL = 'ALLOW'; });
  assert.equal(POLICY.MODIFY_LIBRARY, 'DENY');
});

test('normalizeRelay acepta lo que la gente pega y rechaza errores típicos', async () => {
  const { normalizeRelay } = await import('../web/discovery.js');
  assert.equal(normalizeRelay('https://mi-pc.tail1234.ts.net/nim').url, 'https://mi-pc.tail1234.ts.net/nim');
  assert.equal(normalizeRelay('  https://mi-pc.tail1234.ts.net/nim/ ').url, 'https://mi-pc.tail1234.ts.net/nim');
  assert.equal(normalizeRelay('https://mi-pc.tail1234.ts.net/nim/v1/chat/completions').url, 'https://mi-pc.tail1234.ts.net/nim');
  assert.equal(normalizeRelay('https://mi-pc.tail1234.ts.net/nim/health').url, 'https://mi-pc.tail1234.ts.net/nim');
  assert.equal(normalizeRelay('mi-pc.tail1234.ts.net/nim').url, 'https://mi-pc.tail1234.ts.net/nim');
  assert.equal(normalizeRelay('https://mi-pc.tail1234.ts.net').url, 'https://mi-pc.tail1234.ts.net');
  assert.equal(normalizeRelay('http://127.0.0.1:8797').url, 'http://127.0.0.1:8797');
  assert.ok(normalizeRelay('').error);
  assert.match(normalizeRelay('http://mi-pc.tail1234.ts.net/nim').error, /https/);
  assert.match(normalizeRelay('https://integrate.api.nvidia.com/v1/chat/completions').error, /NVIDIA/);
});

test('relayError traduce respuestas del relay a mensajes accionables', async () => {
  const { relayError } = await import('../web/discovery.js');
  assert.match(relayError(403, { error: 'origin not allowed' }), /ALLOW_ORIGIN/);
  assert.match(relayError(404, { error: 'only POST /v1/chat/completions' }), /\/nim/);
  assert.match(relayError(401, {}), /clave/);
  assert.match(relayError(502, { error: 'upstream error' }), /NVIDIA/);
});


test('no acepta un ID válido con identidad falsa ni artistas no verificados', async () => {
  mock([[tc('c', 'catalog_search', { kind: 'recording', query: 'x' })], [tc('r', 'recommend', { items: [
    { section: 'Para ti', title: 'Falso', artist: 'Real Artist', mbid: '123e4567-e89b-42d3-a456-426614174000', kind: 'recording', reason: 'x' },
    { section: 'Para ti', title: 'Real Song', artist: 'Real Artist', mbid: '123e4567-e89b-42d3-a456-426614174000', kind: 'recording', reason: 'x' },
    { section: 'Para ti', title: 'Fake', artist: 'Fake', mbid: '123e4567-e89b-42d3-a456-426614174001', kind: 'artist', reason: 'x' },
  ] })]]);
  const r = await runDiscovery(cfg, ctx(), { onStep: () => {} });
  assert.equal(r.items.length, 1); assert.equal(r.items[0].evidence, 'MusicBrainz catalog_search'); assert.equal(r.dropped, 2);
});

test('catálogo no consulta ni revela pertenencia sin consentimiento, incluso ausente o revocado', async () => {
  for (const consent of [undefined, { library: false, stats: true }, { library: true, stats: true }]) {
    const sent = mock([[tc('c', 'catalog_search', { kind: 'recording', query: 'x' })], [tc('r', 'recommend', { items: [] })]]);
    const c = ctx(); c.consent = consent;
    if (consent?.library) c.consent.library = false;
    Object.defineProperty(c, 'tracks', { get() { throw new Error('library was accessed'); } });
    await runDiscovery(cfg, c, { onStep: () => {} });
    const result = sent[1].messages.find((m) => m.role === 'tool').content;
    assert.ok(!result.includes('in_library')); assert.ok(!result.includes('library was accessed'));
  }
});

test('rechaza estructuras anidadas y tipos de herramienta inesperados', async () => {
  const sent = mock([[tc('c', 'recommend', { items: [{ section: 'Para ti', title: {}, artist: 'x', kind: 'artist', reason: 'x' }] })], [tc('r', 'recommend', { items: [] })]]);
  await runDiscovery(cfg, ctx(), { onStep: () => {} });
  assert.match(sent[1].messages.find((m) => m.role === 'tool').content, /bad title/);
});

test('se descartan IDs y atributos manipulados; la identidad válida sigue verificándose', async () => {
  mock([[tc('c', 'catalog_search', { kind: 'recording', query: 'x' })], [tc('r', 'recommend', { items: [
    { section: 'Para ti', title: 'Real Song', artist: 'Real Artist', mbid: '\"><img src=x onerror=alert(1)>', kind: 'artist', reason: 'x' },
    { section: 'Para ti', title: 'Real Song', artist: 'Real Artist', mbid: 'javascript:alert(1)', kind: 'recording', reason: 'x' },
    { section: 'Para ti', title: 'Real Song', artist: 'Real Artist', mbid: '123e4567-e89b-42d3-a456-426614174000', kind: 'recording', reason: 'x' },
  ] })]]);
  const r = await runDiscovery(cfg, ctx(), { onStep: () => {} });
  assert.equal(r.items.length, 1); assert.equal(r.dropped, 2);
});

test('catálogo incluye pertenencia solo cuando existe consentimiento explícito', async () => {
  const sent = mock([[tc('c', 'catalog_search', { kind: 'recording', query: 'x' })], [tc('r', 'recommend', { items: [] })]]);
  const c = ctx(); c.tracks = [{ id: 'a', title: 'Real Song', artist: 'Real Artist' }];
  await runDiscovery(cfg, c, { onStep: () => {} });
  const result = JSON.parse(sent[1].messages.find((m) => m.role === 'tool').content);
  assert.equal(result.items[0].in_library, true);
});
