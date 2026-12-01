import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pickKeeper, transferRefs } from '../web/dupes.js';

const A = { id: 'a', size: 3e6, fav: false, plays: 2 }, B = { id: 'b', size: 9e6, fav: true, plays: 5 }, C = { id: 'c', size: 1e6 };

test('pickKeeper: conserva la copia más grande de las demás', () => {
  assert.equal(pickKeeper([A, B, C], 'a').id, 'b');
  assert.equal(pickKeeper([A, B], 'b').id, 'a');
  assert.equal(pickKeeper([A], 'a'), null);
});
test('quitar una copia no rompe playlists: la referencia pasa a la que queda, sin duplicar', () => {
  const pls = [{ id: 'p1', trackIds: ['x', 'b', 'y'] }, { id: 'p2', trackIds: ['a', 'b'] }, { id: 'p3', trackIds: ['x'] }];
  const r = transferRefs({ drop: B, keep: A, playlists: pls, queue: [], qi: -1, history: [] });
  assert.deepEqual(r.playlists.map((p) => [p.id, p.trackIds]), [['p1', ['x', 'a', 'y']], ['p2', ['a']]]);
  assert.deepEqual(pls[0].trackIds, ['x', 'b', 'y'], 'no muta la entrada');
});
test('favorito y reproducciones pasan a la copia conservada', () => {
  const r = transferRefs({ drop: B, keep: A, playlists: [], queue: [], qi: -1, history: [] });
  assert.deepEqual(r.keepPatch, { fav: true, plays: 7 });
});
test('cola e historial: sin la copia quitada, sin repetidos, la que suena no cambia', () => {
  const r = transferRefs({ drop: B, keep: A, playlists: [], queue: ['x', 'a', 'y', 'b', 'z'], qi: 2, history: ['b', 'a', 'x', 'b'] });
  assert.deepEqual(r.queue, ['x', 'a', 'y', 'z']); assert.equal(r.queue[r.qi], 'y');
  assert.deepEqual(r.history, ['a', 'x', 'a']);
  const r2 = transferRefs({ drop: B, keep: A, playlists: [], queue: ['b', 'x', 'a'], qi: 2, history: [] });
  assert.deepEqual(r2.queue, ['x', 'a']); assert.equal(r2.queue[r2.qi], 'a', 'si suena la conservada, se queda esa entrada');
});
test('app: tocar un duplicado pide confirmación y no deja quitar la que suena', () => {
  const app = readFileSync('web/app.js', 'utf8');
  assert.match(app, /data-ddel="\$\{esc\(t\.id\)\}"/);
  assert.match(app, /function confirmDupe\(t, grp\)/);
  assert.match(app, /Se quita<\/small>/); assert.match(app, /Se conserva<\/small>/);
  assert.match(app, /if \(cur\(\)\?\.id === t\.id\) return toast/);
  assert.ok(readFileSync('web/sw.js', 'utf8').includes("'dupes.js'"));
});
