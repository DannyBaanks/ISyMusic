// Harness con modelo SIMULADO (mock de fetch). Prueba la lógica del runtime, no la calidad del modelo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
globalThis.performance ??= { now: Date.now };
const { runDiscovery, POLICY } = await import('../web/discovery.js');

function mock(script) {
  const sent = [];
  globalThis.fetch = async (url, o) => {
    if (String(url).includes('musicbrainz')) return new Response(JSON.stringify({ recordings: [{ id: 'mb-real', title: 'Real Song', 'artist-credit': [{ name: 'Real Artist' }] }] }), { status: 200 });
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
      { section: 'Para ti', title: 'Real Song', artist: 'Real Artist', mbid: 'mb-real', kind: 'recording', reason: 'ok' },
      { section: 'Para ti', title: 'Inventada', artist: 'Nadie', mbid: 'mb-fake', kind: 'recording', reason: 'alucinada' }] })],
  ]);
  const r = await runDiscovery(cfg, ctx(), { onStep: () => {} });
  assert.deepEqual(r.items.map((x) => x.mbid), ['mb-real']); assert.equal(r.dropped, 1);
  const toolMsgs = sent[1].messages.filter((m) => m.role === 'tool');
  assert.deepEqual(toolMsgs.map((m) => m.tool_call_id), ['c1', 'c2']);
  assert.match(toolMsgs[0].content, /UNKNOWN_TOOL/); assert.match(toolMsgs[1].content, /bad group_by/);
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
