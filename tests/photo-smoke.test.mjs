import test from 'node:test';
import assert from 'node:assert/strict';
import { createPhotoSmoke, restDensity, curlNoise, smokeLayout } from '../web/photo-smoke.js';

// Foto sintética: cuatro cuadrantes de colores puros (rojo, verde, azul, amarillo).
function quadPhoto(n) {
  const rgb = new Uint8Array(n * n * 3);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = (x + y * n) * 3, q = (x < n / 2 ? 0 : 1) + (y < n / 2 ? 0 : 2);
    const c = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0]][q];
    rgb[i] = c[0]; rgb[i + 1] = c[1]; rgb[i + 2] = c[2];
  }
  return { size: n, rgb };
}
const sharp = quadPhoto(64), soft = quadPhoto(16);
const W = 72;
function pixelAt(buf, sm, u, v) {
  const x = Math.round(((u + sm.margin) / sm.span) * W - 0.5), y = Math.round(((v + sm.margin) / sm.span) * W - 0.5), o = (x + y * W) * 4;
  return [buf[o], buf[o + 1], buf[o + 2], buf[o + 3]];
}

test('densidad en reposo: llena dentro, vacía fuera, esquinas redondeadas', () => {
  assert.ok(restDensity(0.5, 0.5) > 0.99);
  assert.ok(restDensity(-0.05, 0.5) < 0.01);
  assert.ok(restDensity(0.005, 0.005, 0.08) < 0.05, 'la esquina está recortada');
  assert.ok(restDensity(0.05, 0.5, 0.08) > 0.95);
});

test('el ruido de rizo no tiene divergencia', () => {
  const e = 1e-4, a = [0, 0], b = [0, 0], c = [0, 0], d = [0, 0];
  for (const [x, y, t] of [[0.2, 0.3, 0], [0.7, 0.1, 2.5], [0.5, 0.9, 7]]) {
    curlNoise(x + e, y, t, a); curlNoise(x - e, y, t, b); curlNoise(x, y + e, t, c); curlNoise(x, y - e, t, d);
    const div = (a[0] - b[0] + c[1] - d[1]) / (2 * e);
    assert.ok(Math.abs(div) < 1e-3, `div=${div}`);
  }
});

test('en reposo pinta la foto tal cual, en su sitio', () => {
  const sm = createPhotoSmoke({ grid: 32, dye: 64 });
  const buf = new Uint8ClampedArray(W * W * 4);
  sm.render(buf, W, sharp, soft);
  assert.deepEqual(pixelAt(buf, sm, 0.25, 0.25).slice(0, 3), [255, 0, 0]);
  assert.deepEqual(pixelAt(buf, sm, 0.75, 0.75).slice(0, 3), [255, 255, 0]);
  assert.equal(pixelAt(buf, sm, 0.25, 0.25)[3], 255);
  assert.equal(pixelAt(buf, sm, -0.15, 0.5)[3], 0, 'fuera de la portada no hay nada');
});

test('el humo sale de la foto con los colores de la foto, y la foto se rehace', () => {
  const sm = createPhotoSmoke({ grid: 32, dye: 64 });
  const buf = new Uint8ClampedArray(W * W * 4);
  for (let k = 0; k < 40; k++) sm.step(1 / 30, { energy: 0.8, bass: 0.6, beat: k % 10 === 0 ? 1 : 0 });
  sm.render(buf, W, sharp, soft);
  // Hay humo por encima de la portada y es del color de la mitad de arriba de la foto (rojo, verde o su
  // mezcla, nunca el azul de abajo): el humo lleva la foto, no colores inventados.
  let above = 0;
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const o = (x + y * W) * 4, v = -sm.margin + ((y + 0.5) / W) * sm.span, u = -sm.margin + ((x + 0.5) / W) * sm.span;
    if (v < -0.02 && u > 0 && u < 1 && buf[o + 3] > 20) { above++; assert.ok(buf[o + 2] < 90 && buf[o] + buf[o + 1] > 200, `color ajeno a la mitad de arriba ${buf[o]},${buf[o + 1]},${buf[o + 2]}`); }
  }
  assert.ok(above > 10, `humo por arriba: ${above} px`);
  for (const a of [sm.R, sm.PX, sm.PY, sm.u, sm.v]) assert.ok(a.every(Number.isFinite));
});

