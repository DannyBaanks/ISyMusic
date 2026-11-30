import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { extractPalette, paletteFromHue, rgbToHsl, FALLBACK_PALETTE } from '../web/palette.js';
import { advanceFlow, blendPalette } from '../web/orb-mist.js';
import { appHeight } from '../web/viewport.js';
import { createOrbVisualizer } from '../web/orb.js';

const img = (px) => { const d = new Uint8ClampedArray(px.length * 4); px.forEach(([r, g, b, a = 255], i) => d.set([r, g, b, a], i * 4)); return d; };
const fill = (n, c) => Array.from({ length: n }, () => c);
const hueOf = (c) => rgbToHsl(...c)[0];
const near = (h, target, tol = 25) => Math.min(Math.abs(h - target), 360 - Math.abs(h - target)) <= tol;

test('paleta: el color dominante de la portada sale primero', () => {
  const p = extractPalette(img([...fill(600, [220, 30, 30]), ...fill(250, [40, 90, 230]), ...fill(150, [250, 200, 40])]));
  assert.equal(p.length, 4);
  assert.ok(near(hueOf(p[0]), 0), `rojo primero: ${p[0]}`);
  assert.ok(p.some((c) => near(hueOf(c), 225)), 'incluye el azul');
  assert.ok(p.some((c) => near(hueOf(c), 45)), 'incluye el amarillo');
});
test('paleta: un acento vivo gana a un fondo gris enorme', () => {
  const p = extractPalette(img([...fill(900, [128, 128, 130]), ...fill(100, [255, 40, 160])]));
  assert.ok(near(hueOf(p[0]), 325), `magenta: ${p[0]}`);
});
test('paleta: portada en blanco y negro da grises (no inventa morado)', () => {
  const p = extractPalette(img([...fill(500, [20, 20, 20]), ...fill(500, [180, 180, 180])]));
  for (const c of p) assert.ok(rgbToHsl(...c)[1] < 0.05, `gris: ${c}`);
});
test('paleta: imagen vacía o transparente -> paleta de reserva, nunca lanza', () => {
  assert.deepEqual(extractPalette(new Uint8ClampedArray(0)), FALLBACK_PALETTE.map((c) => c.slice()));
  assert.deepEqual(extractPalette(img(fill(50, [255, 0, 0, 0]))), FALLBACK_PALETTE.map((c) => c.slice()));
});
test('paleta: colores con luz suficiente para brillar dentro de la bola', () => {
  const p = extractPalette(img([...fill(800, [40, 5, 5]), ...fill(200, [10, 30, 70])]));
  for (const c of p) { const l = rgbToHsl(...c)[2]; assert.ok(l >= 0.3 && l <= 0.9, `${c} l=${l}`); assert.ok(c.every((x) => Number.isInteger(x) && x >= 0 && x <= 255)); }
});
test('paleta: portadas generadas usan su tono', () => {
  const p = paletteFromHue(200); assert.equal(p.length, 4); assert.ok(near(hueOf(p[0]), 200, 4));
});

test('bruma: la música acelera el flujo; pausa larga no provoca salto', () => {
  const quiet = advanceFlow(0, 33, { bass: 0, mid: 0, high: 0 }), loud = advanceFlow(0, 33, { bass: 1, mid: 1, high: 1 });
  assert.ok(quiet > 0 && loud > quiet * 4, `${quiet} vs ${loud}`);
  assert.equal(advanceFlow(5, 60_000, { bass: 0, mid: 0, high: 0 }), advanceFlow(5, 100, { bass: 0, mid: 0, high: 0 }));
  assert.equal(advanceFlow(5, -10, { bass: 1, mid: 1, high: 1 }), 5, 'nunca retrocede');
});
test('bruma: cambio de paleta gradual y convergente, sin asignar arrays nuevos', () => {
  const cur = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]], tgt = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 255]];
  const ref = cur[0]; blendPalette(cur, tgt, 0.08);
  assert.ok(cur[0][0] > 0 && cur[0][0] < 40); assert.equal(cur[0], ref);
  for (let i = 0; i < 200; i++) blendPalette(cur, tgt, 0.08);
  assert.ok(Math.abs(cur[3][2] - 255) < 0.5);
});

