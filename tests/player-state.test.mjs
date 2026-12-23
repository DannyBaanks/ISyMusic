import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { queueInsert, fisherYates, queueShuffleToggle, queueRemoveTrack, restoreQueueState, queueMove, queueDrop } from '../web/queue-ops.js';
import { createLoader } from '../web/playback.js';

test('D02: queueRemoveTrack ajusta qi al borrar antes del índice actual y limpia referencias', () => {
  const st = {
    queue: ['a', 'b', 'c', 'd'],
    qi: 2, // suena 'c'
    origQueue: ['a', 'b', 'c', 'd'],
    history: ['a', 'c'],
    playlists: [{ id: 'pl1', name: 'P', trackIds: ['a', 'c'] }],
    enrich: { queue: ['a', 'd'], review: [{ id: 'a' }, { id: 'b' }] },
  };
  const r = queueRemoveTrack(st, 'a');
  assert.equal(r.wasCurrent, false);
  assert.deepEqual(r.queue, ['b', 'c', 'd']);
  assert.equal(r.qi, 1);
  assert.equal(r.queue[r.qi], 'c', 'la pista activa debe seguir siendo c');
  assert.deepEqual(r.origQueue, ['b', 'c', 'd']);
  assert.deepEqual(r.history, ['c']);
  assert.deepEqual(r.changedPlaylists, ['pl1']);
  assert.deepEqual(r.playlists[0].trackIds, ['c']);
  assert.deepEqual(r.enrich.queue, ['d']);
  assert.deepEqual(r.enrich.review, [{ id: 'b' }]);
});

test('D02/D03: borrar la pista actual reporta wasCurrent y loader.reset() detiene el audio', async () => {
  const r = queueRemoveTrack({ queue: ['a', 'b'], qi: 0, origQueue: ['a', 'b'], history: [], playlists: [] }, 'a');
  assert.equal(r.wasCurrent, true);
  assert.deepEqual(r.queue, ['b']);
  assert.equal(r.qi, 0);

  let paused = false, loaded = false, revoked = [];
  const media = {
    src: '',
    currentTime: 0,
    pause() { paused = true; },
    removeAttribute(k) { if (k === 'src') this.src = ''; },
    load() { loaded = true; },
    async play() {},
    addEventListener() {},
  };
  const loader = createLoader({
    media,
    readFile: async () => new Blob(['audio'], { type: 'audio/mpeg' }),
    sniff: async () => 'mp3',
    createURL: () => 'blob:mock-1',
    revokeURL: (u) => revoked.push(u),
  });
  await loader.load({ id: 'a', format: 'mp3', mime: 'audio/mpeg' }, { autoplay: true });
  assert.equal(loader.loadedId, 'a');
  // at sobre misma pista cargada también aplica seek
  await loader.load({ id: 'a', format: 'mp3', mime: 'audio/mpeg' }, { autoplay: false, at: 42 });
  assert.equal(media.currentTime, 42);

  loader.reset();
  assert.equal(paused, true);
  assert.equal(loaded, true);
  assert.equal(media.src, '');
  assert.equal(loader.loadedId, null);
  assert.deepEqual(revoked, ['blob:mock-1']);
});

