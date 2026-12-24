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
  assert.match(app, /else if \(EQS\.on && FEATURES\.dsp\) enableDSP\(\)/, 'un EQ guardado como activo no lo enciende al arrancar');
  assert.equal((app.match(/dsp\.enable\(\)/g) || []).length, 1, 'dsp.enable() solo dentro de enableDSP');
});
test('con dsp=false la UI no ofrece EQ; los visuales usan el pulso precalculado (sin Web Audio en vivo) y no se borra el ajuste guardado', () => {
  assert.match(app, /const HAS_EQ = !!native \|\| FEATURES\.dsp;/, 'sin la app instalada no hay ecualizador');
  assert.match(app, /\$\{HAS_EQ \? eqHTML\(\) : ''\}/);
  assert.match(app, /getSignal: \(\) => livePulse\(\)/, 'la portada-materia se alimenta del pulso');
  for (const f of ['cover-fx.js', 'pulse.js', 'visual-identity.js']) {
    const src = readFileSync(new URL(`../web/${f}`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /new \(?(window\.)?(webkit)?AudioContext|\.createMediaElementSource\(/, `${f} no crea AudioContext en vivo`);
  }
  assert.doesNotMatch(app, /db\.del\('kv', 'eq'\)/);
});
