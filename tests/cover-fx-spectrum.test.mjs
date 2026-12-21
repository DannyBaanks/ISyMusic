import test from 'node:test';
import assert from 'node:assert/strict';
import { spectrumTarget, SPECTRUM_MAX_LIFT } from '../web/cover-fx.js';

const frac = (lev, avg) => spectrumTarget(lev, avg) / SPECTRUM_MAX_LIFT;

test('campo espectral: una canción fuerte y pareja deja margen arriba', () => {
  assert.ok(frac(1, 1) < 0.5, `fuerte y pareja: ${frac(1, 1)}`);
  assert.ok(frac(0.8, 0.8) < 0.5);
});

test('campo espectral: lo que sube sobre su promedio sí se nota', () => {
  assert.ok(frac(1, 0.5) > frac(1, 1) + 0.3, 'un golpe por encima del promedio sube mucho más');
  assert.ok(frac(0.6, 0.3) > frac(0.6, 0.6));
});

test('campo espectral: más nivel nunca baja la columna y nunca pasa del tope', () => {
  for (const avg of [0, 0.3, 0.7, 1]) {
    let prev = -1;
    for (let lev = 0; lev <= 1.5; lev += 0.05) {
      const v = frac(lev, avg);
      assert.ok(v >= prev - 1e-9 && v <= 1 + 1e-9, `lev ${lev} avg ${avg}: ${v}`);
      prev = v;
    }
  }
  assert.equal(frac(0, 0), 0);
});
