// Tests del bridge con DATOS SINTÉTICOS: no hay iPhone, ni WebKit, ni red.
// Lo que se prueba es el contrato y el manejo de eventos, no el sitio real.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const {
  createBridge, emptySnapshot, normalizeTrack, toLocalShape,
  EVENT, SCHEMA, PROVIDER, V0_CAPABILITIES,
} = await import('../web/provider-bridge.js');

test('sin contenedor nativo el bridge queda inerte: la PWA sigue funcionando', () => {
  const b = createBridge({});
  assert.equal(b.available, false);
  assert.equal(b.requestSearch('daft punk'), false);   // no lanza, solo rechaza
  assert.equal(b.snapshot.schema, SCHEMA);
});

test('normalizeTrack devuelve null explícito, nunca undefined', () => {
  const t = normalizeTrack({});
  for (const k of ['id', 'title', 'artist', 'album', 'artwork_url', 'canonical_url', 'duration_ms']) {
    assert.equal(t[k], null, `${k} debe ser null`);
  }
  assert.equal(normalizeTrack({ title: 'Uno' }).title, 'Uno');
});

test('duration_ms (ms) se convierte a segundos de ISyMusic', () => {
  const ext = normalizeTrack({ id: 'abc', title: 'X', duration_ms: 215400 });
  const local = toLocalShape(ext);
  assert.equal(local.duration, 215);          // 215400 ms -> 215 s (redondeo)
  assert.equal(toLocalShape(normalizeTrack({ id: 'b', duration_ms: 900 })).duration, 1);  // 0.9 s -> 1
});

test('el id externo lleva prefijo para no pisar una canción local', () => {
  const local = toLocalShape(normalizeTrack({ id: 'abc', title: 'X' }));
  assert.equal(local.id, `${PROVIDER}:abc`);
  assert.equal(local.storage, null);          // no hay archivo local
  assert.equal(local.owner, 'external_provider');
});

test('sin id no se fabrica una entrada de biblioteca', () => {
  assert.equal(toLocalShape(normalizeTrack({ title: 'huérfana' })), null);
});

test('track.changed actualiza el snapshot y conserva el orden por seq', () => {
  const b = createBridge({ post: () => {} });
  assert.equal(b.available, true);
  assert.equal(b.receive({ seq: 1, kind: EVENT.READY }), true);
  assert.equal(b.receive({ seq: 2, kind: EVENT.TRACK_CHANGED, track: { id: 'a', title: 'Uno', duration_ms: 1000 } }), true);
  assert.equal(b.snapshot.track.title, 'Uno');
  assert.equal(b.lastSeq, 2);
});

test('un evento viejo o duplicado se descarta', () => {
  const b = createBridge({ post: () => {} });
  b.receive({ seq: 5, kind: EVENT.READY });
  assert.equal(b.receive({ seq: 5, kind: EVENT.READY }), false);
  assert.equal(b.receive({ seq: 3, kind: EVENT.READY }), false);
  assert.equal(b.lastSeq, 5);
});

test('un salto de seq se contabiliza como pérdida', () => {
  const b = createBridge({ post: () => {} });
  b.receive({ seq: 1, kind: EVENT.READY });
  b.receive({ seq: 4, kind: EVENT.READY });     // faltan 2 y 3
  assert.equal(b.dropped, 2);
});

test('playback.changed nunca cambia el dueño: el stream es del proveedor', () => {
  const b = createBridge({ post: () => {} });
  b.receive({ seq: 1, kind: EVENT.PLAYBACK_CHANGED, playback: { state: 'playing', position_ms: 4200 } });
  assert.equal(b.snapshot.playback.owner, 'external_provider');
  assert.equal(b.snapshot.playback.state, 'playing');
  assert.equal(b.snapshot.playback.position_ms, 4200);
});

test('capabilities.changed no puede inventar capacidades no declaradas', () => {
  const b = createBridge({ post: () => {} });
  b.receive({ seq: 1, kind: EVENT.CAPABILITIES_CHANGED, capabilities: { play: true } });
  assert.equal(b.snapshot.capabilities.play, true);
  // las que no llegan conservan el valor verificado de V0
  assert.equal(b.snapshot.capabilities.seek, V0_CAPABILITIES.seek);
  assert.equal(b.snapshot.capabilities.audio_analysis, false);
});

test('search.results se acepta aunque ISyWebKit aún no lo emita', () => {
  const b = createBridge({ post: () => {} });
  assert.equal(b.receive({ seq: 1, kind: EVENT.SEARCH_RESULTS }), true);
});

test('requestSearch sí envía cuando hay contenedor', () => {
  const sent = [];
  const b = createBridge({ post: (m) => sent.push(m) });
  assert.equal(b.requestSearch('  ratatat  '), true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].op, 'search');
  assert.equal(sent[0].query, 'ratatat');       // recortado
  assert.equal(sent[0].schema, SCHEMA);
  assert.equal(b.requestSearch(''), false);
});

test('un onChange que lanza no rompe el bridge', () => {
  const b = createBridge({ post: () => {}, onChange: () => { throw new Error('boom'); } });
  assert.equal(b.receive({ seq: 1, kind: EVENT.READY }), true);
});

test('emptySnapshot declara solo las capacidades verificadas de V0', () => {
  const s = emptySnapshot();
  assert.equal(s.capabilities.search, true);
  assert.equal(s.capabilities.metadata, true);
  assert.equal(s.capabilities.play, false);
  assert.equal(s.playback.state, 'unknown');
  assert.equal(s.playback.owner, 'external_provider');
});