test('D04: fisherYates produce distribución uniforme y queueShuffleToggle preserva enqueue', () => {
  // Distribución uniforme sobre 6 permutaciones de [1,2,3] con PRNG determinista
  let s = 1234567;
  const rand = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; };
  const counts = new Map();
  for (let i = 0; i < 6000; i++) {
    const k = fisherYates([1, 2, 3], rand).join(',');
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  assert.equal(counts.size, 6);
  for (const [, c] of counts) assert.ok(c > 850 && c < 1150, `sesgo detectado: ${c}`);

  // Activar shuffle, encolar 'x', desactivar shuffle -> 'x' se conserva y no se pierde
  const sh = queueShuffleToggle({ queue: ['a', 'b', 'c'], qi: 1, origQueue: null, shuffle: false }, rand);
  assert.equal(sh.shuffle, true);
  assert.equal(sh.queue[0], 'b');
  assert.equal(sh.qi, 0);
  const enq = queueInsert(sh.queue, sh.qi, ['x'], 'next');
  const unsh = queueShuffleToggle({ queue: enq.queue, qi: enq.qi, origQueue: sh.origQueue, shuffle: true }, rand);
  assert.equal(unsh.shuffle, false);
  assert.equal(unsh.queue[unsh.qi], 'b');
  assert.ok(unsh.queue.includes('x'), 'canción encolada debe sobrevivir al desactivar shuffle');
  assert.equal(new Set(unsh.queue).size, unsh.queue.length, 'sin duplicados');
});

test('D05: secuencia combinada mantiene invariantes en cada paso', () => {
  let st = { queue: ['t1', 't2', 't3', 't4'], qi: 1, origQueue: ['t1', 't2', 't3', 't4'], shuffle: false, history: ['t1'], playlists: [{ id: 'p1', trackIds: ['t1', 't2', 't5'] }] };
  const assertInv = () => {
    assert.ok(st.qi >= -1 && st.qi < st.queue.length);
    if (st.queue.length) assert.ok(st.qi >= 0);
  };
  assertInv();
  // Enqueue t5
  const e1 = queueInsert(st.queue, st.qi, ['t5'], 'next');
  st.queue = e1.queue; st.qi = e1.qi; assertInv();
  assert.equal(st.queue[st.qi], 't2');
  // Shuffle
  const s1 = queueShuffleToggle(st);
  st = { ...st, ...s1 }; assertInv();
  assert.equal(st.queue[st.qi], 't2');
  // Remove t1 (no actual)
  const r1 = queueRemoveTrack(st, 't1');
  st = { ...st, ...r1 }; assertInv();
  assert.equal(st.queue[st.qi], 't2');
  assert.ok(!st.queue.includes('t1'));
  // Unshuffle
  const s2 = queueShuffleToggle(st);
  st = { ...st, ...s2 }; assertInv();
  assert.equal(st.queue[st.qi], 't2');
  assert.ok(st.queue.includes('t5'));
  // Remove current (t2)
  const r2 = queueRemoveTrack(st, 't2');
  st = { ...st, ...r2 }; assertInv();
  assert.equal(r2.wasCurrent, true);
  assert.ok(!st.queue.includes('t2'));
});

test('D01: render() usa generación renderSeq para descartar renders obsoletos', () => {
  const src = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
  assert.match(src, /let renderSeq = 0;[\s\S]*const my = \+\+renderSeq;[\s\S]*if \(my !== renderSeq\) return;/);
});

test('restoreQueueState: si faltan pistas anteriores, retoma la misma canción (no la que cae en el índice)', () => {
  const lib = new Set(['b', 'c', 'd']); // 'a' ya no existe
  const r = restoreQueueState({ queue: ['a', 'b', 'c', 'd'], qi: 2, trackId: 'c' }, (id) => lib.has(id));
  assert.deepEqual(r.queue, ['b', 'c', 'd']);
  assert.equal(r.queue[r.qi], 'c');
  // Control: el cálculo antiguo Math.min(qi, len-1) apuntaba a 'd'.
  assert.equal(r.queue[Math.min(2, r.queue.length - 1)], 'd');
});

test('restoreQueueState: estado antiguo sin trackId usa la pista del índice guardado', () => {
  const lib = new Set(['b', 'c', 'd']);
  const r = restoreQueueState({ queue: ['a', 'b', 'c', 'd'], qi: 2 }, (id) => lib.has(id));
  assert.equal(r.queue[r.qi], 'c');
});

