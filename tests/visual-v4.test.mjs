import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PLAYER_ENVIRONMENTS, ENV_BY_ID, cycleEnvironment, envGlyphSVG } from '../web/stage-modes.js';
import { coverStatsFromPixels, sampleGrid, sampleLum, neutralStats } from '../web/cover-field.js';
import { layoutConstellation3D } from '../web/constellation3d.js';
import { buildDiscoveryConstellation, createStageVisualizer } from '../web/visual-identity.js';
import { FRAGMENT_SHADER_SRC } from '../web/stage-shader.js';

test('ambientes: Portada + 8 lenguajes con física de toque, audio, relación con la portada y renderer propios', () => {
  assert.equal(PLAYER_ENVIRONMENTS.length, 9);
  assert.equal(PLAYER_ENVIRONMENTS[0].id, 'cover_wall', 'Portada es el primero y el de por defecto');
  const families = new Set(), touches = new Set();
  for (const e of PLAYER_ENVIRONMENTS) {
    for (const k of ['name', 'short', 'family', 'description', 'touch', 'audio', 'cover', 'glyph']) assert.ok(String(e[k] || '').length > 2, `${e.id}.${k}`);
    assert.ok(e.render === 'gl' || e.render === '2d' || e.render === 'none');
    assert.ok(e.decay > 0.5 && e.decay < 4);
    families.add(e.family); touches.add(e.touch);
  }
  assert.equal(families.size, 9, 'cada ambiente tiene su propia familia visual');
  assert.equal(touches.size, 9, 'cada ambiente responde distinto al toque');
  // Los shaders 'gl' tienen índices distintos y cada uno existe en el GLSL.
  const gl = PLAYER_ENVIRONMENTS.filter((e) => e.render === 'gl');
  assert.equal(new Set(gl.map((e) => e.shader)).size, gl.length);
  for (const e of gl) assert.ok(e.shader === 5 || FRAGMENT_SHADER_SRC.includes(`u_mode == ${e.shader}`), `shader ${e.shader}`);
  assert.match(FRAGMENT_SHADER_SRC, /uniform sampler2D u_cover/);
  assert.match(FRAGMENT_SHADER_SRC, /uniform vec4 u_taps\[4\]/);
});

test('ambientes: deslizar recorre el ciclo en ambos sentidos y el glifo es SVG seguro', () => {
  assert.equal(cycleEnvironment('liquid_crystal', 1), 'obsidian');
  assert.equal(cycleEnvironment('liquid_crystal', -1), 'cover_wall');
  assert.equal(cycleEnvironment('editorial_minimal', 1), 'cover_wall');
  assert.equal(cycleEnvironment('cover_wall', 1), 'liquid_crystal');
  assert.equal(cycleEnvironment('desconocido', 1), 'liquid_crystal');
  let id = 'plasma'; for (let i = 0; i < 9; i++) id = cycleEnvironment(id, 1);
  assert.equal(id, 'plasma');
  assert.match(envGlyphSVG('plasma'), /^<svg viewBox="0 0 24 24"[^>]*><path d="[MmLlHhVvCcSsQqTtAaZz0-9 .,-]+"\/><\/svg>$/);
  assert.equal(envGlyphSVG('<script>'), '');
  assert.equal(ENV_BY_ID.deep_space.short, 'Órbita');
});

function px(w, h, f) {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [r, g, b] = f(x, y); const k = (x + y * w) * 4; d[k] = r; d[k + 1] = g; d[k + 2] = b; d[k + 3] = 255; }
  return d;
}

test('campo de portada: temperatura, contraste, energía de bordes y centro de masa salen de los píxeles', () => {
  const warm = coverStatsFromPixels(px(16, 16, () => [230, 120, 30]), 16, 16);
  const cold = coverStatsFromPixels(px(16, 16, () => [20, 90, 220]), 16, 16);
  assert.ok(warm.warmth > 0.5 && cold.warmth < -0.5, `${warm.warmth} ${cold.warmth}`);
  const flat = coverStatsFromPixels(px(16, 16, () => [128, 128, 128]), 16, 16);
  const checker = coverStatsFromPixels(px(16, 16, (x, y) => ((x + y) % 2 ? [255, 255, 255] : [0, 0, 0])), 16, 16);
  assert.equal(flat.contrast, 0); assert.equal(flat.edge, 0);
  assert.ok(checker.contrast > 0.9 && checker.edge > 0.9);
  // Luz concentrada arriba a la derecha → el centro de masa se desplaza allí.
  const tr = coverStatsFromPixels(px(16, 16, (x, y) => (x > 10 && y < 5 ? [255, 255, 255] : [10, 10, 10])), 16, 16);
  assert.ok(tr.centroid[0] > 0.7 && tr.centroid[1] < 0.3, JSON.stringify(tr.centroid));
  assert.deepEqual(coverStatsFromPixels(null, 4, 4), neutralStats());
});