test('un toque deshace la foto y luego vuelve a formarse', () => {
  // Gemela sin tocar: en reposo la foto siempre humea un poco, así que la referencia es la
  // misma simulación sin el toque, no la foto quieta.
  const sm = createPhotoSmoke({ grid: 32, dye: 64 }), twin = createPhotoSmoke({ grid: 32, dye: 64 });
  const a = new Uint8ClampedArray(W * W * 4), b = new Uint8ClampedArray(W * W * 4);
  const gap = () => {
    sm.render(a, W, sharp, soft); twin.render(b, W, sharp, soft);
    let err = 0;
    for (let i = 0; i < a.length; i++) err += Math.abs(a[i] - b[i]);
    return err / (W * W);
  };
  const both = (n) => { for (let k = 0; k < n; k++) { sm.step(1 / 30); twin.step(1 / 30); } };
  both(10);
  assert.ok(gap() < 0.01, 'deterministas');
  sm.touch(0.5, 0.5, 1.2);
  both(8);
  const broken = gap();
  assert.ok(broken > 12, `el toque deshace la foto (${broken.toFixed(1)})`);
  both(180);
  const healed = gap();
  assert.ok(healed < broken * 0.4, `se rehace (${broken.toFixed(1)} → ${healed.toFixed(1)})`);
  for (const arr of [sm.R, sm.PX, sm.PY, sm.u, sm.v, sm.T]) assert.ok(arr.every(Number.isFinite));
});

test('el límite del humo y su degradado quedan por encima de la pantalla', () => {
  for (const [side, y] of [[320, 110], [390, 171], [430, 202], [440, 258], [390, 340], [844, -227]]) {
    const cfg = smokeLayout(y / side);
    assert.ok(y - (cfg.top - 0.10) * side < 0, `portada de ${side}px a ${y}px del borde`);
    assert.equal(cfg.height * cfg.grid, cfg.width * cfg.rows);
    assert.equal(cfg.width / (1 + 2 * cfg.margin), 200, 'misma resolución de portada');
  }
});

test('la foto queda en su sitio y el humo puede cruzar el borde superior del iPhone', () => {
  const above = 171 / 390, cfg = smokeLayout(above), sm = createPhotoSmoke(cfg);
  const { width, height } = cfg, scale = width / sm.span;
  const buf = new Uint8ClampedArray(width * height * 4);
  const pixel = (u, v) => {
    const x = Math.floor((u + sm.margin) * scale), y = Math.floor((v + sm.top) * scale);
    const i = (x + y * width) * 4;
    return Array.from(buf.subarray(i, i + 4));
  };
  sm.render(buf, width, sharp, soft);
  assert.deepEqual(pixel(0.25, 0.25), [255, 0, 0, 255]);
  assert.deepEqual(pixel(0.75, 0.75), [255, 255, 0, 255]);
  assert.equal(pixel(0.5, -0.04)[3], 0);
  for (let k = 0; k < 60; k++) {
    if (k % 30 === 0) sm.touch(0.5, 0.03, 1.4);
    sm.step(1 / 30, { energy: 0.8, bass: 0.7 });
  }
  sm.render(buf, width, sharp, soft);
  const screen = Math.floor((sm.top - above) * scale);
  const beyond = buf.subarray(0, screen * width * 4);
  assert.ok(beyond.some((v, i) => i % 4 === 3 && v > 20), 'hay humo más allá del área visible');
  for (const y of [0, height - 1]) {
    for (let x = 0; x < width; x++) assert.equal(buf[4 * (y * width + x) + 3], 0);
  }
});
