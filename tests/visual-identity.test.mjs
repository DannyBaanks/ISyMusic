import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VISUAL_DIRECTIONS,
  PLAYER_ENVIRONMENTS,
  QUALITY_TIERS,
  LIBRARY_VIEW_MODES,
  detectDeviceQuality,
  loadVisualPrefs,
  saveVisualPref,
  metadataPalette,
  extractTrackAtmosphere,
  computeRealWaveformSignal,
  buildDiscoveryConstellation,
  createStageVisualizer,
  WALL_ZOOM, pinchWallZoom, WALL_FRAME_DEFAULT, clampWallFrame, isDefaultWallFrame, wallFrameKey, blendAtmosphere,
} from '../web/visual-identity.js';
import { FEATURES } from '../web/features.js';

test('Direcciones artísticas: expone 3 direcciones diferenciadas y alejadas de la estética Spotify', () => {
  const keys = Object.keys(VISUAL_DIRECTIONS);
  assert.deepEqual(keys, ['kinetica', 'editorial', 'cosmos']);
  for (const dir of Object.values(VISUAL_DIRECTIONS)) {
    assert.ok(dir.name && dir.tagline);
    assert.notEqual(dir.bg.toLowerCase(), '#121214', 'no reutiliza el gris Spotify/anterior');
    assert.notEqual(dir.accent.toLowerCase(), '#2fd36b', 'no utiliza verde Spotify');
  }
});

test('Ambientes del reproductor: Portada por defecto y los 8 ambientes con física', () => {
  const envIds = PLAYER_ENVIRONMENTS.map((e) => e.id);
  assert.deepEqual(envIds, [
    'cover_wall',
    'liquid_crystal',
    'obsidian',
    'plasma',
    'procedural_smoke',
    'deep_space',
    'chrome',
    'sound_spectrum',
    'editorial_minimal',
  ]);
  for (const env of PLAYER_ENVIRONMENTS) {
    assert.ok(env.name.length > 2);
    assert.ok(env.description.length > 10);
  }
});

test('Modos de biblioteca y niveles de calidad: define Compacto, Vinilos y Mosaico + 3 niveles adaptativos', () => {
  assert.deepEqual(LIBRARY_VIEW_MODES.map((m) => m.id), ['compact', 'vinyl', 'mosaic']);
  assert.deepEqual(Object.keys(QUALITY_TIERS), ['minimal', 'dynamic', 'immersive']);
  assert.equal(QUALITY_TIERS.minimal.maxFps, 0);
  assert.equal(QUALITY_TIERS.dynamic.maxFps, 30);
  assert.equal(QUALITY_TIERS.immersive.maxFps, 60);
  assert.equal(QUALITY_TIERS.immersive.useWebGL, true);
});

test('Calidad adaptativa: detectDeviceQuality respeta prefers-reduced-motion, núcleos, memoria y WebGL', () => {
  assert.equal(detectDeviceQuality({ reducedMotion: true, cores: 8, memoryGb: 8, hasWebGL: true }), 'minimal');
  assert.equal(detectDeviceQuality({ reducedMotion: false, cores: 2, memoryGb: 4, hasWebGL: true }), 'minimal');
  assert.equal(detectDeviceQuality({ reducedMotion: false, cores: 4, memoryGb: 4, hasWebGL: false }), 'dynamic');
  assert.equal(detectDeviceQuality({ reducedMotion: false, cores: 8, memoryGb: 8, hasWebGL: true }), 'immersive');
});

test('Persistencia de preferencias visuales: carga valores por defecto seguros y guarda cambios', () => {
  const store = new Map();
  const mockStorage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
    removeItem: (k) => store.delete(k),
  };
  const defaults = loadVisualPrefs(mockStorage, { reducedMotion: false, cores: 8, memoryGb: 8, hasWebGL: true });
  assert.equal(defaults.direction, 'kinetica');
  assert.equal(defaults.environment, 'cover_wall', 'por defecto, la portada a pantalla completa');
  assert.equal(defaults.quality, 'immersive');
  assert.equal(defaults.qualityAuto, true);
  assert.equal(defaults.libView, 'compact');

  saveVisualPref('direction', 'cosmos', mockStorage);
  saveVisualPref('environment', 'obsidian', mockStorage);
  saveVisualPref('quality', 'minimal', mockStorage);
  saveVisualPref('libView', 'vinyl', mockStorage);

  const loaded = loadVisualPrefs(mockStorage, { reducedMotion: false, cores: 8, memoryGb: 8, hasWebGL: true });
  assert.equal(loaded.direction, 'cosmos');
  assert.equal(loaded.environment, 'obsidian');
  assert.equal(loaded.quality, 'minimal');
  assert.equal(loaded.qualityAuto, false);
  assert.equal(loaded.libView, 'vinyl');
});