test('campo de portada: muestreo bilineal acotado de color y luz', () => {
  const size = 2, rgb = new Uint8Array([0, 0, 0, 255, 255, 255, 0, 0, 0, 255, 255, 255]), lum = new Float32Array([0, 1, 0, 1]);
  const f = { size, rgb, lum };
  assert.deepEqual(sampleGrid(f, 0, 0).map(Math.round), [0, 0, 0]);
  assert.ok(Math.abs(sampleGrid(f, 0.5, 0.5)[0] - 127.5) < 1.5);
  assert.ok(Math.abs(sampleLum(f, 0.5, 0) - 0.5) < 0.01);
  assert.ok(sampleLum(f, -3, 9) >= 0 && sampleLum(f, -3, 9) <= 1, 'fuera de rango se acota');
  assert.deepEqual(sampleGrid(null, 0.3, 0.3), [128, 128, 128]);
});

const TRACKS = [
  { id: 'a', title: 'Uno', artist: 'Ana', genre: 'Jazz', plays: 3 }, { id: 'b', title: 'Dos', artist: 'Ana', genre: 'Jazz' },
  { id: 'c', title: 'Tres', artist: 'Beto', genre: 'Rock' }, { id: 'd', title: 'Cuatro', artist: 'Ciro', genre: 'Jazz' },
];

test('constelación 3D: capas esféricas reales, determinista y con el núcleo enlazado a la capa interior', () => {
  const g = buildDiscoveryConstellation({ tracks: TRACKS, recommendations: [{ key: 'r1', kind: 'artist', artist: 'Dora', reason: 'Parecido a Ana', section: 'Para ti' }] });
  const L1 = layoutConstellation3D(g, { core: { label: 'Uno' } });
  const L2 = layoutConstellation3D(g, { core: { label: 'Uno' } });
  assert.deepEqual(L1, L2, 'misma entrada → misma escena');
  const core = L1.nodes.find((n) => n.id === 'core');
  assert.deepEqual(core.pos, [0, 0, 0]); assert.equal(core.label, 'Uno');
  const r = (n) => Math.hypot(...n.pos);
  const by = (k) => L1.nodes.filter((n) => n.kind === k);
  for (const n of by('genre')) assert.ok(r(n) > 0.85 && r(n) < 1.15);
  for (const n of by('library_artist')) assert.ok(r(n) > 1.5 && r(n) < 2.0);
  for (const n of by('recommendation')) assert.ok(r(n) > 2.2 && r(n) < 2.8);
  assert.ok(L1.nodes.some((n) => n.pos[1] !== 0) && L1.nodes.some((n) => n.pos[2] !== 0), 'profundidad real (no plano)');
  // Ana (Jazz) queda más cerca del nodo Jazz que del nodo Rock.
  const pos = (id) => L1.nodes.find((n) => n.id === id).pos;
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  assert.ok(d(pos('artist:Ana'), pos('genre:Jazz')) < d(pos('artist:Ana'), pos('genre:Rock')));
  assert.equal(L1.edges.filter((e) => e.from === 'core').length, by('genre').length);
  assert.ok(L1.edges.some((e) => e.relation === 'recommendation_seed' && e.to === 'rec:r1'), 'hallazgo unido a su artista semilla');
  for (const e of L1.edges) assert.ok(L1.nodes.some((n) => n.id === e.from) && L1.nodes.some((n) => n.id === e.to), 'sin aristas colgando');
});

test('escenario: origen de la portada, campo de portada y golpes que nacen de ella', () => {
  const orig = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = () => 1;
  try {
    let sig = { active: true, energy: 0.5, bass: 0.1, mid: 0.2, high: 0.1, transient: 0 };
    const vis = createStageVisualizer({ canvas: null, canvas2d: null, getSignal: () => sig });
    vis.setOrigin(0.5, 0.3); assert.deepEqual(vis.origin, [0.5, 0.3]);
    vis.setOrigin(NaN, 2); assert.deepEqual(vis.origin, [0.5, 0.3], 'valores no finitos se ignoran');
    vis.setOrigin(-1, 2); assert.deepEqual(vis.origin, [0, 1], 'se acota al lienzo');
    vis.setCoverField({ stats: { lum: 0.4, contrast: 0.5, saturation: 0.3, warmth: 0.2, edge: 0.1, centroid: [0.5, 0.5] } });
    assert.equal(vis.coverStats.lum, 0.4);
    for (const e of PLAYER_ENVIRONMENTS) { vis.setEnvironment(e.id); assert.equal(vis.environment, e.id); assert.equal(vis.impulse(0.2, 0.8, 1), true); }
  } finally { globalThis.requestAnimationFrame = orig; }
});

test('recortes: imagen y capas heredan el radio de la portada; el SW precachea los módulos nuevos', () => {
  const css = readFileSync(new URL('../web/app.css', import.meta.url), 'utf8');
  assert.match(css, /\.cover img,\.cover\.gen::before\{border-radius:inherit\}/);
  assert.doesNotMatch(css, /\.p-orb|\.orb-/, 'la bola de humo ya no existe');
  const sw = readFileSync(new URL('../web/sw.js', import.meta.url), 'utf8');
  for (const f of ['stage-modes.js', 'stage-shader.js', 'stage-2d.js', 'cover-field.js', 'constellation3d.js']) assert.ok(sw.includes(`'${f}'`), f);
});