test('pantalla completa: corrige el alto corto de la PWA en iPhone', () => {
  const base = { innerWidth: 390, screenWidth: 390, screenHeight: 844 };
  assert.equal(appHeight({ ...base, innerHeight: 797, iosStandalone: true }), 844, 'falta la barra de estado: usa la pantalla');
  assert.equal(appHeight({ ...base, innerHeight: 844, iosStandalone: true }), 844);
  assert.equal(appHeight({ ...base, innerHeight: 797, iosStandalone: false }), 797, 'Safari normal / Android: no tocar');
  assert.equal(appHeight({ ...base, innerHeight: 500, iosStandalone: true }), 500, 'teclado abierto u otra rareza: no inventar alto');
  assert.equal(appHeight({ innerWidth: 844, innerHeight: 360, screenWidth: 390, screenHeight: 844, iosStandalone: true }), 390, 'horizontal');
  assert.equal(appHeight({ ...base, innerHeight: 900, iosStandalone: true }), 900, 'nunca encoge');
});

test('CSS: el reproductor usa el alto corregido y la esfera no cambia de tamaño con la música', () => {
  const css = readFileSync('web/app.css', 'utf8');
  assert.match(css, /#player\{top:0;bottom:auto;height:100vh;height:var\(--app-h,100lvh\)/);
  const v3 = css.slice(css.indexOf('V3: bola con bruma'));
  assert.match(v3, /\.orb-ball,\.p-orb\.live \.orb-ball,\.p-orb:not\(\.live\) \.orb-ball\{[^}]*transform:none/);
  assert.doesNotMatch(v3, /scale\([^)]*--orb-(bass|mid)/);
});
test('precache: incluye los módulos que importa el visualizador', () => {
  const sw = readFileSync('web/sw.js', 'utf8'), SHELL = JSON.parse(sw.match(/const SHELL = (\[[^\]]*\]);/)[1].replace(/'/g, '"'));
  for (const f of ['orb.js', 'orb-mist.js', 'palette.js', 'viewport.js']) {
    assert.ok(SHELL.includes(f), f);
    for (const m of readFileSync('web/' + f, 'utf8').matchAll(/from '\.\/([^']+)'/g)) assert.ok(SHELL.includes(m[1]), `${f} importa ${m[1]}`);
  }
});

test('visualizador: setPalette tiñe el panel y rechaza entradas inválidas', () => {
  const el = () => { const e = new EventTarget(); e.props = {}; e.attrs = {}; e.style = { setProperty: (k, v) => { e.props[k] = v; } }; e.setAttribute = (k, v) => { e.attrs[k] = v; };
    const s = new Set(); e.classList = { add: (c) => s.add(c), remove: (c) => s.delete(c), contains: (c) => s.has(c), toggle: (c, on) => ((on ?? !s.has(c)) ? s.add(c) : s.delete(c)) }; return e; };
  const ball = el(), halo = el(), panel = el(), button = el(), player = el();
  panel.querySelector = (s) => (s === '.orb-ball' ? ball : halo); player.querySelector = (s) => (s === '.orb-toggle' ? button : panel);
  globalThis.window = { matchMedia: () => ({ matches: false, addEventListener() {} }) };
  globalThis.document = Object.assign(new EventTarget(), { hidden: false });
  globalThis.localStorage = { getItem: () => null, setItem() {} };
  const audio = Object.assign(new EventTarget(), { paused: true, ended: false, seeking: false });
  const orb = createOrbVisualizer({ player, audio, clock: () => 0 });
  orb.setPalette([[10, 20, 30], [1, 2, 3], [40, 50, 60], [7, 8, 9]]);
  assert.equal(panel.props['--orb-c0'], 'rgba(10,20,30,1)'); assert.equal(panel.props['--orb-c2'], 'rgba(40,50,60,1)');
  orb.setPalette(null); orb.setPalette([[1, 1, 1]]);
  assert.deepEqual(orb.palette[0], [10, 20, 30], 'entrada inválida ignorada');
  assert.equal(orb.renderer, 'none', 'sin DOM real no se crea canvas');
});
