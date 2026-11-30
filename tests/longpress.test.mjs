import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createPress, describeItem, PRESSABLE, LONG_PRESS_MS } from '../web/longpress.js';
import { queueInsert } from '../web/queue-ops.js';

// Reloj falso: timers.set/clear + avance manual.
function clock() {
  let now = 0, seq = 0; const q = new Map();
  return {
    timers: { set: (f, ms) => { const id = ++seq; q.set(id, { f, at: now + ms }); return id; }, clear: (id) => q.delete(id) },
    advance(ms) { now += ms; for (const [id, t] of [...q].sort((a, b) => a[1].at - b[1].at)) if (t.at <= now) { q.delete(id); t.f(); } },
    pending: () => q.size,
  };
}
const el = { id: 'row1' };

test('toque largo sin moverse dispara el menú una vez y el soltar lo reporta', () => {
  const c = clock(); const ev = [];
  const p = createPress({ timers: c.timers, onVisual: () => ev.push('visual'), onFire: (e) => ev.push('fire:' + e.id), onEnd: (e, why, fired) => ev.push(`end:${why}:${fired}`) });
  p.start(el, 100, 100);
  c.advance(LONG_PRESS_MS - 1); assert.deepEqual(ev, ['visual']);
  c.advance(1); assert.deepEqual(ev, ['visual', 'fire:row1']);
  assert.equal(p.up(), true, 'el click de soltar debe suprimirse');
  assert.deepEqual(ev.at(-1), 'end:up:true');
  assert.equal(c.pending(), 0);
});
test('toque corto: no hay menú ni hundimiento visual (no parpadea al tocar)', () => {
  const c = clock(); const ev = [];
  const p = createPress({ timers: c.timers, onVisual: () => ev.push('visual'), onFire: () => ev.push('fire') });
  p.start(el, 0, 0); c.advance(80);
  assert.equal(p.up(), false, 'el click normal (reproducir) sigue funcionando');
  c.advance(1000); assert.deepEqual(ev, []);
});
test('desplazar la lista cancela el toque largo (no choca con el scroll)', () => {
  const c = clock(); const ev = [];
  const p = createPress({ timers: c.timers, onFire: () => ev.push('fire') });
  p.start(el, 50, 50); c.advance(200);
  p.move(53, 56); assert.equal(p.state, 'pending', 'temblor del dedo < 10 px no cancela');
  p.move(50, 75); assert.equal(p.state, 'idle');
  c.advance(1000); assert.deepEqual(ev, []);
});
test('pointercancel de iOS (scroll nativo) cancela sin disparar', () => {
  const c = clock(); const ev = [];
  const p = createPress({ timers: c.timers, onFire: () => ev.push('fire') });
  p.start(el, 0, 0); c.advance(300); assert.equal(p.cancel('pointercancel'), false);
  c.advance(1000); assert.deepEqual(ev, []);
});
test('un segundo toque reinicia el gesto en el nuevo elemento', () => {
  const c = clock(); const fired = [];
  const p = createPress({ timers: c.timers, onFire: (e) => fired.push(e.id) });
  p.start({ id: 'a' }, 0, 0); c.advance(200); p.start({ id: 'b' }, 0, 0); c.advance(LONG_PRESS_MS);
  assert.deepEqual(fired, ['b']);
});

test('describeItem: canción, grupos y mini player', () => {
  const ds = (o) => ({ dataset: o, classList: { contains: () => false } });
  assert.deepEqual(describeItem(ds({ play: 'abc', ctx: 'lib' })), { kind: 'track', id: 'abc', ctx: 'lib' });
  assert.deepEqual(describeItem(ds({ open: 'artist', key: 'Sia' })), { kind: 'artist', key: 'Sia' });
  assert.deepEqual(describeItem(ds({ open: 'album', key: 'X' })), { kind: 'album', key: 'X' });
  assert.deepEqual(describeItem({ id: 'mini', dataset: {}, classList: { contains: () => false } }), { kind: 'current' });
  assert.equal(describeItem(null), null);
  for (const s of ['.row[data-play]', '.tile[data-play]', '[data-open]', '#mini', '#player .p-cover']) assert.ok(PRESSABLE.includes(s), s);
});

test('queueInsert: a continuación y al final, sin duplicar ni mover la que suena', () => {
  const q = ['a', 'b', 'c', 'd'];
  assert.deepEqual(queueInsert(q, 1, ['d'], 'next'), { queue: ['a', 'b', 'd', 'c'], qi: 1 });
  assert.deepEqual(queueInsert(q, 1, ['a'], 'next'), { queue: ['b', 'a', 'c', 'd'], qi: 0 }, 'mover una anterior ajusta qi');
  assert.deepEqual(queueInsert(q, 1, ['x', 'y'], 'last'), { queue: ['a', 'b', 'c', 'd', 'x', 'y'], qi: 1 });
  assert.deepEqual(queueInsert(q, 1, ['b', 'x', 'x'], 'next'), { queue: ['a', 'b', 'x', 'c', 'd'], qi: 1 }, 'la que suena no se mueve; sin duplicados');
  assert.deepEqual(queueInsert(['x', 'a', 'b'], 0, ['y', 'a', 'b'], 'next'), { queue: ['x', 'y', 'a', 'b'], qi: 0 }, 'grupo entero a continuación conserva el orden');
  assert.deepEqual(q, ['a', 'b', 'c', 'd'], 'no muta la entrada');
});

const css = readFileSync('web/app.css', 'utf8');
const app = readFileSync('web/app.js', 'utf8');
const sw = readFileSync('web/sw.js', 'utf8');
test('CSS: filas, tarjetas y mini player sin selección ni callout; inputs intactos', () => {
  const rule = css.match(/^\.row,\.tile,#mini[^{]*\{[^}]*-webkit-touch-callout:none[^}]*\}/m);
  assert.ok(rule, 'regla de no-selección presente');
  assert.match(rule[0], /user-select:none/);
  assert.doesNotMatch(rule[0], /input|textarea|\bpre\b|\bdl\b|body|\*/, 'no toca inputs ni textos de diagnóstico');
  assert.match(css, /\.row\.pressing/);
  assert.match(css, /prefers-reduced-motion/);
});
test('app: el gesto está conectado y los menús nuevos existen', () => {
  assert.match(app, /attachLongPress\(document,/);
  assert.match(app, /function groupMenu\(kind, key\)/);
  for (const a of ['Reproducir ahora', 'Reproducir en aleatorio', 'Reproducir a continuación', 'Añadir al final de la cola', 'Abrir reproductor', 'Ver cola de reproducción', 'Ir al artista']) assert.ok(app.includes(a), a);
});
test('sw precachea los módulos nuevos (offline)', () => {
  for (const f of ['longpress.js', 'queue-ops.js']) assert.ok(sw.includes(`'${f}'`), f);
});
