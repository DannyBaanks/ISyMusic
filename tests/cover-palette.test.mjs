import test from 'node:test';
import assert from 'node:assert/strict';
import { paletteFromPixels, DEFAULT_PALETTE, analyzeCoverPixels, paletteForSelection, carryManualChoice, PALETTE_VERSION } from '../web/cover-palette.js';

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

test('paleta guardada: una imagen sin decodificar no produce colores (nunca el naranja de respaldo)', () => {
  assert.equal(analyzeCoverPixels(new Uint8ClampedArray(48 * 48 * 4)), null); // todo transparente
  assert.equal(analyzeCoverPixels(new Uint8ClampedArray(0)), null);
});

test('paleta guardada: círculos con los tonos que ocupan la portada, con su peso', () => {
  // Magenta 35 %, azul marino 30 %, cian 20 %, morado oscuro el resto.
  const n = 48 * 48;
  const a = analyzeCoverPixels(cover([40, 19, 50], [[[212, 20, 135], Math.round(n * 0.35)], [[22, 40, 79], Math.round(n * 0.3)], [[0, 188, 228], Math.round(n * 0.2)]]));
  assert.ok(a.colors.length >= 4 && a.colors.length <= 8, JSON.stringify(a.colors));
  assert.ok(a.colors.every((c) => /^#[0-9A-F]{6}$/.test(c.hex) && c.weight > 0 && c.weight <= 1));
  const w = a.colors.map((c) => c.weight); assert.deepEqual([...w].sort((x, y) => y - x), w, 'ordenados por peso');
  assert.equal(a.roles.length, 3);
  assert.equal(a.roles[0], '#D41487', 'el magenta es el principal');
});

test('paleta guardada: la elección manual se respeta y cambia el principal', () => {
  const n = 48 * 48;
  const a = analyzeCoverPixels(cover([40, 19, 50], [[[212, 20, 135], Math.round(n * 0.35)], [[22, 40, 79], Math.round(n * 0.3)], [[0, 188, 228], Math.round(n * 0.2)]]));
  const pal = { ...a, selected: a.roles[0], manual: false, artworkHash: 'x', version: PALETTE_VERSION };
  assert.deepEqual(paletteForSelection(pal), a.roles.map((c) => c.toLowerCase()), 'automático usa los papeles guardados');
  const cyan = a.colors.find((c) => c.hex === '#00BCE4');
  assert.ok(cyan, JSON.stringify(a.colors));
  const chosen = paletteForSelection({ ...pal, selected: cyan.hex, manual: true });
  assert.equal(chosen[0], '#00bce4');
  assert.notEqual(chosen[1], '#00bce4');
  assert.ok(rgb(chosen[2]).every((v) => v < 120), `tono profundo oscuro: ${chosen[2]}`);
  assert.equal(paletteForSelection(null), null);
});

test('paleta guardada: al cambiar la portada se conserva la elección si el tono sigue ahí', () => {
  const next = { colors: [{ hex: '#D21688', weight: 0.4 }, { hex: '#102040', weight: 0.6 }], roles: ['#D21688', '#102040', '#0A0A12'], selected: '#D21688', manual: false, artworkHash: 'b', version: PALETTE_VERSION };
  const kept = carryManualChoice({ selected: '#D41487', manual: true }, next);
  assert.equal(kept.manual, true); assert.equal(kept.selected, '#D21688');
  const dropped = carryManualChoice({ selected: '#00FF00', manual: true }, next);
  assert.equal(dropped.manual, false);
  assert.equal(carryManualChoice({ selected: '#D41487', manual: false }, next), next);
});