test('Atmósfera cromática: extrae paleta real de portada o firma determinista de metadatos con contraste', () => {
  const track = { title: ' Nocturno Solar ', artist: 'Autechre', album: 'Amber' };
  const sigA = metadataPalette(track);
  const sigB = metadataPalette(track);
  assert.deepEqual(sigA, sigB, 'la firma cromática de metadatos es determinista');
  assert.equal(sigA.length, 3);

  const fromCover = extractTrackAtmosphere(track, ['#120824', '#381d68', '#090412']);
  assert.equal(fromCover.source, 'cover-pixels');
  assert.equal(fromCover.c1, '#120824');
  assert.notEqual(fromCover.accent, '#120824', 'eleva la luminancia del acento cuando el color primario es muy oscuro');

  const fromMeta = extractTrackAtmosphere(track, null);
  assert.equal(fromMeta.source, 'track-signature');
  assert.match(fromMeta.c1, /^#[0-9a-f]{6}$/i);
});

test('Honestidad de señal acústica: computeRealWaveformSignal no simula análisis cuando está en pausa o sin onda', () => {
  const peaks = [0.1, 0.25, 0.8, 0.4, 0.9, 0.3, 0.15, 0.6];
  const paused = computeRealWaveformSignal(peaks, 0.5, false);
  assert.equal(paused.active, false);
  assert.equal(paused.source, 'waveform-paused');
  assert.equal(paused.energy, 0);
  assert.equal(paused.bass, 0);

  const missing = computeRealWaveformSignal(null, 0.5, true);
  assert.equal(missing.active, false);
  assert.equal(missing.source, 'no-signal');
  assert.equal(missing.energy, 0);

  const live = computeRealWaveformSignal(peaks, 0.55, true);
  assert.equal(live.active, true);
  assert.equal(live.source, 'real-waveform');
  assert.ok(live.energy > 0.2 && live.energy <= 1);
  assert.ok(live.bass > 0);
  assert.ok(live.mid > 0);
});

test('Constelación de Discovery: solo crea nodos y enlaces respaldados por metadatos reales o recomendaciones verificadas', () => {
  const tracks = [
    { id: 't1', title: 'Xtal', artist: 'Aphex Twin', album: 'SAW 85-92', genre: 'IDM', plays: 12, fav: true },
    { id: 't2', title: 'Roygbiv', artist: 'Boards of Canada', album: 'MHTRTC', genre: 'IDM', plays: 8, fav: false },
    { id: 't3', title: 'Teardrop', artist: 'Massive Attack', album: 'Mezzanine', genre: 'Trip-Hop', plays: 5, fav: true },
  ];
  const recs = [
    { key: 'r1', kind: 'recording', title: 'Kalpol Introl', artist: 'Autechre', section: 'Artistas similares', reason: 'Afinidad rítmica con Aphex Twin en tu biblioteca' },
    { key: 'r2', kind: 'artist', title: 'Burial', artist: 'Burial', section: 'Fuera de tu zona habitual', reason: 'Exploración nocturna sin coincidencia directa' },
  ];

  const graph = buildDiscoveryConstellation({ tracks, recommendations: recs });
  assert.equal(graph.stats.libraryArtists, 3);
  assert.equal(graph.stats.libraryGenres, 2);
  assert.equal(graph.stats.recommendations, 2);

  // Todos los enlaces deben provenir de membresía de género real o mención real en la recomendación
  for (const edge of graph.edges) {
    assert.ok(['genre_membership', 'shared_album', 'recommendation_seed'].includes(edge.relation));
  }
  const rec1Edges = graph.edges.filter((e) => e.to === 'rec:r1');
  assert.equal(rec1Edges.length, 1, 'conecta Autechre con Aphex Twin porque reason menciona explícitamente Aphex Twin');
  const rec2Edges = graph.edges.filter((e) => e.to === 'rec:r2');
  assert.equal(rec2Edges.length, 0, 'no inventa enlace para Burial cuando no hay artista semilla compartido');
});

test('Ciclo de vida del StageVisualizer y aislamiento DSP: FEATURES.dsp sigue en false y el motor se detiene oculto/cerrado', () => {
  assert.equal(FEATURES.dsp, false, 'FEATURES.dsp no debe reactivarse');
  const calls = [];
  const fakeCtx2d = {
    clearRect: () => calls.push('clear'),
    createRadialGradient: () => ({ addColorStop: () => {} }),
    createLinearGradient: () => ({ addColorStop: () => {} }),
    fillRect: () => calls.push('fillRect'),
    beginPath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    closePath: () => {},
    stroke: () => calls.push('stroke'),
    arc: () => {},
    fill: () => {},
    save: () => {},
    restore: () => {},
    translate: () => {},
  };
  const fakeCanvas = {
    width: 320,
    height: 320,
    style: {},
    dataset: {},
    getContext: (kind) => (kind === '2d' ? fakeCtx2d : null),
  };

  const vis = createStageVisualizer({
    canvas: fakeCanvas,
    canvas2d: fakeCanvas,
    getSignal: () => ({ active: true, energy: 0.6, bass: 0.7, mid: 0.5, high: 0.4, transient: 0.4 }),
    getPeaks: () => [0.2, 0.5, 0.8, 0.4],
    getProgress: () => 0.35,
  });

  assert.equal(vis.running, false, 'no arranca con reproductor cerrado');
  for (const env of PLAYER_ENVIRONMENTS) {
    vis.setEnvironment(env.id);
    vis.renderOnce();
  }
  assert.ok(calls.length > 0, 'renderiza todos los ambientes sin lanzar errores');

  vis.setQuality('minimal');
  vis.setOpen(true);
  assert.equal(vis.running, false, 'en modo minimalista mantiene 0 bucles rAF');

  vis.setQuality('dynamic');
  vis.setReducedMotion(true);
  assert.equal(vis.running, false, 'respeta prefers-reduced-motion');
});

test('Stage: golpes del pulso (una vez cada uno), toques con anillo y humo empujado en el punto tocado', () => {
  const arcs = [];
  const ctx = new Proxy({ createRadialGradient: () => ({ addColorStop() {} }), arc: (x, y, r) => arcs.push([x, y, r]) }, { get: (o, k) => (k in o ? o[k] : () => {}) });
  const canvas = { width: 300, height: 300, style: {}, dataset: {}, getContext: (k) => (k === '2d' ? ctx : null) };
  const sig = { active: true, energy: 0.5, bass: 0.5, mid: 0.3, high: 0.2, transient: 0, seq: 0, epoch: 1, lastS: 0.9 };
  const frames = [];
  const vis = createStageVisualizer({ canvas, canvas2d: canvas, getSignal: () => sig, onFrame: (...v) => frames.push(v) });
  vis.setEnvironment('sound_spectrum'); vis.resetStats();
  vis.renderOnce();
  sig.seq = 1; vis.renderOnce(); vis.renderOnce();
  sig.seq = 3; vis.renderOnce();
  assert.equal(vis.stats().beats, 2, 'dos avances de golpe = dos golpes, no uno por frame');
  assert.ok(frames.length >= 1 && frames.at(-1).every((v) => v >= 0 && v <= 1), 'onFrame entrega bandas acotadas');
  // Toque: anillo centrado en el punto tocado.
  arcs.length = 0;
  assert.equal(vis.impulse(0.25, 0.75, 1), true);
  vis.renderOnce();
  assert.ok(arcs.some(([x, y]) => Math.abs(x - 75) < 1 && Math.abs(y - 225) < 1), 'anillo en (75,225)');
  assert.equal(vis.impulse(NaN, 0.5), false); assert.equal(vis.impulse(0.5, 0.5, 0), false);
  // Humo: el toque inyecta tinta cerca del dedo.
  vis.setEnvironment('procedural_smoke');
  assert.equal(vis.impulse(0.3, 0.5, 1), true);
  assert.equal(vis.stats().taps, 2);
});

test('modo Portada: el pellizco agranda o achica dentro de un rango y vuelve justo a 1', () => {
  assert.equal(pinchWallZoom(1, 100, 200), 2);
  assert.equal(pinchWallZoom(1, 100, 50), 0.5);
  assert.equal(pinchWallZoom(1, 100, 1000), WALL_ZOOM.max);
  assert.equal(pinchWallZoom(1, 100, 10), WALL_ZOOM.min);
  assert.equal(pinchWallZoom(1.5, 150, 102), 1, 'cerca de 1 se queda en 1');
  assert.equal(pinchWallZoom(1.2, 0, 100), 1.2, 'sin distancia inicial no cambia');
});

test('modo Portada: encuadre acotado, clave por álbum y vuelta al original', () => {
  assert.deepEqual(clampWallFrame({ z: 9, x: 9, y: -9 }), { z: WALL_ZOOM.max, x: 0.75 * WALL_ZOOM.max, y: -0.75 * WALL_ZOOM.max });
  assert.deepEqual(clampWallFrame({ z: 1, x: 2, y: 0 }), { z: 1, x: 0.75, y: 0 });
  assert.deepEqual(clampWallFrame(null), { ...WALL_FRAME_DEFAULT });
  assert.ok(isDefaultWallFrame(WALL_FRAME_DEFAULT));
  assert.ok(!isDefaultWallFrame({ z: 1.4, x: 0, y: 0 }));
  const a = wallFrameKey({ id: '1', title: 'Uno', album: 'Ciudad Lenta', artist: 'Ana Ríos' });
  const b = wallFrameKey({ id: '2', title: 'Dos', album: 'ciudad  lenta', artist: 'Ana Rios' });
  assert.equal(a, b, 'el mismo álbum comparte encuadre');
  assert.equal(wallFrameKey({ id: '9', title: 'Suelta' }), 't:9', 'sin álbum: encuadre propio');
});

test('transición cromática: mezcla las paletas y termina en la nueva', () => {
  const from = extractTrackAtmosphere(null, ['#000000', '#000000', '#000000']);
  const to = extractTrackAtmosphere(null, ['#ffffff', '#808080', '#202020']);
  const half = blendAtmosphere(from, to, 0.5);
  assert.equal(half.c1, '#808080');
  assert.deepEqual([...half.rgb2], [64, 64, 64]);
  assert.equal(blendAtmosphere(from, to, 1), to);
  assert.equal(blendAtmosphere(from, to, 0), from);
  assert.equal(blendAtmosphere(null, to, 0.3), to);
});
