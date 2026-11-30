import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FEATURES } from '../web/features.js';

const app = readFileSync('web/app.js', 'utf8');

test('PWA: ecualizador y visualizador retirados (vuelven con isymusic.ipa)', () => {
  assert.equal(FEATURES.dsp, false);
  assert.ok(Object.isFrozen(FEATURES), 'no se puede reactivar en caliente');
});
test('con dsp=false ningún camino crea el grafo Web Audio', () => {
  assert.match(app, /function enableDSP\(\) \{ if \(!FEATURES\.dsp\) return;/);
  assert.match(app, /if \(EQS\.on && FEATURES\.dsp\) enableDSP\(\)/, 'un EQ guardado como activo no lo enciende al arrancar');
  assert.equal((app.match(/dsp\.enable\(\)/g) || []).length, 1, 'dsp.enable() solo dentro de enableDSP');
});
test('con dsp=false la UI no ofrece EQ ni botón Visualizador, y no se borra el ajuste guardado', () => {
  assert.match(app, /\$\{FEATURES\.dsp \? eqHTML\(\) : ''\}/);
  assert.match(app, /if \(!FEATURES\.dsp\) player\.querySelector\('\.orb-toggle'\)\?\.remove\(\)/);
  assert.doesNotMatch(app, /db\.del\('kv', 'eq'\)/);
});
