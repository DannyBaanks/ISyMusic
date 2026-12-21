import test from 'node:test';
import assert from 'node:assert/strict';
import { paletteFromPixels, DEFAULT_PALETTE } from '../web/cover-palette.js';

// Portada sintética de 48×48: lista de [color, cuántos píxeles], el resto del fondo.
function cover(bg, parts = []) {
  const n = 48 * 48, px = new Uint8ClampedArray(n * 4);
  let i = 0;
  for (const [[r, g, b], count] of parts) for (let k = 0; k < count; k++, i++) px.set([r, g, b, 255], i * 4);
  for (; i < n; i++) px.set([...bg, 255], i * 4);
  return px;
}
const rgb = (hex) => [1, 3, 5].map((o) => parseInt(hex.slice(o, o + 2), 16));
const chroma = (hex) => { const c = rgb(hex); return Math.max(...c) - Math.min(...c); };

test('paleta: sin píxeles usa la de reserva', () => {
  assert.deepEqual(paletteFromPixels(new Uint8ClampedArray(0)), [...DEFAULT_PALETTE]);
});

test('paleta: el fondo negro no se queda con el color principal', () => {
  const [c1, c2] = paletteFromPixels(cover([8, 8, 10], [[[230, 120, 60], 600]]));
  assert.ok(chroma(c1) > 120, `principal con color, no negro: ${c1}`);
  assert.ok(rgb(c1)[0] > rgb(c1)[2], `principal naranja: ${c1}`);
  assert.ok(chroma(c2) < 20, `el negro queda de segundo: ${c2}`);
});

test('paleta: un detalle diminuto muy saturado no domina', () => {
  // Portada café con una franja gris y un texto rojo puro de 30 píxeles.
  const pal = paletteFromPixels(cover([125, 92, 58], [[[70, 70, 72], 500], [[255, 0, 0], 30]]));
  assert.ok(!pal.includes('#ff0000'), `sin rojo puro: ${pal}`);
  assert.ok(rgb(pal[0])[0] > 100 && chroma(pal[0]) > 40, `principal café: ${pal[0]}`);
});

test('paleta: una portada en blanco y negro devuelve grises', () => {
  const pal = paletteFromPixels(cover([200, 200, 200], [[[40, 40, 40], 800]]));
  for (const c of pal) assert.ok(chroma(c) < 12, `gris: ${c}`);
});

test('paleta: el tercer color es un tono profundo', () => {
  const [, , c3] = paletteFromPixels(cover([90, 140, 200], [[[220, 190, 70], 900]]));
  const l = (Math.max(...rgb(c3)) + Math.min(...rgb(c3))) / 510;
  assert.ok(l <= 0.33, `oscuro: ${c3}`);
});
