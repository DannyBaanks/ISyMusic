import test from 'node:test';
import assert from 'node:assert/strict';
import { createSmokeSimulation } from '../web/smoke-sim.js';

test('el humo evoluciona y los tres canales permanecen distintos', () => {
  const sim = createSmokeSimulation({ size: 48 });
  const before = sim.dyes[0].slice();
  for (let i = 0; i < 40; i++) sim.step();
  assert.ok(sim.dyes[0].some((v, i) => Math.abs(v - before[i]) > .01));
  assert.ok(sim.dyes[0].some((v, i) => Math.abs(v - sim.dyes[1][i]) > .02));
});

test('un golpe se aplica donde realmente hay más humo y cambia el campo de velocidad', () => {
  const sim = createSmokeSimulation({ size: 48 });
  for (let i = 0; i < 15; i++) sim.step();
  const densest = sim.densest(), before = sim.u.slice(), impact = sim.kick();
  assert.deepEqual(impact, densest); assert.ok(sim.mask[impact.x + impact.y * sim.size]);
  assert.ok(sim.u.some((v, i) => Math.abs(v - before[i]) > .01));
});

test('borde circular sólido y valores finitos incluso con muchos golpes', () => {
  const sim = createSmokeSimulation({ size: 48 });
  for (let t = 0; t < 250; t++) { if (t % 10 === 0) sim.kick(2); sim.step(); }
  for (let i = 0; i < sim.mask.length; i++) {
    for (const field of [sim.u, sim.v, ...sim.dyes]) {
      assert.ok(Number.isFinite(field[i]));
      if (!sim.mask[i]) assert.equal(field[i], 0);
    }
  }
});

test('cantidad de humo controla la emisión sin vaciar datos al pausar', () => {
  const quiet = createSmokeSimulation({ size: 32, amount: 0 });
  const active = createSmokeSimulation({ size: 32, amount: 2 });
  const frozen = quiet.dyes[0].slice();
  assert.deepEqual(quiet.dyes[0], frozen, 'sin step no se modifica');
  for (let i = 0; i < 60; i++) { quiet.step(); active.step(); }
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  assert.ok(sum(active.dyes[0]) > sum(quiet.dyes[0]));
});

test('el golpe cambia la evolución real de densidad, no solo un efecto visual', () => {
  const unhit = createSmokeSimulation({ size: 48 }), hit = createSmokeSimulation({ size: 48 });
  for (let t = 0; t < 10; t++) { unhit.step(); hit.step(); }
  hit.kick();
  for (let t = 0; t < 20; t++) { unhit.step(); hit.step(); }
  let difference = 0;
  for (let c = 0; c < 3; c++) for (let i = 0; i < hit.mask.length; i++) difference += Math.abs(unhit.dyes[c][i] - hit.dyes[c][i]);
  assert.ok(difference > 1, `la densidad debe divergir: ${difference}`);
});

test('la fuerza del golpe controla cuánto se dispersa el humo', () => {
  const base = createSmokeSimulation({ size: 48 }), gentle = createSmokeSimulation({ size: 48 }), strong = createSmokeSimulation({ size: 48 });
  for (let t = 0; t < 10; t++) { base.step(); gentle.step(); strong.step(); }
  gentle.kick(.25); strong.kick(1);
  for (let t = 0; t < 20; t++) { base.step(); gentle.step(); strong.step(); }
  const distance = (sim) => sim.dyes.reduce((sum, d, c) => sum + d.reduce((total, v, i) => total + Math.abs(v - base.dyes[c][i]), 0), 0);
  assert.ok(distance(strong) > distance(gentle) * 1.5, 'un golpe fuerte debe producir mayor cambio en la densidad');
});

test('humo: kick en la posición tocada empuja desde ahí y splat añade tinta local', () => {
  const sim = createSmokeSimulation({ size: 48 });
  const c = 24, before = sim.dyes[0][c + c * 48];
  sim.splat(c, c, 1, 3);
  assert.ok(sim.dyes[0][c + c * 48] > before + 0.5, 'tinta en el centro');
  assert.equal(sim.dyes[0][3 + 24 * 48] < 1.5, true);
  const hit = sim.kick(1, { x: 10, y: 24 });
  assert.equal(hit.x, 10); assert.equal(hit.y, 24);
  // La velocidad apunta hacia fuera del punto de impacto: a la derecha, u > 0.
  assert.ok(sim.u[16 + 24 * 48] > 0, 'empuje radial desde el toque');
  // Coordenadas fuera de rango se acotan; NaN cae al golpe por densidad.
  assert.deepEqual([sim.kick(1, { x: -50, y: 999 }).x, sim.kick(1, { x: -50, y: 999 }).y], [1, 46]);
  assert.ok(Number.isFinite(sim.kick(1, { x: NaN, y: 1 }).density));
  sim.splat(NaN, 1, 1); sim.splat(5, 5, -1); // no lanza
});