test('restoreQueueState: pista actual borrada -> la siguiente que quedaba; cola vacía -> qi -1', () => {
  const lib = new Set(['a', 'b', 'd']);
  const r = restoreQueueState({ queue: ['a', 'b', 'c', 'd'], qi: 2, trackId: 'c' }, (id) => lib.has(id));
  assert.equal(r.queue[r.qi], 'd');
  assert.equal(restoreQueueState({ queue: ['x'], qi: 0, trackId: 'x' }, () => false).qi, -1);
  assert.equal(restoreQueueState({}, () => true).qi, -1);
});

test('restoreQueueState: repeticiones en la cola respetan la ocurrencia guardada', () => {
  const r = restoreQueueState({ queue: ['a', 'b', 'a', 'c'], qi: 2, trackId: 'a' }, () => true);
  assert.equal(r.qi, 2);
});

test('restoreQueueState: aleatorio tras reabrir conserva el orden original y al desactivarlo lo recupera', () => {
  const st = { queue: ['c', 'a', 'd', 'b'], qi: 0, trackId: 'c', shuffle: true, origQueue: ['a', 'b', 'c', 'd'] };
  const r = restoreQueueState(st, () => true);
  assert.deepEqual(r.origQueue, ['a', 'b', 'c', 'd']);
  const off = queueShuffleToggle({ queue: r.queue, qi: r.qi, origQueue: r.origQueue, shuffle: r.shuffle });
  assert.deepEqual(off.queue, ['a', 'b', 'c', 'd']);
  assert.equal(off.queue[off.qi], 'c');
  // Estado sin origQueue (builds anteriores): comportamiento previo, la cola actual hace de original.
  const legacy = restoreQueueState({ ...st, origQueue: undefined }, () => true);
  assert.deepEqual(legacy.origQueue, st.queue);
});

test('app.js guarda origQueue y restaura la cola con restoreQueueState', () => {
  const src = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
  assert.match(src, /origQueue: S\.shuffle \? S\.origQueue/);
  assert.match(src, /restoreQueueState\(st, \(id\) => S\.tracks\.has\(id\)\)/);
  assert.doesNotMatch(src, /S\.qi = Math\.min\(st\.qi/);
});

test('editar la cola: mover y quitar solo tocan lo que falta por sonar', () => {
  const q = ['a', 'b', 'c', 'd', 'e'];
  assert.deepEqual(queueMove(q, 1, 4, 2), ['a', 'b', 'e', 'c', 'd']);
  assert.deepEqual(queueMove(q, 1, 2, 4), ['a', 'b', 'd', 'e', 'c']);
  assert.deepEqual(queueMove(q, 1, 3, 0), ['a', 'b', 'd', 'c', 'e'], 'no pasa por encima de la que suena');
  assert.deepEqual(queueMove(q, 1, 1, 3), q, 'la que suena no se mueve');
  assert.deepEqual(queueMove(q, 1, 9, 2), q);
  assert.deepEqual(q, ['a', 'b', 'c', 'd', 'e'], 'no muta la entrada');
  const r = queueDrop({ queue: q, qi: 1, origQueue: ['e', 'd', 'c', 'b', 'a'] }, 3);
  assert.deepEqual(r, { queue: ['a', 'b', 'c', 'e'], origQueue: ['e', 'c', 'b', 'a'] });
  assert.deepEqual(queueDrop({ queue: q, qi: 1, origQueue: q }, 1).queue, q, 'la que suena no se quita');
  // Lo quitado con el aleatorio puesto no vuelve al apagarlo.
  const off = queueShuffleToggle({ queue: r.queue, qi: 1, origQueue: r.origQueue, shuffle: true });
  assert.deepEqual(off.queue, ['e', 'c', 'b', 'a']);
  assert.equal(off.queue[off.qi], 'b');
  // Una canción repetida: se va solo la que se tocó.
  assert.deepEqual(queueDrop({ queue: ['a', 'b', 'a', 'b'], qi: 0, origQueue: ['a', 'b', 'a', 'b'] }, 3).queue, ['a', 'b', 'a']);
});
